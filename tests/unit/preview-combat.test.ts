import assert from "node:assert/strict";
import { test } from "node:test";
import { PREVIEW_COMBAT, PreviewCombat, previewSpawnPoints, separate } from "../../src/game/previewCombat.ts";
import { MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";
import { MonsterInstance } from "../../src/monsters/framework/MonsterInstance.ts";
import { createMonsterRegistry } from "../../src/monsters/framework/index.ts";

const boboDef = MONSTER_DEFINITIONS.find((d) => d.monsterId === "star_dew_bobo")!;
const timings = createMonsterRegistry().profile(boboDef.animationProfileId).anim.timings;
const bobo = (x: number, z: number, id = "b1"): MonsterInstance => new MonsterInstance(id, boboDef, timings, { x, y: 0, z });

// Stage 9.2a（2026-12-22）：怪物平衡（使用者 2026-12-21 授權製作端設計未定案的數值）→ 生命 60 → 240、攻擊 8 → 5；經驗、重生時間不變
test("星露啵啵數值（Stage 9.2a 平衡值）沒有被別處意外修改", () => {
  assert.equal(boboDef.maxHp, 240);
  assert.equal(boboDef.attack, 5);
  assert.equal(boboDef.experience, 12);
  assert.equal(boboDef.respawnTime, 10);
});

test("玩家攻擊：範圍內最近目標、冷卻 1 秒、3 下擊敗、死亡中不再受傷", () => {
  const c = new PreviewCombat();
  const near = bobo(1, 0, "near");
  near.currentHp = 3 * PREVIEW_COMBAT.playerAttackDamage; // Stage 9.2a：只為了保留「3 下擊敗」的原情境（正式生命已改為 240）
  const far = bobo(2, 0, "far");
  const out = bobo(5, 0, "out");
  const ms = [far, near, out];
  const r1 = c.playerAttack(0, 0, 0, ms);
  assert.ok(r1.ok && r1.targetId === "near" && r1.damage === PREVIEW_COMBAT.playerAttackDamage);
  assert.deepEqual(c.playerAttack(0.5, 0, 0, ms), { ok: false, reason: "cooldown" });
  assert.ok(c.playerAttack(1.0, 0, 0, ms).ok);
  const r3 = c.playerAttack(2.0, 0, 0, ms);
  assert.ok(r3.ok && r3.killed);
  assert.equal(near.currentHp, 0);
  assert.equal(near.isAlive, false);
  // 死亡的不再是目標 → 改打下一隻
  const r4 = c.playerAttack(3.0, 0, 0, ms);
  assert.ok(r4.ok && r4.targetId === "far");
  assert.deepEqual(c.playerAttack(4.0, 10, 10, ms), { ok: false, reason: "no-target" });
});

test("怪物撞擊：範圍內才扣 HP、扣怪物 attack；歸零倒地、2 秒後滿血復活", () => {
  const c = new PreviewCombat();
  const m = bobo(1, 0);
  assert.equal(c.monsterImpact(0, m, 10, 0), 0, "太遠不扣");
  let t = 0;
  while (!c.isDown) {
    assert.equal(c.monsterImpact(t, m, 0, 0), boboDef.attack);
    t += 2;
  }
  assert.equal(c.hp, 0);
  assert.equal(c.hitsTaken, Math.ceil(PREVIEW_COMBAT.playerMaxHp / boboDef.attack));
  assert.equal(c.monsterImpact(t, m, 0, 0), 0, "倒地中不再受傷");
  assert.deepEqual(c.playerAttack(t, 0, 0, [m]), { ok: false, reason: "down" });
  assert.equal(c.update(t - 2 + PREVIEW_COMBAT.downSeconds - 0.01), false);
  assert.equal(c.update(t - 2 + PREVIEW_COMBAT.downSeconds), true);
  assert.equal(c.hp, PREVIEW_COMBAT.playerMaxHp);
  assert.equal(c.isDown, false);
});

test("生成點：出生點前方 6–9 公尺、互相分開", () => {
  for (const yaw of [0, 1, -2.2, Math.PI]) {
    const pts = previewSpawnPoints(0, 0, yaw);
    assert.equal(pts.length, 3);
    for (const p of pts) {
      const d = Math.hypot(p.x, p.z);
      assert.ok(d >= 6 - 1e-9 && d <= 9 + 1e-9, `distance ${d}`);
      // 在前方：與前進方向夾角小於 45°
      const dot = (p.x * Math.sin(yaw) + p.z * Math.cos(yaw)) / d;
      assert.ok(dot > Math.SQRT1_2);
    }
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.z - pts[j]!.z) > 2);
  }
});

test("鎖定：已鎖定目標在範圍內就不換目標；離開範圍或死亡才換", () => {
  const c = new PreviewCombat();
  const a = bobo(2, 0, "a");
  const b = bobo(2.2, 0, "b");
  const ms = [a, b];
  assert.equal(c.lockTarget(0, 0, ms)?.instanceId, "a");
  // b 靠得更近，但仍維持鎖定 a
  b.currentPosition.x = 0.5;
  assert.equal(c.lockTarget(0, 0, ms)?.instanceId, "a");
  const r = c.playerAttack(0, 0, 0, ms);
  assert.ok(r.ok && r.targetId === "a");
  // a 離開範圍 → 改鎖 b
  a.currentPosition.x = 10;
  assert.equal(c.lockTarget(0, 0, ms)?.instanceId, "b");
});

test("間距：重疊的怪物被推開到至少 minDist，且不進入玩家半徑", () => {
  const pts = [{ x: 0, z: 1 }, { x: 0.05, z: 1 }, { x: 0, z: 1 }];
  separate(pts, 1.0, { x: 0, z: 0, minDist: 0.85 }, 8);
  for (let i = 0; i < pts.length; i++) {
    assert.ok(Math.hypot(pts[i]!.x, pts[i]!.z) >= 0.85 - 1e-9, "不進玩家身體");
    for (let j = i + 1; j < pts.length; j++) {
      assert.ok(Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.z - pts[j]!.z) >= 0.95, `pair ${i},${j}`);
    }
  }
  // 已有足夠間距時不移動
  const far = [{ x: 0, z: 3 }, { x: 2, z: 3 }];
  separate(far, 1.0, { x: 0, z: 0, minDist: 0.85 });
  assert.deepEqual(far, [{ x: 0, z: 3 }, { x: 2, z: 3 }]);
});

test("倒地：debugKnockDown 立即倒地，2 秒後滿血復活", () => {
  const c = new PreviewCombat();
  c.debugKnockDown(5);
  assert.ok(c.isDown && c.hp === 0);
  assert.equal(c.update(6.9), false);
  assert.equal(c.update(7), true);
  assert.ok(!c.isDown && c.hp === PREVIEW_COMBAT.playerMaxHp);
});
