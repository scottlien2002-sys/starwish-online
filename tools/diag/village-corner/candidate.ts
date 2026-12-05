// Stage 8.8-P3-B 修正候選（只在診斷分支；沒有接進遊戲或伺服器，src/maps/village/layout.ts 未修改）
//
// 碰撞資料（建築、鍛造台、告示板、圓形碰撞、高台、石階）、移動速度、碰撞半徑全部不變；只改「被擋住時怎麼滑」。
// 變體（環境變數 VC_CAND，逗號分隔；預設 "proj"）：
//   legal：每個嘗試位置也要 standable（推出後不在其他碰撞物裡）。針對鍛造台與鐵匠鋪之間的窄縫。
//   rot  ：三種都失敗時，搖桿方向左右轉 15°～75°（長度 × cos θ），取前進最多者。←第一版，實測讓分歧變多，保留做對照。
//   proj ：整步被「高度差」擋住時，改沿斷崖邊的切線滑（步長投影到切線，和撞牆時 pushOut 的滑動同一種連續行為）。
//          斷崖邊用解析的法線：高台兩條端邊（bearing 281°、44° 的半徑線）、高台內弧 r 23（石階開口除外）、外弧 r 49、石階兩側。
// 投影後的長度 ≤ 原步長（不會變快），正對斷崖時投影 ≈ 0（照舊停下），仍經過同一個 tryAt（範圍、高度差、碰撞推出）。
import { pushOut, inBounds, groundHeight, standable, MAX_STEP, PLAYER_RADIUS, PLATFORM, STAIRS, STAIR_FROM, STAIR_WIDTH, WALK_RADIUS } from "../../../src/maps/village/layout.ts";

const FLAGS = new Set((process.env.VC_CAND ?? "proj").split(",").filter(Boolean));
const ROT_DEG = [15, 30, 45, 60, 75];
const rad = (d: number) => (d * Math.PI) / 180;
const inArc = (b: number) => { const s = (PLATFORM.to - PLATFORM.from + 360) % 360; return (b - PLATFORM.from + 360) % 360 <= s; };
const bearingOf = (x: number, z: number) => ((((Math.atan2(x, z) * 180) / Math.PI) % 360) + 360) % 360;
/** 石階側邊在這個 along 的高度（側邊外是地面 0）→ 高度差超過 MAX_STEP 才算斷崖 */
const stairH = (along: number) => (PLATFORM.height * (along - STAIR_FROM)) / (PLATFORM.r0 - STAIR_FROM);

/** 點附近（≤ maxD）的斷崖邊：回傳最近一條的單位法線（指向點這一側）與距離 */
export function nearestCliff(x: number, z: number, maxD: number): { nx: number; nz: number; d: number; id: string } | null {
  let best: { nx: number; nz: number; d: number; id: string } | null = null;
  const consider = (nx: number, nz: number, d: number, id: string) => { if (d <= maxD && (!best || d < best.d)) best = { nx, nz, d, id }; };
  const r = Math.hypot(x, z);
  // 高台端邊（半徑線）
  for (const B of [PLATFORM.from, PLATFORM.to]) {
    const dx = Math.sin(rad(B)), dz = Math.cos(rad(B));
    const along = x * dx + z * dz, side = x * dz - z * dx;
    if (along >= PLATFORM.r0 - maxD && along <= PLATFORM.r1 + maxD) { const sg = side >= 0 ? 1 : -1; consider(dz * sg, -dx * sg, Math.abs(side), `edge${B}`); }
  }
  // 高台內外弧（在高台角度範圍內）
  if (r > 1e-6 && inArc(bearingOf(x, z))) {
    const ux = x / r, uz = z / r;
    for (const R0 of [PLATFORM.r0, PLATFORM.r1]) {
      if (R0 === PLATFORM.r0) {
        // 石階開口：內弧在石階寬度內沒有斷崖
        const open = STAIRS.some((s) => { const dx = Math.sin(rad(s)), dz = Math.cos(rad(s)); return Math.abs(x * dz - z * dx) <= STAIR_WIDTH / 2 && x * dx + z * dz > 0; });
        if (open) continue;
      }
      const sg = r >= R0 ? 1 : -1;
      consider(ux * sg, uz * sg, Math.abs(r - R0), `arc${R0}`);
    }
  }
  // 石階側邊
  for (const s of STAIRS) {
    const dx = Math.sin(rad(s)), dz = Math.cos(rad(s));
    const along = x * dx + z * dz, side = x * dz - z * dx;
    if (along < STAIR_FROM || along > PLATFORM.r0 || stairH(along) <= MAX_STEP * 0.5) continue;
    for (const S of [-STAIR_WIDTH / 2, STAIR_WIDTH / 2]) {
      const sg = side >= S ? 1 : -1;
      consider(dz * sg, -dx * sg, Math.abs(side - S), `stair${s}`);
    }
  }
  // 可走範圍外緣
  if (r > 1e-6) consider(-x / r, -z / r, Math.abs(WALK_RADIUS - r), "walkR");
  return best;
}

export function resolveVillageMoveCandidate(x0: number, z0: number, x1: number, z1: number, radius = PLAYER_RADIUS): { x: number; z: number; blocked: boolean } {
  const h0 = groundHeight(x0, z0);
  let heightBlocked = false;
  const tryAt = (x: number, z: number): { x: number; z: number } | null => {
    const p = pushOut(x, z, radius);
    if (!inBounds(p.x, p.z)) { heightBlocked = true; return null; }
    if (Math.abs(groundHeight(p.x, p.z) - h0) > MAX_STEP) { heightBlocked = true; return null; }
    if (FLAGS.has("legal") && !standable(p.x, p.z, radius)) return null;
    return p;
  };
  const full = tryAt(x1, z1);
  if (full) return { ...full, blocked: false };
  const fullHeight = heightBlocked;
  const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
  if (FLAGS.has("proj") && fullHeight && L > 1e-9) {
    // 被斷崖擋住：步長投影到斷崖切線（連續，與撞牆滑動同一種行為）
    // 用起點找最近的斷崖邊（步長中點可能已經跨過邊界）。投影只需要法線方向，不需要正負號。
    const c = nearestCliff(x0, z0, L + 0.05);
    if (c) {
      const dot = dx * c.nx + dz * c.nz;
      const vx = dx - dot * c.nx, vz = dz - dot * c.nz;
      if (Math.hypot(vx, vz) > 1e-6) {
        // 往起點這一側多留 0.1 mm，避免剛好落在邊界上（兩個方向都試，取能站的）
        for (const sg of [1, -1]) {
          const p = tryAt(x0 + vx + c.nx * sg * 1e-4, z0 + vz + c.nz * sg * 1e-4);
          if (p) return { ...p, blocked: true };
        }
      }
    }
  }
  const sx = tryAt(x1, z0);
  const sz = tryAt(x0, z1);
  if (sx && sz) return Math.abs(x1 - x0) >= Math.abs(z1 - z0) ? { ...sx, blocked: true } : { ...sz, blocked: true };
  if (sx) return { ...sx, blocked: true };
  if (sz) return { ...sz, blocked: true };
  if (FLAGS.has("rot") && L > 1e-9) {
    const ux = dx / L, uz = dz / L;
    let best: { x: number; z: number; gain: number } | null = null;
    for (const deg of ROT_DEG) {
      const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
      for (const sg of [1, -1]) {
        const rx = ux * c - uz * s * sg, rz = ux * s * sg + uz * c;
        const p = tryAt(x0 + rx * L * c, z0 + rz * L * c);
        if (!p) continue;
        const gain = (p.x - x0) * ux + (p.z - z0) * uz;
        if (gain > 1e-4 && (!best || gain > best.gain)) best = { ...p, gain };
      }
      if (best) break;
    }
    if (best) return { x: best.x, z: best.z, blocked: true };
  }
  return { x: x0, z: z0, blocked: true };
}

export function moveVillageCandidate(x0: number, z0: number, x1: number, z1: number, radius = PLAYER_RADIUS): { x: number; z: number; blocked: boolean } {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.1));
  let x = x0, z = z0, blocked = false;
  const sx = (x1 - x0) / n, sz = (z1 - z0) / n;
  for (let i = 1; i <= n; i++) {
    const r = resolveVillageMoveCandidate(x, z, x + sx, z + sz, radius);
    blocked ||= r.blocked;
    x = r.x;
    z = r.z;
  }
  return { x, z, blocked };
}
