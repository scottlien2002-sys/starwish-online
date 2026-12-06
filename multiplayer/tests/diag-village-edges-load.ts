/**
 * Stage 8.8-P3-D2（D）：星芽村高台與石階邊緣的多人壓力測試（本機）。
 * N 個機器人（預設 20）連線到星芽村，交替「朝高台／石階邊緣走過去，再沿邊緣滑」與亂走，模擬貼著斷崖、上下石階。
 * 網路：1/2 延遲 120±40 ms、1/4 延遲 200±40 ms、1/4 不延遲；低幀率：每 4 個機器人有 1 個以 10 FPS 更新（其餘 60 FPS）。
 * 記錄每一筆 ≥ 1 m 校正，並分類「客戶端預測與伺服器位置是否在不同高度層」（|地面高度差| > MAX_STEP）。
 * 伺服器結束前讀 /metrics 的 quantize 統計。失敗樣本全部保留在輸出 JSON。
 *
 * 用法：node tests/diag-village-edges-load.ts [秒數=600] [人數=20] [輸出 JSON]
 *   MP_SERVER_DIR=<另一個版本的 multiplayer 目錄> 可以用舊伺服器跑同一個測試（修正前對照）
 *   EDGE_CLIENT=<另一個版本的 NetClient.ts> 可以用舊前端（相容性）
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { getMap } from "../shared/maps.ts";
import { PLATFORM, STAIRS, STAIR_FROM, MAX_STEP } from "../../src/maps/village/layout.ts";

const SEC = Number(process.argv[2] ?? 600);
const N = Number(process.argv[3] ?? 20);
const OUT = process.argv[4];
const PORT = Number(process.env.EDGE_PORT ?? 18970);
const SRV_DIR = process.env.MP_SERVER_DIR ?? new URL("..", import.meta.url).pathname;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DEG = Math.PI / 180;
const vm = getMap("village");
/** EDGE_CLIENT=<另一個版本的 NetClient.ts> 可以用舊前端跑同一個測試（相容性） */
const { NetClient } = (await import(process.env.EDGE_CLIENT ?? "../client/NetClient.ts")) as typeof import("../client/NetClient.ts");

const srv = spawn(process.execPath, ["server/main.ts"], { cwd: SRV_DIR, env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", MP_REALM: "test", DATABASE_URL: "", MP_MAX_PER_ROOM: "40" }, stdio: ["ignore", "pipe", "pipe"] });
let srvLog = "";
srv.stdout!.on("data", (d) => (srvLog += d));
srv.stderr!.on("data", (d) => (srvLog += d));
for (let i = 0; ; i++) {
  if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok).catch(() => false)) break;
  if (i > 300) throw new Error("server did not start\n" + srvLog.slice(-500));
  await sleep(100);
}
const health = await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.json());

/** 隨機邊緣目標點（高台內外弧、兩端、石階側邊與石階中線） */
function edgeTarget(): { x: number; z: number; tangent: number } {
  const k = Math.random();
  const arcB = () => { const span = (PLATFORM.to + 360 - PLATFORM.from) % 360; return (PLATFORM.from + Math.random() * span) % 360; };
  if (k < 0.25) { const b = arcB(); return { x: Math.sin(b * DEG) * PLATFORM.r0, z: Math.cos(b * DEG) * PLATFORM.r0, tangent: b + 90 }; }
  if (k < 0.45) { const b = arcB(); return { x: Math.sin(b * DEG) * (PLATFORM.r1 - 0.2), z: Math.cos(b * DEG) * (PLATFORM.r1 - 0.2), tangent: b + 90 }; }
  if (k < 0.65) { const b = Math.random() < 0.5 ? PLATFORM.from : PLATFORM.to; const r = PLATFORM.r0 + Math.random() * (PLATFORM.r1 - PLATFORM.r0); return { x: Math.sin(b * DEG) * r, z: Math.cos(b * DEG) * r, tangent: b }; }
  const st = STAIRS[Math.floor(Math.random() * STAIRS.length)]!;
  const r = STAIR_FROM - 1 + Math.random() * 7;
  const side = Math.random() < 0.3 ? 0 : (Math.random() < 0.5 ? -3 : 3);
  return { x: Math.sin(st * DEG) * r + Math.cos(st * DEG) * side, z: Math.cos(st * DEG) * r - Math.sin(st * DEG) * side, tangent: side === 0 ? st : st + 180 * Math.round(Math.random()) };
}

interface Bot { c: InstanceType<typeof NetClient>; lag: number; lowFps: boolean; mode: "seek" | "slide" | "wander"; target: { x: number; z: number; tangent: number }; dir: { x: number; z: number }; until: number; seen: number; lastUpdate: number }
const bots: Bot[] = [];
for (let i = 0; i < N; i++) {
  const lag = i % 4 === 0 ? 0 : i % 4 === 1 || i % 4 === 2 ? 120 : 200;
  const c = new NetClient({ url: `ws://127.0.0.1:${PORT}/ws`, name: `edge${i}`, ...(lag ? { lagMs: lag, jitterMs: 40 } : {}) });
  c.connect();
  bots.push({ c, lag, lowFps: i % 4 === 3, mode: "seek", target: edgeTarget(), dir: { x: 0, z: 1 }, until: 0, seen: 0, lastUpdate: performance.now() });
  await sleep(30);
}
for (let i = 0; i < 300 && bots.some((b) => b.c.state !== "online"); i++) await sleep(50);

const big: Record<string, unknown>[] = [];
let corrections = 0, maxCorr = 0;
const t0 = performance.now();
while (performance.now() - t0 < SEC * 1000) {
  const now = performance.now();
  const ts = (now - t0) / 1000;
  for (const b of bots) {
    if (b.lowFps && now - b.lastUpdate < 100) continue; // 10 FPS
    const dt = (now - b.lastUpdate) / 1000;
    b.lastUpdate = now;
    const c = b.c as unknown as { local: { x: number; z: number }; server: { x: number; z: number }; correctionLog: { cm: number; pred: [number, number]; server: [number, number]; pending: number; at: number }[] } & InstanceType<typeof NetClient>;
    const p = c.local;
    if (ts >= b.until) {
      const r = Math.random();
      if (b.mode === "seek" && Math.hypot(b.target.x - p.x, b.target.z - p.z) < 1.5) { b.mode = "slide"; b.until = ts + 2 + Math.random() * 3; const t = b.target.tangent * DEG * (Math.random() < 0.5 ? 1 : -1); b.dir = { x: Math.sin(t), z: Math.cos(t) }; }
      else if (r < 0.6) { b.mode = "seek"; b.target = edgeTarget(); b.until = ts + 8; }
      else { b.mode = "wander"; b.until = ts + 1 + Math.random() * 2; const a = Math.random() * Math.PI * 2; b.dir = { x: Math.sin(a), z: Math.cos(a) }; }
    }
    if (b.mode === "seek") { const dx = b.target.x - p.x, dz = b.target.z - p.z, d = Math.hypot(dx, dz) || 1; b.dir = { x: dx / d, z: dz / d }; if (d < 1.2) b.until = 0; }
    const blocked = c.state !== "online" || c.down;
    c.update(dt, blocked ? 0 : b.dir.x, blocked ? 0 : b.dir.z);
    if (c.stats.corrections !== b.seen) {
      b.seen = c.stats.corrections;
      corrections++;
      maxCorr = Math.max(maxCorr, c.stats.lastCorrectionCm);
      if (c.stats.lastCorrectionCm >= 100) {
        const lg = c.correctionLog[c.correctionLog.length - 1];
        const pred = lg?.pred ?? [NaN, NaN], sv = lg?.server ?? [NaN, NaN];
        const hp = vm.ground(pred[0], pred[1]), hs = vm.ground(sv[0], sv[1]);
        big.push({ bot: bots.indexOf(b), lag: b.lag, lowFps: b.lowFps, cm: c.stats.lastCorrectionCm, pred, server: sv, hPred: hp, hServer: hs, levelMismatch: Math.abs(hp - hs) > MAX_STEP, pending: lg?.pending, mode: b.mode, dir: [+b.dir.x.toFixed(3), +b.dir.z.toFixed(3)], t: Math.round(ts * 10) / 10, map: c.map?.id, trace: (c as unknown as { meTrace: number[][] }).meTrace.map((e) => e.join("/")).join(" ") });
      }
    }
  }
  await sleep(16);
}
const metrics = await fetch(`http://127.0.0.1:${PORT}/metrics`).then((r) => r.json()).catch(() => ({}));
const online = bots.filter((b) => b.c.state === "online").length;
const summary = {
  server: (health as { build?: unknown }).build,
  sec: SEC, bots: N, online, corrections, maxCorrCm: maxCorr,
  over1m: big.length, over1mLevelMismatch: big.filter((x) => x.levelMismatch).length, over1mSameLevel: big.filter((x) => !x.levelMismatch).length,
  byLag: Object.fromEntries([0, 120, 200].map((l) => [l, big.filter((x) => x.lag === l).length])),
  lowFps: big.filter((x) => x.lowFps).length,
  quantize: (metrics as { quantize?: unknown }).quantize ?? "（舊伺服器沒有這個統計）",
};
console.log(JSON.stringify(summary));
if (OUT) writeFileSync(OUT, JSON.stringify({ summary, big }, null, 1));
for (const b of bots) b.c.close();
srv.kill();
process.exit(0);
