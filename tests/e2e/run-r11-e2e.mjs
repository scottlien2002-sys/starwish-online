// 第 11 輪（Claude C）E2E：?lab=monstermem（怪物貼圖、共用、釋放、換地圖記憶體）＋ ?lab=pets（寵物管線、跟隨、事件、大量寵物、換地圖）。
// Chromium 以 --js-flags=--expose-gc 啟動，才能檢查「換地圖後能不能被回收」；WebKit 只做其他檢查。CI 軟體繪圖，不代表 iPhone。
// 用法：node tests/e2e/run-r11-e2e.mjs dist [chromium,webkit]
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "chromium,webkit").split(",");
const outDir = new URL("../../test-results/r11/", import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪圖，不代表 iPhone", runs: [] };
let failures = 0;
const FIELD = new Set(["M002", "M003", "M004", "M005", "M006", "M007"]);

for (const name of browsers) {
  const browser = await pw[name].launch({ args: name === "chromium" ? ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--js-flags=--expose-gc"] : [] });
  const run = { browser: name, checks: {}, errors: [], results: {} };
  const check = (k, ok, detail) => {
    run.checks[k] = { ok: !!ok, detail };
    if (!ok) { failures++; console.log(`  ✗ ${k} ${JSON.stringify(detail).slice(0, 500)}`); }
  };
  const ctx = await browser.newContext({ viewport: { width: 900, height: 560 }, deviceScaleFactor: 1 });
  try {
    // ---------------------------------------------------------------- 怪物記憶體
    const page = await ctx.newPage();
    page.on("pageerror", (e) => run.errors.push(`mmem pageerror: ${e.message}`));
    await page.goto(`${server.url}/?lab=monstermem`, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__mmem?.ready === true, null, { timeout: 120000 });
    const lod = await page.evaluate(() => window.__mmem.lodCompare());
    run.results.lodCompare = lod;
    check("lod_13_monsters", lod.length === 13, lod.map((r) => r.id));
    for (const r of lod) {
      if (FIELD.has(r.id)) check(`${r.id}_lite_same_mesh_smaller_textures`, r.Lite.tris === r.HQ.tris && r.Lite.texMB < r.HQ.texMB, { HQ: r.HQ, Lite: r.Lite });
      else check(`${r.id}_lite_fewer_tris`, r.Lite.tris < r.HQ.tris && r.Lite.texMB <= r.HQ.texMB, { HQ: r.HQ, Lite: r.Lite });
    }
    // A 現在的釋放方式（只記錄，是 A 的程式）與建議的釋放方式（要通過）
    const shA = await page.evaluate(() => window.__mmem.share(6, false));
    const sh = await page.evaluate(() => window.__mmem.share(6, true));
    run.results.share = { current: shA, proper: sh };
    console.log(`  [info] ${name} 6 隻怪物移除後：A 現在的釋放方式留下 ${shA.afterDispose.textures - shA.afterContainer.textures} 個貼圖物件；資產釋放後 GPU 貼圖比載入前多 ${shA.afterAsset.gpuTextures - shA.before.gpuTextures} 張`);
    console.log(`  [info] ${name} 每隻的貼圖：${JSON.stringify(sh.texDetail)}；場景層級：${JSON.stringify(sh.sceneOnly)}`);
    // 模型本身的 3 張貼圖（底色、法線、ORM）GPU 共用；材質複製可能另外產生的場景層級貼圖（例如 PBR 環境查表）另外記錄
    check("share_model_textures_gpu_shared", sh.texDetail.filter((t) => /Color|Normal|ORM|basecolor|normal|metal/i.test(t.name)).every((t) => t.sharedGpu), sh.texDetail);
    check("share_geometry_shared", sh.withN.geometries - sh.afterContainer.geometries <= 1, { afterContainer: sh.afterContainer.geometries, withN: sh.withN.geometries });
    check("share_glb_downloaded_once", sh.glbFetches <= 1 && shA.glbFetches <= 1, [shA.glbFetches, sh.glbFetches]);
    const keys = ["meshes", "textures", "skeletons", "animationGroups", "transforms"];
    check("share_proper_instances_released", keys.every((k) => sh.afterDispose[k] === sh.afterContainer[k]), { afterContainer: sh.afterContainer, afterDispose: sh.afterDispose });
    // 建議的釋放方式：全部移除＋資產釋放後，只允許留下 1 張場景層級的共用貼圖（PBR 環境查表，第一次畫 PBR 時建立）
    // 2026-12：A 已套用記憶體修正，兩種釋放方式結果相同；原本「比 A 的方式少」的跨次比較會因環境查表建立的先後差 1 張而誤判，改成只和自己載入前比較
    check("share_proper_gpu_released", sh.afterAsset.gpuTextures - sh.before.gpuTextures <= 1 && sh.afterAsset.textures <= 1, { before: sh.before, afterAsset: sh.afterAsset, currentAfterAsset: shA.afterAsset });
    const cur4 = await page.evaluate(() => window.__mmem.mapSwitch(4, false));
    const cur8 = await page.evaluate(() => window.__mmem.mapSwitch(8, false));
    const fix4 = await page.evaluate(() => window.__mmem.mapSwitch(4, true));
    const fix8 = await page.evaluate(() => window.__mmem.mapSwitch(8, true));
    run.results.mapSwitch = { current4: cur4, current8: cur8, fix4, fix8 };
    // 建議做法：留下的舊場景模型不會隨換地圖次數增加（最後一個場景可能被 Babylon 全域參考暫時留著 1 個）
    if (name === "chromium") check("mapswitch_fix_no_accumulation", fix4.gcAvailable && fix8.containersStillAlive <= 1 && fix4.containersStillAlive <= 1, { fix4: fix4.containersStillAlive, fix8: fix8.containersStillAlive });
    console.log(`  [info] ${name} 換地圖 4／8 次：A 現在留下 ${cur4.containersStillAlive}／${cur8.containersStillAlive} 個舊場景模型；建議做法 ${fix4.containersStillAlive}／${fix8.containersStillAlive}`);
    await page.close();

    // ---------------------------------------------------------------- 寵物
    const pg = await ctx.newPage();
    pg.on("pageerror", (e) => run.errors.push(`pets pageerror: ${e.message}`));
    await pg.goto(`${server.url}/?lab=pets&manual=1`, { waitUntil: "load", timeout: 120000 });
    await pg.waitForFunction(() => window.__pets?.ready === true, null, { timeout: 120000 });
    for (const [label, o] of [["placeholder", { species: "bird", stage: 4 }], ["standin", { species: "sprout", stage: 1, withStandin: true }]]) {
      const f = await pg.evaluate((oo) => window.__pets.follow(oo), o);
      run.results[`follow_${label}`] = f;
      check(`follow_${label}_gap`, f.minGap >= 0.149, { minGap: f.minGap });
      check(`follow_${label}_settles`, f.settleSeconds !== null && f.settleSeconds <= 1.5, { settle: f.settleSeconds });
      const reasons = f.reappear.map((e) => e.reason);
      check(`follow_${label}_reappear`, reasons.includes("teleport") && reasons.includes("map") && f.reappearFx >= 3, { reasons, fx: f.reappearFx });
      check(`follow_${label}_beside_after_jump`, f.lagAfterTeleport !== null && f.lagAfterTeleport < 1.2 && f.lagAfterMap !== null && f.lagAfterMap < 1.2, { tp: f.lagAfterTeleport, map: f.lagAfterMap });
      if (label === "standin") check("follow_standin_clips", f.clipsByPhase.walk?.includes("Follow") && f.clipsByPhase.stop?.includes("Idle"), f.clipsByPhase);
    }
    const ev = await pg.evaluate(() => window.__pets.events());
    run.results.events = ev;
    const seq = ev?.log.map((l) => l.clip) ?? [];
    check("events_sequence", ["Hatch", "Eat", "Happy", "Evolve"].every((c) => seq.includes(c)) && seq.at(-1) === "Idle", seq);
    check("events_priority", ev && ev.ignored.includes("Happy") && ev.ignored.includes("Eat"), ev?.ignored);
    check("events_fx_cleanup", ev && ev.maxActive > 0 && ev.leftActive === 0, ev && { maxActive: ev.maxActive, left: ev.leftActive });
    for (const standin of [false, true]) {
      const c = await pg.evaluate((s) => window.__pets.crowd({ n: 40, seconds: 6, standin: s }), standin);
      run.results[`crowd_${standin ? "standin" : "placeholder"}`] = c;
      check(`crowd_${standin ? "standin" : "placeholder"}_released`, c.after.meshes === c.base.meshes && c.after.materials === c.base.materials, { base: c.base, created: c.created, after: c.after });
      if (standin) check("crowd_standin_lod", c.tiers.full >= 1 && c.tiers.reduced + c.tiers.hidden >= 1 && c.animUpdatesPerPetPerFrame < 1, { tiers: c.tiers, perPet: c.animUpdatesPerPetPerFrame });
    }
    const ms = await pg.evaluate(() => window.__pets.mapSwitch(4));
    const ms8 = await pg.evaluate(() => window.__pets.mapSwitch(8));
    run.results.petMapSwitch = { n4: ms, n8: ms8 };
    check("pet_cache_cleared_on_map_switch", ms.cacheAfter === ms.cacheBefore && ms8.cacheAfter === ms8.cacheBefore, { n4: ms, n8: ms8 });
    if (name === "chromium") check("pet_models_no_accumulation", ms.gcAvailable && ms.rootsStillAlive <= 1 && ms8.rootsStillAlive <= 1, { n4: ms.rootsStillAlive, n8: ms8.rootsStillAlive, created: [ms.rootsCreated, ms8.rootsCreated] });
    const errs = [...run.errors, ...(await pg.evaluate(() => window.__pets.errors))];
    check("no_page_errors", errs.length === 0, errs);
    await pg.close();
  } catch (err) {
    check("exception", false, String(err?.stack ?? err));
  }
  report.runs.push(run);
  await ctx.close();
  await browser.close();
  const n = Object.keys(run.checks).length, bad = Object.values(run.checks).filter((c) => !c.ok).length;
  console.log(`${name}: ${n - bad}/${n} checks passed`);
}
await server.close();
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 2));
console.log(`failures: ${failures}`);
process.exit(failures ? 1 : 0);
