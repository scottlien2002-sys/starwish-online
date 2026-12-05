// 用法：node tests/diag-village-walk.ts [秒數=300]（本機；找到 3 筆 ≥1 m 校正就停，印出前 45 幀）
// 村莊、全部延遲 120±40 ms 的機器人亂走；出現 ≥1 m 校正時印出前 40 幀（本機位置、待確認輸入、方向、伺服器位置）
import { spawn } from "node:child_process";
import { NetClient } from "../client/NetClient.ts";
import { getMap } from "../shared/maps.ts";
const PORT = 18961, N = 8, DUR = Number(process.argv[2] ?? 300);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, ["server/main.ts"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", MP_DEV: "1", DATABASE_URL: "" }, stdio: "ignore" });
for (let i = 0; ; i++) { if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok).catch(() => false)) break; await sleep(100); }
const vm = getMap("village");
const bots = Array.from({ length: N }, (_, i) => ({ c: new NetClient({ url: `ws://127.0.0.1:${PORT}/ws`, name: `vf${i}`, lagMs: 120, jitterMs: 40 }), dir: { x: 1, z: 0 }, turnAt: 0, hist: [] as string[], seen: 0 }));
for (const b of bots) b.c.connect();
await sleep(1500);
let last = performance.now(); const t0 = last; let found = 0;
while (performance.now() - t0 < DUR * 1000 && found < 3) {
  const now = performance.now(); const dt = (now - last) / 1000; last = now; const ts = (now - t0) / 1000;
  for (const b of bots) {
    if (ts >= b.turnAt) { b.turnAt = ts + 1 + Math.random() * 2; const a = Math.random() * Math.PI * 2; b.dir = { x: Math.cos(a), z: Math.sin(a) }; }
    const c = b.c as any;
    const bx = c.local.x, bz = c.local.z;
    c.update(dt, b.dir.x, b.dir.z);
    b.hist.push(`${Math.round(ts * 1000)} loc(${c.local.x.toFixed(3)},${c.local.z.toFixed(3)}) legal=${vm.legal(c.local.x, c.local.z) ? 1 : 0} moved=${Math.round(Math.hypot(c.local.x - bx, c.local.z - bz) * 100)}cm pend=${c.pending.length} srv(${c.server.x},${c.server.z}) dir(${b.dir.x.toFixed(2)},${b.dir.z.toFixed(2)}) held=${c.arrivalHold ? "A" : ""}${c.now() < c.holdUntil ? "H" : ""}`);
    if (b.hist.length > 45) b.hist.shift();
    if (c.stats.corrections !== b.seen) {
      b.seen = c.stats.corrections;
      if (c.stats.lastCorrectionCm >= 100) { found++; console.log(`=== bot ${bots.indexOf(b)} correction ${c.stats.lastCorrectionCm} cm`); console.log(b.hist.join("\n")); }
    }
  }
  await sleep(16);
}
console.log("found", found, "maxCorr", Math.max(...bots.map((b) => b.c.stats.maxCorrectionCm)));
for (const b of bots) b.c.close(); srv.kill(); process.exit(0);
