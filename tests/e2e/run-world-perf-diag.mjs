// Stage 8.8-P2：三張地圖（星芽村、星芽原野、星廢垃圾場）改善前後「同條件」繪製量對照（CI，不是 iPhone）。
// 同一台 CI、同一個瀏覽器（WebKit）、同一個視窗（852×393、DPR 3）、同一個站位、男性 n75 HQ。
//   before ＝ P1 驗收版 a0169a91（村莊已改善；原野、垃圾場是舊設定）
//   after  ＝ P2；另外跑 after＋&wq=legacy（同一版的舊設定，陰影細項可直接對照）
// 只比較可重現的數量；FPS 是軟體繪製，只列參考。另外檢查動態解析度：載入完成前不會調整。
// 用法：node tests/e2e/run-world-perf-diag.mjs <before dist> <after dist> <輸出資料夾>
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";

const beforeDist = process.argv[2];
const afterDist = process.argv[3];
const outDir = (process.argv[4] ?? "test-results/world-perf").replace(/\/?$/, "/");
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const servers = { before: await serve(beforeDist), after: await serve(afterDist) };
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪製（不是 iPhone）；繪製量可比較，FPS 只列參考、不作判定", runs: [], failures: [] };

const SPOTS = [
  { map: "village", id: "south-gate", x: null, z: null },
  { map: "starsprout", id: "camp", x: -56, z: -60, yaw: 0 },
  { map: "starsprout", id: "crown-ruins", x: 0, z: 66, yaw: 0 },
  { map: "junkyard", id: "entry", x: 0, z: -118, yaw: 0 },
  { map: "junkyard", id: "monsters", x: 8, z: -70, yaw: 0 },
];
// &lite=1（第 4 個參數 lite）：只跑改善後的高、高＋legacy（＝改善前設定）、中（CI 時間有限時用）
const LITE = process.argv[5] === "lite";
const VARIANTS = LITE
  ? { before: [], after: [["high", ""], ["high", "&wq=legacy"], ["medium", ""]] }
  : { before: [["high", ""], ["medium", ""]], after: [["high", ""], ["high", "&wq=legacy"], ["medium", ""], ["low", ""]] };
const rafFps = (page, ms) =>
  page.evaluate(
    (ms) =>
      new Promise((res) => {
        let n = 0;
        const t0 = performance.now();
        const f = () => {
          n++;
          if (performance.now() - t0 < ms) requestAnimationFrame(f);
          else res(Math.round(((n * 1000) / (performance.now() - t0)) * 10) / 10);
        };
        requestAnimationFrame(f);
      }),
    ms,
  );

const browser = await pw.webkit.launch();
for (const build of ["before", "after"]) {
  if (!VARIANTS[build].length) continue;
  const url = servers[build].url;
  const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 3, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`${url}/?play=world&newgame=1&seed=88`, { waitUntil: "load" });
    await page.waitForSelector(".char-create", { timeout: 60000 });
    await page.fill("#cc-name", "診斷");
    await page.click(`button[data-g="male"]`);
    await page.click("#cc-go");
    await page.waitForFunction(() => window.__starwishWorld?.ready === true, null, { timeout: 300000 });
  } catch (e) {
    report.failures.push(`${build} 創角失敗：${e}`);
    continue;
  }
  for (const spot of SPOTS) {
    for (const [quality, extra] of VARIANTS[build]) {
      const label = `${build}${extra ? "+legacy" : ""} ${spot.map}/${spot.id} ${quality}`;
      try {
        // 直接改存檔的地圖與位置（等同傳送後重新整理），同一站位重複量測。
        // 先離開遊戲頁（遊戲在離開時會存檔，會蓋掉這裡的修改），再在同一個網域改存檔
        await page.goto(`${url}/__blank_for_save_edit`, { waitUntil: "load" }).catch(() => {});
        await page.evaluate((s) => {
          const k = "starwish.stage7.save.v1";
          const sv = JSON.parse(localStorage.getItem(k));
          sv.character.map = s.map;
          sv.character.x = s.x;
          sv.character.z = s.z;
          sv.character.yaw = s.yaw ?? 0;
          localStorage.setItem(k, JSON.stringify(sv));
        }, spot);
        const t0 = Date.now();
        await page.goto(`${url}/?play=world&seed=88&lod=hq&quality=${quality}${extra}`, { waitUntil: "load" });
        if (spot.map === "village") {
          await page.waitForFunction(() => window.__starwishWorld?.ready === true && /^(loaded|部分)/.test(String(window.__starwishWorld.info().art)), null, { timeout: 400000 });
          await page.evaluate(() => {
            const w = window.__starwishWorld;
            w.teleport(w.arrival.x, w.arrival.z, w.arrival.yaw);
          });
        } else {
          await page.waitForFunction(() => window.__starwishPlay?.ready === true && window.__starwishPlay.info().gameTime > 0.5, null, { timeout: 400000 });
          if (spot.map === "junkyard") await page.waitForFunction(() => window.__starwishPlay.info().monsters.length > 0, null, { timeout: 300000 }).catch(() => {});
        }
        const loadS = Math.round((Date.now() - t0) / 100) / 10;
        await page.waitForTimeout(6000);
        const fps = await rafFps(page, 3000);
        const api = spot.map === "village" ? "__starwishWorld" : "__starwishPlay";
        const hasDiag = await page.evaluate((a) => typeof window[a].diag === "function", api);
        let on = null;
        let shadowDraw = null;
        if (hasDiag) {
          on = await page.evaluate((a) => window[a].diag(), api);
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          await page.screenshot({ path: `${outDir}${spot.map}_${spot.id}_${build}_${quality}${extra ? "_legacy" : ""}.png` }).catch(() => {});
          await page.evaluate((a) => window[a].setShadowEnabled(false), api);
          await page.waitForTimeout(2000);
          const off = await page.evaluate((a) => window[a].diag(), api);
          await page.evaluate((a) => window[a].setShadowEnabled(true), api);
          shadowDraw = on.drawCalls - off.drawCalls;
          on.shadowOff = { drawCalls: off.drawCalls, triangles: off.main.activeTriangles };
        } else {
          // P1 版的原野、垃圾場沒有 diag：只有 info().render 的 Draw Calls 與三角面
          const r = await page.evaluate(() => window.__starwishPlay.info().render);
          on = { drawCalls: r.drawCalls, main: { activeTriangles: r.triangles }, note: "P1 版原野／垃圾場沒有量測 API（只有 Draw Calls、三角面）" };
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          await page.screenshot({ path: `${outDir}${spot.map}_${spot.id}_${build}_${quality}.png` }).catch(() => {});
        }
        // 動態解析度：載入完成前不調整（P3 階段＋P2 紀錄）
        let gate = null;
        const ph = on.phases;
        if (ph) {
          const loaded = ph.loadMs?.loaded;
          const early = (ph.resolutionLog ?? []).filter((x) => loaded == null || x.t < loaded + 2000);
          gate = { loaded, changes: (ph.resolutionLog ?? []).length, early: early.length };
          if (early.length) report.failures.push(`${label}：載入完成前調整解析度 ${JSON.stringify(early)}`);
        }
        const r = { build, map: spot.map, spot: spot.id, quality, legacyParam: !!extra, loadS, ciFpsReference: fps, shadowDrawCalls: shadowDraw, dynresGate: gate, diag: on, errors: [...errors] };
        report.runs.push(r);
        const sh = on.shadow;
        const cull = on.worldQuality?.cull ?? (on.worldQuality?.activeCasters != null ? { active: on.worldQuality.activeCasters, total: on.worldQuality.totalCasters } : null);
        console.log(
          `${label}: draw ${on.drawCalls}${shadowDraw != null ? `（陰影 ${shadowDraw}）` : ""}｜三角面 ${Math.round((on.main?.activeTriangles ?? 0) / 1000)}k` +
            (on.shadowOff ? `（不含陰影 ${Math.round(on.shadowOff.triangles / 1000)}k）` : "") +
            (sh ? `｜${sh.pcss ? "PCSS" : sh.pcf ? "PCF" : "?"} ${sh.size} q${sh.filteringQuality}｜投射清單 ${sh.casters}${cull ? `（實際畫 ${cull.active}／${cull.total}）` : ""}` : "") +
            (on.maxPixelRatio ? `｜上限 ${on.maxPixelRatio}x 實際 ${Math.round((1 / on.hwScaling) * 100) / 100}x` : "") +
            (on.pos ? `｜位置 ${on.pos}` : "") +
            `｜載入 ${loadS}s｜CI FPS ${fps}（參考）` +
            (gate ? `｜解析度調整 ${gate.changes} 次（載入前 ${gate.early}）` : ""),
        );
      } catch (e) {
        report.failures.push(`${label}：${e}`);
        console.log(`${label} ERROR ${e}`);
      }
    }
  }
  await ctx.close();
}
await browser.close();
report.finishedAt = new Date().toISOString();
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 2));
for (const s of Object.values(servers)) await s.close();
console.log(report.failures.length ? `FAIL ${report.failures.length}：\n${report.failures.join("\n")}` : "PASS 全部量測完成；載入完成前沒有調整解析度");
process.exit(report.failures.length ? 1 : 0);
