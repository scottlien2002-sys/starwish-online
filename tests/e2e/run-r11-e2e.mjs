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
    const sh = await page.evaluate(() => window.__mmem.share(6));
    run.results.share = sh;
    check("share_textures_shared", sh.withN.textures === sh.afterContainer.textures, sh);
    check("share_geometry_shared", sh.withN.geometries === sh.afterContainer.geometries, sh);
    check("share_glb_downloaded_once", sh.glbFetches <= 1, sh.glbFetches);
    const keys = ["meshes", "materials", "textures", "skeletons", "animationGroups", "geometries"];
    check("share_instances_released", keys.every((k) => sh.afterDispose[k] === sh.afterContainer[k]), { afterContainer: sh.afterContainer, afterDispose: sh.afterDispose });
    check("share_asset_released", keys.every((k) => sh.afterAsset[k] === sh.before[k]), { before: sh.before, afterAsset: sh.afterAsset });
    const cur = await page.evaluate(() => window.__mmem.mapSwitch(4, false));
    const fix = await page.evaluate(() => window.__mmem.mapSwitch(4, true));
    run.results.mapSwitch = { current: cur, withFix: fix };
    if (name === "chromium") check("mapswitch_fix_releases_all", fix.gcAvailable && fix.containersStillAlive === 0, fix);
    // 現況（不呼叫 asset.dispose）的結果只記錄（是 A 的程式；用來說明建議的修正）
    console.log(`  [info] ${name} 換地圖 4 次：現況留下 ${cur.containersStillAlive} 個舊場景模型容器；建議做法留下 ${fix.containersStillAlive}`);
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
    run.results.petMapSwitch = ms;
    check("pet_cache_cleared_on_map_switch", ms.cacheAfter === 0, ms);
    if (name === "chromium") check("pet_models_collectable", ms.gcAvailable && ms.rootsStillAlive === 0, ms);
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
