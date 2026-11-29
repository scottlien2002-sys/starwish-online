/**
 * Stage 8.7R2：測試場景 jytest 改用 B 的正式垃圾場地形、碰撞、抵達點與怪物出生點（只有開發模式）。
 *
 * 資料來源：B 的 `src/maps/junkyard/authority.ts`（純邏輯、不依賴 Babylon；交接文件
 * claude/Starwish_Junkyard_Server_Map_Handoff_ClaudeB_to_ClaudeD.md）。D 不複製、不修改 B 的檔案：
 * - A 還沒把 B 的垃圾場程式整合進來之前，用 MP_JUNKYARD_SRC 指到 B 分支的唯讀副本（CI 用 git worktree）。
 * - A 整合之後，預設路徑 `src/maps/junkyard/` 就會存在，不需要設定。
 *
 * 不變的部分：
 * - 地圖代碼仍是 jytest（正式地圖代碼與開放時機由 A 決定），只在 dev＋MP_JUNKYARD_TEST＝1＋MP_JUNKYARD_MAP＝official 時使用；
 * - 不開傳送門（B 的 junkyard-entry 要 A 決定何時開放）；
 * - 怪物數值、屬性、經驗、掉落仍是 junkyardTest.ts 的測試參數；只換「放在哪裡」。
 */
import { fileURLToPath } from "node:url";
import { resolve as resolvePath } from "node:path";
import type { MapAuthority } from "../../shared/maps.ts";
import type { FieldTerrainQuery } from "../../../src/game/fieldTerrainQuery.ts";

export interface OfficialJySpawn {
  code: string;
  zone: string;
  x: number;
  z: number;
  y: number;
}
export interface OfficialJunkyard {
  authority: MapAuthority;
  spawns: OfficialJySpawn[];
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
  monsterZones: readonly { id: string; monster: string; x: number; z: number; r: number; leash: number; cap: number; aggroR: number }[];
  monsterSpawnPoints: readonly { zone: string; monster: string; x: number; z: number; y: number }[];
  arena: { x: number; z: number; r: number; y: number };
}

/** 載入 B 的模組（第一次約 0.4 秒）。路徑不存在時丟出錯誤：伺服器不會在沒有正式地圖時假裝有。 */
export async function loadOfficialJunkyard(dir: string = officialJunkyardDir()): Promise<OfficialJunkyard> {
  const base = dir.endsWith("/") ? dir : dir + "/";
  const t0 = performance.now();
  // 動態 import：D 的分支裡沒有 B 的檔案，型別檢查不能靜態解析
  const terrainMod = (await import(base + "terrain.ts")) as { WalkGrid: new () => { heights: Float32Array; walk: Uint8Array } };
  const authMod = (await import(base + "authority.ts")) as { createJunkyardAuthority: (id: string, grid: unknown) => BJyAuthority };
  const layoutMod = (await import(base + "layout.ts")) as { JUNKYARD_ARRIVAL: { x: number; z: number; yaw: number } };
  const grid = new terrainMod.WalkGrid();
  const jy = authMod.createJunkyardAuthority("junkyard", grid);
  const buildMs = Math.round(performance.now() - t0);
  const circle = jy.colliders.filter((c) => c.kind !== "box").length;
  const authority: MapAuthority = {
    id: "jytest",
    resolve: jy.resolve,
    legal: jy.legal,
    ground: jy.ground,
    spawn: jy.spawn,
    portals: [],
    terrainQuery: jy.terrainQuery as unknown as FieldTerrainQuery,
  };
  return {
    authority,
    spawns: jy.monsterSpawnPoints.map((p) => ({ code: p.monster, zone: p.zone, x: p.x, z: p.z, y: p.y })),
    zones: jy.monsterZones.map((z) => ({ id: z.id, monster: z.monster, x: z.x, z: z.z, r: z.r, leash: z.leash, cap: z.cap, aggro: z.aggroR })),
    arena: { ...jy.arena },
    arrival: { x: layoutMod.JUNKYARD_ARRIVAL.x, z: layoutMod.JUNKYARD_ARRIVAL.z, yaw: layoutMod.JUNKYARD_ARRIVAL.yaw },
    hashes: { heights: fnv(new Uint8Array(grid.heights.buffer)), walk: fnv(grid.walk) },
    colliders: { total: jy.colliders.length, circle, box: jy.colliders.length - circle },
    source: base,
    buildMs,
  };
}
