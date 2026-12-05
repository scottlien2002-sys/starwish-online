// 重現：低 FPS 時，B 重連後 A 看到 B 恢復的延遲（拆成：伺服器接回 → 伺服器送出 link=1 → A 收到封包 → A 畫面顯示）
// 用法：RATE_A=<A 的 CPU 降速倍數> ROUNDS=<次數> node /tmp/repro2.mjs
import { loadPlaywright } from "../../e2e/static-server.mjs";
const pw = await loadPlaywright();
const BASE = "http://127.0.0.1:18900/" + (process.env.PREVIEW ?? "preview-x");
const SRV = "ws://127.0.0.1:18901/ws";
const RATE_A = Number(process.env.RATE_A ?? 1);
const RATE_B = Number(process.env.RATE_B ?? 1);
const ROUNDS = Number(process.env.ROUNDS ?? 5);
const browser = await pw.chromium.launch();
async function player(name, rate) {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const apply = async () => { try { if (rate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate }); } catch {} };
  page.on("framenavigated", apply);
  await apply();
  await page.goto(`${BASE}/?play=world&quality=low&lod=hq&mp=1&server=${SRV}&newgame=1&name=${encodeURIComponent(name)}`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__starwishWorld?.ready === true && window.__starwishWorld.info().mp?.state === "online", null, { timeout: 300000 });
  return { page, ctx };
}
const A = await player("觀察者A", RATE_A);
const NODE_B = process.env.NODE_B === "1";
const B = NODE_B ? null : await player("重連者B", RATE_B);
const nb = (p) => fetch("http://127.0.0.1:18903" + p).then((r) => r.text());
await A.page.waitForTimeout(3000);
const pidB = NODE_B ? Number(await nb("/pid")) : await B.page.evaluate(() => window.__mpWorld.client.pid);
// A 頁面內的量測：封包層（NetClient 收到 B 的 link=1 的那一筆快照）＋畫面層（每一幀的 remoteInfo）
await A.page.evaluate((pid) => {
  const c = window.__mpWorld.client;
  const w = window;
  w.__vis = { pid, armed: false, recv: null, ui: null, frames: 0, fpsAt: [] };
  const orig = c.onMessage.bind(c);
  c.onMessage = (m) => {
    orig(m);
    const v = w.__vis;
    if (v.armed && v.recv === null && m.t === "snap" && Array.isArray(m.p)) {
      const t = m.p.find((x) => x[0] === v.pid);
      if (t && t[6] === 1) v.recv = { st: m.st, at: c.serverNow(), perf: performance.now(), full: !!m.full };
    }
  };
  const loop = () => {
    const v = w.__vis;
    v.frames++;
    if (v.armed && v.ui === null) {
      const r = w.__mpWorld.remoteInfo().find((x) => x.id === v.pid);
      if (r && r.link === 1) v.ui = { at: c.serverNow(), perf: performance.now() };
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}, pidB);
const rows = [];
for (let r = 1; r <= ROUNDS; r++) {
  // B 斷線（同一頁面，自動重連），A 開始量測
  const f0 = await A.page.evaluate(() => { const v = window.__vis; v.armed = false; v.recv = null; v.ui = null; v.offSeen = false; return v.frames; });
  const tDrop = NODE_B ? Number(await nb("/drop")) : await B.page.evaluate(() => { const c = window.__mpWorld.client; const t = c.serverNow(); window.__dropLocal = c.now(); window.__logLen0 = c.connLog.length; c.dropConnection(); return t; });
  // 等 A 看到 B 斷線（link 0）再開始等恢復
  await A.page.waitForFunction((pid) => { const r = window.__mpWorld.remoteInfo().find((x) => x.id === pid); return !r || r.link === 0; }, pidB, { timeout: 60000 }).catch(() => null);
  await A.page.evaluate(() => { window.__vis.armed = true; });
  if (NODE_B) { for (let i = 0; i < 600; i++) { const st = JSON.parse(await nb("/state")); if (st.state === "online") break; await new Promise((r) => setTimeout(r, 50)); } }
  else await B.page.waitForFunction(() => window.__mpWorld?.client?.state === "online", null, { timeout: 60000 });
  const bInfo = NODE_B ? await nb("/state").then((s) => { const j = JSON.parse(s); return { resyncMs: j.resyncMs, fps: "node", conn: j.conn.map((e) => e.kind).join(" ") }; }) : await B.page.evaluate(() => { const c = window.__mpWorld.client; return { welcomeAt: c.serverNow(), resyncMs: c.stats.lastResyncMs, fps: c.stats.fps, conn: c.connLog.filter((e) => e.t >= window.__dropLocal - 5).map((e) => e.kind + "@" + Math.round(e.t - window.__dropLocal) + (e.delayMs ? "(d" + e.delayMs + ")" : "")).join(" ") }; });
  await A.page.waitForFunction(() => window.__vis.ui !== null, null, { timeout: 60000 }).catch(() => null);
  const v = await A.page.evaluate(() => { const v = window.__vis; const c = window.__mpWorld.client; return { recv: v.recv, ui: v.ui, frames: v.frames, fps: c.stats.fps, rtt: c.stats.rttMs }; });
  const sendToRecv = v.recv ? Math.round(v.recv.at - v.recv.st) : null;
  const recvToUi = v.recv && v.ui ? Math.round(v.ui.at - v.recv.at) : null;
  const row = { round: r, aFps: v.fps, aRttMs: v.rtt, bResyncMs: bInfo.resyncMs, bFps: bInfo.fps, bConn: bInfo.conn, serverSendAfterDropMs: v.recv ? Math.round(v.recv.st - tDrop) : null, sendToRecvMs: sendToRecv, recvToUiMs: recvToUi, dropToUiMs: v.ui ? Math.round(v.ui.at - tDrop) : null, recvWasFull: v.recv?.full ?? null, framesDuring: v.frames - f0 };
  rows.push(row);
  console.log(JSON.stringify(row));
  await A.page.waitForTimeout(3000);
}
console.log("SUMMARY", JSON.stringify({ RATE_A, RATE_B, rows }));
await browser.close();
