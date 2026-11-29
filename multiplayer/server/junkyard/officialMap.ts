/**
 * Stage 8.7R2／8.7R3：星廢垃圾場正式地圖（地圖代碼 junkyard＝B 已使用的代碼）：B 的地形、碰撞、抵達點與怪物出生點（只有開發模式）。
 *
 * 資料來源：B 的 `src/maps/junkyard/authority.ts`（純邏輯、不依賴 Babylon；交接文件
 * claude/Starwish_Junkyard_Server_Map_Handoff_ClaudeB_to_ClaudeD.md）。D 不複製、不修改 B 的檔案：
 * - A 還沒把 B 的垃圾場程式整合進來之前，用 MP_JUNKYARD_SRC 指到 B 分支的唯讀副本（CI 用 git worktree）。
 * - A 整合之後，預設路徑 `src/maps/junkyard/` 就會存在，不需要設定。
 *
 * 限制：
 * - 只在 dev＋MP_JUNKYARD_TEST＝1＋MP_JUNKYARD_MAP＝official 時使用；正式開放時機由 A 統一安排；
 * - 不開傳送門（B 的 junkyard-entry 要 A 決定何時開放）；
 * - 怪物數值、屬性、經驗、掉落仍是 junkyardTest.ts 的測試參數；只換「放在哪裡」。
 */
import { fileURLToPath } from "node:url";
import { resolve as resolvePath } from "node:path";
import type { MapAuthority, PortalRule } from "../../shared/maps.ts";
import type { MapId } from "../../shared/protocol.ts";
import type { Occluder } from "../../shared/reach.ts";
import type { FieldTerrainQuery } from "../../../src/game/fieldTerrainQuery.ts";

export interface OfficialJySpawn {
  code: string;
  zone: string;
  x: number;
  z: number;
  y: number;
}
/** 地圖決定的活動區域（Stage 8.7R3）：怪物不能離開這個圓（目前只有 Boss 的戰鬥場；其他區域 B 沒有另外劃定 → null） */
export interface MonsterArea {
  x: number;
  z: number;
  r: number;
  why: string;
}
export interface OfficialJunkyard {
  authority: MapAuthority;
  spawns: OfficialJySpawn[];
  /** 與 spawns 一一對應 */
  areas: (MonsterArea | null)[];
  /** B 的 junkyardParity()（六個核對值）；B 的模組沒有提供時是 null */
  parity: Record<string, unknown> | null;
  /** 視線阻隔用的碰撞物數量（矩形全部＋半徑 ≥ 0.6 m 的圓） */
  occluders: number;
  /**
   * Stage 8.8：B 的傳送門資料（src/game/junkyardPortals.ts）
   * - fieldNorth：原野北端 (0, 82) → 垃圾場抵達點 (0, −124)
   * - entry：垃圾場入口 (0, −134) → 原野北端抵達點（B 4f39903a：(0, 75)；B world-links-88 238013a 改為 (5.5, 80.5)，避開 Boss 戰鬥場）
   *   伺服器直接讀 B 的資料，不寫死座標。
   * 只有伺服器開放垃圾場時才放進地圖（GameServer）；B 的原始資料 open:false 不變。
   */
  portals: { fieldNorth: PortalRule; entry: PortalRule };
  zones: { id: string; monster: string; x: number; z: number; r: number; leash: number; cap: number; aggro: number }[];
  arena: { x: number; z: number; r: number; y: number };
  arrival: { x: number; z: number; yaw: number };
  /** 高度陣列、可走旗標的 FNV-1a（要和 B 文件的 1fc50062／65dcbc9e 相同） */
  hashes: { heights: string; walk: string };
  colliders: { total: number; circle: number; box: number };
  source: string;
  buildMs: number;
}

/** B 文件 §4 的一致性雜湊（2026-11-29） */
export const B_JUNKYARD_HASHES = { heights: "1fc50062", walk: "65dcbc9e" } as const;
/** B 的 docs/maps/junkyard_server_map.json parity（B c0413ccd，2026-11-29）：地形、可走、碰撞、出生、連結、行為抽樣 */
export const B_JUNKYARD_PARITY = { heights: "1fc50062", walk: "65dcbc9e", colliders: "71f06795", spawns: "8eee5acf", links: "aa1b4430", behavior: "9ad9abf0" } as const;
/**
 * Stage 8.8：B 核對過的 links 值。B `dev/world-links-88` 238013a 只改了原野北端抵達點（(0, 75) → (5.5, 80.5)），
 * links 變成 79089ad7，其餘五項不變（B 文件 Starwish_Stage8_8_World_Links_ClaudeB §3）。
 * A 採用前後兩個版本都要能通過；其他值仍視為資料不一致。
 */
export const B_JUNKYARD_LINKS_ACCEPTED: readonly string[] = ["aa1b4430", "79089ad7"];

const fnv = (b: Uint8Array): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i]!, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
};

export function officialJunkyardDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.MP_JUNKYARD_SRC ? resolvePath(env.MP_JUNKYARD_SRC) : fileURLToPath(new URL("../../../src/maps/junkyard/", import.meta.url));
}

interface BJyAuthority {
  resolve: MapAuthority["resolve"];
  legal: MapAuthority["legal"];
  ground: MapAuthority["ground"];
  spawn: MapAuthority["spawn"];
  terrainQuery: unknown;
  colliders: readonly { kind: string; r?: number; hx?: number; hz?: number }[];
  monsterZones: readonly { id: string; monster: string; x: number; z: number; r: number; leash: number; cap: number; aggroR: number; boss?: boolean; elite?: boolean }[];
  monsterSpawnPoints: readonly { zone: string; monster: string; x: number; z: number; y: number }[];
  arena: { x: number; z: number; r: number; y: number };
}

/** 載入 B 的模組（第一次約 0.4 秒）。路徑不存在時丟出錯誤：伺服器不會在沒有正式地圖時假裝有。 */
export async function loadOfficialJunkyard(dir: string = officialJunkyardDir()): Promise<OfficialJunkyard> {
  const base = dir.endsWith("/") ? dir : dir + "/";
  const t0 = performance.now();
  // 動態 import：D 的分支裡沒有 B 的檔案，型別檢查不能靜態解析
  const terrainMod = (await import(base + "terrain.ts")) as { WalkGrid: new () => { heights: Float32Array; walk: Uint8Array } };
  const authMod = (await import(base + "authority.ts")) as { createJunkyardAuthority: (id: string, grid: unknown) => BJyAuthority; junkyardParity?: (a: unknown, grid: unknown) => Record<string, unknown> };
  const layoutMod = (await import(base + "layout.ts")) as { JUNKYARD_ARRIVAL: { x: number; z: number; yaw: number } };
  type BPortal = { id: string; x: number; z: number; triggerR: number; armR?: number; to: { map: string; x: number; z: number; yaw: number } };
  const portalMod = (await import(base + "../../game/junkyardPortals.ts")) as { FIELD_NORTH_PORTAL: BPortal; JUNKYARD_ENTRY: BPortal };
  const rule = (p: BPortal): PortalRule => ({ id: p.id, x: p.x, z: p.z, triggerR: p.triggerR, armR: p.armR ?? p.triggerR + 1, to: { map: p.to.map as MapId, x: p.to.x, z: p.to.z, yaw: p.to.yaw } });
  const grid = new terrainMod.WalkGrid();
  const jy = authMod.createJunkyardAuthority("junkyard", grid);
  const buildMs = Math.round(performance.now() - t0);
  const circle = jy.colliders.filter((c) => c.kind !== "box").length;
  // 視線阻隔（Stage 8.7R3）：廠房、地標、牆面（矩形）與大型圓形（吊車、熔爐、反應爐、垃圾堆…）；細管支架、小水晶不擋
  const occluders: Occluder[] = [];
  // Stage 8.8：B 之後若在碰撞資料加上 top（頂部絕對高度），矮的物件就不擋視線；目前沒有 → 全部當成高的
  for (const c of jy.colliders as readonly { kind: string; id?: string; x: number; z: number; r?: number; hx?: number; hz?: number; rot?: number; top?: number }[]) {
    const top = typeof c.top === "number" && Number.isFinite(c.top) ? { top: c.top } : {};
    if (c.kind === "box") occluders.push({ kind: "box", x: c.x, z: c.z, hx: c.hx!, hz: c.hz!, rot: c.rot ?? 0, id: c.id, ...top });
    else if ((c.r ?? 0) >= 0.6) occluders.push({ kind: "circle", x: c.x, z: c.z, r: c.r!, id: c.id, ...top });
  }
  const authority: MapAuthority = {
    id: "junkyard",
    resolve: jy.resolve,
    legal: jy.legal,
    ground: jy.ground,
    spawn: jy.spawn,
    portals: [],
    terrainQuery: jy.terrainQuery as unknown as FieldTerrainQuery,
    occluders,
  };
  const zoneOf = new Map(jy.monsterZones.map((z) => [z.id, z]));
  // B 的核對值：用「伺服器實際使用的」resolve／legal／ground／spawn 計算（證明伺服器沒有另外包一層改變行為）
  const parity = authMod.junkyardParity ? authMod.junkyardParity({ ...jy, resolve: authority.resolve, legal: authority.legal, ground: authority.ground, spawn: authority.spawn }, grid) : null;
  return {
    authority,
    parity,
    occluders: occluders.length,
    portals: { fieldNorth: rule(portalMod.FIELD_NORTH_PORTAL), entry: rule(portalMod.JUNKYARD_ENTRY) },
    spawns: jy.monsterSpawnPoints.map((p) => ({ code: p.monster, zone: p.zone, x: p.x, z: p.z, y: p.y })),
    areas: jy.monsterSpawnPoints.map((p) => (zoneOf.get(p.zone)?.boss ? { x: jy.arena.x, z: jy.arena.z, r: jy.arena.r, why: "boss_arena" } : null)),
    zones: jy.monsterZones.map((z) => ({ id: z.id, monster: z.monster, x: z.x, z: z.z, r: z.r, leash: z.leash, cap: z.cap, aggro: z.aggroR })),
    arena: { ...jy.arena },
    arrival: { x: layoutMod.JUNKYARD_ARRIVAL.x, z: layoutMod.JUNKYARD_ARRIVAL.z, yaw: layoutMod.JUNKYARD_ARRIVAL.yaw },
    hashes: { heights: fnv(new Uint8Array(grid.heights.buffer)), walk: fnv(grid.walk) },
    colliders: { total: jy.colliders.length, circle, box: jy.colliders.length - circle },
    source: base,
    buildMs,
  };
}
