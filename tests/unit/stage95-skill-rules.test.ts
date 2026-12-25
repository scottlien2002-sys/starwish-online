/**
 * Stage 9.5 技能與魔力的規則層（2026-12-25；還沒有接到遊戲）。⚠ 消耗表與回復是製作端設計的測試設定。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SKILL_MP_COST, MP_RULES, skillMpCost, hasMpFor, spendMp, regenMp } from "../../src/core/skillRules.ts";
import { SKILLS } from "../../src/combat-vfx/core/skills.ts";
import { levelStats } from "../../src/core/progression.ts";
import { MP_TEST } from "../../multiplayer/server/combat/targeting.ts";

test("消耗表剛好涵蓋六個展示技能，都是正整數；Lv.1 的魔力（40）每一個都至少放得出 5 次", () => {
  assert.deepEqual(Object.keys(SKILL_MP_COST).sort(), SKILLS.map((s) => s.id).sort());
  const max = levelStats(1).maxMp;
  assert.equal(max, 40);
  for (const s of SKILLS) {
    const c = skillMpCost(s.id);
    assert.ok(Number.isInteger(c) && c > 0, s.id);
    assert.ok(Math.floor(max / c) >= 5, `${s.id}: Lv.1 只能放 ${Math.floor(max / c)} 次`);
  }
  assert.equal(skillMpCost("no_such_skill"), 0);
});

test("回復和多人伺服器現在用的值相同（每秒 2）；範圍技能比單體技能貴或一樣、最便宜的是魔法彈", () => {
  assert.equal(MP_RULES.regenPerSec, MP_TEST.regenPerSec);
  assert.ok(SKILL_MP_COST.star_meteor! >= SKILL_MP_COST.staff_cast!);
  assert.ok(SKILL_MP_COST.whirlwind! >= SKILL_MP_COST.leap_slam!);
  assert.equal(Math.min(...Object.values(SKILL_MP_COST)), SKILL_MP_COST.staff_cast);
});

test("扣魔力：夠才扣、不夠不扣；回復不超過上限；坐下休息另外每秒 +3% 上限", () => {
  assert.equal(hasMpFor(6, "triple_slash"), true);
  assert.equal(hasMpFor(5.9, "triple_slash"), false);
  assert.equal(spendMp(40, "star_meteor"), 32);
  assert.equal(spendMp(7, "star_meteor"), null);
  assert.equal(spendMp(3, "no_such_skill"), 3);
  assert.equal(regenMp(10, 40, 1), 12);
  assert.equal(regenMp(39.5, 40, 1), 40);
  assert.equal(regenMp(10, 40, 0), 10);
  assert.equal(regenMp(10, 40, -1), 10);
  assert.equal(regenMp(50, 40, 1), 40, "上限變小（脫裝備、降級不會發生，但不能超過）");
  assert.ok(Math.abs(regenMp(0, 135, 1, true) - (2 + 135 * 0.03)) < 1e-9);
});

test("長期：一直放三連斬時魔力每 3 秒夠放一次（6 ÷ 每秒 2）；滿魔力連放 6 次後要等", () => {
  let mp = levelStats(1).maxMp;
  let casts = 0;
  while (spendMp(mp, "triple_slash") !== null) {
    mp = spendMp(mp, "triple_slash")!;
    casts++;
  }
  assert.deepEqual([casts, mp], [6, 4]);
  assert.equal(hasMpFor(regenMp(mp, 40, 0.9), "triple_slash"), false);
  assert.equal(hasMpFor(regenMp(mp, 40, 1), "triple_slash"), true);
});
