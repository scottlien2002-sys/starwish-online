// Stage 8.7 RC2 測試部署（Claude A）：舊多人預覽 × 新伺服器的相容性冒煙測試。
// 用已發布的舊預覽（例如 /preview-mp84/）連到指定伺服器：兩位玩家都能上線、在村莊互相看見、移動同步、沒有協定錯誤。
// 只讀：不寫 gh-pages、不改舊預覽。
// 用法：MP_SMOKE_SITE=https://…/preview-mp84 MP_SMOKE_SERVER=https://xxx.onrender.com node tests/e2e/run-mp-compat-smoke.mjs chromium
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadPlaywright } from "./static-server.mjs";

const browserName = process.argv[2] ?? "chromium";
const SITE = (process.env.MP_SMOKE_SITE ?? "").replace(/\/$/, "");
const SERVER = (process.env.MP_SMOKE_SERVER ?? "").replace(/\/$/, "");
const TAG = process.env.MP_SMOKE_TAG ?? "mp84";
const outDir = resolve("test-results/mp-compat");
mkdirSync(outDir, { recursive: true });
const results = { browser: browserName, site: SITE, server: SERVER, checks: [], errors: [], startedAt: new Date().toISOString() };
const check = (name, ok, detail) => {
  results.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail !== undefined ? " " + JSON.stringify(detail).slice(0, 400) : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!SITE || !SERVER) {
  console.log("SKIP 沒有指定 MP_SMOKE_SITE／MP_SMOKE_SERVER");
  process.exit(2);
}
const health = await fetch(`${SERVER}/health`).then((r) => r.json()).catch(() => null);
check("伺服器 /health 正常", health?.ok === true, health);
const ws = `${SERVER.replace(/^https:/, "wss:").replace(/^http:/, "ws:")}/ws`;
const pw = await loadPlaywright();
const browser = await pw[browserName].launch();
const players = [];
try {
  for (const [name, extra] of [["相容A", "&g=male&weapon=sword"], ["相容B", "&g=female&weapon=staff"]]) {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 600 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => results.errors.push(`${name}: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && !/favicon|404/.test(m.text()) && results.errors.push(`${name}: ${m.text()}`));
    await page.goto(`${SITE}/?play=world&mp=1&lod=lite&quality=low&newgame=1&server=${ws}&name=${encodeURIComponent(name)}${extra}`, { waitUntil: "load" });
    players.push({ name, ctx, page });
  }
  for (const p of players) {
    // 免費主機偶爾回 503（喚醒、重啟中）：等不到就重新整理一次再等（記錄下來）
    try {
      await p.page.waitForFunction(() => window.__starwishWorld?.ready === true && window.__starwishWorld.info().mp?.state === "online", null, { timeout: 240000 });
    } catch {
      (results.reloads ??= []).push(p.name);
      await p.page.reload({ waitUntil: "load" });
      await p.page.waitForFunction(() => window.__starwishWorld?.ready === true && window.__starwishWorld.info().mp?.state === "online", null, { timeout: 240000 });
    }
  }
  check("兩位玩家都用舊預覽上線（協定相容，沒有版本錯誤）", true);
  const info = (p) => p.page.evaluate(() => window.__starwishWorld.info().mp);
  let a = await info(players[0]);
  let b = await info(players[1]);
  for (let i = 0; i < 100 && !(a.remotes?.some((r) => r.loaded) && b.remotes?.some((r) => r.loaded)); i++) {
    await sleep(300);
    a = await info(players[0]);
    b = await info(players[1]);
  }
  check("村莊互相看見", a.remotes?.some((r) => r.id === b.pid && r.loaded) && b.remotes?.some((r) => r.id === a.pid && r.loaded), { a: a.remotes, b: b.remotes, pidA: a.pid, pidB: b.pid });
  // A 移動 2 秒：B 看到 A 的位置改變
  const before = b.remotes.find((r) => r.id === a.pid)?.pos ?? null;
  await players[0].page.evaluate(() => window.__mpWorld && (window.__mpWorld.driveOverride = { x: 1, z: 0 }));
  await sleep(2500);
  await players[0].page.evaluate(() => window.__mpWorld && (window.__mpWorld.driveOverride = null));
  await sleep(1200);
  b = await info(players[1]);
  const after = b.remotes.find((r) => r.id === a.pid)?.pos ?? null;
  check("移動同步（B 看到 A 移動）", before && after && Math.hypot(after[0] - before[0], after[1] - before[1]) > 0.5, { before, after });
  check("沒有 JavaScript 錯誤（含協定錯誤）", results.errors.length === 0, results.errors.slice(0, 5));
} catch (e) {
  check("冒煙測試執行完成", false, String(e?.stack ?? e));
}
for (const p of players) await p.ctx.close().catch(() => {});
await browser.close();
results.passed = results.checks.filter((c) => c.ok).length;
results.total = results.checks.length;
writeFileSync(`${outDir}/${TAG}-${browserName}.json`, JSON.stringify(results, null, 1));
process.exit(results.checks.every((c) => c.ok) ? 0 : 1);
