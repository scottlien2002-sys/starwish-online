/**
 * Stage 8.8：三地圖世界串連（星芽村 ↔ 星芽原野 ↔ 星廢垃圾場）抵達點驗證。
 * 全部用伺服器權威（multiplayer/shared/maps.ts、src/maps/junkyard/authority.ts）判定，不另做一套規則：
 *   - 每一個傳送門都有對應的回程門，目的地是對方地圖
 *   - 抵達點（含多人錯開位置）在目的地圖合法站立：可走、不在碰撞物內、不在地圖外、地面高度正常
 *   - 抵達點在目的地傳送門的 armR 外（不會立刻又被傳回去）
 *   - 抵達點在所有主動攻擊怪物的威脅範圍外（偵測半徑＋巡邏半徑＋出生區半徑）
 *   - 抵達後可以往外走（不是被困住的位置）
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { getMap } from "../../multiplayer/shared/maps.ts";
import { VILLAGE_SOUTH_PORTAL, FIELD_CAMP_PORTAL } from "../../src/game/worldPortals.ts";
import { FIELD_NORTH_PORTAL, JUNKYARD_ENTRY } from "../../src/game/junkyardPortals.ts";
import { createJunkyardAuthority } from "../../src/maps/junkyard/authority.ts";
import { ZONES as FIELD_ZONES, ARENA as FIELD_ARENA, PORTAL as FIELD_PORTAL_PLAT } from "../../src/maps/starsprout/layout.ts";
import { MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";

type Auth = { legal(x: number, z: number): boolean; ground(x: number, z: number): number; resolve(x0: number, z0: number, x1: number, z1: number): { x: number; z: number } };

const village = getMap("village");
const field = getMap("starsprout");
const junkyard = createJunkyardAuthority();
const auth = (m: string): Auth => (m === "village" ? village : m === "starsprout" ? field : m === "junkyard" ? junkyard : assert.fail(`unknown map ${m}`));

/** 四個傳送門（地圖 → 門 → 目的地） */
const LINKS = [
  { from: "village", portal: VILLAGE_SOUTH_PORTAL },
  { from: "starsprout", portal: FIELD_CAMP_PORTAL },
  { from: "starsprout", portal: FIELD_NORTH_PORTAL },
  { from: "junkyard", portal: JUNKYARD_ENTRY },
] as const;

/** 多人錯開（與伺服器原野／垃圾場 spawn 相同的 0.8 m 網格） */
const OFFSETS: readonly [number, number][] = [[0, 0], [-0.8, 0], [0.8, 0], [0, 0.8], [-0.8, 0.8], [0.8, 0.8]];

/** 原野怪物威脅圈：區中心、區半徑＋偵測＋巡邏（Boss 只出在區中心，區半徑不計） */
function fieldThreats(): { id: string; x: number; z: number; r: number }[] {
  const out: { id: string; x: number; z: number; r: number }[] = [];
  for (const z of FIELD_ZONES) {
    if (!z.monster) continue;
    const name = z.monster.replace(/（Boss）$/, "");
    const def = MONSTER_DEFINITIONS.find((d) => d.name === name);
    assert.ok(def, `原野怪物設定找不到：${name}`);
    const boss = z.cap === 1;
    out.push({ id: z.id, x: z.x, z: z.z, r: (boss ? 0 : z.r) + def.aggroRange + def.patrolRadius });
  }
  return out;
}

/** 垃圾場威脅圈：每一個固定出生點＋偵測半徑＋巡邏餘量 3 m */
function junkyardThreats(): { id: string; x: number; z: number; r: number }[] {
  const aggro = new Map(junkyard.monsterZones.map((s) => [s.id, s.aggroR] as const));
  return junkyard.monsterSpawnPoints.map((p) => ({ id: p.zone, x: p.x, z: p.z, r: (aggro.get(p.zone) ?? 18) + 3 }));
}

const THREATS: Record<string, { id: string; x: number; z: number; r: number }[]> = { village: [], starsprout: fieldThreats(), junkyard: junkyardThreats() };

/** 目的地地圖上，回程傳送門的位置與 armR（triggerR＋1，與伺服器相同） */
function returnPortals(map: string) {
  return LINKS.filter((l) => l.from === map).map((l) => ({ id: l.portal.id, x: l.portal.x, z: l.portal.z, armR: l.portal.triggerR + 1 }));
}

test("每一個傳送門都有回程門，目的地圖互相對應", () => {
  const pairs = LINKS.map((l) => `${l.from}->${l.portal.to.map}`).sort();
  assert.deepEqual(pairs, ["junkyard->starsprout", "starsprout->junkyard", "starsprout->village", "village->starsprout"]);
});

test("垃圾場傳送門維持關閉（由 A 統一啟用）；村莊 ↔ 原野開啟", () => {
  assert.equal(FIELD_NORTH_PORTAL.open, false);
  assert.equal(VILLAGE_SOUTH_PORTAL.open, true);
  assert.equal(getMap("starsprout").portals.some((p) => p.id === FIELD_NORTH_PORTAL.id), false, "原野伺服器不得出現往垃圾場的門");
});

for (const l of LINKS) {
  const to = l.portal.to;
  test(`抵達點 ${l.portal.id} → ${to.map} (${to.x}, ${to.z})：合法、地面正常、可離開`, () => {
    const a = auth(to.map);
    for (const [ox, oz] of OFFSETS) {
      const x = to.x + ox;
      const z = to.z + oz;
      assert.ok(a.legal(x, z), `${l.portal.id} 錯開 (${ox},${oz}) 不合法：(${x}, ${z})`);
      const g = a.ground(x, z);
      assert.ok(Number.isFinite(g) && g > -2 && g < 40, `${l.portal.id} 地面高度異常 ${g}`);
      // 錯開位置與中心的地面差 < 0.5 m（不是在斜坡／台階邊）
      assert.ok(Math.abs(g - a.ground(to.x, to.z)) < 0.5, `${l.portal.id} 錯開位置高低差 ${g}`);
    }
    // 8 個方向走 1.5 m，至少 5 個方向能前進 ≥ 1 m（不是被困住）
    let free = 0;
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2;
      const q = a.resolve(to.x, to.z, to.x + Math.cos(ang) * 1.5, to.z + Math.sin(ang) * 1.5);
      if (Math.hypot(q.x - to.x, q.z - to.z) >= 1) free++;
    }
    assert.ok(free >= 5, `${l.portal.id} 抵達點只有 ${free}/8 方向能走`);
  });

  test(`抵達點 ${l.portal.id} 在目的地傳送門 armR 外、在怪物威脅範圍外`, () => {
    for (const p of returnPortals(to.map)) {
      const d = Math.hypot(to.x - p.x, to.z - p.z);
      assert.ok(d > p.armR + 0.8, `${l.portal.id} 抵達點距 ${p.id} ${d.toFixed(2)} m（armR ${p.armR}）`);
    }
    for (const t of THREATS[to.map]!) {
      for (const [ox, oz] of OFFSETS) {
        const d = Math.hypot(to.x + ox - t.x, to.z + oz - t.z);
        assert.ok(d > t.r + 1, `${l.portal.id} 抵達點在 ${to.map} ${t.id} 威脅範圍內（距 ${d.toFixed(2)}，威脅 ${t.r}）`);
      }
    }
  });
}

test("原野北端抵達點在傳送門平台上、王冠遺跡戰鬥場外", () => {
  const a = FIELD_NORTH_PORTAL.to.map === "junkyard" ? JUNKYARD_ENTRY.to : assert.fail();
  assert.ok(Math.hypot(a.x - FIELD_ARENA.x, a.z - FIELD_ARENA.z) > FIELD_ARENA.r + 2, "抵達點在戰鬥場內");
  assert.ok(Math.hypot(a.x - FIELD_PORTAL_PLAT.x, a.z - FIELD_PORTAL_PLAT.z) < FIELD_PORTAL_PLAT.r + 1, "抵達點不在傳送門平台附近");
  assert.ok(Math.abs(field.ground(a.x, a.z) - FIELD_PORTAL_PLAT.y) < 0.3, "抵達點高度與平台不同");
});

test("垃圾場權威：11 區、60 出生點、Boss 在戰鬥場內、所有出生點合法", () => {
  assert.equal(junkyard.monsterZones.length, 11);
  assert.equal(junkyard.monsterSpawnPoints.length, 60);
  const boss = junkyard.monsterSpawnPoints.filter((p) => p.zone === "S14");
  assert.equal(boss.length, 1);
  assert.ok(Math.hypot(boss[0]!.x - junkyard.arena.x, boss[0]!.z - junkyard.arena.z) < junkyard.arena.r);
  for (const p of junkyard.monsterSpawnPoints) assert.ok(junkyard.terrainQuery.canStand(p.x, p.z, 0.27), `出生點不合法 ${p.zone} (${p.x},${p.z})`);
});
