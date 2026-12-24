import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { attackDamage, COMBAT_RULES, combatRates, combatRatesText, expectedDamageFactor, rollAttack, rollBlock } from "../../src/core/combatRules.ts";
import { COMBAT_TEST_RULES } from "../../multiplayer/server/combat/rules.ts";
import { createRng } from "../../src/core/rng.ts";
import { PreviewCombat, PREVIEW_COMBAT, type CombatRollSource } from "../../src/game/previewCombat.ts";
import { MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";
import { MonsterInstance } from "../../src/monsters/framework/MonsterInstance.ts";
import { createMonsterRegistry } from "../../src/monsters/framework/index.ts";
import { FieldSkills, type SkillHost } from "../../src/game/fieldSkills.ts";
import type { AffixConfig } from "../../src/config/validate.ts";
import { addEquip, equipBonus, newEquipState, resolveEquipment, wear, type EquipCfg, type RawEquipmentConfig } from "../../src/economy/equipment.ts";
import { EQUIP_SLOTS } from "../../src/core/gameSave.ts";

/**
 * Stage 9.4b-2：命中／暴擊／格擋接進單機戰鬥（設計見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §裝備「9.4b-2」）。
 * 規則：src/core/combatRules.ts；單機普通攻擊與怪物攻擊：PreviewCombat.rolls；技能：FieldSkills 的 host.roll。
 */
const read = (p: string): unknown => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const affixes = read("../../src/config/affixes.json") as AffixConfig;
const cfg: EquipCfg = resolveEquipment("test", read("../../src/config/equipment.json") as RawEquipmentConfig, affixes);

const boboDef = MONSTER_DEFINITIONS.find((d) => d.monsterId === "star_dew_bobo")!;
const timings = createMonsterRegistry().profile(boboDef.animationProfileId).anim.timings;
const bobo = (x: number, z: number, id = "b1"): MonsterInstance => new MonsterInstance(id, boboDef, timings, { x, y: 0, z });

test("基礎值和多人伺服器的測試規則相同（單機與伺服器同一組數字）", () => {
  assert.equal(COMBAT_RULES.baseHit, COMBAT_TEST_RULES.hitRate);
  assert.equal(COMBAT_RULES.baseCrit, COMBAT_TEST_RULES.critRate);
  assert.equal(COMBAT_RULES.critMult, COMBAT_TEST_RULES.critMult);
  assert.equal(COMBAT_RULES.baseBlock, COMBAT_TEST_RULES.playerBlockRate);
  assert.deepEqual(combatRates(null), { hit: 0.95, crit: 0.1, block: 0 });
  assert.deepEqual(combatRates({}), { hit: 0.95, crit: 0.1, block: 0 });
});

test("詞條是加在基礎值上的百分點；各自有上限（命中 100%、暴擊 50%、格擋 50%）", () => {
  const near = (a: number, b: number): void => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
  near(combatRates({ hitRate: 6 }).hit, 1); // 95＋6 → 上限 100
  near(combatRates({ hitRate: 3 }).hit, 0.98);
  near(combatRates({ critRate: 20 }).crit, 0.3);
  near(combatRates({ critRate: 90 }).crit, 0.5);
  near(combatRates({ blockRate: 48 }).block, 0.48); // 6 件防具都是格擋 +8%
  near(combatRates({ blockRate: 80 }).block, 0.5);
  // 不合法的輸入當成 0，不會變成 NaN 或負的機率
  assert.deepEqual(combatRates({ hitRate: Number.NaN, critRate: -500, blockRate: -3 }), { hit: 0.95, crit: 0, block: 0 });
});

test("已定案的詞條數值能達到的最大值都在上限以內（上限不會吃掉已定案的詞條）", () => {
  const max = (kind: "weapon" | "armor", stat: string): number => Math.max(...affixes[kind].find((a) => a.stat === stat)!.values);
  // 武器只有一把：命中 +10、暴擊 +20；防具 6 件：格擋 +8 × 6
  assert.equal(max("weapon", "hitRate"), 10);
  assert.equal(max("weapon", "critRate"), 20);
  assert.equal(max("armor", "blockRate"), 8);
  assert.ok(COMBAT_RULES.baseCrit + max("weapon", "critRate") / 100 <= COMBAT_RULES.critCap);
  assert.ok(COMBAT_RULES.baseBlock + (6 * max("armor", "blockRate")) / 100 <= COMBAT_RULES.blockCap);
  // 命中：最小的命中詞條（+6）就到 100% → 命中詞條的三個數值效果相同（GDD 有記錄這一點）
  assert.equal(combatRates({ hitRate: Math.min(...affixes.weapon.find((a) => a.stat === "hitRate")!.values) }).hit, 1);
});

test("身上的裝備 → 機率：武器暴擊 +20、6 件防具格擋 +8", () => {
  const st = newEquipState();
  for (const s of EQUIP_SLOTS) {
    const it = addEquip(cfg, st, `t1_${s}${s === "weapon" ? "_sword" : ""}`, "test")!;
    it.affix = s === "weapon" ? { stat: "critRate", value: 20 } : { stat: "blockRate", value: 8 };
    assert.ok(wear(cfg, st, it.uid, 20, "sword").ok);
  }
  const r = combatRates(equipBonus(cfg, st));
  assert.ok(Math.abs(r.crit - 0.3) < 1e-9 && Math.abs(r.block - 0.48) < 1e-9 && r.hit === 0.95);
  assert.equal(combatRatesText(r), "命中 95%｜暴擊 30%（傷害 ×1.5）｜格擋 48%");
});

test("判定順序和伺服器相同：先命中（亂數 > 命中率＝落空）、命中後才擲暴擊；必定暴擊的段不會落空、不消耗亂數", () => {
  const seq = (vals: number[]): (() => number) & { used: () => number } => {
    let i = 0;
    const f = (() => vals[i++]!) as (() => number) & { used: () => number };
    f.used = () => i;
    return f;
  };
  const rates = combatRates(null);
  let n = seq([0.96]);
  assert.deepEqual(rollAttack(rates, n), { miss: true, crit: false });
  assert.equal(n.used(), 1); // 落空就不擲暴擊
  n = seq([0.95, 0.05]);
  assert.deepEqual(rollAttack(rates, n), { miss: false, crit: true }); // 0.95 不大於 0.95 → 命中；0.05 < 0.1 → 暴擊
  n = seq([0.2, 0.1]);
  assert.deepEqual(rollAttack(rates, n), { miss: false, crit: false }); // 0.1 不小於 0.1 → 沒有暴擊
  assert.equal(n.used(), 2);
  n = seq([0.99]);
  assert.deepEqual(rollAttack(rates, n, true), { miss: false, crit: true });
  assert.equal(n.used(), 0);
  // 命中 100%：亂數最大也不會落空
  assert.equal(rollAttack(combatRates({ hitRate: 10 }), seq([0.999999, 0.9])).miss, false);
  // 格擋：亂數 < 格擋率；格擋率 0 永遠不格擋
  assert.equal(rollBlock(rates, () => 0), false);
  assert.equal(rollBlock(combatRates({ blockRate: 8 }), () => 0.0799), true);
  assert.equal(rollBlock(combatRates({ blockRate: 8 }), () => 0.08), false);
});

test("傷害算式：max(1, 四捨五入(每下傷害 × 倍率 × 暴擊 1.5))", () => {
  assert.equal(attackDamage(20, 1, false), 20);
  assert.equal(attackDamage(20, 1, true), 30);
  assert.equal(attackDamage(29, 1, true), 44); // 43.5 → 44
  assert.equal(attackDamage(22, 1.8, true), 59); // 59.4
  assert.equal(attackDamage(1, 0.1, false), 1);
});

test("長期機率：10 萬次的命中率、暴擊率、格擋率落在設定值 ±1 個百分點內；平均傷害倍率＝期望值", () => {
  const rng = createRng(20261224);
  const rates = combatRates({ hitRate: 0, critRate: 10, blockRate: 12 });
  let miss = 0, crit = 0, block = 0, dmg = 0;
  const N = 100000;
  for (let i = 0; i < N; i++) {
    const r = rollAttack(rates, rng.next);
    if (r.miss) miss++;
    else dmg += attackDamage(100, 1, r.crit);
    if (r.crit) crit++;
    if (rollBlock(rates, rng.next)) block++;
  }
  assert.ok(Math.abs(miss / N - 0.05) < 0.01, `miss ${miss / N}`);
  assert.ok(Math.abs(crit / N - 0.95 * 0.2) < 0.01, `crit ${crit / N}`);
  assert.ok(Math.abs(block / N - 0.12) < 0.01, `block ${block / N}`);
  assert.ok(Math.abs(dmg / N / 100 - expectedDamageFactor(rates)) < 0.01);
  // 沒有裝備：0.95 × 1.05 = 0.9975（和 9.2a 平衡用的模型相同）
  assert.ok(Math.abs(expectedDamageFactor(combatRates(null)) - 0.9975) < 1e-12);
});

const fixed = (o: { miss?: boolean; crit?: boolean; block?: boolean }): CombatRollSource => ({
  attack: () => ({ miss: o.miss === true, crit: o.crit === true }),
  critDamage: (b) => attackDamage(b, 1, true),
  block: () => o.block === true,
});

test("單機普通攻擊：沒有提供判定＝舊行為（必中、沒有暴擊，回傳的物件和以前一樣）", () => {
  const c = new PreviewCombat();
  const m = bobo(1, 0);
  assert.deepEqual(c.playerAttack(0, 0, 0, [m]), { ok: true, targetId: "b1", killed: false, damage: PREVIEW_COMBAT.playerAttackDamage });
  assert.equal(c.monsterImpact(1, m, 0, 0), boboDef.attack);
  assert.equal(c.lastImpactBlocked, false);
  assert.deepEqual([c.crits, c.rolledMisses, c.blocks], [0, 0, 0]);
});

test("單機普通攻擊：未命中不扣血、冷卻照算、帶目標編號；暴擊 ×1.5；一般命中不變", () => {
  const c = new PreviewCombat();
  c.tuning.attackDamage = 29;
  c.tuning.attackInterval = 0.5;
  const m = bobo(1, 0);
  const hp0 = m.currentHp;
  c.rolls = fixed({ miss: true });
  assert.deepEqual(c.playerAttack(0, 0, 0, [m]), { ok: false, reason: "miss", targetId: "b1", rolled: true });
  assert.equal(m.currentHp, hp0);
  assert.equal(c.rolledMisses, 1);
  // 落空也用掉這一下的冷卻
  assert.deepEqual(c.playerAttack(0.2, 0, 0, [m]), { ok: false, reason: "cooldown" });
  c.rolls = fixed({ crit: true });
  assert.deepEqual(c.playerAttack(0.5, 0, 0, [m]), { ok: true, targetId: "b1", killed: false, damage: 44, crit: true });
  assert.equal(m.currentHp, hp0 - 44);
  assert.equal(c.crits, 1);
  c.rolls = fixed({});
  assert.deepEqual(c.playerAttack(1.0, 0, 0, [m]), { ok: true, targetId: "b1", killed: false, damage: 29 });
  // 目標已經不在範圍（原本就有的落空）：不擲命中、不算判定落空
  let rolled = 0;
  c.rolls = { ...fixed({}), attack: () => (rolled++, { miss: false, crit: false }) };
  assert.ok(c.startAttack(1.5, 0, 0, [m], 0.2).ok);
  assert.deepEqual(c.resolvePending(1.7, 50, 0, [m]), { ok: false, reason: "miss" }); // 揮中時玩家已經離開 → 落空，沒有 targetId／rolled
  assert.equal(rolled, 0);
  assert.equal(c.rolledMisses, 1);
});

test("單機怪物攻擊：格擋＝不受傷害、不算受擊次數；沒打到（距離外）不擲格擋；沒格擋照原本的算式", () => {
  const c = new PreviewCombat();
  c.tuning.damageTakenMul = 0.5;
  const m = bobo(1, 0);
  let asked = 0;
  c.rolls = { ...fixed({}), block: () => (asked++, true) };
  assert.equal(c.monsterImpact(0, m, 0, 0), 0);
  assert.equal(c.lastImpactBlocked, true);
  assert.deepEqual([c.hp, c.hitsTaken, c.blocks], [100, 0, 1]);
  // 距離外：沒打到，不是格擋
  assert.equal(c.monsterImpact(1, m, 30, 0), 0);
  assert.equal(c.lastImpactBlocked, false);
  assert.equal(asked, 1);
  c.rolls = fixed({ block: false });
  assert.equal(c.monsterImpact(2, m, 0, 0), Math.max(1, Math.floor(boboDef.attack * 0.5)));
  assert.equal(c.lastImpactBlocked, false);
  assert.equal(c.hitsTaken, 1);
  // 倒地中：不擲格擋、旗標清掉
  c.rolls = fixed({ block: true });
  c.debugKnockDown(3);
  assert.equal(c.monsterImpact(3, m, 0, 0), 0);
  assert.equal(c.lastImpactBlocked, false);
});

test("格擋 48%（6 件 +8%）：1 萬下怪物攻擊，實際受到的傷害約是沒有格擋時的 52%", () => {
  const rng = createRng(7);
  const rates = combatRates({ blockRate: 48 });
  const c = new PreviewCombat();
  c.tuning.maxHp = 1e9;
  c.hp = 1e9;
  c.tuning.damageTakenMul = 0.9;
  c.rolls = { ...fixed({}), block: () => rollBlock(rates, rng.next) };
  const m = bobo(1, 0);
  let taken = 0;
  for (let i = 0; i < 10000; i++) taken += c.monsterImpact(i, m, 0, 0);
  const per = Math.max(1, Math.floor(boboDef.attack * 0.9));
  assert.ok(Math.abs(taken / (10000 * per) - 0.52) < 0.02, `${taken / (10000 * per)}`);
  assert.equal(c.blocks + c.hitsTaken, 10000);
});

// ---- 技能：FieldSkills 的 host.roll（單機世界模式提供；沒有提供或回傳 null＝C 的展示值） ----
function skillHost(roll: SkillHost["roll"] | undefined, out: { dmg: { mult: number; crit: boolean }[]; missed: string[] }): SkillHost {
  return {
    now: () => 0,
    player: () => ({ x: 0, y: 0, z: 0, yaw: 0, down: false }),
    setYaw: () => {},
    move: () => 0,
    targets: () => [{ id: "m1", x: 0, z: 1, r: 0.5, h: 1, alive: true }],
    damage: (_id, mult, crit) => (out.dmg.push({ mult, crit }), true),
    attackSpeed: () => 100,
    playClip: () => true,
    clipTime: () => {},
    endClip: () => {},
    equipWeapon: () => {},
    startFx: () => null,
    ...(roll ? { roll } : {}),
    missed: (id) => void out.missed.push(id),
  } as unknown as SkillHost;
}
const applyHit = (fs: FieldSkills, forceCrit = false, castId = 1): boolean =>
  (fs as unknown as { apply(hit: unknown, castId: number, t: unknown): boolean }).apply({ id: `h${castId}`, mult: 2, forceCrit, fx: [], shake: 0, hitstopMs: 0 }, castId, { id: "m1", x: 0, z: 1, r: 0.5, h: 1, alive: true });

test("技能：遊戲提供判定時用戰鬥規則的暴擊倍率 1.5；落空不扣血並通知；回傳 null 維持展示值", () => {
  const out = { dmg: [] as { mult: number; crit: boolean }[], missed: [] as string[] };
  let mode: "crit" | "miss" | "hit" | "demo" = "crit";
  const seen: boolean[] = [];
  const fs = new FieldSkills(
    skillHost((force) => (seen.push(force), mode === "demo" ? null : { miss: mode === "miss", crit: mode === "crit" || force, critMult: COMBAT_RULES.critMult }), out),
    {},
  );
  assert.equal(applyHit(fs, false, 1), true);
  assert.deepEqual(out.dmg[0], { mult: 3, crit: true }); // 2 × 1.5
  mode = "miss";
  assert.equal(applyHit(fs, false, 2), false);
  assert.equal(out.dmg.length, 1);
  assert.deepEqual(out.missed, ["m1"]);
  assert.equal(fs.stats.misses, 1);
  assert.equal(fs.stats.hits, 1);
  mode = "hit";
  assert.equal(applyHit(fs, false, 3), true);
  assert.deepEqual(out.dmg[1], { mult: 2, crit: false });
  // 必定暴擊的段：把 forceCrit 交給遊戲的判定
  assert.equal(applyHit(fs, true, 4), true);
  assert.deepEqual(out.dmg[2], { mult: 3, crit: true });
  assert.deepEqual(seen, [false, false, false, true]);
  // 同一次施放的同一段對同一目標只結算一次（落空的也算結算過，不會重擲）
  mode = "hit";
  assert.equal(applyHit(fs, false, 2), false);
  assert.equal(out.dmg.length, 3);
  // 回傳 null（舊預覽頁）＝展示值：必定暴擊的段 ×1.6
  mode = "demo";
  assert.equal(applyHit(fs, true, 5), true);
  assert.deepEqual(out.dmg[3], { mult: 2 * 1.6, crit: true });
});
