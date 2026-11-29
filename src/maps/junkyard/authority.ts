/**
 * 星廢垃圾場：伺服器地圖權威資料（2026-11-29，Claude B → Claude D）
 *
 * 用途：讓 D 把 multiplayer/shared/maps.ts 的 junkyardTestAuthority（80 m 測試平地）換成正式垃圾場。
 * 全部「唯讀引用」客戶端同一份純邏輯模組（不依賴 Babylon，可在 Node 伺服器執行）：
 *   地形高度與可走格  terrain.ts  groundHeight／walkHeight／WalkGrid（0.5 m 格、坡度 ≤ 35°、水面不可走）
 *   碰撞            terrain.ts  COLLIDERS（圓＋旋轉矩形：地形碰撞、地標外形、3 棟廠房、垃圾堆、高台道具）
 *   單步移動        terrain.ts  resolveMove（與客戶端完全同一個函式：推出碰撞 → 可走格 → 每步高度差限制 → 沿軸滑動）
 *   出生區          layout.ts   SPAWNS（11 區，M008～M014）
 *   傳送陣          game/junkyardPortals.ts  JUNKYARD_ENTRY（垃圾場南端 → 原野北端）
 * 介面形狀與 D 的 MapAuthority 相同（id／resolve／legal／ground／spawn／portals／terrainQuery），
 * 另外提供 monsterZones、monsterSpawnPoints、arena 等欄位。地圖代碼由 A 決定（這裡暫用 "junkyard"）。
 */
import { ARENA, JUNKYARD_ARRIVAL, PLAYER_RADIUS, REACTOR, SPAWNS, WALK_BOUND, type MonsterSpawnDef } from "./layout.ts";
import { COLLIDERS, pushOut, resolveMove, WalkGrid, type Collider } from "./terrain.ts";
/** 打包檔（docs/maps/junkyard_authority.bundle.mjs）也匯出 WalkGrid，伺服器可直接建立可走格 */
export { WalkGrid };
import { rng } from "./geom.ts";
import { JUNKYARD_ENTRY } from "../../game/junkyardPortals.ts";

export interface JySpawnPoint {
  x: number;
  z: number;
  yaw: number;
}

export interface JyPortalRule {
  id: string;
  x: number;
  z: number;
  triggerR: number;
  /** 抵達後要先離開這個半徑才會再觸發 */
  armR: number;
  to: { map: string; x: number; z: number; yaw: number };
}

export interface JyMonsterPoint {
  zone: string;
  monster: string;
  x: number;
  z: number;
  /** 站立高度（walkHeight，含橋面） */
  y: number;
}

/** 與客戶端 TerrainQuery 相同的兩個方法（技能位移、擊退、跳躍落點用）；支援矩形碰撞 */
export interface JyTerrainQuery {
  canStand(x: number, z: number, radius: number): boolean;
  clampMove(from: { x: number; z: number }, to: { x: number; z: number }, radius: number): { x: number; z: number };
}

export interface JunkyardAuthority {
  readonly id: string;
  resolve(x0: number, z0: number, x1: number, z1: number): { x: number; z: number };
  legal(x: number, z: number): boolean;
  ground(x: number, z: number): number;
  spawn(i: number): JySpawnPoint;
  readonly portals: readonly JyPortalRule[];
  readonly terrainQuery: JyTerrainQuery;
  readonly colliders: readonly Collider[];
  readonly monsterZones: readonly MonsterSpawnDef[];
  readonly monsterSpawnPoints: readonly JyMonsterPoint[];
  readonly arena: { x: number; z: number; r: number; y: number };
  readonly reactor: { x: number; z: number; r: number };
  readonly bounds: { half: number };
}

/** 玩家站立判定半徑（與 D 的原野權威相同：PLAYER_RADIUS × 0.9） */
const STAND_R = PLAYER_RADIUS * 0.9;

/** 抵達點附近的多人錯開位置（3 × 2，間隔 0.8 m；單元測試確認全部合法） */
const ARRIVAL_OFFSETS: readonly [number, number][] = [
  [0, 0],
  [-0.8, 0],
  [0.8, 0],
  [0, 0.8],
  [-0.8, 0.8],
  [0.8, 0.8],
];

/**
 * 每隻怪物的固定出生點：在各出生區內、可走、不在碰撞物內、彼此間隔 ≥ 2.5 m（Boss 在區中心）。
 * 數量＝各區同時存在上限（cap）。亂數種子固定 → 伺服器與客戶端每次結果相同。
 */
export function buildMonsterSpawnPoints(grid: WalkGrid, colliders: readonly Collider[] = COLLIDERS): JyMonsterPoint[] {
  const out: JyMonsterPoint[] = [];
  const r = rng(20261129);
  for (const s of SPAWNS) {
    const mine: JyMonsterPoint[] = [];
    if (s.boss) {
      mine.push({ zone: s.id, monster: s.monster, x: s.x, z: s.z, y: grid.height(s.x, s.z) });
    } else {
      for (let t = 0; mine.length < s.cap && t < 4000; t++) {
        const a = r() * Math.PI * 2;
        const rr = Math.sqrt(r()) * (s.r - 1);
        const x = Math.round((s.x + Math.cos(a) * rr) * 10) / 10;
        const z = Math.round((s.z + Math.sin(a) * rr) * 10) / 10;
        if (!grid.walkable(x, z) || pushOut(x, z, 0.8, colliders).hit) continue;
        if (mine.some((p) => Math.hypot(p.x - x, p.z - z) < 2.5)) continue;
        mine.push({ zone: s.id, monster: s.monster, x, z, y: Math.round(grid.height(x, z) * 100) / 100 });
      }
    }
    out.push(...mine);
  }
  return out;
}

export function createJunkyardAuthority(id = "junkyard", grid: WalkGrid = new WalkGrid()): JunkyardAuthority {
  const colliders = COLLIDERS;
  const canStand = (x: number, z: number, radius: number): boolean => grid.walkable(x, z) && !pushOut(x, z, radius, colliders).hit;
  const terrainQuery: JyTerrainQuery = {
    canStand,
    clampMove: (from, to, radius) => {
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-9) return { x: from.x, z: from.z };
      const n = Math.ceil(len / 0.05);
      let last = { x: from.x, z: from.z };
      for (let i = 1; i <= n; i++) {
        const p = { x: from.x + (dx * i) / n, z: from.z + (dz * i) / n };
        if (!canStand(p.x, p.z, radius)) return last;
        last = p;
      }
      return last;
    },
  };
  const e = JUNKYARD_ENTRY;
  return {
    id,
    resolve: (x0, z0, x1, z1) => {
      const q = resolveMove(grid, x0, z0, x1, z1, PLAYER_RADIUS, colliders);
      return { x: q.x, z: q.z };
    },
    legal: (x, z) => canStand(x, z, STAND_R),
    ground: (x, z) => grid.height(x, z),
    spawn: (i) => {
      const k = ((i % ARRIVAL_OFFSETS.length) + ARRIVAL_OFFSETS.length) % ARRIVAL_OFFSETS.length;
      const [ox, oz] = ARRIVAL_OFFSETS[k]!;
      return { x: JUNKYARD_ARRIVAL.x + ox, z: JUNKYARD_ARRIVAL.z + oz, yaw: JUNKYARD_ARRIVAL.yaw };
    },
    portals: [{ id: e.id, x: e.x, z: e.z, triggerR: e.triggerR, armR: e.triggerR + 1, to: { map: e.to.map, x: e.to.x, z: e.to.z, yaw: e.to.yaw } }],
    terrainQuery,
    colliders,
    monsterZones: SPAWNS,
    monsterSpawnPoints: buildMonsterSpawnPoints(grid, colliders),
    arena: { x: ARENA.x, z: ARENA.z, r: ARENA.r, y: ARENA.y },
    reactor: { x: REACTOR.x, z: REACTOR.z, r: REACTOR.r },
    bounds: { half: WALK_BOUND },
  };
}

/* ---------------- 前後端一致性核對（2026-11-29，給 D） ---------------- */

/** FNV-1a 32 位元雜湊（位元組） */
export function fnv1a(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i]!, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}
const fnvText = (s: string): string => fnv1a(new TextEncoder().encode(s));
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export interface JunkyardParity {
  /** 可走格高度陣列（Float32，553×553） */
  heights: string;
  /** 可走旗標陣列 */
  walk: string;
  /** 碰撞物（種類、ID、座標、尺寸，取到 mm） */
  colliders: string;
  /** 11 個出生區＋60 個固定出生點 */
  spawns: string;
  /** 傳送門、抵達點、Boss 場 */
  links: string;
  /**
   * 行為抽樣：固定 2,000 個點的 ground／legal，與固定 2,000 步 resolve 的結果（取到 mm）。
   * 伺服器若包了一層自己的移動或碰撞，這個值不同就代表行為和客戶端不一致。
   */
  behavior: string;
  counts: { colliders: number; zones: number; spawnPoints: number; walkableCells: number };
}

/** 計算核對值：伺服器端用自己的 createJunkyardAuthority() 結果呼叫，與 docs/maps/junkyard_server_map.json 的 parity 比較 */
export function junkyardParity(a: JunkyardAuthority, grid: WalkGrid): JunkyardParity {
  const colliders = a.colliders.map((c) => (c.kind === "circle" ? `c|${c.id}|${r3(c.x)}|${r3(c.z)}|${r3(c.r)}` : `b|${c.id}|${r3(c.x)}|${r3(c.z)}|${r3(c.hx)}|${r3(c.hz)}|${r3(c.rot)}`)).join("\n");
  const spawns = [
    ...a.monsterZones.map((s) => `z|${s.id}|${s.monster}|${s.x}|${s.z}|${s.r}|${s.leash}|${s.cap}|${s.aggroR}|${s.elite ? 1 : 0}|${s.boss ? 1 : 0}`),
    ...a.monsterSpawnPoints.map((p) => `p|${p.zone}|${p.monster}|${p.x}|${p.z}|${p.y}`),
  ].join("\n");
  const links = [
    ...a.portals.map((p) => `portal|${p.id}|${p.x}|${p.z}|${p.triggerR}|${p.armR}|${p.to.map}|${p.to.x}|${p.to.z}|${r3(p.to.yaw)}`),
    ...[0, 1, 2, 3, 4, 5].map((i) => {
      const s = a.spawn(i);
      return `arrive|${i}|${r3(s.x)}|${r3(s.z)}|${r3(s.yaw)}`;
    }),
    `arena|${a.arena.x}|${a.arena.z}|${a.arena.r}|${a.arena.y}`,
    `reactor|${a.reactor.x}|${a.reactor.z}|${a.reactor.r}`,
  ].join("\n");
  // 行為抽樣（固定亂數）
  const rnd = rng(77001);
  const beh: string[] = [];
  for (let i = 0; i < 2000; i++) {
    const x = (rnd() * 2 - 1) * a.bounds.half;
    const z = (rnd() * 2 - 1) * a.bounds.half;
    beh.push(`${r3(a.ground(x, z))}|${a.legal(x, z) ? 1 : 0}`);
  }
  let x = a.spawn(0).x;
  let z = a.spawn(0).z;
  for (let i = 0; i < 2000; i++) {
    const ang = rnd() * Math.PI * 2;
    const q = a.resolve(x, z, x + Math.cos(ang) * 0.17, z + Math.sin(ang) * 0.17);
    x = q.x;
    z = q.z;
    beh.push(`${r3(x)}|${r3(z)}`);
  }
  return {
    heights: fnv1a(new Uint8Array(grid.heights.buffer, grid.heights.byteOffset, grid.heights.byteLength)),
    walk: fnv1a(grid.walk),
    colliders: fnvText(colliders),
    spawns: fnvText(spawns),
    links: fnvText(links),
    behavior: fnvText(beh.join("\n")),
    counts: { colliders: a.colliders.length, zones: a.monsterZones.length, spawnPoints: a.monsterSpawnPoints.length, walkableCells: grid.walkableCells() },
  };
}
