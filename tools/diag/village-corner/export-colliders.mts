// 匯出星芽村碰撞資料（遊戲與伺服器共用的 src/maps/village/layout.ts）供比較與可視化
import { writeFileSync } from "node:fs";
import { BOX_COLLIDERS, CIRCLE_COLLIDERS, BUILDINGS, PLATFORM, STAIRS, STAIR_FROM, STAIR_WIDTH, WALK_RADIUS, PLAYER_RADIUS, MAX_STEP, FORGE, BOARD } from "../../../src/maps/village/layout.ts";
writeFileSync(process.argv[2] ?? "village-colliders.json", JSON.stringify({ boxes: BOX_COLLIDERS, circles: CIRCLE_COLLIDERS, buildings: BUILDINGS.map((b) => ({ id: b.id, floor: b.floor, w: b.w, d: b.d, bearing: b.bearing })), platform: PLATFORM, stairs: STAIRS, stairFrom: STAIR_FROM, stairWidth: STAIR_WIDTH, walkRadius: WALK_RADIUS, playerRadius: PLAYER_RADIUS, maxStep: MAX_STEP, forge: FORGE, board: BOARD }, null, 1));
