// Stage 8.8-P3-B 星芽村建築轉角碰撞專項診斷（Claude B，只讀，不改任何遊戲／伺服器程式）
//
// 用遊戲本體的碰撞解算（src/maps/village/layout.ts：moveVillage／resolveVillageMove／standable，伺服器 maps.ts 也用同一份），
// 對每一個碰撞物的邊、轉角、碰撞物之間的窄縫、高台邊緣，用 64 個搖桿方向（經過協定 quantizeDir 量化）各走一步，
// 找出「卡死點」：解算結果 0 移動（或被 D 的 legal 檢查擋成 0 移動），但幾何上沿牆滑動是可行的。
//
// 「幾何上可行」的參考判定（和遊戲解算無關）：
//   取起點附近所有接觸面（距離 < 半徑 + 2 mm）的法線，把搖桿方向反覆投影掉朝向牆內的分量；
//   投影後剩餘長度 ≥ 0.2 倍，且沿剩餘方向走 1 cm、2 cm 的點都 standable 且高度差 ≤ MAX_STEP，才算「應該能滑」。
//   內轉角（兩面牆夾住、方向朝角落）投影後長度 ≈ 0，屬於正常停止，不算卡死。
//
// 用法：node tools/diag/village-corner/scan.mts [輸出 JSON]
import { writeFileSync } from "node:fs";
import { BOX_COLLIDERS, CIRCLE_COLLIDERS, PLAYER_RADIUS, MAX_STEP, WALK_RADIUS, standable, groundHeight, pushOut, inBounds, moveVillage, resolveVillageMove, type BoxCollider } from "../../../src/maps/village/layout.ts";
import { quantizeDir, dequantizeDir } from "../../../multiplayer/shared/protocol.ts";
import { moveVillageCandidate } from "./candidate.ts";
import { applyForgeFixForDiag } from "./forge-fix.ts";
if (process.env.VC_FORGE_FIX === "1") applyForgeFixForDiag();
const MOVE = process.env.VC_SOLVER === "cand" ? moveVillageCandidate : moveVillage;
import { MOVE_SPEED, STEP } from "../../../multiplayer/shared/constants.ts";

const R = PLAYER_RADIUS;
const DIRS = 64;
const out = process.argv[2] ?? "village-corner-scan.json";

// ---------- 幾何工具 ----------
function boxLocal(b: BoxCollider, x: number, z: number) {
  const c = Math.cos(b.rot), s = Math.sin(b.rot), dx = x - b.x, dz = z - b.z;
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}
function boxWorldVec(b: BoxCollider, vx: number, vz: number) {
  const c = Math.cos(b.rot), s = Math.sin(b.rot);
  return { x: vx * c + vz * s, z: -vx * s + vz * c };
}
function boxWorld(b: BoxCollider, lx: number, lz: number) {
  const v = boxWorldVec(b, lx, lz);
  return { x: b.x + v.x, z: b.z + v.z };
}
type Contact = { id: string; nx: number; nz: number; d: number };
/** 起點周圍的接觸面（距離 < R + tol）：回傳由牆指向角色的法線 */
function contacts(x: number, z: number, tol = 0.002): Contact[] {
  const cs: Contact[] = [];
  for (const c of CIRCLE_COLLIDERS) {
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    if (d - c.r < R + tol && d > 1e-9) cs.push({ id: c.kind, nx: dx / d, nz: dz / d, d: d - c.r });
  }
  for (const b of BOX_COLLIDERS) {
    const l = boxLocal(b, x, z);
    const cx = Math.max(-b.hw, Math.min(b.hw, l.lx)), cz = Math.max(-b.hd, Math.min(b.hd, l.lz));
    const dx = l.lx - cx, dz = l.lz - cz, d = Math.hypot(dx, dz);
    if (d < R + tol && d > 1e-9) { const n = boxWorldVec(b, dx / d, dz / d); cs.push({ id: b.kind, nx: n.x, nz: n.z, d }); }
  }
  // 可走範圍外緣（WALK_RADIUS 圓）
  const r = Math.hypot(x, z);
  if (r > WALK_RADIUS - tol) cs.push({ id: "walkRadius", nx: -x / r, nz: -z / r, d: WALK_RADIUS - r });
  return cs;
}
const okStand = (x0: number, z0: number, x: number, z: number) => standable(x, z) && Math.abs(groundHeight(x, z) - groundHeight(x0, z0)) <= MAX_STEP;
/** 參考判定：沿牆滑動在幾何上是否可行；回傳滑動方向（單位向量）或 null */
function idealSlide(x: number, z: number, ux: number, uz: number): { x: number; z: number; len: number } | null {
  const cs = contacts(x, z);
  let vx = ux, vz = uz;
  for (let it = 0; it < 8; it++) {
    let changed = false;
    for (const c of cs) {
      const dot = vx * c.nx + vz * c.nz;
      if (dot < -1e-9) { vx -= dot * c.nx; vz -= dot * c.nz; changed = true; }
    }
    if (!changed) break;
  }
  const len = Math.hypot(vx, vz);
  if (len < 0.2) return null;
  const tx = vx / len, tz = vz / len;
  // 沿滑動方向（稍微離牆 0.5 mm，避免數值剛好在邊界）走 1、2 cm 都要能站
  let ax = 0, az = 0;
  for (const c of cs) { ax += c.nx; az += c.nz; }
  const al = Math.hypot(ax, az) || 1;
  for (const s of [0.01, 0.02]) {
    const px = x + tx * s + (ax / al) * 0.0005, pz = z + tz * s + (az / al) * 0.0005;
    if (!okStand(x, z, px, pz)) return null;
  }
  return { x: tx, z: tz, len };
}

// ---------- 遊戲的單步（與 multiplayer/shared/sim.ts stepMove 相同；D 版多一個 legal 檢查） ----------
function gameStep(x: number, z: number, qx: number, qz: number, withLegal: boolean) {
  const d = dequantizeDir(qx, qz);
  const amt = Math.min(1, Math.hypot(d.x, d.z));
  const ux = d.x / amt, uz = d.z / amt, dist = MOVE_SPEED * amt * STEP;
  let r = MOVE(x, z, x + ux * dist, z + uz * dist);
  let rejected = false;
  if (withLegal && !standable(r.x, r.z) && standable(x, z)) { r = { x, z, blocked: true }; rejected = true; }
  return { x: r.x, z: r.z, moved: Math.hypot(r.x - x, r.z - z), rejected, ux, uz, dist };
}

/** 解釋一個 0.1 m 子步為什麼沒有移動：full／只走 X／只走 Z 各自的結果 */
function explain(x0: number, z0: number, x1: number, z1: number) {
  const h0 = groundHeight(x0, z0);
  const why = (x: number, z: number) => {
    const p = pushOut(x, z, R);
    const reasons: string[] = [];
    if (!inBounds(p.x, p.z)) reasons.push("outOfBounds");
    if (Math.abs(groundHeight(p.x, p.z) - h0) > MAX_STEP) reasons.push(`height ${groundHeight(p.x, p.z).toFixed(2)} vs ${h0.toFixed(2)}`);
    if (!standable(p.x, p.z)) reasons.push("pushOutNotStandable");
    return { p: [round(p.x), round(p.z)], back: Math.hypot(p.x - x0, p.z - z0) < 1e-6, reasons };
  };
  return { full: why(x1, z1), onlyX: why(x1, z0), onlyZ: why(x0, z1), resolved: resolveVillageMove(x0, z0, x1, z1) };
}
const round = (v: number, n = 4) => Math.round(v * 10 ** n) / 10 ** n;

// ---------- 取樣起點：每個碰撞物外圍（距離 R + δ），每 1 cm 一點 ----------
type Sample = { x: number; z: number; obj: string; part: string };
const samples: Sample[] = [];
const DELTAS = [0.0002, 0.003, 0.012];
for (const b of BOX_COLLIDERS) {
  for (const dl of DELTAS) {
    const off = R + dl;
    // 四條邊（不含轉角圓弧）＋四個轉角圓弧
    const edges: [number, number, number, number, string][] = [
      [-b.hw, -b.hd - off, b.hw, -b.hd - off, "edge-z"], [b.hw + off, -b.hd, b.hw + off, b.hd, "edge+x"],
      [b.hw, b.hd + off, -b.hw, b.hd + off, "edge+z"], [-b.hw - off, b.hd, -b.hw - off, -b.hd, "edge-x"],
    ];
    for (const [ax, az, bx, bz, part] of edges) {
      const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 0.01);
      for (let i = 0; i <= n; i++) { const t = i / n; const w = boxWorld(b, ax + (bx - ax) * t, az + (bz - az) * t); samples.push({ x: w.x, z: w.z, obj: b.kind, part }); }
    }
    for (const [sx, sz, a0] of [[1, -1, -Math.PI / 2], [1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI]] as const) {
      const n = Math.ceil((Math.PI / 2) * off / 0.005);
      for (let i = 0; i <= n; i++) {
        const a = a0 + (i / n) * (Math.PI / 2);
        const w = boxWorld(b, sx * b.hw + Math.cos(a) * off, sz * b.hd + Math.sin(a) * off);
        samples.push({ x: w.x, z: w.z, obj: b.kind, part: `corner${sx > 0 ? "+" : "-"}x${sz > 0 ? "+" : "-"}z` });
      }
    }
  }
}
for (const c of CIRCLE_COLLIDERS) {
  for (const dl of DELTAS) {
    const off = c.r + R + dl, n = Math.ceil((2 * Math.PI * off) / 0.01);
    for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI; samples.push({ x: c.x + Math.cos(a) * off, z: c.z + Math.sin(a) * off, obj: c.kind, part: "ring" }); }
  }
}

// ---------- 掃描 ----------
type Hit = { obj: string; part: string; x: number; z: number; dirDeg: number; q: [number, number]; ideal: [number, number]; idealLen: number; mode: "resolver" | "legalReject"; contacts: string[]; explain?: unknown; neighborMoves: number };
const hits: Hit[] = [];
let tested = 0;
for (const s of samples) {
  if (!standable(s.x, s.z)) continue;
  for (let k = 0; k < DIRS; k++) {
    const a = (k / DIRS) * Math.PI * 2;
    const q = quantizeDir(Math.cos(a), Math.sin(a));
    const d = dequantizeDir(q[0], q[1]);
    const dl = Math.hypot(d.x, d.z);
    const ideal = idealSlide(s.x, s.z, d.x / dl, d.z / dl);
    if (!ideal) continue;
    tested++;
    const base = gameStep(s.x, s.z, q[0], q[1], false);
    const dVer = gameStep(s.x, s.z, q[0], q[1], true);
    const expected = MOVE_SPEED * STEP * ideal.len;
    let mode: Hit["mode"] | null = null;
    if (base.moved < 0.001 && expected > 0.01) mode = "resolver";
    else if (dVer.rejected && expected > 0.01) mode = "legalReject";
    if (!mode) continue;
    // 1 cm 外的鄰近點同方向能不能走（判斷是不是「很窄的卡死點」）
    const cs = contacts(s.x, s.z);
    hits.push({
      obj: s.obj, part: s.part, x: round(s.x), z: round(s.z), dirDeg: round((a * 180) / Math.PI, 2), q, ideal: [round(ideal.x, 3), round(ideal.z, 3)], idealLen: round(ideal.len, 3), mode,
      contacts: cs.map((c) => `${c.id}(${round(c.d - R, 4)})`), neighborMoves: 0,
      explain: explain(s.x, s.z, s.x + base.ux * Math.min(0.1, base.dist), s.z + base.uz * Math.min(0.1, base.dist)),
    });
  }
}
// ---------- 整理成群組（同一物件、同一部位、位置相近 → 一個卡死區） ----------
type Group = { obj: string; part: string; mode: string; n: number; x0: number; x1: number; z0: number; z1: number; dirs: number[]; reasons: Record<string, number>; contacts: Record<string, number>; example: Hit };
const groups: Group[] = [];
for (const h of hits) {
  let g = groups.find((g) => g.obj === h.obj && g.part === h.part && g.mode === h.mode && h.x >= g.x0 - 0.05 && h.x <= g.x1 + 0.05 && h.z >= g.z0 - 0.05 && h.z <= g.z1 + 0.05);
  if (!g) { g = { obj: h.obj, part: h.part, mode: h.mode, n: 0, x0: h.x, x1: h.x, z0: h.z, z1: h.z, dirs: [], reasons: {}, contacts: {}, example: h }; groups.push(g); }
  g.n++; g.x0 = Math.min(g.x0, h.x); g.x1 = Math.max(g.x1, h.x); g.z0 = Math.min(g.z0, h.z); g.z1 = Math.max(g.z1, h.z);
  if (!g.dirs.includes(h.dirDeg)) g.dirs.push(h.dirDeg);
  const e = h.explain as any;
  const key = `full:${e.full.reasons.join("+") || (e.full.back ? "pushedBack" : "ok")}|X:${e.onlyX.reasons.join("+") || (e.onlyX.back ? "pushedBack" : "ok")}|Z:${e.onlyZ.reasons.join("+") || (e.onlyZ.back ? "pushedBack" : "ok")}`;
  g.reasons[key] = (g.reasons[key] ?? 0) + 1;
  for (const c of h.contacts) { const id = c.replace(/\(.*$/, ""); g.contacts[id] = (g.contacts[id] ?? 0) + 1; }
}
groups.sort((a, b) => b.n - a.n);
writeFileSync(out, JSON.stringify({ samples: samples.length, tested, hits: hits.length, groups, hitsSample: hits.slice(0, 400) }, null, 1));
console.log(`samples ${samples.length}  tested(slide-possible) ${tested}  stuck ${hits.length}  groups ${groups.length}`);
for (const g of groups.slice(0, 40)) console.log(`${g.mode.padEnd(11)} ${g.obj.padEnd(20)} ${g.part.padEnd(11)} n=${String(g.n).padStart(4)} x[${g.x0},${g.x1}] z[${g.z0},${g.z1}] dirs=${g.dirs.length} ${JSON.stringify(g.reasons)} ${JSON.stringify(g.contacts)}`);
