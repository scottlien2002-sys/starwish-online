// Stage 8.8-P3-B：星芽村「客戶端預測 vs 伺服器（每 tick 量化到公分）」拉回重現與歸因（Claude B，只讀、離線、確定性）
//
// 方法與 D 的 multiplayer/tests/wall-slide.test.ts 相同：隨機合法起點＋隨機搖桿方向，
//   客戶端預測：stepMove × 18 步（≈ 0.3 秒未確認輸入）
//   伺服器：6 個 tick × 3 步，每 tick 結束 quantizeLegal（公分）＋不合法退回
// 差距＝拉回量。stepMove／quantizeLegal 是 D 診斷分支 86e742c0 的版本（此處逐字複製，只供診斷；不改伺服器程式）。
//
// 每一筆 ≥ 1 m 的拉回都做歸因：客戶端在那段路上是否卡在「幾何上能滑、解算卻 0 移動」的點，以及那個點屬於哪一類邊界
// （高台／石階斷崖邊的窄帶、鍛造台與鐵匠鋪之間的窄縫、其他）。
//
// 用法：node tools/diag/village-corner/divergence.mts [試驗數=6000] [解算=base|cand] [種子=777] [輸出 JSON]
//   cand＝診斷分支的修正候選 resolveVillageMoveCandidate（只在診斷工具與候選測試中使用）
import { writeFileSync } from "node:fs";
import { standable, groundHeight, moveVillage, MAX_STEP, PLATFORM, STAIRS, STAIR_FROM, STAIR_WIDTH, FORGE, onPlatform, onStairs } from "../../../src/maps/village/layout.ts";
import { quantizeDir, dequantizeDir } from "../../../multiplayer/shared/protocol.ts";
import { MOVE_DEADZONE, MOVE_SPEED, STEP } from "../../../multiplayer/shared/constants.ts";
import { moveVillageCandidate } from "./candidate.ts";
import { applyForgeFixForDiag } from "./forge-fix.ts";
if (process.env.VC_FORGE_FIX === "1") applyForgeFixForDiag();

const TRIALS = Number(process.argv[2] ?? 6000);
const SOLVER = (process.argv[3] ?? "base") as "base" | "cand";
let seed = Number(process.argv[4] ?? 777);
const OUT = process.argv[5];
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const round = (v: number, n = 3) => Math.round(v * 10 ** n) / 10 ** n;
const move = SOLVER === "cand" ? moveVillageCandidate : moveVillage;
const legal = (x: number, z: number) => standable(x, z);

type S = { x: number; z: number };
/** D 86e742c0 的 stepMove（移動部分）：解算結果不合法就這一步不動 */
function stepMove(s: S, q: [number, number]): { moved: number } {
  const d = dequantizeDir(q[0], q[1]);
  const amt = Math.min(1, Math.hypot(d.x, d.z));
  if (amt <= MOVE_DEADZONE) return { moved: 0 };
  const ux = d.x / amt, uz = d.z / amt, dist = MOVE_SPEED * amt * STEP;
  let r: S = move(s.x, s.z, s.x + ux * dist, s.z + uz * dist);
  if (!legal(r.x, r.z) && legal(s.x, s.z)) r = { x: s.x, z: s.z };
  const moved = Math.hypot(r.x - s.x, r.z - s.z);
  s.x = r.x; s.z = r.z;
  return { moved };
}
/** D 86e742c0 的 quantizeLegal。VC_QH=1 時是「給 D 的建議」變體：量化點也要和量化前在同一個高度層（高度差 ≤ MAX_STEP），只在診斷工具中模擬 */
const QH = process.env.VC_QH === "1";
/** Stage 8.8-P3-D2（D）：VC_SHARED=1 → 改用正式伺服器的 quantizeLegal（multiplayer/shared/sim.ts，同高度層＋合法移動），其餘方法不變 */
const SHARED = process.env.VC_SHARED === "1";
const { quantizeLegal: sharedQuantize } = await import("../../../multiplayer/shared/sim.ts");
const { getMap } = await import("../../../multiplayer/shared/maps.ts");
const villageMap = getMap("village");
function quantizeLegal(x: number, z: number): S | null {
  if (SHARED) return sharedQuantize(x, z, villageMap);
  const rx = Math.round(x * 100) / 100, rz = Math.round(z * 100) / 100;
  const h = groundHeight(x, z);
  const same = (cx: number, cz: number) => !QH || Math.abs(groundHeight(cx, cz) - h) <= MAX_STEP;
  const legal = (cx: number, cz: number) => standable(cx, cz) && same(cx, cz);
  if (legal(rx, rz) || !standable(x, z)) return { x: rx, z: rz };
  const xs = [Math.floor(x * 100) / 100, Math.ceil(x * 100) / 100], zs = [Math.floor(z * 100) / 100, Math.ceil(z * 100) / 100];
  const cand: (S & { d: number })[] = [];
  for (const cx of xs) for (const cz of zs) cand.push({ x: cx, z: cz, d: Math.hypot(cx - x, cz - z) });
  cand.sort((a, b) => a.d - b.d);
  for (const c of cand) if (legal(c.x, c.z)) return { x: c.x, z: c.z };
  if (QH) {
    // 2×2 格點都不行：擴大到 3×3 鄰近公分格點
    const more: (S & { d: number })[] = [];
    for (let i = -1; i <= 2; i++) for (let j = -1; j <= 2; j++) { const cx = (Math.floor(x * 100) + i) / 100, cz = (Math.floor(z * 100) + j) / 100; more.push({ x: cx, z: cz, d: Math.hypot(cx - x, cz - z) }); }
    more.sort((a, b) => a.d - b.d);
    for (const c of more) if (legal(c.x, c.z)) return { x: c.x, z: c.z };
  }
  return null;
}
let qCliff = 0;
const qCliffAt: { from: S; to: S; hFrom: number; hTo: number }[] = [];
function serverTick(s: S, q: [number, number], n: number): number {
  const x0 = s.x, z0 = s.z;
  for (let i = 0; i < n; i++) stepMove(s, q);
  const r = quantizeLegal(s.x, s.z) ?? { x: x0, z: z0 };
  // 量化跨過斷崖：量化前後地面高度差 > MAX_STEP（伺服器等於瞬間上／下 2 m 高台）
  const hA = groundHeight(s.x, s.z), hB = groundHeight(r.x, r.z);
  if (Math.abs(hA - hB) > MAX_STEP) { qCliff++; if (qCliffAt.length < 40) qCliffAt.push({ from: { x: round(s.x, 4), z: round(s.z, 4) }, to: r, hFrom: round(hA, 2), hTo: round(hB, 2) }); }
  s.x = r.x; s.z = r.z;
  if (!legal(s.x, s.z) && legal(x0, z0)) { s.x = x0; s.z = z0; return 1; }
  return 0;
}
/** 卡住點分類 */
function classify(x: number, z: number): string {
  // 鍛造台與鐵匠鋪之間（鍛造台背面）
  if (Math.hypot(x - FORGE.x, z - FORGE.z) < 2.2) return "forge-smith-gap";
  const near = (h: (x: number, z: number) => number) => {
    for (const [dx, dz] of [[0.03, 0], [-0.03, 0], [0, 0.03], [0, -0.03]]) if (Math.abs(h(x + dx, z + dz) - h(x, z)) > MAX_STEP) return true;
    return false;
  };
  if (near(groundHeight)) {
    const r = Math.hypot(x, z);
    if (onStairs(x, z) || STAIRS.some((s) => { const t = (s * Math.PI) / 180; const along = x * Math.sin(t) + z * Math.cos(t); const side = x * Math.cos(t) - z * Math.sin(t); return Math.abs(Math.abs(side) - STAIR_WIDTH / 2) < 0.1 && along >= STAIR_FROM - 0.1 && along <= PLATFORM.r0 + 0.1; })) return "stair-side-cliff";
    if (Math.abs(r - PLATFORM.r0) < 0.1) return "platform-inner-arc";
    if (Math.abs(r - PLATFORM.r1) < 0.1) return "platform-outer-arc";
    return "platform-end-edge";
  }
  return onPlatform(x, z) ? "other-on-platform" : "other";
}

let trials = 0, reverts = 0;
const errs: number[] = [];
let levelMismatch = 0;
const big: { err: number; levelMismatch?: boolean; start: S; dirDeg: number; cl: S; sv: S; stuckAt: S | null; stuckClass: string; clStuckSteps: number }[] = [];
for (let t = 0; t < TRIALS; t++) {
  let x = 0, z = 0;
  for (let k = 0; k < 200; k++) { x = (rnd() - 0.5) * 100; z = (rnd() - 0.5) * 100; if (legal(x, z)) break; }
  if (!legal(x, z)) continue;
  trials++;
  const a = rnd() * Math.PI * 2;
  const q = quantizeDir(Math.sin(a), Math.cos(a));
  const srv: S = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
  for (let i = 0; i < 40; i++) {
    const cl = { ...srv };
    let stuckAt: S | null = null, clStuck = 0;
    for (let k = 0; k < 18; k++) { const m = stepMove(cl, q); if (m.moved < 0.001) { clStuck++; stuckAt ??= { x: cl.x, z: cl.z }; } }
    const sv = { ...srv };
    for (let k = 0; k < 6; k++) reverts += serverTick(sv, q, 3);
    const err = Math.hypot(cl.x - sv.x, cl.z - sv.z);
    errs.push(err);
    const lm = Math.abs(groundHeight(cl.x, cl.z) - groundHeight(sv.x, sv.z)) > MAX_STEP;
    if (lm) levelMismatch++;
    if (err >= 1) big.push({ levelMismatch: lm, err: round(err, 3), start: { x: round(srv.x, 3), z: round(srv.z, 3) }, dirDeg: round((Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI, 1), cl: { x: round(cl.x, 4), z: round(cl.z, 4) }, sv: { x: round(sv.x, 4), z: round(sv.z, 4) }, stuckAt: stuckAt && { x: round(stuckAt.x, 4), z: round(stuckAt.z, 4) }, stuckClass: stuckAt ? classify(stuckAt.x, stuckAt.z) : "client-not-stuck", clStuckSteps: clStuck });
    reverts += serverTick(srv, q, 3);
  }
}
errs.sort((a, b) => a - b);
const pct = (p: number) => round(errs[Math.min(errs.length - 1, Math.floor(errs.length * p))]! * 100, 1);
const byClass: Record<string, number> = {};
for (const b of big) byClass[b.stuckClass] = (byClass[b.stuckClass] ?? 0) + 1;
const bigLevel = big.filter((b) => b.levelMismatch).length;
const res = { quantizeHeightAware: QH, qCliffCrossings: qCliff, levelMismatchWindows: levelMismatch, ge1mWithLevelMismatch: bigLevel, qCliffExamples: qCliffAt.slice(0, 10), solver: SOLVER, trials, windows: errs.length, reverts, p90cm: pct(0.9), p99cm: pct(0.99), maxCm: round(errs.at(-1)! * 100, 1), ge1m: big.length, ge1mByClass: byClass, big: big.slice(0, 200) };
if (OUT) writeFileSync(OUT, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ ...res, big: undefined }));
for (const b of big.slice(0, 12)) console.log(JSON.stringify(b));
