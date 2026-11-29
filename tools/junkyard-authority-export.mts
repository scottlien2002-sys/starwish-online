/**
 * 星廢垃圾場伺服器地圖資料匯出（給 Claude D／A 核對；不進 Pages）
 * 執行：node --experimental-strip-types tools/junkyard-authority-export.mts
 * 輸出：docs/maps/junkyard_server_map.json
 *  - 地形不輸出整張高度圖（伺服器直接 import 同一份 terrain.ts 計算）；只輸出格網規格與雜湊，讓伺服器確認算出的結果與客戶端逐位元相同。
 */
import { writeFileSync } from "node:fs";
import { createJunkyardAuthority, junkyardParity } from "../src/maps/junkyard/authority.ts";
import { GRID_STEP, WalkGrid } from "../src/maps/junkyard/terrain.ts";
import { JUNKYARD_ARRIVAL, MAX_WALK_SLOPE, PLAYER_RADIUS, WALK_SPEED } from "../src/maps/junkyard/layout.ts";

const fnv = (bytes: Uint8Array): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i]!, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
};
const t0 = performance.now();
const grid = new WalkGrid();
const A = createJunkyardAuthority("junkyard", grid);
const ms = performance.now() - t0;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const kinds: Record<string, number> = {};
for (const c of A.colliders) kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
const out = {
  generated: "2026-11-29",
  source: "src/maps/junkyard/authority.ts（伺服器請直接 import，不要用這份 JSON 取代程式）",
  id: A.id,
  units: "公尺；+X 東、+Z 北；yaw 弧度，0＝面向 +Z",
  bounds: { half: A.bounds.half, mapHalf: 150 },
  movement: { playerRadius: PLAYER_RADIUS, standRadius: PLAYER_RADIUS * 0.9, walkSpeed: WALK_SPEED, maxSlopeDeg: MAX_WALK_SLOPE },
  walkGrid: {
    step: GRID_STEP,
    n: grid.n,
    origin: -((grid.n - 1) * GRID_STEP) / 2,
    walkableM2: grid.walkableCells() * GRID_STEP * GRID_STEP,
    heightsFnv: fnv(new Uint8Array(grid.heights.buffer)),
    walkFnv: fnv(grid.walk),
    buildMs: Math.round(ms),
  },
  parity: junkyardParity(A, grid),
  arrival: JUNKYARD_ARRIVAL,
  spawnSlots: [0, 1, 2, 3, 4, 5].map((i) => A.spawn(i)),
  portals: A.portals,
  arena: A.arena,
  reactor: A.reactor,
  monsterZones: A.monsterZones.map((s) => ({ id: s.id, monster: s.monster, name: s.name, level: s.level, element: s.element, zone: s.zone, x: s.x, z: s.z, y: r2(grid.height(s.x, s.z)), r: s.r, leash: s.leash, cap: s.cap, aggroR: s.aggroR, elite: !!s.elite, boss: !!s.boss })),
  monsterSpawnPoints: A.monsterSpawnPoints,
  colliders: { count: A.colliders.length, byKind: kinds, list: A.colliders.map((c) => (c.kind === "circle" ? { kind: c.kind, id: c.id, x: r2(c.x), z: r2(c.z), r: r2(c.r) } : { kind: c.kind, id: c.id, x: r2(c.x), z: r2(c.z), hx: r2(c.hx), hz: r2(c.hz), rot: r2(c.rot) })) },
};
writeFileSync("docs/maps/junkyard_server_map.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify({ colliders: out.colliders.count, byKind: kinds, points: A.monsterSpawnPoints.length, walkableM2: out.walkGrid.walkableM2, hashes: [out.walkGrid.heightsFnv, out.walkGrid.walkFnv], ms: out.walkGrid.buildMs }));
