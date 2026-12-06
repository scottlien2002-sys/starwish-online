/**
 * 地圖權威資料（伺服器與客戶端預測共用）。
 * 全部「唯讀引用」Stage 7.1 已驗收的純邏輯模組：地形、碰撞、出生點、傳送陣。不複製、不修改任何地圖數值。
 *   星芽村：layout.ts 的 moveVillage / standable / RESPAWN_SLOTS
 *   星芽原野：terrain.ts 的 StarsproutTerrain / resolveMove，碰撞＝MAP_COLLIDERS＋道具＋植被（HQ 與 Lite 碰撞完全相同，已檢查）
 *   傳送陣：worldPortals.ts（村莊南門 ↔ 原野營地）
 */
import { moveVillage, standable, RESPAWN_SLOTS, groundHeight, MAX_STEP } from "../../src/maps/village/layout.ts";
import { FieldTerrainQuery } from "../../src/game/fieldTerrainQuery.ts";
import { StarsproutTerrain, resolveMove, pushOutOfColliders, type Collider } from "../../src/maps/starsprout/terrain.ts";
import { MAP_COLLIDERS, PLAYER_RADIUS } from "../../src/maps/starsprout/route.ts";
import { propColliders, propExclusions } from "../../src/maps/starsprout/props.ts";
import { buildVegetation, VEG_HQ } from "../../src/maps/starsprout/vegetation.ts";
import { VILLAGE_SOUTH_PORTAL, FIELD_CAMP_PORTAL } from "../../src/game/worldPortals.ts";
import type { MapId } from "./protocol.ts";
import type { Occluder } from "./reach.ts";
import { JY_ARENA, jyWalkable } from "./junkyardArena.ts";

export interface SpawnPoint {
  x: number;
  z: number;
  yaw: number;
}

export interface PortalRule {
  id: string;
  x: number;
  z: number;
  triggerR: number;
  /** 抵達後要先離開這個半徑才會再觸發（防止無限往返） */
  armR: number;
  to: { map: MapId; x: number; z: number; yaw: number };
}

export interface MapAuthority {
  readonly id: MapId;
  /** 一步移動的碰撞解算（與單機版同一個函式） */
  resolve(x0: number, z0: number, x1: number, z1: number): { x: number; z: number };
  /** 是否為合法站立位置（伺服器稽核用） */
  legal(x: number, z: number): boolean;
  ground(x: number, z: number): number;
  /** Stage 8.8-P3-D2：地圖的台階規則（相鄰位置可接受的最大地面高度差）。有設定時，伺服器量化不會把位置換到另一個高度層 */
  readonly maxStep?: number;
  spawn(i: number): SpawnPoint;
  readonly portals: readonly PortalRule[];
  /** Stage 8.4：原野的地形判定（Claude A FieldTerrainQuery：擊退、技能位移不穿過岩石、溪流、邊界） */
  readonly terrainQuery?: FieldTerrainQuery;
  /** Stage 8.7R3：會擋住攻擊視線的碰撞物（牆、建築、柱子；樹木、小道具不算）。沒有＝不檢查碰撞視線 */
  readonly occluders?: readonly Occluder[];
}

function villageAuthority(): MapAuthority {
  const p = VILLAGE_SOUTH_PORTAL;
  return {
    id: "village",
    resolve: (x0, z0, x1, z1) => moveVillage(x0, z0, x1, z1),
    legal: (x, z) => standable(x, z),
    ground: (x, z) => groundHeight(x, z),
    maxStep: MAX_STEP,
    spawn: (i) => {
      const s = RESPAWN_SLOTS[((i % RESPAWN_SLOTS.length) + RESPAWN_SLOTS.length) % RESPAWN_SLOTS.length]!;
      return { x: s.x, z: s.z, yaw: s.yaw };
    },
    portals: p.open ? [{ id: p.id, x: p.x, z: p.z, triggerR: p.triggerR, armR: p.triggerR + 1, to: { map: p.to.map, x: p.to.x, z: p.to.z, yaw: p.to.yaw } }] : [],
  };
}

function starsproutAuthority(given?: { terrain: StarsproutTerrain; colliders: readonly Collider[] }): MapAuthority {
  const terrain = given?.terrain ?? new StarsproutTerrain();
  const colliders: readonly Collider[] = given?.colliders ?? [...MAP_COLLIDERS, ...propColliders(), ...buildVegetation(terrain, VEG_HQ, undefined, propExclusions()).colliders];
  const p = FIELD_CAMP_PORTAL;
  const insideCollider = (x: number, z: number): boolean => {
    const q = pushOutOfColliders(x, z, PLAYER_RADIUS * 0.9, colliders);
    return Math.hypot(q.x - x, q.z - z) > 0.02;
  };
  return {
    id: "starsprout",
    resolve: (x0, z0, x1, z1) => resolveMove(terrain, colliders, PLAYER_RADIUS, x0, z0, x1, z1),
    legal: (x, z) => terrain.walkable(x, z) && !insideCollider(x, z),
    ground: (x, z) => terrain.surface(x, z),
    // 原野出生點：營地既有出生點（FIELD_CAMP_PORTAL 的目的地另一端＝村莊南門抵達點；原野抵達點來自村莊傳送陣）
    spawn: (i) => {
      const a = VILLAGE_SOUTH_PORTAL.to;
      // 多人同時抵達時沿營地方向錯開 0.8 m（仍在營地平地上）
      const k = ((i % 6) + 6) % 6;
      return { x: a.x + (k % 3 - 1) * 0.8, z: a.z + Math.floor(k / 3) * 0.8, yaw: a.yaw };
    },
    portals: [{ id: p.id, x: p.x, z: p.z, triggerR: p.triggerR, armR: p.triggerR + 1, to: { map: p.to.map, x: p.to.x, z: p.to.z, yaw: p.to.yaw } }],
    terrainQuery: new FieldTerrainQuery(terrain, colliders),
    // Stage 8.7R3：視線阻隔只用遺跡的石柱與拱門（樹木、草叢、小道具不擋，原野既有戰鬥不變）
    occluders: MAP_COLLIDERS.filter((c) => c.kind === "pillar" || c.kind === "arch").map((c, i) => ({ kind: "circle" as const, x: c.x, z: c.z, r: c.r, id: `${c.kind}-${i}` })),
  };
}

/** Stage 8.7：星廢垃圾場獨立測試場景（只在伺服器開啟 junkyardTest＋dev 時可進入；沒有傳送陣） */
function junkyardTestAuthority(): MapAuthority {
  const colliders: readonly Collider[] = JY_ARENA.rocks.map((r) => ({ x: r.x, z: r.z, r: r.r, kind: "rock" }));
  const terrain = { walkable: jyWalkable, surface: () => 0 } as unknown as StarsproutTerrain;
  const insideCollider = (x: number, z: number): boolean => colliders.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + PLAYER_RADIUS * 0.9);
  return {
    id: "jytest",
    resolve: (x0, z0, x1, z1) => resolveMove(terrain, colliders, PLAYER_RADIUS, x0, z0, x1, z1),
    legal: (x, z) => jyWalkable(x, z) && !insideCollider(x, z),
    ground: () => 0,
    spawn: (i) => {
      const k = ((i % 6) + 6) % 6;
      const s = JY_ARENA.playerSpawn;
      return { x: s.x + ((k % 3) - 1) * 0.8, z: s.z + Math.floor(k / 3) * 0.8, yaw: s.yaw };
    },
    portals: [],
    terrainQuery: new FieldTerrainQuery({ walkable: jyWalkable }, colliders),
    occluders: JY_ARENA.rocks.map((r, i) => ({ kind: "circle" as const, x: r.x, z: r.z, r: r.r, id: `rock-${i}` })),
  };
}

const cache = new Map<MapId, MapAuthority>();

/** 取得地圖權威資料（原野地形第一次建立約 0.3 秒，之後重用） */
export function getMap(id: MapId): MapAuthority {
  let m = cache.get(id);
  if (!m) {
    if (id === "junkyard") throw new Error("星廢垃圾場正式地圖尚未載入（需要 MP_JUNKYARD_MAP=official）");
    m = id === "village" ? villageAuthority() : id === "jytest" ? junkyardTestAuthority() : starsproutAuthority();
    cache.set(id, m);
  }
  return m;
}

/**
 * Stage 8.8：原野北端 → 星廢垃圾場的傳送門（B 的 FIELD_NORTH_PORTAL）。null＝移除（預設沒有）。
 * 只有伺服器開放垃圾場（MP_JUNKYARD_OPEN）時才加上；房間每格讀取同一個陣列，所以立即生效。
 */
export const FIELD_NORTH_ID = "field-north";
export function setFieldNorthPortal(rule: PortalRule | null): void {
  const list = getMap("starsprout").portals as PortalRule[];
  for (let i = list.length - 1; i >= 0; i--) if (list[i]!.id === (rule?.id ?? FIELD_NORTH_ID)) list.splice(i, 1);
  if (rule) list.push(rule);
}

/**
 * Stage 8.7R3：星廢垃圾場正式地圖（B 的權威資料，見 server/junkyard/officialMap.ts）。傳 null 取消登記。
 * 注意：快取是整個程序共用的；同一個程序裡的所有伺服器都會看到同一份。
 */
export function registerJunkyard(m: MapAuthority | null): void {
  if (m) cache.set("junkyard", m);
  else cache.delete("junkyard");
}

/**
 * 遊戲端已經建好原野地形與碰撞時直接沿用（不重算一次，省記憶體與載入時間）。
 * 碰撞必須是 MAP_COLLIDERS＋道具＋植被（HQ 與 Lite 植被碰撞相同，已有測試）。
 */
export function registerStarsprout(terrain: StarsproutTerrain, colliders: readonly Collider[]): void {
  cache.set("starsprout", starsproutAuthority({ terrain, colliders }));
}

export const MAP_IDS: readonly MapId[] = ["village", "starsprout", "jytest", "junkyard"];
export const isMapId = (v: unknown): v is MapId => v === "village" || v === "starsprout" || v === "jytest" || v === "junkyard";
