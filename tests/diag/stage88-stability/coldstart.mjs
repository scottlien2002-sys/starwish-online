// 重現：主機休眠時的登入／連線等待。量測每個階段的時間，並檢查「已登入玩家」有沒有被降成訪客或被登出。
// 用法：ACCOUNT=1|0 PREVIEW=preview-x node coldstart.mjs   （代理在 18902）
import { loadPlaywright } from "../../e2e/static-server.mjs";
const pw = await loadPlaywright();
const BASE = "http://127.0.0.1:18900/" + (process.env.PREVIEW ?? "preview-x");
const SRV = "ws://127.0.0.1:18902/ws";
const token = process.env.TOKEN ?? "";
const browser = await pw.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true });
if (token) await ctx.addInitScript((t) => { if (!sessionStorage.getItem("__seeded")) { localStorage.setItem("starwish.mp85.auth", t); localStorage.setItem("starwish.mp85.user", "diaguser"); sessionStorage.setItem("__seeded", "1"); } }, token);
const page = await ctx.newPage();
const t0 = Date.now();
const marks = [];
const statusSeen = new Map();
page.on("request", (r) => { const u = r.url(); if (u.includes(":18902")) marks.push(`req ${u.replace(/.*18902/, "")} @${((Date.now() - t0) / 1000).toFixed(1)}`); });
page.on("websocket", (w) => marks.push(`ws-open-attempt @${((Date.now() - t0) / 1000).toFixed(1)}`));
await page.goto(`${BASE}/?play=world&quality=low&mp=1&server=${SRV}&newgame=1`, { waitUntil: "load" });
const deadline = Date.now() + 300000;
let out = "timeout";
while (Date.now() < deadline) {
  const s = await page.evaluate(() => ({
    status: document.getElementById("boot-status")?.textContent ?? document.querySelector("#boot, .boot")?.textContent?.slice(0, 80) ?? "",
    login: !!document.getElementById("mp-login"),
    fail: document.body.innerText.includes("載入失敗") ? document.body.innerText.slice(0, 120) : "",
    online: window.__starwishWorld?.info?.().mp?.state === "online" && window.__starwishWorld?.ready === true,
    auth: localStorage.getItem("starwish.mp85.auth") ? "kept" : "gone",
    cid: window.__mpWorld?.client?.opts?.auth ? "auth" : null,
  })).catch(() => null);
  if (s) {
    const k = s.status.replace(/\d+ 秒/, "N 秒");
    if (!statusSeen.has(k)) statusSeen.set(k, ((Date.now() - t0) / 1000).toFixed(1));
    if (s.online) { out = `online acct=${s.cid ? "account-char" : "guest"} token=${s.auth}`; break; }
    if (s.login) { out = `LOGIN-DIALOG token=${s.auth}`; break; }
    if (s.fail) { out = `FAIL ${s.fail} token=${s.auth}`; break; }
  }
  await page.waitForTimeout(250);
}
console.log(JSON.stringify({ totalS: ((Date.now() - t0) / 1000).toFixed(1), out, status: [...statusSeen.entries()], marks }, null, 1));
await browser.close();
