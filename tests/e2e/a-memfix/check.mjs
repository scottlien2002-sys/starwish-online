// A 的怪物記憶體修正檢查（Claude C）：node check.mjs <dist> <名稱> <leak|clean> <輸出資料夾>
// leak：A 的原樣程式應該重現兩個漏洞；clean：套用修正後兩個漏洞都消失，而且共用 GPU 貼圖沒有被誤釋放。
// Chromium（--expose-gc）。CI 軟體繪圖，不代表 iPhone。
import { writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "../static-server.mjs";

const [distDir, label, expect, outDir] = process.argv.slice(2);
const pw = await loadPlaywright();
const server = await serve(distDir);
const browser = await pw.chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--js-flags=--expose-gc"] });
const page = await (await browser.newContext({ viewport: { width: 640, height: 400 } })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${server.url}/?lab=monstermem`, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__mmem?.ready === true, null, { timeout: 120000 });
// 每次都用 A 自己的 dispose()（share 的第二個參數 false）＝遊戲實際的釋放方式
const share = await page.evaluate(() => window.__mmem.share(6, false));
const map8 = await page.evaluate(() => window.__mmem.mapSwitch(8, false));
const safe = await page.evaluate(() => window.__mmem.keepOneSafe(6));
await browser.close();
await server.close?.();

const leak1 = map8.containersStillAlive;                                   // 換地圖 8 次後還活著的舊場景模型
const leak2 = share.afterDispose.textures - share.afterContainer.textures; // 6 隻移除後留下的貼圖物件
const gpuExtra = share.afterAsset.gpuTextures - share.before.gpuTextures;  // 資產釋放後多出的 GPU 貼圖
const res = { label, expect, leak1_oldSceneContainersAfter8Switches: leak1, leak2_textureObjectsLeftAfterRemoving6: leak2, gpuTexturesLeftAfterAssetDispose: gpuExtra, keepOneSafe: safe, errors, raw: { share, map8 } };
writeFileSync(`${outDir}/${label}.json`, JSON.stringify(res, null, 2));
const checks = expect === "leak"
  ? { reproduces_leak1: leak1 >= 4, reproduces_leak2: leak2 > 0 }
  : { leak1_fixed: leak1 <= 1, leak2_fixed: leak2 === 0, gpu_back_to_start: gpuExtra <= 1, shared_textures_still_valid: safe.remainingValid && safe.containerTexturesValid && safe.renderOk, no_page_errors: errors.length === 0 };
let ok = true;
for (const [k, v] of Object.entries(checks)) { console.log(`  ${v ? "✓" : "✗"} [${label}] ${k}`); ok &&= v; }
console.log(`  [info] ${label}：換地圖 8 次留下 ${leak1} 個舊場景模型；移除 6 隻留下 ${leak2} 個貼圖物件；資產釋放後多 ${gpuExtra} 張 GPU 貼圖；剩下那隻貼圖有效 ${safe.remainingValid}`);
process.exit(ok ? 0 : 1);
