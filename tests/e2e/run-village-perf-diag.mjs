// Stage 8.8 iPhone 效能診斷（CI，不是 iPhone）：星芽村 ?play=world 高／中畫質的「繪製量」對照。
// 只量可重現的數量（主畫面三角面、陰影貼圖投射物與三角面、Draw Calls 含／不含陰影、材質、著色器數），
// FPS 是軟體繪製，只列參考、不作判定。用法：node tests/e2e/run-village-perf-diag.mjs dist chromium,webkit 輸出資料夾
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "chromium").split(",");
const outDir = (process.argv[4] ?? "test-results/perf-diag").replace(/\/?$/, "/");
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪製（不是 iPhone）；只比較繪製量，FPS 不作判定", runs: [] };

const waitArt = (page) =>
  page.waitForFunction(() => window.__starwishWorld?.ready === true && /^(loaded|部分)/.test(String(window.__starwishWorld.info().art)), null, { timeout: 300000 });

for (const name of browsers) {
  for (const g of ["female", "male"]) {
    const browser = await pw[name].launch();
    const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 3, hasTouch: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.goto(`${server.url}/?play=world&newgame=1&seed=88`, { waitUntil: "load" });
      await page.waitForSelector(".char-create", { timeout: 60000 });
      await page.fill("#cc-name", "診斷");
      await page.click(`button[data-g="${g}"]`);
      await page.click("#cc-go");
      await waitArt(page);
      for (const quality of ["high", "medium"]) {
        await page.goto(`${server.url}/?play=world&seed=88&lod=hq&quality=${quality}`, { waitUntil: "load" });
        await waitArt(page);
        for (const spot of ["spawn", "arrival"]) {
          if (spot === "arrival") await page.evaluate(() => { const w = window.__starwishWorld; w.teleport(w.arrival.x, w.arrival.z, w.arrival.yaw); });
          await page.waitForTimeout(4000);
          const on = await page.evaluate(() => window.__starwishWorld.diag());
          await page.evaluate(() => window.__starwishWorld.setShadowEnabled(false));
          await page.waitForTimeout(2000);
          const off = await page.evaluate(() => window.__starwishWorld.diag());
          await page.evaluate(() => window.__starwishWorld.setShadowEnabled(true));
          const r = { browser: name, gender: g, quality, spot, withShadow: on, shadowOff: { drawCalls: off.drawCalls, activeTriangles: off.main.activeTriangles }, shadowDrawCalls: on.drawCalls - off.drawCalls, errors: [...errors] };
          report.runs.push(r);
          console.log(`${name} ${g} ${quality} ${spot}: draw ${on.drawCalls}（陰影關 ${off.drawCalls}，陰影 ${r.shadowDrawCalls}）｜主畫面 ${Math.round(on.main.activeTriangles / 1000)}k｜陰影投射 ${on.shadow?.enabledCasters ?? 0} 個／${Math.round((on.shadow?.casterTriangles ?? 0) / 1000)}k（骨骼 ${on.shadow?.skinnedCasters ?? 0}）｜PCSS ${on.shadow?.pcss} ${on.shadow?.size} q${on.shadow?.filteringQuality} refresh ${on.shadow?.refreshRate}｜接收陰影 ${on.receivers}｜材質 ${on.materials}｜著色器 ${on.effects}｜角色 ${on.avatarTriangles}`);
        }
        await page.screenshot({ path: `${outDir}${name}_${g}_${quality}.png` }).catch(() => {});
      }
    } catch (e) {
      report.runs.push({ browser: name, gender: g, error: String(e), errors });
      console.log(`${name} ${g} ERROR ${e}`);
    }
    await browser.close();
  }
}
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 2));
await server.close();
