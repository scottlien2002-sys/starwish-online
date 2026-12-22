/**
 * 星芽村 E2E 走法的路線規劃（Stage 9.2x-2(a)，2026-12-23；純邏輯，不需要瀏覽器）。
 *
 * 為什麼需要：E2E 原本的走法是「直線走向目標＋3 秒沒進展就往側邊走 0.9 秒」。從北側高台直線走向南門時，
 * 會在斜向的高台邊緣 (14.5～16.0, 16.6～17.8) 來回卡住（P3 compat run 50870968319、51028380396 都停在 (14.63, 17.76)）。
 * 這是測試走法的問題：遊戲的移動規則在斜向邊緣「X、Z 兩個單軸都被擋就不動」，前端與伺服器算出一樣的結果。
 *
 * 做法：用遊戲自己的移動規則（moveVillage／resolveVillageMove，和前端、伺服器同一個函式）在 0.5 m 格點上
 * 由目標往外算最短路徑，再把路徑拉直成幾個繞行點（例如 石階頂 → 石階底 → 南門）。不改遊戲規則、不改碰撞資料。
 * 走的每一步仍然由遊戲決定；這裡只決定「搖桿往哪裡推」。
 */
import { resolveVillageMove, WALK_RADIUS } from "../../src/maps/village/layout.ts";

const CELL = 0.5;
const HALF = Math.ceil((WALK_RADIUS + 1) / CELL);
const N = HALF * 2 + 1;
const idx = (i: number, j: number): number => (j + HALF) * N + (i + HALF);
const NEI: readonly (readonly [number, number, number])[] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

/** 從 a 直線走到 b（每步 0.1 m）：全程沒有被擋、沒有被碰撞物推開，並且真的到達 b */
export function clearLine(ax: number, az: number, bx: number, bz: number): boolean {
  const d = Math.hypot(bx - ax, bz - az);
  if (d < 1e-6) return true;
  const n = Math.max(1, Math.ceil(d / 0.1));
  const sx = (bx - ax) / n;
  const sz = (bz - az) / n;
  let x = ax;
  let z = az;
  for (let k = 1; k <= n; k++) {
    const r = resolveVillageMove(x, z, x + sx, z + sz);
    if (r.blocked) return false;
    // 被碰撞物推開（pushOut）不算被擋，但會偏離直線：偏離超過 2 cm 就不當成「直線可走」
    if (Math.hypot(r.x - (ax + sx * k), r.z - (az + sz * k)) > 0.02) return false;
    x = r.x;
    z = r.z;
  }
  return true;
}

/** 直線可走，而且左右各平移 margin 公尺的平行線也可走（實際走的時候不會剛好踩在規劃的線上） */
export function clearCorridor(ax: number, az: number, bx: number, bz: number, margin: number): boolean {
  if (!clearLine(ax, az, bx, bz)) return false;
  const d = Math.hypot(bx - ax, bz - az);
  if (d < 1e-6 || margin <= 0) return true;
  const nx = (-(bz - az) / d) * margin;
  const nz = ((bx - ax) / d) * margin;
  // 平行線的起點要能從 a 直接走到（否則那一側本來就是牆或邊緣）
  return (
    clearLine(ax, az, ax + nx, az + nz) && clearLine(ax + nx, az + nz, bx + nx, bz + nz) &&
    clearLine(ax, az, ax - nx, az - nz) && clearLine(ax - nx, az - nz, bx - nx, bz - nz)
  );
}

interface Field { dist: Float64Array; next: Int32Array; ti: number; tj: number }
const fields = new Map<string, Field>();

/** 由目標格往外的最短距離場（Dijkstra；相鄰兩格要「來回都直線可走」才相連） */
function fieldTo(tx: number, tz: number): Field {
  const ti = Math.round(tx / CELL);
  const tj = Math.round(tz / CELL);
  const key = `${ti},${tj}`;
  const hit = fields.get(key);
  if (hit) return hit;
  const dist = new Float64Array(N * N).fill(Infinity);
  const next = new Int32Array(N * N).fill(-1);
  // 二元堆（[距離, 格子]）
  const heap: [number, number][] = [];
  const push = (d: number, c: number): void => {
    heap.push([d, c]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p]![0] <= heap[k]![0]) break;
      [heap[p], heap[k]] = [heap[k]!, heap[p]!];
      k = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = k * 2 + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k]!, heap[m]!];
        k = m;
      }
    }
    return top;
  };
  dist[idx(ti, tj)] = 0;
  push(0, idx(ti, tj));
  while (heap.length > 0) {
    const [d, c] = pop();
    if (d > dist[c]!) continue;
    const i = (c % N) - HALF;
    const j = Math.floor(c / N) - HALF;
    for (const [di, dj, w] of NEI) {
      const ni = i + di;
      const nj = j + dj;
      if (Math.abs(ni) > HALF || Math.abs(nj) > HALF) continue;
      const nc = idx(ni, nj);
      const nd = d + w * CELL;
      if (nd >= dist[nc]!) continue;
      // 之後是從 n 走向 c：兩個方向都檢查，確保格點之間真的走得過去
      if (!clearLine(ni * CELL, nj * CELL, i * CELL, j * CELL) || !clearLine(i * CELL, j * CELL, ni * CELL, nj * CELL)) continue;
      dist[nc] = nd;
      next[nc] = c;
      push(nd, nc);
    }
  }
  const f = { dist, next, ti, tj };
  fields.set(key, f);
  return f;
}

export interface VillageRoute {
  /** 依序要走到的點；最後一個是目標本身。找不到路線時是 null（呼叫端退回原本的直線走法） */
  waypoints: { x: number; z: number }[] | null;
  /** 路線長度（公尺，沿格點；僅供記錄） */
  length: number | null;
}

/**
 * 從 (sx, sz) 到 (tx, tz) 的繞行點。每個繞行點都能從上一個點（第一個是從起點）直線走到，
 * 而且左右留有 margin 的空間（留不出空間的窄處退回只檢查直線本身）。
 */
export function planVillageRoute(sx: number, sz: number, tx: number, tz: number, margin = 0.4): VillageRoute {
  const f = fieldTo(tx, tz);
  const gx = f.ti * CELL;
  const gz = f.tj * CELL;
  // 起點接到格點：附近 1.5 m 內、能直線走到的格點中，選「走過去＋之後到目標」最短的
  const si = Math.round(sx / CELL);
  const sj = Math.round(sz / CELL);
  let best = -1;
  let bestCost = Infinity;
  for (let dj = -3; dj <= 3; dj++) {
    for (let di = -3; di <= 3; di++) {
      const i = si + di;
      const j = sj + dj;
      if (Math.abs(i) > HALF || Math.abs(j) > HALF) continue;
      const c = idx(i, j);
      if (!Number.isFinite(dist(f, c))) continue;
      const cost = Math.hypot(i * CELL - sx, j * CELL - sz) + f.dist[c]!;
      if (cost >= bestCost) continue;
      if (!clearLine(sx, sz, i * CELL, j * CELL)) continue;
      best = c;
      bestCost = cost;
    }
  }
  if (best < 0) return { waypoints: null, length: null };
  // 格點路徑
  const cells: { x: number; z: number }[] = [];
  for (let c = best; c >= 0; c = f.next[c]!) cells.push({ x: ((c % N) - HALF) * CELL, z: (Math.floor(c / N) - HALF) * CELL });
  // 拉直：從目前的點往後找「最遠、走廊可走」的格點
  const out: { x: number; z: number }[] = [];
  let px = sx;
  let pz = sz;
  let at = 0;
  while (at < cells.length) {
    let pick = -1;
    for (let k = Math.min(cells.length - 1, at + 120); k > at; k--) {
      if (clearCorridor(px, pz, cells[k]!.x, cells[k]!.z, margin)) { pick = k; break; }
    }
    // 窄處：退回走到下一個格點（格點之間、起點到第一格都已經確認直線可走）
    if (pick < 0) pick = at;
    out.push(cells[pick]!);
    px = cells[pick]!.x;
    pz = cells[pick]!.z;
    at = pick + 1;
  }
  // 目標不在格點上時，最後補上目標本身（直線可走才補）
  if (Math.hypot(gx - tx, gz - tz) > 1e-6 && clearLine(px, pz, tx, tz)) out.push({ x: tx, z: tz });
  return { waypoints: out, length: +bestCost.toFixed(2) };
}
function dist(f: Field, c: number): number {
  return f.dist[c]!;
}

/**
 * E2E 的走法（決定搖桿方向）：沿 planVillageRoute 的繞行點走；到了繞行點就換下一個（從實際位置直線走不到下一個時重新規劃）；3 秒沒有進展也從「實際位置」重新規劃。
 * 規劃不出路線、或重新規劃後仍然沒有進展時，退回原本的走法（直線＋往側邊走 0.9 秒，左右輪流）。
 * 單元測試（tests/unit/village-route.test.ts）用同一個類別加上遊戲的 moveVillage 模擬，E2E 與測試走的是同一套邏輯。
 */
export class VillageRouteFollower {
  readonly tx: number;
  readonly tz: number;
  private readonly reach: number;
  private readonly stallMs: number;
  private wps: { x: number; z: number }[] | null = null;
  private best = Infinity;
  private bestAt = 0;
  private side = 1;
  private stalls = 0;
  /** 記錄（寫進 E2E 報告，方便之後判讀）：重新規劃次數、退回側移次數、最後一次規劃的繞行點 */
  readonly log = { plans: 0, sidesteps: 0, noRoute: 0, last: null as { from: [number, number]; waypoints: [number, number][] | null } | null };

  constructor(tx: number, tz: number, opts: { reach?: number; stallMs?: number } = {}) {
    this.tx = tx;
    this.tz = tz;
    this.reach = opts.reach ?? 1.0;
    this.stallMs = opts.stallMs ?? 3000;
  }

  private plan(x: number, z: number, now: number): void {
    const r = planVillageRoute(x, z, this.tx, this.tz);
    this.wps = r.waypoints;
    this.log.plans++;
    if (!r.waypoints) this.log.noRoute++;
    this.log.last = { from: [+x.toFixed(2), +z.toFixed(2)], waypoints: r.waypoints ? r.waypoints.map((w) => [w.x, w.z] as [number, number]) : null };
    this.best = Infinity;
    this.bestAt = now;
  }

  /** 回傳這一刻搖桿要推的方向（單位向量）與維持的時間（毫秒） */
  aim(x: number, z: number, now: number): { x: number; z: number; holdMs: number } {
    if (this.wps === null && this.log.plans === 0) this.plan(x, z, now);
    // 到了繞行點（最後一個是目標，由呼叫端判斷是否到達）
    if (this.wps && this.wps.length > 1 && Math.hypot(this.wps[0]!.x - x, this.wps[0]!.z - z) < this.reach) {
      // 從實際位置到下一個繞行點直線可走 → 直接換下一個；否則從實際位置重新規劃
      if (clearLine(x, z, this.wps[1]!.x, this.wps[1]!.z)) {
        this.wps.shift();
        this.best = Infinity;
        this.bestAt = now;
      } else this.plan(x, z, now);
      this.stalls = 0;
    }
    const w = this.wps && this.wps.length > 0 ? this.wps[0]! : { x: this.tx, z: this.tz };
    const dx = w.x - x;
    const dz = w.z - z;
    const l = Math.hypot(dx, dz) || 1;
    if (l < this.best - 0.3) {
      this.best = l;
      this.bestAt = now;
    } else if (now - this.bestAt > this.stallMs) {
      this.stalls++;
      if (this.stalls % 2 === 1) {
        // 第一次沒進展：從實際位置重新規劃
        this.plan(x, z, now);
        const w2 = this.wps && this.wps.length > 0 ? this.wps[0]! : { x: this.tx, z: this.tz };
        const ex = w2.x - x;
        const ez = w2.z - z;
        const el = Math.hypot(ex, ez) || 1;
        return { x: ex / el, z: ez / el, holdMs: 100 };
      }
      // 重新規劃後還是沒進展：原本的側移
      this.log.sidesteps++;
      const s = this.side;
      this.side = -this.side;
      this.best = Infinity;
      this.bestAt = now + 900;
      return { x: (-dz / l) * s, z: (dx / l) * s, holdMs: 900 };
    }
    return { x: dx / l, z: dz / l, holdMs: 100 };
  }
}
