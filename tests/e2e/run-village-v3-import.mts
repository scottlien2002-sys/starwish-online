// 星芽村 V3 匯入架構驗收（替代模型；不是正式美術）
// 流程：產生 39 個替代 RAW GLB → tools/village-v3/process.mjs（HQ／Lite／遠距）→ 放到 dist/v3import/（只在測試建置內）
//      → ?map=village&art=full&v3base=v3import/ 高畫質與低畫質各載入一次 → 逐資產檢查擺放數量、尺寸、底面／轉軸、正面朝向、LOD、面數、舊模型隱藏與挖除
// 用法：node --experimental-strip-types tests/e2e/run-village-v3-import.mts dist [輸出資料夾] [--real]
//   --real：不用替代模型，直接驗收 public/models/village-v3（正式交付的 GLB；只檢查 manifest 內的資產）
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";
import { V3_TRIPO_ASSETS, v3PlacementsFor, type V3Asset } from "../../src/maps/village/v3/assetCatalog.ts";

const dist = process.argv[2] ?? "dist";
const outDir = process.argv[3] ?? "test-results/village-v3-import";
mkdirSync(outDir, { recursive: true });
const REAL = process.argv.includes("--real");
let realManifest: Record<string, unknown> = {};
if (!REAL) {
  const raw = "/tmp/v3import-raw";
  rmSync(raw, { recursive: true, force: true });
  rmSync(`${dist}/v3import`, { recursive: true, force: true });
  mkdirSync(`${dist}/v3import`, { recursive: true });
  writeFileSync(`${dist}/v3import/manifest.json`, '{ "assets": {} }\n');
  execFileSync("node", ["--experimental-strip-types", "tools/village-v3/make-standins.mjs", raw], { stdio: "inherit" });
  writeFileSync("/tmp/v3-budgets.json", execFileSync("node", ["--experimental-strip-types", "tools/village-v3-budgets.ts"]));
  execFileSync("node", ["tools/village-v3/process.mjs", raw, `${dist}/v3import`, "/tmp/v3-budgets.json", `--report=${outDir}/process-report.json`], { stdio: ["ignore", "ignore", "inherit"] });
} else realManifest = (JSON.parse(readFileSync(`${dist}/models/village-v3/manifest.json`, "utf8")) as { assets: Record<string, unknown> }).assets;
const delivered = (a: V3Asset): boolean => !REAL || !!realManifest[a.stem];
const buildingReady = (b: string): boolean => !REAL || V3_TRIPO_ASSETS.some((x) => x.category === "building" && x.placements.some((p) => p.tag === b) && !!realManifest[x.stem]);

const pw = await loadPlaywright();
const server = await serve(dist);
const browser = await pw.chromium.launch();
const report: Record<string, unknown> = { note: "替代模型驗證匯入架構；CI 軟體繪圖，不是 iPhone", runs: [] };
let failures = 0;
const fails: string[] = [];
const check = (ok: boolean, msg: string): void => {
  if (!ok) {
    failures++;
    if (fails.length < 60) fails.push(msg);
  }
};

for (const [q, lite] of [["high", false], ["low", true]] as const) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("favicon")) errs.push(m.text().slice(0, 200)); });
  await page.goto(`${server.url}/?map=village&art=full&quality=${q}${REAL ? "" : "&v3base=v3import/"}`);
  await page.evaluate(() => { (window as unknown as { __swNoNav: boolean }).__swNoNav = true; });
  await page.waitForFunction(() => (window as any).__starwishVillage?.ready === true, null, { timeout: 240000 });
  await page.waitForFunction(() => { const a = (window as any).__starwishVillage.artFull(); return a.status === "loaded" || String(a.status).startsWith("部分"); }, null, { timeout: 480000 });
  const rep = await page.evaluate(() => (window as any).__starwishVillage.v3());
  const run: Record<string, unknown> = { quality: q, lite, failedLoads: rep.failed, hiddenMeshes: rep.hiddenMeshes, carved: rep.carved, assets: {} as Record<string, unknown> };
  check(rep.failed.length === 0, `${q}: 載入失敗 ${JSON.stringify(rep.failed)}`);
  if (!REAL) {
    check(!!rep.fountainFx && rep.fountainFx.delivered, `${q}: 星願之泉程式特效沒有啟用`);
    check((rep.fountainFx?.triangles ?? 1e9) < 6000, `${q}: 星願之泉特效面數 ${rep.fountainFx?.triangles}`);
    check(rep.hiddenMeshes > 0, `${q}: 沒有隱藏任何 P3 舊模型`);
    check(Object.keys(rep.carved).length > 0, `${q}: 沒有挖除任何 P3 舊模型`);
  }
  for (const a of V3_TRIPO_ASSETS as V3Asset[]) {
    if (!delivered(a)) continue;
    const pls = v3PlacementsFor(a, lite).filter((pl) => !pl.attach || buildingReady(pl.attach));
    if (!pls.length) continue;
    const placed = rep.placed.find((p: { id: string }) => p.id === a.id);
    check(!!placed && placed.count === pls.length, `${q} ${a.id}: 擺放 ${placed?.count} ≠ ${pls.length}`);
    const loaded = rep.loaded.filter((l: { id: string }) => l.id === a.id);
    for (const l of loaded) {
      const budget = l.file.endsWith("_far.glb") ? a.budget.far : lite ? a.budget.lite : a.budget.hq;
      check(l.tris <= (budget ?? Infinity), `${q} ${a.id}: ${l.file} 面數 ${l.tris} > 預算 ${budget}`);
    }
    if (!lite && a.farDistance && a.budget.far) check(loaded.some((l: { lod: boolean }) => l.lod), `${q} ${a.id}: 沒有遠距 LOD`);
    const ks = [...new Set([0, pls.length - 1])];
    const probes = [];
    for (const k of ks) {
      const pl = pls[k]!;
      const pr = await page.evaluate(([s, kk]) => (window as any).__starwishVillage.v3Probe(s, kk), [a.stem, k] as const);
      probes.push(pr);
      if (!pr) { check(false, `${q} ${a.id}#${k}: 找不到擺放節點`); continue; }
      const t = pl.size ?? a.size;
      const W = pr.max[0] - pr.min[0], H = pr.max[1] - pr.min[1], D = pr.max[2] - pr.min[2];
      // 尺寸：依貼合方式（朝向任意 → 水平用旋轉後的外接框比較長邊）
      const horiz = Math.max(W, D);
      const tol = 0.04;
      if (a.anim?.spinZ) {
        // 旋轉中的葉片：外接框在 直徑～直徑×√2 之間（看當下轉到的角度）
        const m = Math.max(W, H);
        check(m > t.h * 0.95 && m < t.h * 1.45, `${q} ${a.id}#${k}: 葉片外接框 ${m.toFixed(2)} 與直徑 ${t.h} 不符`);
      } else if (a.fit === "height") check(Math.abs(H - t.h) / t.h < tol, `${q} ${a.id}#${k}: 高 ${H.toFixed(2)} ≠ ${t.h}`);
      else if (a.fit === "footprint") check(Math.abs(horiz - Math.max(t.w, t.d) * 1) / Math.max(t.w, t.d) < 0.45, `${q} ${a.id}#${k}: 佔地 ${horiz.toFixed(2)} 與 ${t.w}×${t.d} 不符`);
      else check(Math.abs(H - t.h) / t.h < tol, `${q} ${a.id}#${k}: 高 ${H.toFixed(2)} ≠ ${t.h}（三軸貼合）`);
      // 原點：底面中心（或轉軸中心）落在擺放點
      const cx = (pr.min[0] + pr.max[0]) / 2, cz = (pr.min[2] + pr.max[2]) / 2;
      const yRef = a.pivot === "center" ? pr.place[1] : pr.min[1];
      const yaw0 = pl.yaw;
      const spinning = !!a.anim;
      if (!spinning) check(Math.hypot(cx - pl.x, cz - pl.z) < 0.08 * Math.max(t.w, t.d) + 0.05, `${q} ${a.id}#${k}: 水平中心偏離 ${Math.hypot(cx - pl.x, cz - pl.z).toFixed(2)} m`);
      if (!a.anim?.bob) check(Math.abs(yRef - pl.y) < 0.06, `${q} ${a.id}#${k}: ${a.pivot === "center" ? "轉軸" : "底面"}高 ${yRef.toFixed(2)} ≠ ${pl.y}`);
      // 正面：nose（模型 +Z）指向擺放 yaw 的方向（自轉資產除外）
      if (pr.nose && a.anim?.spinZ) {
        // 葉片：nose（模型 +Z）在轉軸前方
        const f = (pr.nose[0] - pl.x) * Math.sin(yaw0) + (pr.nose[2] - pl.z) * Math.cos(yaw0);
        check(f > 0.02, `${q} ${a.id}#${k}: 葉片正面朝向錯誤（前方分量 ${f.toFixed(2)}）`);
      } else if (pr.nose && !a.anim?.spinY) {
        const fx = Math.sin(yaw0), fz = Math.cos(yaw0);
        const vx = pr.nose[0] - cx, vz = pr.nose[2] - cz;
        const len = Math.hypot(vx, vz) || 1;
        check((vx * fx + vz * fz) / len > 0.7, `${q} ${a.id}#${k}: 正面朝向錯誤（dot ${((vx * fx + vz * fz) / len).toFixed(2)}）`);
      }
      check([...(a.id === "VL-LM02" ? ["fx"] : ["env", "terrain", "building", "landmark", "prop", "vegetation"])].includes(pr.art), `${q} ${a.id}: 美術分類 ${pr.art}`);
    }
    (run.assets as Record<string, unknown>)[a.id] = { placed: placed?.count, expected: pls.length, files: loaded.map((l: { file: string; tris: number; lod: boolean }) => `${l.file}:${l.tris}${l.lod ? "+LOD" : ""}`), probe0: probes[0] };
  }
  run.errors = errs;
  check(errs.length === 0, `${q}: 主控台錯誤 ${errs.slice(0, 3).join(" | ")}`);
  await page.addStyleTag({ content: "body *:not(canvas){visibility:hidden !important} canvas{visibility:visible !important}" });
  await page.evaluate(() => (window as any).__starwishVillage.shotCam(true, 0, 2, 0, -120, 52, 60));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${outDir}/v3import_${q}_overview.jpg`, type: "jpeg", quality: 80 });
  await page.evaluate(() => (window as any).__starwishVillage.shotCam(true, -24.7, 5, -34, 60, 70, 22));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${outDir}/v3import_${q}_windmill.jpg`, type: "jpeg", quality: 80 });
  (report.runs as unknown[]).push(run);
  await page.close();
}
await browser.close();
server.close();
report.failures = failures;
report.failList = fails;
writeFileSync(`${outDir}/report.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify({ failures, fails: fails.slice(0, 25) }, null, 1));
process.exit(failures ? 1 : 0);
