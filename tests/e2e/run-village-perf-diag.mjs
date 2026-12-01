// Stage 8.8-P1：星芽村 ?play=world 改善前後「同條件」繪製量對照（CI，不是 iPhone）。
// 同一台 CI、同一個瀏覽器、同一個站位與鏡頭、同一個視窗（852×393、DPR 3），改善前（cca5f56c＝4895f1ad＋量測 API）與改善後各自建置。
// 只比較可重現的數量（陰影投射物、Draw Calls、主畫面＋陰影三角面、陰影設定、解析度上限）；FPS 是軟體繪製，只列參考。
// 用法：node tests/e2e/run-village-perf-diag.mjs <before dist> <after dist> webkit <輸出資料夾>
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";

const beforeDist = process.argv[2];
const afterDist = process.argv[3];
const browsers = (process.argv[4] ?? "webkit").split(",");
const outDir = (process.argv[5] ?? "test-results/perf-diag").replace(/\/?$/, "/");
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const servers = { before: await serve(beforeDist), after: await serve(afterDist) };
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪製（不是 iPhone）；繪製量可比較，FPS 只列參考、不作判定", runs: [] };

const CASES = [
  { build: "before", quality: "high", q: "" },
  { build: "before", quality: "medium", q: "" },
  { build: "after", quality: "high", q: "" },
  { build: "after", quality: "high", q: "&wq=legacy" },
  { build: "after", quality: "medium", q: "" },
  { build: "after", quality: "low", q: "" },
];

const waitArt = (page) =>
  page.waitForFunction(() => window.__starwishWorld?.ready === true && /^(loaded|部分)/.test(String(window.__starwishWorld.info().art)), null, { timeout: 400000 });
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

for (const name of browsers) {
  for (const g of ["male", "female"]) {
    for (const build of ["before", "after"]) {
      const url = servers[build].url;
      const browser = await pw[name].launch();
      const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 3, hasTouch: true });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      try {
        await page.goto(`${url}/?play=world&newgame=1&seed=88`, { waitUntil: "load" });
        await page.waitForSelector(".char-create", { timeout: 60000 });
        await page.fill("#cc-name", "診斷");
        await page.click(`button[data-g="${g}"]`);
        await page.click("#cc-go");
        await waitArt(page);
        for (const c of CASES.filter((c) => c.build === build)) {
          const t0 = Date.now();
          await page.goto(`${url}/?play=world&seed=88&lod=hq&quality=${c.quality}${c.q}`, { waitUntil: "load" });
          await waitArt(page);
          const artS = Math.round((Date.now() - t0) / 100) / 10;
          // 同一站位：南門內（arrival），鏡頭照遊戲預設
          await page.evaluate(() => {
            const w = window.__starwishWorld;
            w.teleport(w.arrival.x, w.arrival.z, w.arrival.yaw);
          });
          await page.waitForTimeout(5000);
          const fps = await rafFps(page, 3000);
          const on = await page.evaluate(() => window.__starwishWorld.diag());
          // 解析度剛被調整時畫布會清空到下一幀：截圖前先等兩幀
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          await page.screenshot({ path: `${outDir}${name}_${g}_${build}_${c.quality}${c.q ? "_legacy" : ""}.png` }).catch(() => {});
          await page.evaluate(() => window.__starwishWorld.setShadowEnabled(false));
          await page.waitForTimeout(2000);
          const off = await page.evaluate(() => window.__starwishWorld.diag());
          await page.evaluate(() => window.__starwishWorld.setShadowEnabled(true));
          const label = `${build}${c.q ? "+legacy" : ""} ${c.quality}`;
          const r = { browser: name, gender: g, build, quality: c.quality, legacyParam: !!c.q, artLoadS: artS, ciFpsReference: fps, withShadow: on, shadowOffDrawCalls: off.drawCalls, shadowOffTriangles: off.main.activeTriangles, shadowDrawCalls: on.drawCalls - off.drawCalls, errors: [...errors] };
          report.runs.push(r);
          const sh = on.shadow;
          console.log(
            `${name} ${g} ${label}: draw ${on.drawCalls}（陰影 ${r.shadowDrawCalls}）｜三角面 ${Math.round(on.main.activeTriangles / 1000)}k（不含陰影 ${Math.round(off.main.activeTriangles / 1000)}k）｜投射 ${sh?.enabledCasters ?? 0}/${sh?.casters ?? 0} 個 ${Math.round((sh?.casterTriangles ?? 0) / 1000)}k｜${sh?.pcss ? "PCSS" : sh?.pcf ? "PCF" : "?"} ${sh?.size} q${sh?.filteringQuality}｜上限 ${on.maxPixelRatio}x 實際 ${Math.round((1 / on.hwScaling) * 100) / 100}x ${on.renderSize?.join("×")}｜美術載入 ${artS}s｜CI FPS ${fps}（參考）` +
              (on.phases ? `｜階段 ${JSON.stringify(on.phases.loadMs)}` : ""),
          );
        }
      } catch (e) {
        report.runs.push({ browser: name, gender: g, build, error: String(e), errors });
        console.log(`${name} ${g} ${build} ERROR ${e}`);
      }
      await browser.close();
    }
  }
}
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 2));
for (const s of Object.values(servers)) await s.close();
