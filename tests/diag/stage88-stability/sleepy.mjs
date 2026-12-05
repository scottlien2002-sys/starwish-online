// 本機模擬「免費主機休眠」：放在遊戲伺服器前面的代理。第一個請求進來才開始「喚醒」，喚醒完成前：
//   MODE=hold：請求一律卡住，喚醒後才轉送（Render 官方文件描述的行為）
//   MODE=fail：HTTP 回 502、WebSocket 直接斷（代理在主機還沒起來時的另一種可能）
// 用法：PORT=18902 TARGET=18901 MODE=hold WAKE_MS=40000 node sleepy.mjs
import http from "node:http";
import net from "node:net";
const PORT = Number(process.env.PORT ?? 18902), TARGET = Number(process.env.TARGET ?? 18901);
const MODE = process.env.MODE ?? "hold", WAKE_MS = Number(process.env.WAKE_MS ?? 40000);
let wakeAt = 0;
const t0 = Date.now();
const log = (s) => console.log(`[sleepy +${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`);
const awake = () => wakeAt && Date.now() >= wakeAt;
const kick = () => { if (!wakeAt) { wakeAt = Date.now() + WAKE_MS; log(`first request → waking (${WAKE_MS} ms)`); } };
const untilAwake = () => new Promise((r) => { const f = () => (awake() ? r() : setTimeout(f, 100)); f(); });
const srv = http.createServer(async (req, res) => {
  kick();
  log(`HTTP ${req.method} ${req.url}${awake() ? "" : " (asleep)"}`);
  if (!awake()) {
    if (MODE === "fail") { res.writeHead(502, { "content-type": "text/html" }); res.end("<html>502 Bad Gateway</html>"); return; }
    await untilAwake();
  }
  const p = http.request({ host: "127.0.0.1", port: TARGET, path: req.url, method: req.method, headers: req.headers }, (pr) => { res.writeHead(pr.statusCode ?? 502, pr.headers); pr.pipe(res); });
  p.on("error", () => { try { res.writeHead(502); res.end(); } catch {} });
  req.pipe(p);
});
srv.on("upgrade", async (req, sock, head) => {
  kick();
  log(`WS upgrade${awake() ? "" : " (asleep)"}`);
  if (!awake()) {
    if (MODE === "fail") { sock.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n"); return; }
    await untilAwake();
  }
  const up = net.connect(TARGET, "127.0.0.1", () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n");
    if (head?.length) up.write(head);
    up.pipe(sock); sock.pipe(up);
  });
  up.on("error", () => sock.destroy()); sock.on("error", () => up.destroy());
});
srv.listen(PORT, "127.0.0.1", () => log(`listening ${PORT} → ${TARGET}, MODE=${MODE}`));
