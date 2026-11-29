/**
 * 星廢垃圾場：重複垃圾物件與植被的擺放（純邏輯、可重現；不依賴 Babylon）。
 *
 * 規則（避免「走過木箱」「垃圾擋路」）：
 * - 垃圾山上的垃圾：只放在不可走的陡坡（坡度 > 35°）或高處，不需要碰撞
 * - 可走地面的碎屑：只放扁平小件（鐵板、齒輪、輪胎、石塊、彈簧），縮放 ≤ 0.9，可踩過
 * - 高的物件（木箱、油桶、罐子、舊電視）集中成「垃圾堆」，每堆一個碰撞圓（buildColliders 會加入）
 * - 全部避開主路線、坡道、橋、階梯、碰撞物、水面、Boss 戰鬥廣場、入口傳送陣
 * - 依「串流分區」分組：玩家靠近時才建立該區的實例，遠離時釋放
 */
import { ARENA, BASINS, DECKS, JUNKYARD_ENTRY_PORTAL, MAIN_ROUTE, MOUNDS, PLATEAUS, RAMPS, REACTOR, SPAWNS, ZONES, type Vec2 } from "./layout.ts";
import { polyDist, rng, segDist } from "./geom.ts";

export type ScatterJunk = "can" | "crate" | "barrel" | "tire" | "gear" | "plate" | "tv" | "pipe" | "rock" | "spring" | "pallet" | "cone" | "coil";
// 7 種（每區每種 1 次繪製；種類少＝Draw Calls 少）
const FLAT: readonly ScatterJunk[] = ["plate", "gear", "tire", "rock", "plate"];
const TALL: readonly ScatterJunk[] = ["crate", "barrel", "can", "crate", "barrel", "tire"];
const ALL: readonly ScatterJunk[] = ["can", "crate", "barrel", "tire", "gear", "plate", "rock", "gear", "plate", "can", "crate"];

export interface Inst {
  x: number;
  y: number;
  z: number;
  /** 旋轉（弧度） */
  rx: number;
  ry: number;
  rz: number;
  s: number;
  /** 顏色倍率（實例色） */
  c: [number, number, number];
  /** 地面小碎屑（可依距離漸變減少；垃圾山／垃圾堆本體不標） */
  small?: true;
}

export interface Pile extends Vec2 {
  id: string;
  r: number;
  items: { type: ScatterJunk; inst: Inst }[];
}

export interface StreamCell extends Vec2 {
  id: string;
  r: number;
}

/** 串流分區：四大區域＋入口＋中央窪地 */
export const STREAM_CELLS: readonly StreamCell[] = [
  ...ZONES.map((z) => ({ id: z.id as string, x: z.x, z: z.z, r: z.r })),
  { id: "central", x: 8, z: -14, r: 44 },
];

export function cellOf(x: number, z: number): string {
  let best = STREAM_CELLS[0]!;
  let bd = Infinity;
  for (const c of STREAM_CELLS) {
    const d = Math.hypot(x - c.x, z - c.z) - c.r * 0.35;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best.id;
}

export interface ScatterTier {
  /** 垃圾山上的件數倍率 */
  mound: number;
  /** 地面碎屑件數 */
  debris: number;
  tufts: number;
  flowers: number;
  /** V2：高台地面道具（棧板、交通錐、電纜捲盤）件數；有碰撞，所以各畫質相同（遠處靠距離漸變減量） */
  props?: number;
}

/** 高台地面道具件數（各畫質相同：道具有碰撞，碰撞不能因畫質不同） */
export const PROP_COUNT = 150;

export const SCATTER_TIERS: Readonly<Record<"high" | "medium" | "low", ScatterTier>> = {
  high: { mound: 1.3, debris: 520, tufts: 2400, flowers: 700, props: PROP_COUNT },
  medium: { mound: 0.6, debris: 300, tufts: 1300, flowers: 400, props: PROP_COUNT },
  low: { mound: 0.4, debris: 180, tufts: 700, flowers: 200, props: PROP_COUNT },
};

export interface ScatterResult {
  junk: Map<string, Map<ScatterJunk, Inst[]>>;
  tufts: Map<string, Inst[]>;
  flowers: Map<string, Inst[]>;
  piles: Pile[];
  counts: { mound: number; debris: number; pileItems: number; tufts: number; flowers: number; props: number; floatRemoved: number };
}

type HeightFn = (x: number, z: number) => number;
type BlockFn = (x: number, z: number, pad: number) => boolean;

const routeDist = (x: number, z: number): number => polyDist(x, z, MAIN_ROUTE);

/**
 * 2026-11-29 世界美術統一：一般垃圾尺寸上限（地標不在此列，豁免）
 * - 道路／怪物區 12 m 內：單件最大尺寸 ≤ 角色身高 × 2（2.5 m）
 * - 遠處：≤ 角色身高 × 3（3.75 m）
 * JUNK_SIZE 為 s=1 時各類垃圾的最大邊長（junkKit 預製件量得，含輪胎外徑、鋼板長邊、管長）。
 * SCATTER_OPTS.cap=false（網址 &junkcap=0）恢復舊尺寸（對照用）。
 */
export const CHAR_HEIGHT = 1.25;
export const JUNK_CAP_NEAR = CHAR_HEIGHT * 2;
export const JUNK_CAP_FAR = CHAR_HEIGHT * 3;
export const JUNK_NEAR_DIST = 12;
export const JUNK_SIZE: Readonly<Record<ScatterJunk, number>> = {
  can: 1.0,
  crate: 1.04,
  barrel: 1.15,
  tire: 1.39,
  gear: 1.2,
  plate: 1.6,
  tv: 1.0,
  pipe: 2.2,
  rock: 1.2,
  spring: 0.5,
  pallet: 1.2,
  cone: 0.6,
  coil: 1.0,
};
export const SCATTER_OPTS = { cap: true };
/** 道路（主路線中心線，扣除路面半寬 3.4 m）、坡道、橋或怪物出生區 12 m 內 */
export function nearPlayArea(x: number, z: number): boolean {
  const d = JUNK_NEAR_DIST;
  if (routeDist(x, z) < 3.4 + d) return true;
  for (const r of RAMPS) if (segDist(x, z, r.a.x, r.a.z, r.b.x, r.b.z).d < r.w / 2 + d) return true;
  for (const k of DECKS) if (segDist(x, z, k.a.x, k.a.z, k.b.x, k.b.z).d < k.w / 2 + d) return true;
  for (const sp of SPAWNS) if (Math.hypot(x - sp.x, z - sp.z) < sp.r + d) return true;
  return false;
}
/** 懸空容許：下坡側間隙 ≤ 物件尺寸的 18% */
export const FLOAT_TOL = 0.18;
/** 物件底部（y）與周圍 8 方向、半徑 size/2 處最低地面的高度差（> 0 代表該側懸空） */
export function downhillGap(h: (x: number, z: number) => number, x: number, z: number, y: number, size: number): number {
  let minG = Infinity;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    minG = Math.min(minG, h(x + Math.cos(a) * size * 0.5, z + Math.sin(a) * size * 0.5));
  }
  return y - minG;
}
export function junkCap(type: ScatterJunk, x: number, z: number): number {
  return (nearPlayArea(x, z) ? JUNK_CAP_NEAR : JUNK_CAP_FAR) / JUNK_SIZE[type];
}

/** 共同排除：路線、坡道、橋、水、戰鬥廣場、傳送陣、地圖邊緣 */
export function excluded(x: number, z: number, pad: number, routePad = 3.4): boolean {
  if (Math.abs(x) > 133 || Math.abs(z) > 133) return true;
  if (routeDist(x, z) < routePad + pad) return true;
  for (const d of DECKS) {
    const s = segDist(x, z, d.a.x, d.a.z, d.b.x, d.b.z);
    if (s.t > -0.15 && s.t < 1.15 && s.d < d.w / 2 + 1.6 + pad) return true;
  }
  for (const r of RAMPS) if (segDist(x, z, r.a.x, r.a.z, r.b.x, r.b.z).d < r.w / 2 + 1.2 + pad) return true;
  for (const b of BASINS) if (polyDist(x, z, b.pts) < b.r + 1 + pad) return true;
  if (Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + 1.5 + pad) return true;
  if (Math.hypot(x - REACTOR.x, z - REACTOR.z) < REACTOR.r + 3 + pad) return true;
  if (Math.hypot(x - JUNKYARD_ENTRY_PORTAL.x, z - JUNKYARD_ENTRY_PORTAL.z) < 8 + pad) return true;
  return false;
}

function slopeAt(h: HeightFn, x: number, z: number): number {
  const e = 0.6;
  const dx = (h(x + e, z) - h(x - e, z)) / (2 * e);
  const dz = (h(x, z + e) - h(x, z - e)) / (2 * e);
  return Math.hypot(dx, dz);
}

const TINTS: readonly [number, number, number][] = [
  [1, 1, 1],
  [1.05, 0.92, 0.85],
  [0.9, 1, 1.05],
  [1.1, 1, 0.8],
  [0.85, 0.95, 0.85],
  [1.08, 0.86, 0.95],
];

/**
 * 擺放全部垃圾與植被。
 * @param h 地形高度（groundHeight）
 * @param blocked 碰撞物檢查（固定碰撞物；不含垃圾堆本身）
 * @param surface 貼地高度（選填）：只影響物件的 y 與懸空檢查，不影響擺放位置與件數判斷（垃圾堆碰撞不變）
 */
export function scatterAll(h: HeightFn, blocked: BlockFn, tier: ScatterTier, surface?: HeightFn): ScatterResult {
  /** 物件實際貼地用的高度：預設＝h；遊戲端傳入「地形網格的三角面高度」（比解析高度更準，山頂不會浮空） */
  const hs = surface ?? h;
  const junk = new Map<string, Map<ScatterJunk, Inst[]>>();
  const tufts = new Map<string, Inst[]>();
  const flowers = new Map<string, Inst[]>();
  const counts = { mound: 0, debris: 0, pileItems: 0, tufts: 0, flowers: 0, props: 0, floatRemoved: 0 };
  const push = (type: ScatterJunk, inst: Inst): void => {
    const cell = cellOf(inst.x, inst.z);
    let m = junk.get(cell);
    if (!m) {
      m = new Map();
      junk.set(cell, m);
    }
    let a = m.get(type);
    if (!a) {
      a = [];
      m.set(type, a);
    }
    a.push(inst);
  };
  const MAX_TAN = Math.tan((35 * Math.PI) / 180);

  // ---- 1. 垃圾山上的垃圾（只放陡坡／高處） ----
  const r1 = rng(20261128);
  for (const m of MOUNDS) {
    if (m.kind !== "junk") continue;
    const n = Math.round(m.h * m.s * 0.42 * tier.mound);
    for (let i = 0; i < n; i++) {
      const a = r1() * Math.PI * 2;
      const rr = Math.sqrt(r1()) * m.s * 2.1;
      const x = m.x + Math.cos(a) * rr;
      const z = m.z + Math.sin(a) * rr;
      if (Math.abs(x) > 148 || Math.abs(z) > 148) continue;
      if (excluded(x, z, 0.5, 4)) continue;
      const gh = m.h * Math.exp(-(rr * rr) / (2 * m.s * m.s));
      if (slopeAt(h, x, z) <= MAX_TAN * 1.02 && gh < 2.5) continue;
      if (blocked(x, z, 0.8)) continue;
      // 垃圾山上的垃圾放大（遠看要像一座座廢料堆，不是散落的小東西）；畫質越低件數越少、單件越大
      const big = (m.h > 20 ? 1.9 : 1.25) / Math.sqrt(Math.max(0.5, tier.mound));
      const s0 = (1.0 + r1() * 1.8) * big;
      const type = ALL[Math.floor(r1() * ALL.length)]!;
      let s = SCATTER_OPTS.cap ? Math.min(s0, junkCap(type, x, z)) : s0;
      // 卡牆檢查：物件半徑（0.45×尺寸）碰到碰撞物（牆、建築、地標）時逐步縮小，最多縮到 0.8 m
      if (SCATTER_OPTS.cap) for (let k = 0; k < 6 && s * JUNK_SIZE[type] > 0.8 && blocked(x, z, s * JUNK_SIZE[type] * 0.45); k++) s *= 0.82;
      // 陡坡上依坡度多埋一點（避免下坡側懸空）：埋深 = 尺寸 ×（0.12 + 0.36 × 坡度），坡度上限 2.0
      const g0 = hs(x, z);
      let y = g0 - (SCATTER_OPTS.cap ? s * JUNK_SIZE[type] * (0.12 + 0.36 * Math.min(slopeAt(h, x, z), 2.0)) : 0.15 * s);
      // 2026-11-29 懸空修正：下坡側最低地面比物件底部低超過 18% 尺寸 → 依序加深埋入（最多埋一半）、縮小、仍懸空就移除
      let keep = true;
      if (SCATTER_OPTS.cap) {
        for (let k = 0; k < 8 && downhillGap(hs, x, z, y, s * JUNK_SIZE[type]) > FLOAT_TOL * s * JUNK_SIZE[type]; k++) {
          const size = s * JUNK_SIZE[type];
          if (g0 - y < 0.5 * size - 1e-6) y = Math.max(g0 - 0.5 * size, y - 0.12 * size);
          else if (size > 0.9) {
            s *= 0.8;
            y = g0 - 0.5 * s * JUNK_SIZE[type];
          } else break;
        }
        keep = downhillGap(hs, x, z, y, s * JUNK_SIZE[type]) <= FLOAT_TOL * s * JUNK_SIZE[type];
      }
      // 亂數照常取用（移除的件不影響其他件的位置與外觀）
      const rx = (r1() - 0.5) * 1.2;
      const ry = r1() * Math.PI * 2;
      const rz = (r1() - 0.5) * 1.2;
      const c = TINTS[Math.floor(r1() * TINTS.length)]!;
      if (!keep) {
        counts.floatRemoved++;
        continue;
      }
      push(type, { x, y, z, rx, ry, rz, s, c });
      counts.mound++;
    }
  }

  // ---- 2. 地面碎屑（扁平小件；可踩過） ----
  const r2 = rng(777);
  let tries = 0;
  while (counts.debris < tier.debris && tries++ < tier.debris * 30) {
    const x = (r2() * 2 - 1) * 130;
    const z = (r2() * 2 - 1) * 130;
    if (excluded(x, z, 0, 2)) continue;
    if (slopeAt(h, x, z) > MAX_TAN * 0.9) continue;
    if (blocked(x, z, 0.6)) continue;
    const s = 0.45 + r2() * 0.45;
    const type = FLAT[Math.floor(r2() * FLAT.length)]!;
    push(type, { x, y: hs(x, z) - 0.03, z, rx: (r2() - 0.5) * 0.25, ry: r2() * Math.PI * 2, rz: (r2() - 0.5) * 0.25, s, c: TINTS[Math.floor(r2() * TINTS.length)]!, small: true });
    counts.debris++;
  }

  // ---- 3. 垃圾堆（高物件集中、有碰撞）：每個區域固定數量，避開怪物出生區中心 ----
  const piles: Pile[] = [];
  const PILE_COUNTS: Record<string, number> = { entry: 4, hills: 16, central: 9, recycle: 12, factory: 10, core: 4 };
  const r3 = rng(4242);
  for (const cell of STREAM_CELLS) {
    const want = PILE_COUNTS[cell.id] ?? 0;
    let made = 0;
    let t = 0;
    while (made < want && t++ < 600) {
      const a = r3() * Math.PI * 2;
      const rr = Math.sqrt(r3()) * cell.r;
      const x = cell.x + Math.cos(a) * rr;
      const z = cell.z + Math.sin(a) * rr;
      if (cellOf(x, z) !== cell.id) continue;
      const pr = 1.3 + r3() * 1.1;
      if (excluded(x, z, pr + 0.6, 3.6)) continue;
      if (blocked(x, z, pr + 0.8)) continue;
      // 垃圾堆完全不放進怪物出生區（保留完整戰鬥空間）
      if (SPAWNS.some((s) => Math.hypot(x - s.x, z - s.z) < s.r + pr + 1)) continue;
      if (piles.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + pr + 3)) continue;
      // 堆放處要大致平坦（避免浮空）
      if (slopeAt(h, x, z) > 0.35) continue;
      const items: Pile["items"] = [];
      const n = 4 + Math.floor(r3() * 5);
      for (let i = 0; i < n; i++) {
        const ia = r3() * Math.PI * 2;
        const ir = r3() * pr * 0.75;
        const ix = x + Math.cos(ia) * ir;
        const iz = z + Math.sin(ia) * ir;
        const type = TALL[Math.floor(r3() * TALL.length)]!;
        const s = 0.75 + r3() * 0.5;
        // 中間的物件疊高一點
        const stack = ir < pr * 0.3 && i > 0 ? 0.85 * s : 0;
        const inst = { x: ix, y: hs(ix, iz) + stack - 0.04, z: iz, rx: (r3() - 0.5) * 0.18, ry: r3() * Math.PI * 2, rz: (r3() - 0.5) * 0.18, s, c: TINTS[Math.floor(r3() * TINTS.length)]! };
        // 2026-11-29 懸空修正：堆邊緣的件若下坡側懸空（例如高台邊）→ 最多再埋 30% 尺寸，仍懸空就不放
        if (SCATTER_OPTS.cap && stack === 0) {
          const size = s * JUNK_SIZE[type];
          if (downhillGap(hs, ix, iz, inst.y, size) > FLOAT_TOL * size) inst.y = hs(ix, iz) - 0.3 * size;
          if (downhillGap(hs, ix, iz, inst.y, size) > FLOAT_TOL * size) {
            counts.floatRemoved++;
            continue;
          }
        }
        items.push({ type, inst });
      }
      piles.push({ id: `pile-${cell.id}-${made}`, x, z, r: pr, items });
      for (const it of items) push(it.type, it.inst);
      counts.pileItems += items.length;
      made++;
    }
  }

  // ---- 4. 草叢與小花（低地與山丘；高台只在邊緣） ----
  const r4 = rng(9001);
  const addVeg = (map: Map<string, Inst[]>, inst: Inst): void => {
    const cell = cellOf(inst.x, inst.z);
    let a = map.get(cell);
    if (!a) {
      a = [];
      map.set(cell, a);
    }
    a.push(inst);
  };
  const vegOk = (x: number, z: number): boolean => {
    if (excluded(x, z, 0, 2.2)) return false;
    const y = h(x, z);
    if (y > 12) return false; // 工廠高台、核心熔煉場（金屬地面）不長草
    if (y > 5 && y < 7 && Math.abs(x + 72) < 36 && Math.abs(z + 18) < 32) return r4() < 0.18; // 回收平台：少量
    if (slopeAt(h, x, z) > MAX_TAN) return false;
    return !blocked(x, z, 0.3);
  };
  tries = 0;
  while (counts.tufts < tier.tufts && tries++ < tier.tufts * 20) {
    // 草叢成簇：先選中心再散開
    const cx = (r4() * 2 - 1) * 128;
    const cz = (r4() * 2 - 1) * 128;
    if (!vegOk(cx, cz)) continue;
    const k = 3 + Math.floor(r4() * 6);
    for (let i = 0; i < k && counts.tufts < tier.tufts; i++) {
      const x = cx + (r4() - 0.5) * 4;
      const z = cz + (r4() - 0.5) * 4;
      if (!vegOk(x, z)) continue;
      addVeg(tufts, { x, y: hs(x, z) - 0.02, z, rx: 0, ry: r4() * Math.PI, rz: 0, s: 0.6 + r4() * 0.7, c: [0.85 + r4() * 0.3, 0.9 + r4() * 0.2, 0.8 + r4() * 0.2] });
      counts.tufts++;
    }
  }
  const FLOWER: readonly [number, number, number][] = [
    [1, 0.85, 0.35],
    [1, 0.6, 0.75],
    [0.75, 0.6, 1],
    [1, 1, 0.95],
    [0.55, 0.8, 1],
  ];
  tries = 0;
  while (counts.flowers < tier.flowers && tries++ < tier.flowers * 30) {
    const x = (r4() * 2 - 1) * 128;
    const z = (r4() * 2 - 1) * 128;
    if (!vegOk(x, z)) continue;
    addVeg(flowers, { x, y: hs(x, z) + 0.02, z, rx: 0, ry: r4() * Math.PI * 2, rz: 0, s: 0.7 + r4() * 0.6, c: FLOWER[Math.floor(r4() * FLOWER.length)]! });
    counts.flowers++;
  }

  // ---- 5. V2：高台地面道具（工業感細節；成組擺放、可依距離漸變；不擋路、不進怪物出生區） ----
  const r5 = rng(31337);
  const wantProps = tier.props ?? 0;
  const PROP_SETS: Record<string, readonly ScatterJunk[]> = {
    recycle: ["pallet", "pallet", "coil", "cone", "pallet"],
    factory: ["pallet", "coil", "cone", "coil", "pallet"],
    core: ["cone", "cone", "coil"],
  };
  const tops = PLATEAUS.filter((p) => PROP_SETS[p.id]);
  tries = 0;
  while (counts.props < wantProps && tries++ < wantProps * 40) {
    const p = tops[Math.floor(r5() * tops.length)]!;
    const cx = p.x + (r5() * 2 - 1) * p.hx;
    const cz = p.z + (r5() * 2 - 1) * p.hz;
    const propOk = (x: number, z: number, pad: number): boolean => {
      if (plateauSdf(p, x, z) < 2.5 + pad) return false;
      if (Math.abs(h(x, z) - p.y) > 0.06) return false;
      if (excluded(x, z, pad, 3)) return false;
      if (SPAWNS.some((sp) => Math.hypot(x - sp.x, z - sp.z) < sp.r + 1 + pad)) return false;
      if (piles.some((pl) => Math.hypot(x - pl.x, z - pl.z) < pl.r + 1.2 + pad)) return false;
      return !blocked(x, z, 0.6 + pad);
    };
    if (!propOk(cx, cz, 0.8)) continue;
    const set = PROP_SETS[p.id]!;
    const type = set[Math.floor(r5() * set.length)]!;
    const baseYaw = r5() * Math.PI * 2;
    if (type === "cone") {
      // 一排 3～5 個交通錐
      const n = 3 + Math.floor(r5() * 3);
      for (let i = 0; i < n && counts.props < wantProps; i++) {
        const x = cx + Math.cos(baseYaw) * i * 1.1;
        const z = cz + Math.sin(baseYaw) * i * 1.1;
        if (!propOk(x, z, 0.2)) break;
        push("cone", { x, y: hs(x, z) - 0.01, z, rx: 0, ry: r5() * Math.PI, rz: 0, s: 0.9 + r5() * 0.2, c: [1, 1, 1], small: true });
        counts.props++;
      }
    } else if (type === "pallet") {
      // 1～3 層棧板疊放
      const n = 1 + Math.floor(r5() * 3);
      for (let i = 0; i < n && counts.props < wantProps; i++) {
        push("pallet", { x: cx + (r5() - 0.5) * 0.12, y: hs(cx, cz) - 0.01 + i * 0.21, z: cz + (r5() - 0.5) * 0.12, rx: 0, ry: baseYaw + (r5() - 0.5) * 0.25, rz: 0, s: 1, c: TINTS[Math.floor(r5() * 3)]!, small: true });
        counts.props++;
      }
    } else {
      push("coil", { x: cx, y: hs(cx, cz) - 0.01, z: cz, rx: 0, ry: baseYaw, rz: 0, s: 0.9 + r5() * 0.4, c: TINTS[Math.floor(r5() * TINTS.length)]!, small: true });
      counts.props++;
    }
  }

  return { junk, tufts, flowers, piles, counts };
}

/** 高台形狀距離（內部為正；與 terrain.plateauInside 相同公式，這裡另寫一份避免循環引用） */
function plateauSdf(p: (typeof PLATEAUS)[number], x: number, z: number): number {
  if (p.shape === "circle") return p.hx - Math.hypot(x - p.x, z - p.z);
  const qx = Math.abs(x - p.x) - (p.hx - p.round);
  const qz = Math.abs(z - p.z) - (p.hz - p.round);
  return -(Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - p.round);
}

/** V2 高台道具碰撞：棧板與電纜捲盤擋人；交通錐很小也擋（不會走穿過去） */
export function propColliders(h: HeightFn, blocked: BlockFn): { id: string; x: number; z: number; r: number }[] {
  const r = scatterAll(h, blocked, { mound: 0, debris: 0, tufts: 0, flowers: 0, props: PROP_COUNT });
  const out: { id: string; x: number; z: number; r: number }[] = [];
  const seen = new Set<string>();
  for (const m of r.junk.values()) {
    for (const [type, list] of m) {
      for (const it of list) {
        const rad = type === "pallet" ? 0.62 : type === "coil" ? 0.5 * it.s + 0.08 : type === "cone" ? 0.2 : 0;
        if (!rad) continue;
        const key = `${it.x.toFixed(1)},${it.z.toFixed(1)}`;
        if (seen.has(key)) continue; // 疊放的棧板只算一個
        seen.add(key);
        out.push({ id: `prop-${type}-${out.length}`, x: it.x, z: it.z, r: rad });
      }
    }
  }
  return out;
}

/** 垃圾堆碰撞（與高畫質擺放相同的垃圾堆位置；畫質只影響垃圾山與植被數量，不影響垃圾堆與碰撞） */
export function pileColliders(h: HeightFn, blocked: BlockFn): { id: string; x: number; z: number; r: number }[] {
  return scatterAll(h, blocked, { mound: 0, debris: 0, tufts: 0, flowers: 0 }).piles.map((p) => ({ id: p.id, x: p.x, z: p.z, r: p.r + 0.2 }));
}
