// 不畫畫面的 B（Node 版 NetClient，畫面幀率不受限制），用來把「A 端低幀率」單獨拆出來
import { NetClient } from "../../../multiplayer/client/NetClient.ts";
import http from "node:http";
const c = new NetClient({ url: "ws://127.0.0.1:18901/ws", name: "重連者B", gender: "male" } as never);
let t = performance.now();
setInterval(() => { const n = performance.now(); c.update((n - t) / 1000, 0, 0); t = n; }, 16);
let dropAt = 0;
http.createServer((req, res) => {
  if (req.url === "/pid") return res.end(String(c.stats.pid));
  if (req.url === "/drop") { dropAt = c.serverNow(); c.dropConnection(); return res.end(String(dropAt)); }
  if (req.url === "/state") return res.end(JSON.stringify({ state: c.state, resyncMs: c.stats.lastResyncMs, conn: c.connLog.slice(-4) }));
  res.end("?");
}).listen(18903);
c.connect();
