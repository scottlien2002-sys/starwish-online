// Stage 8.8-P3-B：星芽村「高度邊界」（北側高台與石階的斷崖邊）卡死點掃描（Claude B，只讀）
//
// 高台（bearing 281°→44°、r 23～49、高 2 m）與 4 座石階的側邊不是碰撞物，是 resolveVillageMove 的高度差檢查（MAX_STEP 0.35 m）擋住。
// 解算擋住時只試「整步／只走世界 X／只走世界 Z」，所以沿著「斜的」斷崖邊滑動時，距離邊緣很近的一條窄帶內三種都會跨過斷崖 → 0 移動。
//
// 參考判定（與遊戲解算無關）：在搖桿方向左右 0～78° 內找最接近的方向 t，使沿 t 走 1 cm、2 cm、步長的點都能站（standable＋高度差 ≤ MAX_STEP）；
// 找得到 → 幾何上能滑（期望移動＝速度×STEP×cos θ）。找不到（正對斷崖、內角）→ 正常停止。
//
// 用法：node tools/diag/village-corner/scan-edges.mts [輸出 JSON]
import { writeFileSync } from "node:fs";
import { PLATFORM, STAIRS, STAIR_FROM, STAIR_WIDTH, MAX_STEP, standable, groundHeight, moveVillage, polar, BOX_COLLIDERS } from "../../../src/maps/village/layout.ts";
import { quantizeDir, dequantizeDir } from "../../../multiplayer/shared/protocol.ts";
import { moveVillageCandidate } from "./candidate.ts";
import { applyForgeFixForDiag } from "./forge-fix.ts";
if (process.env.VC_FORGE_FIX === "1") applyForgeFixForDiag();
const MOVE = process.env.VC_SOLVER === "cand" ? moveVillageCandidate : moveVillage;
import { nearestCliff } from "./candidate.ts";
import { MOVE_SPEED, STEP } from "../../../multiplayer/shared/constants.ts";

const out = process.argv[2] ?? "village-edge-scan.json";
const DIRS = 64;
const round = (v: number, n = 4) => Math.round(v * 10 ** n) / 10 ** n;
const okStand = (x0: number, z0: number, x: number, z: number) => standable(x, z) && Math.abs(groundHeight(x, z) - groundHeight(x0, z0)) <= MAX_STEP;

function idealSlide(x: number, z: number, ux: number, uz: number, stepLen: number): { x: number; z: number; len: number; deg: number } | null {
  // 快速路徑：用解析的斷崖邊法線投影（與 candidate.ts 同一組邊界定義），驗證沿切線 1、2 cm、步長都能站
  const c = nearestCliff(x, z, 0.12);
  if (c) {
    const dot = ux * c.nx + uz * c.nz;
    const vx = ux - dot * c.nx, vz = uz - dot * c.nz, len = Math.hypot(vx, vz);
    if (len < 0.2) return null;
    const tx = vx / len, tz = vz / len;
    for (const sg of [1, -1]) {
      const ox = c.nx * sg * 0.0005, oz = c.nz * sg * 0.0005;
      if ([0.01, 0.02, stepLen].every((s) => okStand(x, z, x + tx * s + ox, z + tz * s + oz))) return { x: tx, z: tz, len, deg: Math.round((Math.acos(Math.min(1, len)) * 180) / Math.PI) };
    }
    return null;
  }
  const a0 = Math.atan2(uz, ux);
  for (let deg = 0; deg <= 78; deg++) {
    for (const sg of deg === 0 ? [1] : [1, -1]) {
      const a = a0 + (sg * deg * Math.PI) / 180;
      const tx = Math.cos(a), tz = Math.sin(a);
      if ([0.01, 0.02, stepLen].every((s) => okStand(x, z, x + tx * s, z + tz * s))) return { x: tx, z: tz, len: Math.cos((deg * Math.PI) / 180), deg: sg * deg };
    }
  }
  return null;
}
function gameStep(x: number, z: number, qx: number, qz: number, withLegal: boolean) {
  const d = dequantizeDir(qx, qz);
  const amt = Math.min(1, Math.hypot(d.x, d.z));
  const ux = d.x / amt, uz = d.z / amt, dist = MOVE_SPEED * amt * STEP;
  let r = MOVE(x, z, x + ux * dist, z + uz * dist);
  let rejected = false;
  if (withLegal && !standable(r.x, r.z) && standable(x, z)) { r = { x, z, blocked: true }; rejected = true; }
  return { x: r.x, z: r.z, moved: Math.hypot(r.x - x, r.z - z), rejected, ux, uz, dist };
}

// ---------- 高度邊界曲線：每 2 cm 一點，往兩側 0～6 cm 每 2 mm 取樣 ----------
type Curve = { id: string; pts: { x: number; z: number; nx: number; nz: number }[] };
const curves: Curve[] = [];
const arcB = (b: number) => ((b % 360) + 360) % 360;
const span = (PLATFORM.to - PLATFORM.from + 360) % 360; // 281→44 = 123°
function radial(id: string, bearing: number, r0: number, r1: number) {
  const pts: Curve["pts"] = [];
  const t = (bearing * Math.PI) / 180, dx = Math.sin(t), dz = Math.cos(t);
  for (let r = r0; r <= r1 + 1e-9; r += 0.05) pts.push({ x: r * dx, z: r * dz, nx: dz, nz: -dx });
  curves.push({ id, pts });
}
function arc(id: string, r: number) {
  const pts: Curve["pts"] = [];
  const n = Math.ceil(((span * Math.PI) / 180) * r / 0.05);
  for (let i = 0; i <= n; i++) { const b = arcB(PLATFORM.from + (span * i) / n); const p = polar(b, r); pts.push({ x: p.x, z: p.z, nx: p.x / r, nz: p.z / r }); }
  curves.push({ id, pts });
}
radial("platform-edge-281", PLATFORM.from, PLATFORM.r0, PLATFORM.r1);
radial("platform-edge-44", PLATFORM.to, PLATFORM.r0, PLATFORM.r1);
arc("platform-inner-r23", PLATFORM.r0);
arc("platform-outer-r49", PLATFORM.r1);
for (const s of STAIRS) {
  const t = (s * Math.PI) / 180, dx = Math.sin(t), dz = Math.cos(t);
  for (const side of [-1, 1]) {
    const pts: Curve["pts"] = [];
    for (let a = STAIR_FROM; a <= PLATFORM.r0 + 1e-9; a += 0.05) {
      // radialLocal: side = x*dz - z*dx → 側邊點 = along*(dx,dz) + side*(dz,-dx)
      const sd = (side * STAIR_WIDTH) / 2;
      pts.push({ x: a * dx + sd * dz, z: a * dz - sd * dx, nx: dz * side, nz: -dx * side });
    }
    curves.push({ id: `stair-${s}-side${side > 0 ? "+" : "-"}`, pts });
  }
}

type Hit = { curve: string; x: number; z: number; off: number; dirDeg: number; idealDeg: number; mode: "resolver" | "legalReject"; nearBox: string | null };
const hits: Hit[] = [];
const bandStats: Record<string, { tested: number; stuck: number; offs: number[] }> = {};
let tested = 0;
for (const c of curves) {
  bandStats[c.id] = { tested: 0, stuck: 0, offs: [] };
  for (const p of c.pts) {
    for (let o = -0.03; o <= 0.03 + 1e-9; o += 0.001) {
      const x = p.x + p.nx * o, z = p.z + p.nz * o;
      if (!standable(x, z)) continue;
      for (let k = 0; k < DIRS; k++) {
        const a = (k / DIRS) * Math.PI * 2;
        const q = quantizeDir(Math.cos(a), Math.sin(a));
        const d = dequantizeDir(q[0], q[1]);
        const dl = Math.hypot(d.x, d.z);
        const stepLen = MOVE_SPEED * STEP;
        tested++; bandStats[c.id].tested++;
        // 先跑便宜的遊戲單步；有移動（且 D 版也沒退回）就不必算參考判定
        const base = gameStep(x, z, q[0], q[1], false);
        const dv = gameStep(x, z, q[0], q[1], true);
        if (base.moved >= 0.001 && !dv.rejected) continue;
        const ideal = idealSlide(x, z, d.x / dl, d.z / dl, stepLen);
        if (!ideal || ideal.len < 0.2) continue;
        const expected = stepLen * ideal.len;
        let mode: Hit["mode"] | null = null;
        if (base.moved < 0.001 && expected > 0.01) mode = "resolver";
        else if (dv.rejected && expected > 0.01) mode = "legalReject";
        if (!mode) continue;
        bandStats[c.id].stuck++;
        bandStats[c.id].offs.push(round(o, 3));
        const nb = BOX_COLLIDERS.find((b) => Math.hypot(x - b.x, z - b.z) < Math.hypot(b.hw, b.hd) + 1.5);
        hits.push({ curve: c.id, x: round(x), z: round(z), off: round(o, 3), dirDeg: round((a * 180) / Math.PI, 2), idealDeg: ideal.deg, mode, nearBox: nb?.kind ?? null });
      }
    }
  }
}
const summary = Object.entries(bandStats).map(([id, s]) => {
  const offs = [...new Set(s.offs)].sort((a, b) => a - b);
  const hs = hits.filter((h) => h.curve === id);
  const xs = hs.map((h) => h.x), zs = hs.map((h) => h.z);
  return { id, tested: s.tested, stuck: s.stuck, stuckPct: s.tested ? round((100 * s.stuck) / s.tested, 3) : 0, offRange: offs.length ? [offs[0], offs.at(-1)] : null, x: xs.length ? [xs.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b))] : null, z: zs.length ? [zs.reduce((a, b) => Math.min(a, b)), zs.reduce((a, b) => Math.max(a, b))] : null, dirs: [...new Set(hs.map((h) => h.dirDeg))].length, modes: { resolver: hs.filter((h) => h.mode === "resolver").length, legalReject: hs.filter((h) => h.mode === "legalReject").length } };
});
writeFileSync(out, JSON.stringify({ tested, hits: hits.length, summary, hitsSample: hits.filter((_, i) => i % Math.max(1, Math.floor(hits.length / 3000)) === 0) }, null, 1));
console.log(`tested(steps) ${tested}  stuck ${hits.length}`);
for (const s of summary) console.log(`${s.id.padEnd(22)} tested ${String(s.tested).padStart(8)} stuck ${String(s.stuck).padStart(6)} (${s.stuckPct}%) off ${JSON.stringify(s.offRange)} x ${JSON.stringify(s.x)} z ${JSON.stringify(s.z)} dirs ${s.dirs} ${JSON.stringify(s.modes)}`);
