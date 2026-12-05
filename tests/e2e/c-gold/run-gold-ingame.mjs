// 角色金飾色澤：正式遊戲（?play=world）三張地圖 × 三段畫質 × 角色的實際畫面（Claude C）。
// 每個組合在同一個頁面切換反射環境：sky（原本：天空反射探針）／warm（修正：金飾暖色局部反射），拍背面（徽記）、正面（胸前金邊）、背面全身。
// 量測：用「只畫金飾」的遮罩找出畫面上的金飾像素，算那些像素在一般畫面中的平均顏色、色相、彩度、亮度，以及偏黃綠像素比例。
// 參考：高畫質另外用 &skyflip=0（天空修正前的方向）拍一次＝原本的溫暖金色，只作比較，不是修正方式。
// 用法：node tests/e2e/c-gold/run-gold-ingame.mjs dist [webkit] [--assert]
// CI 是無頭瀏覽器＋軟體繪圖，不代表 iPhone；畫面截圖與數字都標示為 CI。
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "../static-server.mjs";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : "webkit").split(",");
const ASSERT = process.argv.includes("--assert");
const QUICK = process.argv.includes("--quick");
const outDir = new URL("../../../test-results/c-gold/", import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = await serve(distDir);

const SAVE_KEY = "starwish.stage7.save.v1";
const MAPS = {
  village: null,
  starsprout: { x: -56, z: -64, yaw: Math.atan2(8, 9) },
  junkyard: { x: 0, z: -124, yaw: 0 },
};
const CHARS = [
  { id: "female", g: "female", q: "", label: "女 C1.0-B5b（正式）" },
  { id: "male_b5b", g: "male", q: "&nv=c10b5b", label: "男 C1.0-B5b（&nv=c10b5b）" },
  { id: "male_n75", g: "male", q: "", label: "男 n75（正式）" },
];
const QUALITIES = ["high", "medium", "low"];
const VIEWS = ["back", "front", "backFull"];
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪圖，不代表 iPhone", rows: [], checks: [] };
let failures = 0;

const hueOf = ([r, g, b]) => {
  const R = r / 255, G = g / 255, B = b / 255;
  const mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn;
  let h = 0;
  if (d > 1e-6) h = mx === R ? 60 * (((G - B) / d) % 6) : mx === G ? 60 * ((B - R) / d + 2) : 60 * ((R - G) / d + 4);
  if (h < 0) h += 360;
  return { h: Math.round(h * 10) / 10, s: Math.round((mx > 0 ? d / mx : 0) * 1000) / 1000, v: Math.round(mx * 1000) / 1000 };
};

for (const name of browsers) {
  const browser = await pw[name].launch(name === "chromium" ? { args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } : {});
  const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const frames = (n) => page.evaluate((k) => new Promise((r) => { let i = 0; const f = () => (++i >= k ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  // 金飾像素（遮罩畫面 → 位置）在一般畫面裡的顏色
  const measure = (normalB64, maskB64) =>
    page.evaluate(async ({ a, b }) => {
      const load = (s) => new Promise((r) => { const im = new Image(); im.onload = () => r(im); im.src = "data:image/png;base64," + s; });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      const get = (im) => { const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d"); g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height).data; };
      const da = get(ia), db = get(ib);
      let n = 0, R = 0, G = 0, B = 0, olive = 0, warm = 0, dark = 0;
      for (let k = 0; k < db.length; k += 4) {
        if (db[k] + db[k + 1] + db[k + 2] < 240) continue; // 遮罩亮色＝金飾（遊戲的色調處理會讓純白略暗；黑底與黑色遮擋＝0）
        const r = da[k], g = da[k + 1], bb = da[k + 2];
        R += r; G += g; B += bb; n++;
        const mx = Math.max(r, g, bb), mn = Math.min(r, g, bb), d = mx - mn;
        if (mx < 70) dark++;
        if (d < 12) continue;
        let h = mx === r ? 60 * (((g - bb) / d) % 6) : mx === g ? 60 * ((bb - r) / d + 2) : 60 * ((r - g) / d + 4);
        if (h < 0) h += 360;
        if (h >= 55 && h <= 110) olive++;
        else if (h >= 15 && h < 55) warm++;
      }
      return n ? { px: n, mean: [Math.round(R / n), Math.round(G / n), Math.round(B / n)], olive: olive / n, warm: warm / n, dark: dark / n } : { px: 0 };
    }, { a: normalB64, b: maskB64 });
  const hideUi = () =>
    page.evaluate(() => {
      const canvas = document.querySelector("canvas");
      const walk = (el) => {
        for (const c of [...el.children]) {
          if (c === canvas) continue;
          if (c.contains(canvas)) walk(c);
          else c.style.visibility = "hidden";
        }
      };
      walk(document.body);
    });

  for (const ch of CHARS) {
    for (const map of Object.keys(MAPS)) {
      for (const [q, extra] of [...QUALITIES.map((x) => [x, ""]), ["high", "&skyflip=0"]]) {
        if (name !== "webkit" && q !== "high") continue; // Chromium 只做高畫質（WebKit 做完整三段）
        if (QUICK && (ch.id !== "female" || map !== "village" || q !== "high")) continue;
        const tag = `${name}_${ch.id}_${map}_${q}${extra ? "_skyold" : ""}`;
        const row = { browser: name, char: ch.id, map, quality: q, ref: !!extra, envs: {} };
        try {
          await page.goto(server.url + "/__clear__", { waitUntil: "load" }).catch(() => {});
          await page.evaluate(() => localStorage.clear());
          const base = `/?play=world&g=${ch.g}&quality=${q}&seed=7${ch.q}${extra}`;
          await page.goto(server.url + base + "&newgame=1", { waitUntil: "load" });
          await page.waitForFunction(() => window.__starwishWorld?.ready === true, null, { timeout: 180000 });
          if (MAPS[map]) {
            await frames(5);
            // 先離開遊戲頁（離開時遊戲會存一次檔），再改存檔裡的地圖與位置
            await page.goto(server.url + "/__clear__", { waitUntil: "load" }).catch(() => {});
            await page.evaluate(({ key, map, p }) => {
              const s = JSON.parse(localStorage.getItem(key));
              s.character.map = map;
              s.character.x = p.x;
              s.character.z = p.z;
              s.character.yaw = p.yaw;
              localStorage.setItem(key, JSON.stringify(s));
            }, { key: SAVE_KEY, map, p: MAPS[map] });
            await page.goto(server.url + base, { waitUntil: "load" });
            await page.waitForFunction(() => window.__starwishPlay?.ready === true && !!window.__starwishPlay.metalPhoto, null, { timeout: 180000 });
          }
          const apiName = MAPS[map] ? "__starwishPlay" : "__starwishWorld";
          row.mapNow = await page.evaluate((n) => (n === "__starwishPlay" ? window.__starwishPlay.world?.info?.().map ?? "field" : window.__starwishWorld.map), apiName);
          await frames(20);
          await hideUi();
          for (const env of extra ? ["sky"] : ["sky", "warm"]) {
            const goldMats = await page.evaluate(({ n, env }) => window[n].metalPhoto.setEnv(env), { n: apiName, env });
            await page.evaluate((n) => window[n].metalPhoto.ready(), apiName);
            const e = { goldMaterials: goldMats, views: {} };
            for (const v of VIEWS) {
              await page.evaluate(({ n, v }) => window[n].metalPhoto.view(v), { n: apiName, v });
              await frames(6);
              const normal = await page.screenshot(v === "backFull" ? {} : { path: `${outDir}${tag}_${env}_${v}.png` });
              await page.evaluate((n) => window[n].metalPhoto.mask(true), apiName);
              await page.evaluate((n) => window[n].metalPhoto.ready(), apiName);
              await frames(4);
              const mask = await page.screenshot(QUICK || v === "back" ? { path: `${outDir}${tag}_${env}_${v}_mask.png` } : {});
              await page.evaluate((n) => window[n].metalPhoto.mask(false), apiName);
              await frames(2);
              const m = await measure(normal.toString("base64"), mask.toString("base64"));
              e.views[v] = m.px ? { ...m, ...hueOf(m.mean) } : m;
            }
            e.drawCalls = await page.evaluate((n) => (n === "__starwishPlay" ? window.__starwishPlay.info().render.drawCalls : window.__starwishWorld.info().render.drawCalls), apiName);
            row.envs[env] = e;
          }
          await page.evaluate((n) => window[n].metalPhoto.view(null), apiName);
        } catch (err) {
          row.error = String(err.message ?? err).slice(0, 300);
          failures++;
        }
        row.errors = errors.splice(0);
        report.rows.push(row);
        const fmt = (e) => (e ? VIEWS.map((v) => { const x = e.views[v]; return x?.px ? `${v}:h${x.h} s${x.s} v${x.v} 綠${Math.round(x.olive * 100)}%` : `${v}:-`; }).join(" ") : "-");
        console.log(`${tag}  金飾材質 ${row.envs.sky?.goldMaterials ?? "?"}｜sky ${fmt(row.envs.sky)}｜warm ${fmt(row.envs.warm)}${row.error ? "  ! " + row.error : ""}`);
      }
    }
  }
  await browser.close();
}
await server.close();

// 判斷（--assert）：修正後（warm）的 C1.0-B5b 金飾，在每張地圖、每段畫質都是溫暖金色
const checks = [];
for (const r of report.rows) {
  if (r.ref || r.error || !r.envs.warm) continue;
  if (r.char === "male_n75") {
    // n75 沒有金色金屬材質 → 不套用（保持原樣）
    checks.push({ k: `${r.browser} ${r.char} ${r.map} ${r.quality}：沒有套用（n75 金飾是貼圖、不是金屬）`, ok: r.envs.warm.goldMaterials === 0 });
    continue;
  }
  for (const v of ["back", "front"]) {
    const x = r.envs.warm.views[v];
    if (!x?.px) continue;
    // 門檻（第一次完整量測 run 47486617528 後校正，C 自己訂的）：
    //   色相 30～46°（天空修正前的星芽村參考 37～41°）、彩度 ≥ 0.5、亮度 ≥ 0.65（近距離正面朝下的小扣環在陰影裡會到 0.69）、偏黃綠像素 < 10%，
    //   而且不比修改前暗（同一畫面 warm 亮度 ≥ sky 亮度）
    const sky = r.envs.sky?.views[v];
    checks.push({ k: `${r.browser} ${r.char} ${r.map} ${r.quality} ${v}：溫暖金色（色相 30～46°、彩度 ≥ 0.5、亮度 ≥ 0.65 且不比修改前暗、偏黃綠 < 10%）`, ok: x.h >= 30 && x.h <= 46 && x.s >= 0.5 && x.v >= 0.65 && x.v <= 0.97 && x.olive < 0.1 && (!sky?.px || x.v >= sky.v), detail: { warm: x, sky } });
  }
}
report.checks = checks;
for (const c of checks) if (!c.ok) console.log(`  ✗ ${c.k} ${JSON.stringify(c.detail ?? {})}`);
const bad = checks.filter((c) => !c.ok).length;
console.log(`\n判斷：${checks.length - bad}/${checks.length} 通過${ASSERT ? "" : "（只記錄，未加 --assert）"}`);
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 2));
process.exit(failures || (ASSERT && bad) ? 1 : 0);
