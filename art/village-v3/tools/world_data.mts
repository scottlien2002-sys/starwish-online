// 星芽村 V3：世界座標資料（給小地圖、資產配置與 GLB 匯入使用）
// 用法（repo 根目錄）：node --experimental-strip-types art/village-v3/tools/world_data.mts
// 輸出 public/maps/village-v3/village_world.json（純資料；座標 X 東、Z 北、Y 上，單位公尺；yaw 0＝面向 +Z，逆時針為正＝Babylon rotation.y）
import { readFileSync, writeFileSync } from "node:fs";
import {
  ARRIVAL_SPOT, BOARD, BUILDINGS, BOX_COLLIDERS, CIRCLE_COLLIDERS, FORGE, FOUNTAIN, NPC_SPOTS, PLATFORM, PORTALS, PORTAL_R, RESPAWN_SLOTS,
  ROADS, ROAD_HALF, SOUTH_GATE, STAIRS, STAIR_FROM, STAIR_WIDTH, V3_MARKET_ACTIVE, V3_MARKET_BOXES, V3_SIGNPOSTS, V3_WINDMILL, V3_WINDMILL_ACTIVE, WALK_RADIUS, buildingCenter, polar, portalPillars,
} from "../../../src/maps/village/layout.ts";

const r2 = (v: number): number => Math.round(v * 100) / 100;
const deg = (rad: number): number => r2((((rad * 180) / Math.PI) % 360 + 360) % 360);
// 小地圖：以噴泉為中心、半寬 66 m 的正方形（與正交俯視截圖 topdown_full 相同範圍）
const MAP = { centerX: 0, centerZ: 0, half: 66, sizePx: 1024 };
const toMap = (x: number, z: number): { u: number; v: number } => ({
  u: r2(((x - (MAP.centerX - MAP.half)) / (2 * MAP.half)) * MAP.sizePx),
  v: r2((((MAP.centerZ + MAP.half) - z) / (2 * MAP.half)) * MAP.sizePx),
});
const pt = (x: number, z: number) => ({ x: r2(x), z: r2(z), map: toMap(x, z) });

const buildings = BUILDINGS.map((b) => {
  const c = buildingCenter(b);
  const door = polar(b.bearing, b.front);
  const box = BOX_COLLIDERS.find((k) => k.kind === `building:${b.id}`)!;
  return {
    id: b.id, name: b.name, role: b.role, shape: b.shape,
    center: pt(c.x, c.z), floorY: b.floor, bearing: b.bearing,
    // 建築正面（門）朝向噴泉：正面法線 yaw（Babylon rotation.y，0＝+Z）
    frontYaw: r2(Math.atan2(-Math.sin((b.bearing * Math.PI) / 180), -Math.cos((b.bearing * Math.PI) / 180))),
    frontYawDeg: deg(Math.atan2(-Math.sin((b.bearing * Math.PI) / 180), -Math.cos((b.bearing * Math.PI) / 180))),
    footprint: { width: b.w, depth: b.d, eaveHeight: b.eave, topHeight: b.top },
    door: pt(door.x, door.z),
    collider: { x: r2(box.x), z: r2(box.z), halfW: box.hw, halfD: box.hd, rotRad: r2(box.rot), y0: box.y0, y1: box.y1 },
  };
});
const trees = JSON.parse(readFileSync(new URL("../data/trees.json", import.meta.url), "utf8")) as { hq: { kind: string; x: number; z: number; y: number; scale: number }[] };
const data = {
  version: "village-v3-2026-11-29",
  coordinateSystem: "X 東、Z 北、Y 上；公尺；bearing 北＝0° 順時針；yaw＝Babylon rotation.y（0＝面向 +Z）",
  minimap: {
    ...MAP,
    image: "minimap_village_1024.jpg（正交俯視實景）／minimap_village_flat_1024.png（扁平示意）",
    worldToMap: "u = (x − (centerX − half)) ÷ (2·half) × sizePx；v = ((centerZ + half) − z) ÷ (2·half) × sizePx（北朝上、東朝右）",
    mapToWorld: "x = u ÷ sizePx × 2·half + (centerX − half)；z = (centerZ + half) − v ÷ sizePx × 2·half",
    metersPerPixel: r2((2 * MAP.half) / MAP.sizePx * 1000) / 1000,
    walkRadius: WALK_RADIUS,
  },
  fountain: { ...pt(FOUNTAIN.x, FOUNTAIN.z), basinR: FOUNTAIN.basinR, walkwayR: FOUNTAIN.walkwayR, plazaR: FOUNTAIN.plazaR, crystalTop: FOUNTAIN.crystalTop },
  buildings,
  npcs: NPC_SPOTS.map((n) => ({ id: n.id, name: n.name, role: n.role, ...pt(n.x, n.z), floorY: n.floor, yaw: r2(n.yaw), interactR: n.interactR })),
  petMerchantPatrol: { note: "洛恩（寵物商人）繞星願之泉巡走，位置隨時間變化（src/maps/village/petMerchant.ts）", center: pt(0, 0), approxRadius: 10.8 },
  portals: PORTALS.map((p) => ({ id: p.id, name: p.name, open: p.open, ...pt(p.x, p.z), floorY: p.floor, radius: PORTAL_R, destination: p.destination?.label ?? null, pillars: portalPillars(p).map((q) => pt(q.x, q.z)) })),
  southGate: { z: SOUTH_GATE.z, halfW: SOUTH_GATE.halfW, posts: [pt(-SOUTH_GATE.halfW, SOUTH_GATE.z), pt(SOUTH_GATE.halfW, SOUTH_GATE.z)] },
  arrival: { ...pt(ARRIVAL_SPOT.x, ARRIVAL_SPOT.z), yaw: ARRIVAL_SPOT.yaw },
  spawnSlots: RESPAWN_SLOTS.map((s) => ({ ...pt(s.x, s.z), yaw: r2(s.yaw) })),
  board: { ...pt(BOARD.x, BOARD.z), w: BOARD.w, d: BOARD.d, rotRad: r2(BOARD.rot) },
  forge: { ...pt(FORGE.x, FORGE.z), w: FORGE.w, d: FORGE.d, rotRad: r2(FORGE.rot) },
  roads: ROADS.map((b) => ({ bearing: b, halfWidth: ROAD_HALF, from: FOUNTAIN.plazaR, to: 40, end: pt(polar(b, 40).x, polar(b, 40).z) })),
  stairs: STAIRS.map((b) => ({ bearing: b, width: STAIR_WIDTH, from: STAIR_FROM, to: PLATFORM.r0, foot: pt(polar(b, STAIR_FROM).x, polar(b, STAIR_FROM).z), top: pt(polar(b, PLATFORM.r0).x, polar(b, PLATFORM.r0).z) })),
  platform: { ...PLATFORM },
  props: {
    benches: CIRCLE_COLLIDERS.filter((c) => c.kind === "bench").map((c) => ({ ...pt(c.x, c.z), r: c.r })),
    crystalLamps: CIRCLE_COLLIDERS.filter((c) => c.kind === "crystalLamp").map((c) => ({ ...pt(c.x, c.z), r: c.r })),
    streetLamps: CIRCLE_COLLIDERS.filter((c) => c.kind === "lamp").map((c) => ({ ...pt(c.x, c.z), r: c.r })),
    // V3 新增（星願商會周邊）：正式模型整合後才出現與啟用碰撞
    marketActive: V3_MARKET_ACTIVE,
    market: V3_MARKET_BOXES.map((m) => ({ id: m.id, ...pt(m.x, m.z), halfW: m.hw, halfD: m.hd, rotRad: r2(m.rot), yaw: r2(m.yaw) })),
    signposts: V3_SIGNPOSTS.map((g) => ({ id: g.id, ...pt(g.x, g.z), r: g.r })),
    windmillActive: V3_WINDMILL_ACTIVE,
    windmill: { id: V3_WINDMILL.id, ...pt(V3_WINDMILL.x, V3_WINDMILL.z), r: V3_WINDMILL.r, yaw: r2(V3_WINDMILL.yaw), bladeR: V3_WINDMILL.bladeR, hubY: V3_WINDMILL.hubY },
    trees: trees.hq.map((t) => ({ kind: t.kind, ...pt(t.x, t.z), y: t.y, scale: t.scale })),
  },
};
writeFileSync("public/maps/village-v3/village_world.json", JSON.stringify(data, null, 1) + "\n");
console.log(`buildings ${buildings.length}, npcs ${data.npcs.length}, portals ${data.portals.length}, spawn ${data.spawnSlots.length}, trees ${data.props.trees.length}`);
