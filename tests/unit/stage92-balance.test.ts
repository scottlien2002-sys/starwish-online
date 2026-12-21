import { test } from "node:test";
import assert from "node:assert/strict";
import { LEGACY_PREVIEW_MONSTER_STATS, MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";
import { JY_TEST_PARAMS } from "../../multiplayer/server/junkyard/junkyardTest.ts";
import { COMBAT_TEST_RULES } from "../../multiplayer/server/combat/rules.ts";
import { MAX_LEVEL } from "../../src/core/progression.ts";
import { baseStatsForLevel, combatTuningFromStats } from "../../src/game/fieldRules.ts";
import { createMonsterRegistry } from "../../src/monsters/framework/index.ts";
import { MonsterInstance } from "../../src/monsters/framework/MonsterInstance.ts";

/**
 * Stage 9.2a 怪物平衡（設計目標見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §怪物平衡）。
 * 模型與 tools/sim/growth-sim.ts 相同：只算普通攻擊（命中 95%、暴擊 10% ×1.5）、沒有裝備／寵物／技能／藥水；怪物每個冷卻打一下。
 * 目標：
 *  - 一般怪：玩家在「會打這種怪的等級區間」（這種怪的等級 ～ 下一種一般怪的等級 − 1）擊殺 5～8 秒、每隻損失生命 10～20%
 *  - 精英：同等級約 30 秒（25～35），站著打完不會倒
 *  - Boss：同等級 90～150 秒；站著硬打會倒（損失 > 100% → 需要走位）
 */
interface Mon { id: string; level: number; rank: string; maxHp: number; attack: number; cd: number }
const mons: Mon[] = [
  ...MONSTER_DEFINITIONS.filter((m) => !m.testOnly).map((m) => ({ id: m.monsterId, level: m.level, rank: m.rank ?? "normal", maxHp: m.maxHp, attack: m.attack, cd: m.attackCooldown })),
  ...Object.entries(JY_TEST_PARAMS).map(([k, m]) => ({ id: k, level: m.level, rank: m.rank, maxHp: m.maxHp, attack: m.attack, cd: m.attackCooldown })),
].sort((a, b) => a.level - b.level);

function fight(lv: number, m: Mon): { ttk: number; lossPct: number } {
  const t = combatTuningFromStats(baseStatsForLevel(lv));
  const dps = (t.attackDamage * COMBAT_TEST_RULES.hitRate * (1 + COMBAT_TEST_RULES.critRate * (COMBAT_TEST_RULES.critMult - 1))) / t.attackInterval;
  const ttk = m.maxHp / dps;
  const taken = Math.max(1, Math.round(m.attack * t.damageTakenMul)) * (ttk / m.cd);
  return { ttk, lossPct: (taken / t.maxHp) * 100 };
}

test("Stage 9.2a：怪物清單＝M001～M014（7＋7），等級沒有被改動（已定案）", () => {
  assert.equal(mons.length, 14);
  assert.deepEqual(mons.map((m) => m.level), [1, 3, 5, 7, 8, 9, 10, 11, 13, 15, 16, 17, 19, 20]);
  assert.deepEqual(mons.filter((m) => m.rank === "elite").map((m) => m.id), ["carrot_king", "M013"]);
  assert.deepEqual(mons.filter((m) => m.rank === "boss").map((m) => m.id), ["crown_hammer_rabbit", "M014"]);
});

test("Stage 9.2a：一般怪在對應等級區間擊殺 5～8 秒、每隻損失生命 10～20%", () => {
  const normals = mons.filter((m) => m.rank === "normal");
  const rows: string[] = [];
  for (let lv = 1; lv <= MAX_LEVEL; lv++) {
    const m = normals.filter((x) => x.level <= lv).at(-1)!;
    const f = fight(lv, m);
    rows.push(`Lv${lv} vs ${m.id}: ${f.ttk.toFixed(1)}s ${f.lossPct.toFixed(0)}%`);
    assert.ok(f.ttk >= 5 && f.ttk <= 8, `Lv${lv} 打 ${m.id} 擊殺 ${f.ttk.toFixed(2)} 秒（目標 5～8）`);
    assert.ok(f.lossPct >= 10 && f.lossPct <= 20, `Lv${lv} 打 ${m.id} 損失 ${f.lossPct.toFixed(1)}%（目標 10～20）`);
  }
  assert.equal(rows.length, MAX_LEVEL);
});

test("Stage 9.2a：精英同等級約 30 秒、打得贏；Boss 同等級 90～150 秒、站著硬打會倒（需要走位）", () => {
  for (const m of mons.filter((x) => x.rank === "elite")) {
    const f = fight(m.level, m);
    assert.ok(f.ttk >= 25 && f.ttk <= 35, `${m.id} 擊殺 ${f.ttk.toFixed(1)} 秒（目標約 30）`);
    assert.ok(f.lossPct >= 40 && f.lossPct < 100, `${m.id} 損失 ${f.lossPct.toFixed(0)}%（有壓力但打得贏）`);
  }
  for (const m of mons.filter((x) => x.rank === "boss")) {
    const f = fight(m.level, m);
    assert.ok(f.ttk >= 90 && f.ttk <= 150, `${m.id} 擊殺 ${f.ttk.toFixed(1)} 秒（目標 90～150）`);
    assert.ok(f.lossPct > 100 && f.lossPct <= 200, `${m.id} 站著硬打損失 ${f.lossPct.toFixed(0)}%（> 100 才需要走位；≤ 200 表示閃掉一半就能贏）`);
  }
});

test("Stage 9.2a：每一級的怪都比前一級耐打、打人更痛（一般怪之間單調遞增）", () => {
  const normals = mons.filter((m) => m.rank === "normal");
  for (let i = 1; i < normals.length; i++) {
    const a = normals[i - 1]!, b = normals[i]!;
    // M011 回收無人機（Lv16）是輕型快速怪：生命可以略低於 Lv15 的 M010，但攻擊仍較高
    if (b.id !== "M011") assert.ok(b.maxHp > a.maxHp, `${b.id} 生命 > ${a.id}`);
    assert.ok(b.attack > a.attack, `${b.id} 攻擊 > ${a.id}`);
  }
});

test("Stage 9.2a：舊測試頁（legacyAggressive）維持平衡前的生命與攻擊；正式遊戲用平衡值", () => {
  const legacy = createMonsterRegistry({ legacyAggressive: true });
  const live = createMonsterRegistry();
  for (const [id, old] of Object.entries(LEGACY_PREVIEW_MONSTER_STATS)) {
    assert.equal(legacy.definition(id).maxHp, old.maxHp, id);
    assert.equal(legacy.definition(id).attack, old.attack, id);
    assert.ok(live.definition(id).maxHp > old.maxHp, `${id} 正式值已調整`);
    // 其他欄位兩邊相同（只差生命、攻擊、舊頁面的主動攻擊旗標）
    const { maxHp: _a, attack: _b, aggressive: _c, ...restLegacy } = legacy.definition(id);
    const { maxHp: _d, attack: _e, aggressive: _f, ...restLive } = live.definition(id);
    assert.deepEqual(restLegacy, restLive, id);
  }
  assert.equal(legacy.definition("star_dew_bobo").maxHp, 60);
  assert.equal(live.definition("star_dew_bobo").maxHp, 240);
});

test("Stage 9.2a：多人連線時怪物生命上限以伺服器為準（serverMaxHp）；單機用怪物定義", () => {
  const reg = createMonsterRegistry();
  const def = reg.definition("star_dew_bobo");
  const inst = new MonsterInstance("b#1", def, reg.profile(def.animationProfileId).anim.timings, { x: 0, y: 0, z: 0 });
  assert.equal(inst.maxHp, def.maxHp);
  inst.serverMaxHp = 60; // 伺服器還是舊版（60）時，前端血條用 60 當上限
  inst.currentHp = 60;
  assert.equal(inst.maxHp, 60);
  assert.equal(inst.currentHp / inst.maxHp, 1, "滿血顯示為滿");
  inst.serverMaxHp = null;
  assert.equal(inst.maxHp, 240);
});
