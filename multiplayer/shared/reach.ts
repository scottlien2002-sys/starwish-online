/**
 * Stage 8.7R3：攻擊的高度與場景阻隔判斷（伺服器權威；純邏輯，客戶端之後也可以用同一份做預測提示）。
 *
 * 高度一律來自伺服器的地形（MapAuthority.ground：B 的垃圾場含橋面、平台；原野是 A 的地形），不採用客戶端回報。
 * 伺服器只記錄水平位置，所以「角色高度」＝所在位置的站立高度；技能位移（跳斬）期間的命中在落地點結算。
 *
 * 判斷順序：
 * 1. 同一層：沿著兩點連線每 0.25 m 取地面高度。每一小段的高低差都在「走得過去」的範圍內
 *    （與 B 的移動規則相同：max(0.35 m, 距離 × tan35° × 1.15)）→ 同一層。合法的斜坡、階梯、相鄰小高低差都算同一層。
 * 2. 不同層（中間有懸崖、橋邊、平台邊）：兩人站立高度差超過這類攻擊的容許值 → height（不能打）。
 * 3. 地形視線：攻擊者眼睛高度到目標身體中心的直線，被中間的地面（橋面、山脊）擋住 → los_terrain。
 * 4. 碰撞視線：直線穿過地圖標記的阻隔物（牆、廠房、地標、柱子）→ los_wall。樹木、小道具不擋（維持原野現有戰鬥）。
 *
 * ⚠ 容許值與高度是測試參數（provisional），正式值由 A 定案。
 */

/**
 * 阻隔物。top（選填，Stage 8.8 預留）：頂部的絕對高度（公尺）。
 * - 沒有 top：當成「高到一定會擋住」（目前 B 的碰撞資料都沒有高度）
 * - 有 top：攻擊視線在穿過它的那一段高於 top＋0.1 m 時不算擋住（例如矮的輸送帶、矮牆）
 */
export type Occluder =
  | { kind: "circle"; x: number; z: number; r: number; id?: string; top?: number }
  | { kind: "box"; x: number; z: number; hx: number; hz: number; rot: number; id?: string; top?: number };

/**
 * 攻擊類別：
 * - melee：普通攻擊、近戰單體／近戰技能
 * - area：以施放者或落點為中心的範圍（旋風斬、扇形、星隕落點到周圍目標）
 * - ranged：投射物、以遠方目標為中心的施放（魔法彈、星隕：施放者→目標）
 * - jump：帶跳躍的技能（跳斬；伺服器的技能位移，不是玩家自由跳躍）
 * - monster：怪物一般攻擊
 * - boss：Boss 範圍技能
 * - support：輔助技能對友方（補血；Stage 8.8）——不能跨樓層、穿牆生效；斜坡、階梯照常（同一層判斷）。對自己不檢查
 */
export type ReachKind = "melee" | "area" | "ranged" | "jump" | "monster" | "boss" | "support";

export const REACH_TEST_RULES = {
  provisional: true as const,
  note: "Stage 8.7R3 攻擊高度／視線判斷的測試參數（D）；正式值由 A 定案",
  /** 沿連線取樣間距（公尺） */
  sampleStep: 0.25,
  /** 「走得過去」的一步高低差（與 B 的 resolveMove 相同） */
  maxSlopeDeg: 35,
  stepMin: 0.35,
  stepMul: 1.15,
  /** 不同層時允許的站立高度差（公尺） */
  floorTolerance: { melee: 0.8, area: 0.8, ranged: 1.6, jump: 2.2, monster: 0.8, boss: 1.0, support: 0.8 } as Record<ReachKind, number>,
  /** 視線：攻擊者眼睛高度、目標身體中心高度、地面要高出直線多少才算擋住（公尺） */
  eyeHeight: 1.2,
  targetHeight: 0.9,
  losMargin: 0.3,
  /** 兩端各留多少距離不檢查地形視線（腳邊的小起伏不算） */
  losEndSkip: 0.5,
  /** 哪些類別檢查地形視線、碰撞視線 */
  terrainLos: { melee: true, area: true, ranged: true, jump: true, monster: true, boss: true, support: true } as Record<ReachKind, boolean>,
  wallLos: { melee: true, area: true, ranged: true, jump: true, monster: true, boss: true, support: true } as Record<ReachKind, boolean>,
};
export type ReachRules = typeof REACH_TEST_RULES;

export interface ReachWorld {
  ground(x: number, z: number): number;
  readonly occluders?: readonly Occluder[];
}
export interface XZ {
  x: number;
  z: number;
}
export type ReachWhy = "height" | "los_terrain" | "los_wall";
export type ReachResult =
  | { ok: true; dh: number; sameFloor: boolean }
  | { ok: false; why: ReachWhy; dh: number; sameFloor: boolean; by?: string };

/** 兩點是否在同一層（地面連續、每一小段都走得過去） */
export function sameFloor(w: ReachWorld, a: XZ, b: XZ, rules: ReachRules = REACH_TEST_RULES): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  if (d < 1e-6) return true;
  const n = Math.max(1, Math.ceil(d / rules.sampleStep));
  const ds = d / n;
  const lim = Math.max(rules.stepMin, ds * Math.tan((rules.maxSlopeDeg * Math.PI) / 180) * rules.stepMul);
  let prev = w.ground(a.x, a.z);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const h = w.ground(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    if (Math.abs(h - prev) > lim) return false;
    prev = h;
  }
  return true;
}

/**
 * 直線（線段 a→b）是否穿過阻隔物；兩端點本身在阻隔物裡（例如怪物貼著牆）時不算這個阻隔物。
 * line（選填）：視線兩端的高度 [a, b]；阻隔物有 top 時，用它判斷視線是不是從上面越過。
 */
export function wallBetween(occ: readonly Occluder[] | undefined, a: XZ, b: XZ, line?: [number, number]): Occluder | null {
  const over = (o: Occluder, t0: number, t1: number): boolean => {
    if (o.top === undefined || !line) return false;
    // 穿過阻隔物那一段（參數 t0～t1）的視線最低點
    const lo = Math.min(line[0] + (line[1] - line[0]) * t0, line[0] + (line[1] - line[0]) * t1);
    return lo > o.top + 0.1;
  };
  if (!occ || occ.length === 0) return null;
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minZ = Math.min(a.z, b.z);
  const maxZ = Math.max(a.z, b.z);
  for (const o of occ) {
    const bound = o.kind === "circle" ? o.r : Math.hypot(o.hx, o.hz);
    if (o.x + bound < minX || o.x - bound > maxX || o.z + bound < minZ || o.z - bound > maxZ) continue;
    if (o.kind === "circle") {
      if (Math.hypot(a.x - o.x, a.z - o.z) < o.r || Math.hypot(b.x - o.x, b.z - o.z) < o.r) continue;
      if (segPointDist(a, b, o) < o.r) {
        const tc = segParam(a, b, o);
        const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const half = o.r / L;
        if (!over(o, Math.max(0, tc - half), Math.min(1, tc + half))) return o;
      }
    } else {
      const co = Math.cos(o.rot);
      const si = Math.sin(o.rot);
      const la = { x: (a.x - o.x) * co + (a.z - o.z) * si, z: -(a.x - o.x) * si + (a.z - o.z) * co };
      const lb = { x: (b.x - o.x) * co + (b.z - o.z) * si, z: -(b.x - o.x) * si + (b.z - o.z) * co };
      const inA = Math.abs(la.x) < o.hx && Math.abs(la.z) < o.hz;
      const inB = Math.abs(lb.x) < o.hx && Math.abs(lb.z) < o.hz;
      if (inA || inB) continue;
      const span = segAabbSpan(la, lb, o.hx, o.hz);
      if (span && !over(o, span[0], span[1])) return o;
    }
  }
  return null;
}

function segPointDist(a: XZ, b: XZ, p: XZ): number {
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const L2 = vx * vx + vz * vz;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / L2)) : 0;
  return Math.hypot(a.x + vx * t - p.x, a.z + vz * t - p.z);
}

function segParam(a: XZ, b: XZ, p: XZ): number {
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const L2 = vx * vx + vz * vz;
  return L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / L2)) : 0;
}

/** 線段與軸對齊矩形 [-hx,hx]×[-hz,hz] 相交的參數區間（slab 測試）；不相交＝null */
function segAabbSpan(a: XZ, b: XZ, hx: number, hz: number): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const [p, d, h] of [
    [a.x, dx, hx],
    [a.z, dz, hz],
  ] as const) {
    if (Math.abs(d) < 1e-12) {
      if (p < -h || p > h) return null;
      continue;
    }
    let u0 = (-h - p) / d;
    let u1 = (h - p) / d;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0);
    t1 = Math.min(t1, u1);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

/** 地形是否擋住 a 的眼睛到 b 的身體中心 */
export function terrainBlocks(w: ReachWorld, a: XZ, b: XZ, rules: ReachRules = REACH_TEST_RULES): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  if (d <= rules.losEndSkip * 2) return false;
  const ya = w.ground(a.x, a.z) + rules.eyeHeight;
  const yb = w.ground(b.x, b.z) + rules.targetHeight;
  const n = Math.max(2, Math.ceil(d / rules.sampleStep));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const s = t * d;
    if (s < rules.losEndSkip || d - s < rules.losEndSkip) continue;
    const g = w.ground(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    if (g > ya + (yb - ya) * t - rules.losMargin) return true;
  }
  return false;
}

/** a（攻擊者或範圍中心）能不能打到 b */
export function reach(w: ReachWorld, a: XZ, b: XZ, kind: ReachKind, rules: ReachRules = REACH_TEST_RULES): ReachResult {
  const dh = Math.abs(w.ground(b.x, b.z) - w.ground(a.x, a.z));
  const same = sameFloor(w, a, b, rules);
  if (!same && dh > rules.floorTolerance[kind]) return { ok: false, why: "height", dh, sameFloor: false };
  if (rules.terrainLos[kind] && terrainBlocks(w, a, b, rules)) return { ok: false, why: "los_terrain", dh, sameFloor: same };
  if (rules.wallLos[kind]) {
    const line: [number, number] = [w.ground(a.x, a.z) + rules.eyeHeight, w.ground(b.x, b.z) + rules.targetHeight];
    const o = wallBetween(w.occluders, a, b, line);
    if (o) return { ok: false, why: "los_wall", dh, sameFloor: same, ...(o.id ? { by: o.id } : {}) };
  }
  return { ok: true, dh, sameFloor: same };
}
