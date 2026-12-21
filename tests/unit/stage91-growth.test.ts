import { test } from "node:test";
import assert from "node:assert/strict";
import { EXP_TABLE, MAX_LEVEL, expToNext, gainExp, levelStats, sanitizeProgress } from "../../src/core/progression.ts";
import { baseStatsForLevel, combatTuningFromStats, FIELD_TEST } from "../../src/game/fieldRules.ts";
import { CORE_RULES } from "../../src/core/rules.ts";

test("9.1 等級上限 20：經驗表 19 格、遞增；滿級不再累積", () => {
  assert.equal(MAX_LEVEL, CORE_RULES.maxLevel);
  assert.equal(EXP_TABLE.length, MAX_LEVEL - 1);
  for (let i = 1; i < EXP_TABLE.length; i++) assert.ok(EXP_TABLE[i]! > EXP_TABLE[i - 1]!);
  assert.equal(expToNext(20), 0);
  const p = { level: 19, exp: 0 };
  assert.equal(gainExp(p, 999999), 1);
  assert.deepEqual(p, { level: 20, exp: 0 });
  assert.equal(gainExp(p, 500), 0);
  assert.deepEqual(p, { level: 20, exp: 0 });
  const q = { level: 1, exp: 0 };
  assert.equal(gainExp(q, 1e9), 19, "一次大量經驗最多升到 20");
  assert.equal(q.level, 20);
});

test("9.1 存檔整理：超過上限的等級收斂到 20；負數、非數字 → Lv.1", () => {
  assert.deepEqual(sanitizeProgress(57, 123), { level: 20, exp: 0 });
  assert.deepEqual(sanitizeProgress(-3, -5), { level: 1, exp: 0 });
  assert.deepEqual(sanitizeProgress("x", null), { level: 1, exp: 0 });
  assert.deepEqual(sanitizeProgress(3, 99999), { level: 3, exp: expToNext(3) - 1 });
});

test("9.1 成長：Lv.1 與原本基礎值相同；每級線性增加；攻速不隨等級提升", () => {
  assert.deepEqual(baseStatsForLevel(1), { ...FIELD_TEST.baseStats });
  let prev = levelStats(1);
  for (let lv = 2; lv <= 20; lv++) {
    const s = levelStats(lv);
    assert.ok(s.maxHp > prev.maxHp && s.attack > prev.attack && s.defense > prev.defense && s.maxMp > prev.maxMp);
    assert.equal(s.attackSpeed, 100);
    prev = s;
  }
  assert.deepEqual(levelStats(20), { attack: 252, attackSpeed: 100, defense: 107, maxHp: 480, maxMp: 135 });
  assert.deepEqual(levelStats(99), levelStats(20));
  const t1 = combatTuningFromStats(baseStatsForLevel(1)), t10 = combatTuningFromStats(baseStatsForLevel(10));
  assert.equal(t1.attackDamage, 20);
  assert.equal(t10.attackDamage, 34);
  assert.ok(t10.damageTakenMul < t1.damageTakenMul);
});

test("9.1 伺服器：依等級設定生命與魔力上限；升級回滿、其餘情況只限制在上限內", async () => {
  const { applyLevelStats } = await import("../../multiplayer/server/combat/FieldCombat.ts");
  const cs = { level: 5, hp: 10, maxHp: 100, mp: 3, maxMp: 40, statsDirty: false };
  applyLevelStats(cs, false);
  assert.deepEqual([cs.hp, cs.maxHp, cs.mp, cs.maxMp, cs.statsDirty], [10, 180, 3, 60, true]);
  applyLevelStats(cs, true);
  assert.deepEqual([cs.hp, cs.mp], [180, 60]);
  cs.level = 1;
  applyLevelStats(cs, false);
  assert.deepEqual([cs.hp, cs.maxHp, cs.mp, cs.maxMp], [100, 100, 40, 40]);
});
