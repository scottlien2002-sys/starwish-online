// Stage 8.8-P2：Stage 7.5「巡迴（實際步行）會沿路線前進」失敗原因確認（CI，不是 iPhone）。
// 照原測試的條件（獨立垃圾場頁 ?map=junkyard、Chromium、高畫質橫向 844×390、DPR 2、男性），
// 在「改善前（4895f1ad）」與「改善後（P2）」各跑 3 次，記錄巡迴前的幀數、巡迴 25 秒內實際畫了幾幀、走到第幾點。
// 判斷依據：原測試的步行速度是 5 m/s × 每幀時間（上限 0.1 秒）；每秒少於 10 幀時，走路會變慢；暖身 2 秒（≥ 20 幀）之前不會走。
// 用法：node tests/e2e/run-junkyard-walk-diag.mjs <before dist> <after dist> <輸出資料夾>
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";

const dists = { before: process.argv[2], after: process.argv[3] };
const outDir = (process.argv[4] ?? "test-results/junkyard-walk").replace(/\/?$/, "/");
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const report = { startedAt: new Date().toISOString(), runs: [] };
const countFrames = (page, ms) =>
  page.evaluate(
    (ms) =>
      new Promise((res) => {
        let n = 0;
        const t0 = performance.now();
        const f = () => {
          n++;
          if (performance.now() - t0 < ms) requestAnimationFrame(f);
          else res({ frames: n, seconds: Math.round((performance.now() - t0) / 100) / 10 });
        };
        requestAnimationFrame(f);
      }),
    ms,
  );

for (const build of ["before", "after"]) {
  const server = await serve(dists[build]);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const browser = await pw.chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true });
    await ctx.addInitScript(() => {
      window.__swNoNav = true;
    });
    const page = await ctx.newPage();
    const r = { build, attempt };
    try {
      const t0 = Date.now();
      await page.goto(server.url + `/?map=junkyard&quality=high&g=male`, { waitUntil: "load" });
      await page.waitForFunction(() => window.__starwishJunkyard?.ready?.() === true, null, { timeout: 180000 });
      await page.waitForFunction(() => { const s = window.__starwishJunkyard.state().char; return s === "loaded" || s.startsWith("error"); }, null, { timeout: 300000 });
      r.loadSec = (Date.now() - t0) / 1000;
      r.before = await countFrames(page, 10000);
      await page.evaluate(() => window.__starwishJunkyard.startSampler("walk"));
      const w0 = Date.now();
      const during = countFrames(page, 25000);
      await page.waitForTimeout(25000);
      r.during = await during;
      r.walkSeconds = (Date.now() - w0) / 1000;
      r.sm = await page.evaluate(() => window.__starwishJunkyard.sampling());
      r.pos = await page.evaluate(() => { const s = window.__starwishJunkyard.state(); return [Math.round(s.x * 10) / 10, Math.round(s.y * 10) / 10, Math.round(s.z * 10) / 10]; });
      r.pass = !!r.sm && r.sm.idx >= 2 && Math.hypot(r.pos[0], r.pos[2] + 124) > 3;
    } catch (e) {
      r.error = String(e);
    }
    report.runs.push(r);
    console.log(`${build} #${attempt}: 載入 ${r.loadSec}s｜巡迴前 ${r.before?.frames} 幀／${r.before?.seconds}s｜巡迴 25 秒內 ${r.during?.frames} 幀｜走到第 ${r.sm?.idx} 點｜位置 ${r.pos}｜原測試判定 ${r.pass ? "通過" : "失敗"}${r.error ? `｜ERROR ${r.error}` : ""}`);
    await browser.close();
  }
  await server.close();
}
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 2));
