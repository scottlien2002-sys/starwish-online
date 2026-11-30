// Stage 8.8 公開預覽（唯讀）：連目前的 Render（RC2 伺服器，尚未更新）時，多人垃圾場維持關閉
// 檢查：可以連線、伺服器沒有 junkyard 功能、前端判定未開放、原野北端在多人模式不會傳送。不改任何伺服器資料（測試帳號用訪客）。
import { loadPlaywright } from "./static-server.mjs";
const site = process.argv[2].replace(/\/$/, "");
const server = process.argv[3];
const pw = await loadPlaywright();
const out = { site, server, checks: [] };
const check = (n, ok, d) => {
  out.checks.push({ n, ok: !!ok, d });
  console.log(`${ok ? "PASS" : "FAIL"} ${n} ${JSON.stringify(d ?? "").slice(0, 300)}`);
};
const health = await (async () => {
  for (let i = 0; i < 12; i++) {
    try {
      const r = await fetch(server.replace(/^wss:/, "https:").replace(/\/ws$/, "/health"));
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((ok) => setTimeout(ok, 10000));
  }
  return null;
})();
check("Render /health 可以連線（喚醒後）", !!health, health);
check("Render 伺服器沒有開放垃圾場（build.features 沒有 junkyard）", health && !(health.build?.features ?? []).includes("junkyard"), health?.build ?? "（RC2 伺服器沒有 build 欄位）");
const browser = await pw.chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 852, height: 393 } })).newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
await page.goto(`${site}/?play=world&mp=1&newgame=1&name=verify88&server=${encodeURIComponent(server)}`, { waitUntil: "load" });
await page.waitForFunction(() => window.__mpWorld?.client?.state === "online", null, { timeout: 240000 }).catch(() => null);
const s = await page.evaluate(() => ({ state: window.__mpWorld?.client?.state, map: window.__mpWorld?.client?.map?.id, junkyardOpen: window.__mpWorld?.junkyardOpen, build: window.__mpWorld?.client?.serverBuild ?? null })).catch((e) => ({ err: String(e) }));
check("Stage 8.8 前端連上目前的 Render（RC2 伺服器，協定相容）", s.state === "online", s);
check("前端判定多人垃圾場未開放（北端傳送門在多人模式不會傳送）", s.junkyardOpen === false, s);
check("沒有頁面錯誤", errs.length === 0, errs.slice(0, 3));
await browser.close();
process.exit(out.checks.every((c) => c.ok) ? 0 : 1);
