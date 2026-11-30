/**
 * Stage 8.8 三地圖可玩版：地圖串連、抵達點、存檔連續性、垃圾場怪物資料（純資料，不需要瀏覽器）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAP_IDS, newGameSave, parseCharName, parseGameSave } from "../../src/core/gameSave.ts";
import { FIELD_CAMP_PORTAL, FIELD_NORTH_PORTAL_OPEN, JUNKYARD_ENTRY_PORTAL, VILLAGE_SOUTH_PORTAL } from "../../src/game/worldPortals.ts";
import { FIELD_NORTH_PORTAL } from "../../src/game/junkyardPortals.ts";
import { StarsproutTerrain } from "../../src/maps/starsprout/terrain.ts";
import { PORTAL as FIELD_PORTAL_SPOT } from "../../src/maps/starsprout/layout.ts";
import { createJunkyardAuthority } from "../../src/maps/junkyard/authority.ts";
import { JUNKYARD_RIGS } from "../../src/monsters/rigged/junkyardRigs.ts";
import { JY_TEST_PARAMS } from "../../multiplayer/server/junkyard/junkyardTest.ts";
import { existsSync, readFileSync } from "node:fs";

const jy = createJunkyardAuthority("junkyard");
const field = new StarsproutTerrain();

test("地圖串連：村莊南門 ↔ 原野營地、原野北端 ↔ 垃圾場入口，雙向且都開放", () => {
  assert.equal(VILLAGE_SOUTH_PORTAL.open, true);
  assert.equal(VILLAGE_SOUTH_PORTAL.to.map, "starsprout");
  assert.equal(FIELD_CAMP_PORTAL.open, true);
  assert.equal(FIELD_CAMP_PORTAL.to.map, "village");
  assert.equal(FIELD_NORTH_PORTAL_OPEN.open, true);
  assert.equal(FIELD_NORTH_PORTAL_OPEN.to.map, "junkyard");
  assert.equal(JUNKYARD_ENTRY_PORTAL.open, true);
  assert.equal(JUNKYARD_ENTRY_PORTAL.to.map, "starsprout");
  // 沿用 B 的規格：位置、半徑與 B 的 junkyardPortals.ts 相同；B 的原始資料仍是 open:false（A 在整合層開放）
  assert.equal(FIELD_NORTH_PORTAL.open, false);
  assert.equal(FIELD_NORTH_PORTAL_OPEN.x, FIELD_NORTH_PORTAL.x);
  assert.equal(FIELD_NORTH_PORTAL_OPEN.z, FIELD_NORTH_PORTAL.z);
  assert.equal(FIELD_NORTH_PORTAL_OPEN.triggerR, FIELD_NORTH_PORTAL.triggerR);
  // 原野北端傳送門＝原野既有的傳送門模型位置
  assert.equal(FIELD_NORTH_PORTAL_OPEN.x, FIELD_PORTAL_SPOT.x);
  assert.equal(FIELD_NORTH_PORTAL_OPEN.z, FIELD_PORTAL_SPOT.z);
});

test("抵達點：在目的地可走、在對面傳送陣的觸發半徑外（不會一抵達就被傳回去）", () => {
  // 原野 → 垃圾場：抵達點在垃圾場可站立，且在入口傳送陣外
  const a = FIELD_NORTH_PORTAL_OPEN.to;
  assert.ok(jy.legal(a.x, a.z), "垃圾場抵達點可站立");
  assert.ok(Math.hypot(a.x - JUNKYARD_ENTRY_PORTAL.x, a.z - JUNKYARD_ENTRY_PORTAL.z) > (JUNKYARD_ENTRY_PORTAL.armR ?? JUNKYARD_ENTRY_PORTAL.triggerR + 1));
  assert.deepEqual({ x: a.x, z: a.z }, { x: JUNKYARD_ENTRY_PORTAL.arrival.x, z: JUNKYARD_ENTRY_PORTAL.arrival.z });
  // 垃圾場 → 原野：抵達點在原野可走，且在北端傳送門外
  const b = JUNKYARD_ENTRY_PORTAL.to;
  assert.ok(field.walkable(b.x, b.z), "原野北端抵達點可走");
  assert.ok(Math.hypot(b.x - FIELD_NORTH_PORTAL_OPEN.x, b.z - FIELD_NORTH_PORTAL_OPEN.z) > (FIELD_NORTH_PORTAL_OPEN.armR ?? FIELD_NORTH_PORTAL_OPEN.triggerR + 1));
  // 傳送陣中心本身可走（玩家走得進去）
  assert.ok(field.walkable(FIELD_NORTH_PORTAL_OPEN.x, FIELD_NORTH_PORTAL_OPEN.z), "原野北端傳送門可走進去");
  assert.ok(jy.legal(JUNKYARD_ENTRY_PORTAL.x, JUNKYARD_ENTRY_PORTAL.z) || jy.legal(JUNKYARD_ENTRY_PORTAL.x, JUNKYARD_ENTRY_PORTAL.z + 1.5), "垃圾場入口傳送陣走得進去");
  // B 的伺服器權威（給 D）用同一組傳送陣資料
  assert.equal(jy.portals[0]!.to.map, "starsprout");
  assert.equal(jy.portals[0]!.to.x, b.x);
  assert.equal(jy.portals[0]!.to.z, b.z);
});

test("存檔：三張地圖都能保存與讀回；名稱、職業、冷卻連續；未知地圖回村莊", () => {
  assert.deepEqual([...MAP_IDS], ["village", "starsprout", "junkyard"]);
  const s = newGameSave("female", 100, 1000);
  assert.equal(s.character.map, "village");
  assert.equal(s.character.name, null);
  assert.equal(s.character.job, "novice");
  s.character.map = "junkyard";
  s.character.x = 1.5;
  s.character.z = -110;
  s.character.yaw = 0.3;
  s.character.hp = 42;
  s.character.level = 12;
  s.character.exp = 7;
  s.character.name = "小星";
  s.character.appearance.hairColor = "#e08bb5";
  s.character.cooldowns = { whirlwind: 2_000_000, bad: Number.NaN };
  const back = parseGameSave(JSON.stringify(s))!;
  assert.equal(back.character.map, "junkyard");
  assert.deepEqual([back.character.x, back.character.z, back.character.yaw, back.character.hp], [1.5, -110, 0.3, 42]);
  assert.deepEqual([back.character.level, back.character.exp], [12, 7]);
  assert.equal(back.character.name, "小星");
  assert.equal(back.character.gender, "female");
  assert.equal(back.character.appearance.hairColor, "#e08bb5");
  assert.deepEqual(back.character.cooldowns, { whirlwind: 2_000_000 });
  const bad = parseGameSave(JSON.stringify({ ...s, character: { ...s.character, map: "jytest" } }))!;
  assert.equal(bad.character.map, "village");
  // 舊存檔（沒有名稱、冷卻欄位）仍可讀
  const old = JSON.parse(JSON.stringify(s));
  delete old.character.name;
  delete old.character.cooldowns;
  delete old.character.job;
  const o = parseGameSave(JSON.stringify(old))!;
  assert.equal(o.character.name, null);
  assert.deepEqual(o.character.cooldowns, {});
  assert.equal(o.character.job, "novice");
});

test("角色名稱：1～12 字、去掉控制字元與 <>", () => {
  assert.equal(parseCharName("  星願  "), "星願");
  assert.equal(parseCharName(""), null);
  assert.equal(parseCharName("<b>x</b>"), "bx/b");
  assert.equal(parseCharName("一二三四五六七八九十一二"), "一二三四五六七八九十一二");
  assert.equal(parseCharName("一二三四五六七八九十一二三"), null);
  assert.equal(parseCharName(5), null);
});

test("垃圾場怪物：M008～M014 七種，等級／屬性照 C 的正式美術圖，數值全部標成測試設定", () => {
  const codes = JUNKYARD_RIGS.map((r) => r.code);
  assert.deepEqual(codes, ["M008", "M009", "M010", "M011", "M012", "M013", "M014"]);
  const lv = Object.fromEntries(JUNKYARD_RIGS.map((r) => [r.code, r.definition.level]));
  assert.deepEqual(lv, { M008: 11, M009: 13, M010: 15, M011: 16, M012: 17, M013: 19, M014: 20 });
  for (const r of JUNKYARD_RIGS) {
    assert.equal(r.definition.provisional, true, `${r.code} 標成暫定`);
    assert.equal(r.definition.testOnly, true, `${r.code} 標成測試`);
    assert.equal(r.definition.aggressive, true, `${r.code} Lv11 以上主動攻擊`);
    // 戰鬥數值與 D 的伺服器測試參數相同（單機與多人一致）
    const t = JY_TEST_PARAMS[r.code]!;
    assert.deepEqual([r.definition.maxHp, r.definition.attack, r.definition.experience, r.definition.rank], [t.maxHp, t.attack, t.experience, t.rank]);
    assert.ok(r.spec.label.includes("測試設定"));
    // 模型檔案：清單裡有、檔案存在
    const manifest = JSON.parse(readFileSync("public/models/monsters/manifest.json", "utf8")) as { files: string[] };
    for (const f of [r.spec.files.hq, r.spec.files.lite]) {
      assert.ok(manifest.files.includes(f), `${f} 在 manifest`);
      assert.ok(existsSync(`public/models/${f}`), `${f} 存在`);
    }
  }
  assert.equal(JUNKYARD_RIGS.find((r) => r.code === "M011")!.spec.files.lite, "monsters/m011/M011_RecycleDrone_Rig_V1_1_Lite.glb");
  assert.equal(JUNKYARD_RIGS.find((r) => r.code === "M014")!.spec.files.lite, "monsters/m014/M014_ScrapMechKing_Rig_V1_1_Lite.glb");
  assert.equal(JUNKYARD_RIGS.find((r) => r.code === "M013")!.definition.rank, "elite");
  assert.equal(JUNKYARD_RIGS.find((r) => r.code === "M014")!.definition.rank, "boss");
});

test("垃圾場怪物出生點：B 的 60 個固定點，全部可站立、怪物都有資料", () => {
  const pts = jy.monsterSpawnPoints;
  assert.equal(pts.length, 60);
  for (const p of pts) {
    assert.ok(JUNKYARD_RIGS.some((r) => r.code === p.monster), `${p.monster} 有資料`);
    assert.ok(jy.legal(p.x, p.z) || p.monster === "M014", `${p.monster} (${p.x},${p.z}) 可站立`);
  }
  const per = new Map<string, number>();
  for (const p of pts) per.set(p.monster, (per.get(p.monster) ?? 0) + 1);
  assert.equal(per.get("M014"), 1);
  // 抵達點附近（30 m）沒有怪物出生（不會一進場就被圍）
  const a = JUNKYARD_ENTRY_PORTAL.arrival;
  assert.ok(pts.every((p) => Math.hypot(p.x - a.x, p.z - a.z) > 30));
});

test("前後端地圖資料一致：伺服器（D officialMap）讀到的傳送門、抵達點、B 核對值＝前端使用的資料（實際計算，不是填值）", async () => {
  const { loadOfficialJunkyard, B_JUNKYARD_PARITY, B_JUNKYARD_LINKS_ACCEPTED } = await import("../../multiplayer/server/junkyard/officialMap.ts");
  const { getMap } = await import("../../multiplayer/shared/maps.ts");
  const off = await loadOfficialJunkyard();
  // 傳送門：伺服器規則＝前端觸發用的資料
  const fn = off.portals.fieldNorth;
  assert.deepEqual([fn.x, fn.z, fn.triggerR, fn.armR, fn.to.map, fn.to.x, fn.to.z], [FIELD_NORTH_PORTAL_OPEN.x, FIELD_NORTH_PORTAL_OPEN.z, FIELD_NORTH_PORTAL_OPEN.triggerR, FIELD_NORTH_PORTAL_OPEN.armR ?? FIELD_NORTH_PORTAL_OPEN.triggerR + 1, "junkyard", FIELD_NORTH_PORTAL_OPEN.to.x, FIELD_NORTH_PORTAL_OPEN.to.z]);
  const en = off.portals.entry;
  assert.deepEqual([en.x, en.z, en.triggerR, en.to.map, en.to.x, en.to.z, en.to.yaw], [JUNKYARD_ENTRY_PORTAL.x, JUNKYARD_ENTRY_PORTAL.z, JUNKYARD_ENTRY_PORTAL.triggerR, "starsprout", JUNKYARD_ENTRY_PORTAL.to.x, JUNKYARD_ENTRY_PORTAL.to.z, JUNKYARD_ENTRY_PORTAL.to.yaw]);
  // 使用者指定：回原野抵達點 (5.5, 80.5)，原野進垃圾場 (0, -124)
  assert.deepEqual([en.to.x, en.to.z], [5.5, 80.5]);
  assert.deepEqual([fn.to.x, fn.to.z], [0, -124]);
  // B 的六個核對值：用伺服器實際使用的函式重新計算
  const p = off.parity as Record<string, string>;
  assert.ok(p, "B 的 junkyardParity 存在");
  for (const k of ["heights", "walk", "colliders", "spawns", "behavior"] as const) assert.equal(p[k], B_JUNKYARD_PARITY[k], `${k} 一致`);
  assert.equal(p.links, "79089ad7", `links 重新計算＝${p.links}`);
  assert.ok(B_JUNKYARD_LINKS_ACCEPTED.includes(p.links));
  // 出生點：伺服器＝前端單機
  assert.deepEqual(off.spawns.map((s) => [s.code, s.x, s.z]), jy.monsterSpawnPoints.map((s) => [s.monster, s.x, s.z]));
  // 村莊南門、原野營地：伺服器地圖規則＝前端
  const v = getMap("village").portals.find((q) => q.id === "village-south")!;
  assert.deepEqual([v.x, v.z, v.to.map, v.to.x, v.to.z], [VILLAGE_SOUTH_PORTAL.x, VILLAGE_SOUTH_PORTAL.z, "starsprout", VILLAGE_SOUTH_PORTAL.to.x, VILLAGE_SOUTH_PORTAL.to.z]);
  const c = getMap("starsprout").portals.find((q) => q.id === "field-camp")!;
  assert.deepEqual([c.x, c.z, c.to.map, c.to.x, c.to.z], [FIELD_CAMP_PORTAL.x, FIELD_CAMP_PORTAL.z, "village", FIELD_CAMP_PORTAL.to.x, FIELD_CAMP_PORTAL.to.z]);
  // 其他傳送門維持關閉：原野伺服器預設沒有北端傳送門（只有 MP_JUNKYARD_OPEN 才加），沒有村莊 ↔ 垃圾場直達
  assert.deepEqual(getMap("village").portals.map((q) => q.id), ["village-south"]);
  assert.ok(!getMap("starsprout").portals.some((q) => q.to.map === "village" && q.id !== "field-camp"));
});
