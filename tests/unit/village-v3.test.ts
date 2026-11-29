import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUILDINGS, CIRCLE_COLLIDERS, FORGE, NPC_SPOTS, PORTALS, RESPAWN_SLOTS, STAIRS, WALK_RADIUS, groundHeight, standable } from "../../src/maps/village/layout.ts";
import { V3_ASSETS, V3_TRIPO_ASSETS, platformWallSpans, v3AssetTris, v3PlacementsFor } from "../../src/maps/village/v3/assetCatalog.ts";
import { anyRegion, carveIndices, fitScale, inArc, regionTest } from "../../src/maps/village/v3/carve.ts";
import { TREE_SPOTS_HQ, TREE_SPOTS_LITE } from "../../src/maps/village/v3/treeSpots.gen.ts";

const byId = (id: string) => V3_ASSETS.find((a) => a.id === id)!;

test("V3 資產目錄：ID 與檔名唯一、欄位完整", () => {
  const ids = V3_ASSETS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  const stems = V3_TRIPO_ASSETS.map((a) => a.stem);
  assert.equal(new Set(stems).size, stems.length);
  const raws = V3_TRIPO_ASSETS.map((a) => a.raw);
  assert.equal(new Set(raws).size, raws.length);
  for (const a of V3_TRIPO_ASSETS) {
    assert.match(a.stem, /^vl_[a-z0-9]+_[a-z0-9]+$/, a.id);
    assert.match(a.raw, /^Starwish_Village_[A-Z]{2}\d{2}_[A-Za-z]+_RAW\.glb$/, a.id);
    assert.ok(a.size.w > 0 && a.size.d > 0 && a.size.h > 0, a.id);
    assert.ok(a.budget.hq > 0 && a.budget.lite > 0 && a.budget.lite <= a.budget.hq, a.id);
    assert.ok(a.tex.hq[0] >= a.tex.lite[0], a.id);
    assert.ok(a.tripo.length > 0 && a.facing && a.collision, a.id);
    assert.ok(a.placements.length > 0 || a.countNote, `${a.id} 要有擺放位置或數量說明`);
    if (a.budget.far) assert.ok(a.budget.far < a.budget.lite && a.farDistance, a.id);
  }
});

test("V3：八棟建築（六大職業＋商會＋倉庫）都有正式資產，位置與正門朝向和 layout.ts 一致", () => {
  const bds = V3_ASSETS.filter((a) => a.category === "building");
  assert.equal(bds.length, BUILDINGS.length);
  for (const b of BUILDINGS) {
    const a = bds.find((x) => x.placements[0]?.tag === b.id)!;
    assert.ok(a, b.id);
    assert.deepEqual([a.size.w, a.size.d, a.size.h], [b.w, b.d, b.top]);
    assert.equal(a.placements[0]!.y, b.floor);
    // 正門（+Z 轉 yaw）朝向噴泉
    const p = a.placements[0]!;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const dot = (fx * -p.x + fz * -p.z) / Math.hypot(p.x, p.z);
    assert.ok(dot > 0.999, `${b.id} 正門朝向噴泉 ${dot}`);
    assert.deepEqual(a.replaces.hideParts, [b.id]);
  }
  for (const job of ["劍士", "騎士", "法師", "祭司", "小丑", "鐵匠"]) assert.ok(bds.some((a) => a.name.includes(job)), job);
});

test("V3：街道設施、傳送門、樹的擺放數量與 layout.ts 碰撞點一致（不新增、不遺漏）", () => {
  const count = (k: string) => CIRCLE_COLLIDERS.filter((c) => c.kind === k).length;
  assert.equal(byId("VL-PR01").placements.length, count("lamp"));
  assert.equal(byId("VL-PR02").placements.length, count("crystalLamp"));
  assert.equal(byId("VL-PR03").placements.length, count("bench"));
  assert.equal(byId("VL-PT01").placements.length, PORTALS.length);
  assert.equal(byId("VL-PT02").placements.length, PORTALS.filter((p) => !p.open).length);
  assert.equal(byId("VL-WL04").placements.length, STAIRS.length);
  assert.equal(byId("VL-WL05").placements.length, STAIRS.length * 2);
  assert.equal(byId("VL-WL01").placements.length, 80);
  assert.equal(byId("VL-VG01").placements.length + byId("VL-VG02").placements.length, TREE_SPOTS_HQ.length);
  assert.equal(v3PlacementsFor(byId("VL-VG01"), true).length + v3PlacementsFor(byId("VL-VG02"), true).length, TREE_SPOTS_LITE.length);
  const forge = byId("VL-LM03").placements[0]!;
  assert.ok(Math.hypot(forge.x - FORGE.x, forge.z - FORGE.z) < 0.01);
  for (const a of [byId("VL-PR01"), byId("VL-PR02"), byId("VL-PR03")]) for (const p of a.placements) assert.ok(CIRCLE_COLLIDERS.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 0.01), a.id);
});

test("V3：樹、樹籬在可行走範圍外；擋土牆模組長度在可伸縮範圍內", () => {
  for (const t of [...byId("VL-VG01").placements, ...byId("VL-VG02").placements]) assert.ok(Math.hypot(t.x, t.z) > WALK_RADIUS + 2.5);
  for (const h of byId("VL-WL01").placements) assert.ok(Math.hypot(h.x, h.z) > WALK_RADIUS);
  for (const w of byId("VL-WL02").placements) assert.ok(w.size!.w >= 2.5 && w.size!.w <= 4.5, `${w.tag} ${w.size!.w}`);
  for (const w of byId("VL-WL03").placements) assert.ok(Math.abs(w.size!.w / 6 - 1) <= 0.13, `${w.tag} ${w.size!.w}`);
  // 擋土牆跨距不含石階（石階中心不在任何跨距內）
  for (const s of STAIRS) for (const [a0, a1] of platformWallSpans()) assert.ok(!inArc(s, a0 % 360, a1 % 360), `${s}`);
});

test("V3：取代範圍不碰到 NPC 站位、出生點與互動（挖除只發生在舊模型上，不影響通行）", () => {
  const carving = V3_ASSETS.filter((a) => a.replaces.carve).map((a) => ({ id: a.id, t: anyRegion(a.replaces.carve!.regions.filter((r) => r.type !== "trees")) }));
  for (const { id, t } of carving) {
    for (const n of NPC_SPOTS) assert.ok(!t(n.x, n.floor + 1, n.z), `${id} 範圍包含 NPC ${n.id}`);
    for (const s of RESPAWN_SLOTS) assert.ok(!t(s.x, 0.5, s.z), `${id} 範圍包含出生點`);
  }
  // 出生點與 NPC 仍可站立（碰撞沒有改變）
  for (const s of RESPAWN_SLOTS) assert.ok(standable(s.x, s.z));
  for (const a of V3_ASSETS.filter((x) => x.category === "street")) for (const p of a.placements) assert.equal(groundHeight(p.x, p.z), 0);
});

test("V3：三角形挖除與尺寸貼合（純計算）", () => {
  // 兩個三角形：一個中心在 (0,0,0)，一個在 (10,0,0)
  const world = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 0, 1, 9.5, 0, -0.5, 10.5, 0, -0.5, 10, 0, 1];
  const r = carveIndices(world, [0, 1, 2, 3, 4, 5], regionTest({ type: "circle", x: 0, z: 0, r: 1, y0: -1, y1: 1 }));
  assert.equal(r.removed, 1);
  assert.deepEqual([...r.indices], [3, 4, 5]);
  const box = regionTest({ type: "box", x: 0, z: 10, hw: 1, hd: 0.5, rot: Math.PI / 2, y0: 0, y1: 2 });
  assert.ok(box(0, 1, 10.9) && !box(0.9, 1, 10));
  const ring = regionTest({ type: "ring", r0: 22, r1: 24, a0: 350, a1: 10, y0: 0, y1: 2 });
  assert.ok(ring(0, 1, 23) && ring(-2, 1, 22.9) && !ring(10, 1, 21));
  assert.ok(inArc(5, 350, 10) && inArc(355, 350, 10) && !inArc(20, 350, 10));
  assert.deepEqual(fitScale("height", { w: 1, d: 1, h: 0.5 }, { w: 3, d: 3, h: 4 }), { x: 8, y: 8, z: 8 });
  assert.deepEqual(fitScale("footprint", { w: 1, d: 2, h: 1 }, { w: 4, d: 4, h: 9 }), { x: 2, y: 2, z: 2 });
  assert.deepEqual(fitScale("box", { w: 1, d: 2, h: 4 }, { w: 3, d: 4, h: 2 }), { x: 3, y: 0.5, z: 2 });
  // 樹：只挖指定種類
  const pine = TREE_SPOTS_HQ.find((t) => t.kind === "pine")!;
  assert.ok(regionTest({ type: "trees", kind: "pine" })(pine.x, 2, pine.z));
  assert.ok(!regionTest({ type: "trees", kind: "round" })(pine.x, 2, pine.z));
});

test("V3：面數預算（全部實例合計）在村莊場景標準以內的規劃值", () => {
  const sum = (q: "hq" | "lite") => V3_TRIPO_ASSETS.reduce((s, a) => s + v3AssetTris(a, q), 0);
  // 全部資產合計（不含視錐剔除與遠距 LOD）：HQ ≤ 24 萬、Lite ≤ 8.5 萬；每幀實際可見約一半，再由 CI 實測確認村莊場景 ≤25 萬／≤10 萬
  assert.ok(sum("hq") <= 240000, `HQ ${sum("hq")}`);
  assert.ok(sum("lite") <= 85000, `Lite ${sum("lite")}`);
});

test("V3：世界座標與小地圖資料和 layout.ts 一致", () => {
  const w = JSON.parse(readFileSync(new URL("../../public/maps/village-v3/village_world.json", import.meta.url), "utf8"));
  assert.equal(w.buildings.length, BUILDINGS.length);
  assert.equal(w.npcs.length, NPC_SPOTS.length);
  assert.equal(w.portals.length, PORTALS.length);
  assert.equal(w.spawnSlots.length, RESPAWN_SLOTS.length);
  const M = w.minimap;
  for (const n of w.npcs) {
    const u = ((n.x - (M.centerX - M.half)) / (2 * M.half)) * M.sizePx;
    const v = ((M.centerZ + M.half - n.z) / (2 * M.half)) * M.sizePx;
    assert.ok(Math.abs(u - n.map.u) < 0.1 && Math.abs(v - n.map.v) < 0.1, n.id);
  }
  const src = NPC_SPOTS.find((n) => n.id === "guild")!;
  const j = w.npcs.find((n: { id: string }) => n.id === "guild");
  assert.ok(Math.abs(j.x - src.x) < 0.01 && Math.abs(j.z - src.z) < 0.01);
  const man = JSON.parse(readFileSync(new URL("../../public/models/village-v3/manifest.json", import.meta.url), "utf8"));
  for (const stem of Object.keys(man.assets)) assert.ok(V3_TRIPO_ASSETS.some((a) => a.stem === stem), `manifest 有未知資產 ${stem}`);
});
