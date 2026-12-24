/**
 * Stage 9.4a 裝備模擬（純計算）：各階一整套裝備對「打同級一般怪」的影響。
 * 用法：node tools/sim/equipment-sim.ts
 * 模型與 growth-sim.ts 相同（普通攻擊連打；不含技能、藥水、寵物）。
 * Stage 9.4b-2：命中、暴擊、格擋用遊戲的戰鬥規則（src/core/combatRules.ts：基礎 95%／10%×1.5／0%，詞條是百分點，上限 100%／50%／50%）。
 * 情境：沒穿／一整套未鑑定／一整套＋每種詞條的期望值（依鑑定機率）／幾種極端組合。
 */
import { readFileSync } from "node:fs";
import { MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";
import { JY_TEST_PARAMS } from "../../multiplayer/server/junkyard/junkyardTest.ts";
import { baseStatsForLevel, combatTuningFromStats } from "../../src/game/fieldRules.ts";
import { EQUIP_SLOTS } from "../../src/core/gameSave.ts";
import type { AffixConfig } from "../../src/config/validate.ts";
import { combatRates, expectedDamageFactor } from "../../src/core/combatRules.ts";
import { addEquip, applyEquipment, equipBonus, newEquipState, resolveEquipment, wear, type EquipAffix, type EquipCfg, type EquipState, type RawEquipmentConfig } from "../../src/economy/equipment.ts";

const read = (p: string): unknown => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const cfg: EquipCfg = resolveEquipment("test", read("../../src/config/equipment.json") as RawEquipmentConfig, read("../../src/config/affixes.json") as AffixConfig);

const mons = [
  ...MONSTER_DEFINITIONS.filter((m) => (m.experience ?? 0) > 0).map((m) => ({ id: m.name, level: m.level, rank: m.rank ?? "normal", maxHp: m.maxHp, attack: m.attack, cd: m.attackCooldown })),
  ...Object.entries(JY_TEST_PARAMS).map(([k, m]) => ({ id: k, level: m.level, rank: m.rank, maxHp: m.maxHp, attack: m.attack, cd: m.attackCooldown })),
].sort((a, b) => a.level - b.level);

function setOf(tier: number, affix: (slot: string) => EquipAffix | null): EquipState {
  const st = newEquipState();
  for (const s of EQUIP_SLOTS) {
    const it = addEquip(cfg, st, `t${tier}_${s}${s === "weapon" ? "_sword" : ""}`, "sim")!;
    it.affix = affix(s);
    wear(cfg, st, it.uid, 20, "sword");
  }
  return st;
}
function fight(lv: number, st: EquipState | null, expected = false) {
  const base = baseStatsForLevel(lv);
  let s = st ? applyEquipment(base, equipBonus(cfg, st)) : { ...base, hitRate: 0, critRate: 0, blockRate: 0 };
  if (expected) {
    // 每件裝備的詞條期望值（依鑑定機率加權）：武器四種各 25%、防具四種各 25%
    const ev = (kind: "weapon" | "armor", stat: string): number => {
      const list = cfg.affixes[kind];
      const total = list.reduce((t, a) => t + a.statWeight!, 0);
      const a = list.find((x) => x.stat === stat)!;
      const vw = a.valueWeights!.reduce((t, w) => t + w, 0);
      return (a.statWeight! / total) * a.values.reduce((t, v, i) => t + (v * a.valueWeights![i]!) / vw, 0);
    };
    const b = equipBonus(cfg, st!);
    b.attackPct += ev("weapon", "attack");
    b.attackSpeed += ev("weapon", "attackSpeed") + 6 * ev("armor", "attackSpeed");
    b.hitRate += ev("weapon", "hitRate");
    b.critRate += ev("weapon", "critRate");
    b.defensePct += 6 * ev("armor", "defense");
    b.maxHp += 6 * ev("armor", "maxHp");
    b.blockRate += 6 * ev("armor", "blockRate");
    s = applyEquipment(base, b);
  }
  const t = combatTuningFromStats(s);
  const rates = combatRates(s);
  const dps = (t.attackDamage * expectedDamageFactor(rates)) / t.attackInterval;
  const pool = mons.filter((m) => m.rank === "normal" && m.level <= lv);
  const m = pool[pool.length - 1]!;
  const ttk = m.maxHp / dps;
  const taken = Math.max(1, Math.round(m.attack * t.damageTakenMul)) * (1 - rates.block) * (ttk / m.cd);
  return { ttk: +ttk.toFixed(1), hpLossPct: +((taken / t.maxHp) * 100).toFixed(1), atk: s.attack, def: s.defense, hp: s.maxHp, as: s.attackSpeed, rates };
}
const cell = (r: { ttk: number; hpLossPct: number }): string => `${r.ttk} / ${r.hpLossPct}`;
const rows = [];
const extremes = [];
for (const [tier, lv] of [[1, 5], [2, 10], [3, 15], [4, 20]] as const) {
  const none = fight(lv, null);
  const plain = fight(lv, setOf(tier, () => null));
  const avg = fight(lv, setOf(tier, () => null), true);
  rows.push({ lv, "沒穿 秒/損失%": cell(none), "一整套未鑑定": cell(plain), "一整套＋詞條期望值": cell(avg) });
  const w = (stat: "attack" | "critRate" | "hitRate" | "attackSpeed", value: number, armor: EquipAffix | null) => fight(lv, setOf(tier, (s) => (s === "weapon" ? { stat, value } : armor)));
  extremes.push({
    lv,
    "攻擊15%＋6×防禦20%": cell(w("attack", 15, { stat: "defense", value: 20 })),
    "攻擊15%＋6×生命100": cell(w("attack", 15, { stat: "maxHp", value: 100 })),
    "攻擊15%＋6×格擋8%": cell(w("attack", 15, { stat: "blockRate", value: 8 })),
    "暴擊20%（防具未鑑定）": cell(w("critRate", 20, null)),
    "命中10%（防具未鑑定）": cell(w("hitRate", 10, null)),
    "攻擊15%（防具未鑑定）": cell(w("attack", 15, null)),
    "攻速10（防具未鑑定）": cell(w("attackSpeed", 10, null)),
  });
}
console.log("打同級一般怪：擊殺秒數 / 每隻損失生命 %（Stage 9.4b-2 的戰鬥規則：命中、暴擊、格擋都計入）");
console.table(rows);
console.log("極端與單一武器詞條的比較");
console.table(extremes);
// 武器四種詞條最高值的輸出倍率（相對於未鑑定的武器；Lv.20 一整套）
const b20 = fight(20, setOf(4, () => null));
console.log("武器詞條最高值的每秒傷害（相對於未鑑定；Lv.20）", Object.fromEntries(([["attack", 15], ["critRate", 20], ["hitRate", 10], ["attackSpeed", 10]] as const).map(([stat, value]) => [stat, +(b20.ttk / fight(20, setOf(4, (s) => (s === "weapon" ? { stat, value } : null))).ttk).toFixed(3)])));
