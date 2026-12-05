// Stage 8.8：垃圾場「巡迴（實際步行）」低幀率回歸（CI，不是 iPhone）。
// 原失敗條件：獨立垃圾場頁 ?map=junkyard、Chromium、高畫質橫向 844×390、DPR 2、男性。
//
// 情境（正向＝必須通過；反向＝必須失敗，證明沒有掩蓋真正錯誤）：
//  normal      正常           新判定通過
//  cpu8        CPU 降速 8 倍   新判定通過
//  starve      每幀強制卡 900 ms（約 1 FPS）：同一頁先跑舊判定（固定 25 秒）→ 預期舊判定失敗；再跑新判定 → 必須通過
//  stuck       角色每 0.25 秒被拉回入口（模擬卡牆無法前進）→ 新判定必須失敗（沒有真正走到 E1）
//  loopstop    巡迴開始後遊戲迴圈完全停止 → 新判定必須失敗（迴圈停止）
// 用法：node tests/e2e/run-junkyard-walk-regress.mjs <dist> <輸出資料夾> [輪數=1] [情境=全部，逗號分隔]
import { mkdirSync, writeFileSync } from "node:fs";
import { junkyardWalkCheck } from "./junkyard-walk-check.mjs";
import { loadPlaywright, serve } from "./static-server.mjs";

const distDir = process.argv[2] ?? "dist";
const outDir = (process.argv[3] ?? "test-results/junkyard-walk-regress").replace(/\/?$/, "/");
const rounds = Number(process.argv[4] ?? 1);
const only = process.argv[5] ? process.argv[5].split(",") : null;
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪圖：幀率不代表 iPhone", rounds, runs: [] };

const SCENARIOS = [
  { id: "normal", expect: true },
  { id: "cpu8", expect: true, cpu: 8 },
  { id: "starve", expect: true, starveMs: 900, legacyFirst: true },
  { id: "stuck", expect: false, stuck: true },
  { id: "loopstop", expect: false, loopStop: true },
].filter((s) => !only || only.includes(s.id));

/** 舊判定（修正前的主 E2E）：固定等 25 秒，看路線索引與離入口距離 */
async function legacyCheck(page) {
  await page.evaluate(() => window.__starwishJunkyard.startSampler("walk"));
  await page.waitForTimeout(25000);
  const sm = await page.evaluate(() => window.__starwishJunkyard.sampling());
  const st = await page.evaluate(() => window.__starwishJunkyard.state());
  return { pass: !!sm && sm.idx >= 2 && Math.hypot(st.x, st.z + 124) > 3, idx: sm.idx, walkFrames: sm.frames, sim: sm.sim, pos: [st.x, st.y, st.z] };
}

let failures = 0;
for (let round = 1; round <= rounds; round++) {
  for (const sc of SCENARIOS) {
    const browser = await pw.chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true });
    await ctx.addInitScript(() => {
      window.__swNoNav = true;
      // 測試用：攔截 requestAnimationFrame，可模擬極低幀率（每幀先忙等 N ms）或完全停止
      const raf = window.requestAnimationFrame.bind(window);
      window.__swStarveMs = 0;
      window.__swRafStop = false;
      window.requestAnimationFrame = (cb) =>
        raf((t) => {
          if (window.__swRafStop) return; // 迴圈停止：不再呼叫、不再排下一幀
          if (window.__swStarveMs > 0) {
            const until = performance.now() + window.__swStarveMs;
            while (performance.now() < until) {
              /* 忙等，模擬極慢的軟體繪圖幀 */
            }
          }
          cb(performance.now());
        });
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const r = { round, scenario: sc.id, expect: sc.expect ? "pass" : "fail" };
    try {
      const t0 = Date.now();
      await page.goto(server.url + `/?map=junkyard&quality=high&g=male`, { waitUntil: "load" });
      await page.waitForFunction(() => window.__starwishJunkyard?.ready?.() === true, null, { timeout: 180000 });
      await page.waitForFunction(() => { const s = window.__starwishJunkyard.state().char; return s === "loaded" || s.startsWith("error"); }, null, { timeout: 300000 });
      r.loadSec = (Date.now() - t0) / 1000;
      if (sc.cpu) {
        const cdp = await ctx.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: sc.cpu });
      }
      if (sc.starveMs) await page.evaluate((ms) => { window.__swStarveMs = ms; }, sc.starveMs);
      if (sc.legacyFirst) r.legacy = await legacyCheck(page);
      const opt = {};
      if (sc.stuck) opt.onPoll = () => page.evaluate(() => window.__starwishJunkyard.teleport(0, -124, 0)).then(() => undefined);
      if (sc.loopStop) {
        opt.loopStallMs = 15000; // 回歸用縮短等待（主 E2E 為 60 秒），判定邏輯相同
        opt.onPoll = () => page.evaluate(() => { window.__swRafStop = true; }).then(() => undefined);
      }
      const w = await junkyardWalkCheck(page, opt);
      r.pass = w.pass;
      r.label = w.label;
      r.why = w.why;
      r.evidence = { ...w.evidence, timeline: w.evidence.timeline.slice(0, 40) };
    } catch (e) {
      r.error = String(e).split("\n")[0];
    }
    r.errors = errors.slice(0, 5);
    r.ok = !r.error && r.pass === sc.expect && errors.length === 0;
    if (!r.ok) failures++;
    report.runs.push(r);
    console.log(
      `R${round} ${sc.id.padEnd(8)} 預期${sc.expect ? "通過" : "失敗"}｜新判定 ${r.pass ? "通過" : "失敗"}｜${r.label ?? r.error}` +
        (r.legacy ? `｜舊判定 ${r.legacy.pass ? "通過" : "失敗"}（25 秒 ${r.legacy.walkFrames} 幀、索引 ${r.legacy.idx}）` : "") +
        `｜${r.ok ? "OK" : "NG"}`,
    );
    await browser.close();
  }
}
await server.close();
report.failures = failures;
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 2));
console.log(failures === 0 ? `全部符合預期（${report.runs.length} 組）` : `${failures} 組不符合預期`);
process.exit(failures === 0 ? 0 : 1);
