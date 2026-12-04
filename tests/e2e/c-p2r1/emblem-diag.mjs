// C1.0-B2 徽記回歸診斷（Claude C）：同一份建置、同一個鏡頭，比較
//   (1) 現在的天空（Stage 8.8 修正上下顛倒後）與 &skyflip=0（舊方向）下的金色像素數＝現有測試的量法
//   (2) 不受光照影響的幾何量測：只畫徽記網格（洋紅純色、黑底），數像素
// 截圖存到 test-results/c-p2r1/emblem/。用法：node emblem-diag.mjs dist [webkit,chromium]
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "../static-server.mjs";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "webkit,chromium").split(",");
const outDir = new URL("../../../test-results/c-p2r1/emblem/", import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = await serve(distDir);
const EMB = ["emblem", "emblemL45", "emblemR45", "femEmblem", "femEmblemL45", "femEmblemR45"];
const out = { note: "CI 軟體繪圖，不代表 iPhone", runs: [] };

for (const name of browsers) {
  const browser = await pw[name].launch();
  const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const frames = (n) => page.evaluate((k) => new Promise((r) => { let i = 0; const f = () => (++i >= k ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  // 與 run-e2e.mjs 完全相同的金色判斷與畫面中央小框；另外回傳框內平均顏色
  const stats = (buf, mode) =>
    page.evaluate(async ({ b64, mode }) => {
      const i = await new Promise((r) => { const im = new Image(); im.onload = () => r(im); im.src = "data:image/png;base64," + b64; });
      const c = document.createElement("canvas");
      c.width = i.width;
      c.height = i.height;
      const g = c.getContext("2d");
      g.drawImage(i, 0, 0);
      if (mode === "mask") {
        const d = g.getImageData(0, 0, i.width, i.height).data;
        let n = 0;
        for (let k = 0; k < d.length; k += 4) if (d[k] > 150 && d[k + 2] > 150 && d[k + 1] < 90) n++;
        return { maskPx: n };
      }
      const x0 = Math.round(i.width * 0.35), y0 = Math.round(i.height * 0.42), w = Math.round(i.width * 0.3), h = Math.round(i.height * 0.16);
      const d = g.getImageData(x0, y0, w, h).data;
      let n = 0, R = 0, G = 0, B = 0, cnt = 0;
      for (let k = 0; k < d.length; k += 4) {
        if (d[k] > 150 && d[k + 1] > 100 && d[k + 1] < 195 && d[k + 2] < 92 && d[k] - d[k + 2] > 110) n++;
        R += d[k]; G += d[k + 1]; B += d[k + 2]; cnt++;
      }
      return { gold: n, meanRGB: [Math.round(R / cnt), Math.round(G / cnt), Math.round(B / cnt)] };
    }, { b64: buf.toString("base64"), mode });
  const hideUi = () => page.evaluate(() => document.querySelectorAll(".v3-top,.lab-panel,.perf-panel,.lab-bench-result").forEach((e) => (e.style.visibility = "hidden")));
  const run = { browser: name, color: {}, mask: {}, errors };
  for (const [tag, q] of [["sky_now", ""], ["sky_old", "&skyflip=0"]]) {
    await page.goto(server.url + `/?lab=c10b&quality=high&p1=1&p2=1&star=2&p3=1${q}`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__starwishC10b?.ready === true, null, { timeout: 120000 });
    await frames(4);
    await hideUi();
    run.color[tag] = {};
    for (const v of ["back", ...EMB]) {
      await page.evaluate((x) => window.__starwishC10b.view(x), v);
      await frames(3);
      const buf = await page.screenshot({ path: `${outDir}${name}_${tag}_${v}.png` });
      if (EMB.includes(v)) run.color[tag][v] = await stats(buf, "color");
    }
  }
  // 幾何量測：材質不合併（徽記是單獨網格），HQ 與 Lite
  await page.goto(server.url + `/?lab=c10b&quality=high&p1=1&star=2&p3=1`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__starwishC10b?.ready === true, null, { timeout: 120000 });
  await frames(4);
  await hideUi();
  for (const lod of ["hq", "lite"]) {
    if (lod === "lite") {
      await page.evaluate(() => window.__starwishC10b.setLod("lite"));
      await page.waitForFunction(() => window.__starwishC10b.lod === "lite" && !window.__starwishC10b.loading, null, { timeout: 120000 });
      await frames(4);
    }
    run.mask[lod] = {};
    for (const v of EMB) {
      const gender = v.startsWith("fem") ? "female" : "male";
      const found = await page.evaluate((g) => window.__starwishC10b.emblemMask(true, g), gender);
      await page.evaluate((x) => window.__starwishC10b.view(x), v);
      await frames(3);
      const buf = await page.screenshot({ path: `${outDir}${name}_mask_${lod}_${v}.png` });
      run.mask[lod][v] = { found, ...(await stats(buf, "mask")) };
      await page.evaluate(() => window.__starwishC10b.emblemMask(false));
    }
  }
  out.runs.push(run);
  console.log(`== ${name}`);
  for (const [tag, r] of Object.entries(run.color)) console.log(`  金色像素 ${tag}: ${JSON.stringify(r)}`);
  for (const [lod, r] of Object.entries(run.mask)) console.log(`  幾何（洋紅像素）${lod}: ${JSON.stringify(r)}`);
  if (errors.length) console.log(`  頁面錯誤：${errors.join(" | ")}`);
  await browser.close();
}
await server.close();
writeFileSync(`${outDir}diag.json`, JSON.stringify(out, null, 2));
