/**
 * Stage 9.4a 裝備模擬（純計算）：各階一整套裝備對「打同級一般怪」的影響。
 * 用法：node tools/sim/equipment-sim.ts
 * 模型與 growth-sim.ts 相同（普通攻擊連打、命中 95%、暴擊 10%×1.5；不含技能、藥水、寵物）。
 * 命中、暴擊、格擋詞條在這裡照「加在基礎機率上的百分點」計算（命中上限 100%）——戰鬥還沒有接這三種詞條（9.4b），這是預估。
 * 情境：沒穿／一整套未鑑定／一整套＋每種詞條的期望值（依鑑定機率）／極端（武器攻擊 +15%、6 件防具都是防禦 +20%）。
 */
import { readFileSync } from "node:fs";
import { MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";
import { JY_TEST_PARAMS } from "../../multiplayer/server/junkyard/junkyardTest.ts";
import { baseStatsForLevel, combatTuningFromStats } from "../../src/game/fieldRules.ts";
import { EQUIP_SLOTS } from "../../src/core/gameSave.ts";
import type { AffixConfig } from "../../src/config/validate.ts";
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
const HIT = 0.95, CRIT = 0.1, CRIT_MUL = 1.5;
/** effectiveOnly＝只算 9.4b 已經生效的能力（命中、暴擊、格擋詞條還沒接戰鬥；戰鬥本身目前也沒有未命中與暴擊） */
function fight(lv: number, st: EquipState | null, expected = false, effectiveOnly = false) {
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
    if (!effectiveOnly) b.hitRate += ev("weapon", "hitRate");
    if (!effectiveOnly) b.critRate += ev("weapon", "critRate");
    b.defensePct += 6 * ev("armor", "defense");
    b.maxHp += 6 * ev("armor", "maxHp");
    if (!effectiveOnly) b.blockRate += 6 * ev("armor", "blockRate");
    s = applyEquipment(base, b);
  }
  const t = combatTuningFromStats(s);
  // 目前的遊戲（9.4b）：普通攻擊必中、沒有暴擊 → effectiveOnly 時用 100%／0%
  const hit = effectiveOnly ? 1 : Math.min(1, HIT + s.hitRate / 100), crit = effectiveOnly ? 0 : Math.min(1, CRIT + s.critRate / 100);
  const dps = (t.attackDamage * hit * (1 + crit * (CRIT_MUL - 1))) / t.attackInterval;
  const pool = mons.filter((m) => m.rank === "normal" && m.level <= lv);
  const m = pool[pool.length - 1]!;
  const ttk = m.maxHp / dps;
  const taken = Math.max(1, Math.round(m.attack * t.damageTakenMul)) * (1 - s.blockRate / 100) * (ttk / m.cd);
  return { ttk: +ttk.toFixed(1), hpLossPct: +((taken / t.maxHp) * 100).toFixed(1), atk: s.attack, def: s.defense, hp: s.maxHp, as: s.attackSpeed };
}
const rows = [];
for (const [tier, lv] of [[1, 5], [2, 10], [3, 15], [4, 20]] as const) {
  const none = fight(lv, null);
  const plain = fight(lv, setOf(tier, () => null));
  const avg = fight(lv, setOf(tier, () => null), true);
  const extreme = fight(lv, setOf(tier, (s) => (s === "weapon" ? { stat: "attack", value: 15 } : { stat: "defense", value: 20 })));
  rows.push({ lv, "沒穿 秒/損失%": `${none.ttk} / ${none.hpLossPct}`, "一整套未鑑定": `${plain.ttk} / ${plain.hpLossPct}`, "一整套＋詞條期望值": `${avg.ttk} / ${avg.hpLossPct}`, "極端（攻擊15%＋6×防禦20%）": `${extreme.ttk} / ${extreme.hpLossPct}`, "極端防禦": extreme.def });
}
console.table(rows);
// 9.4b 實際的遊戲（必中、沒有暴擊、命中／暴擊／格擋詞條沒有效果）
const now = [];
for (const [tier, lv] of [[1, 5], [2, 10], [3, 15], [4, 20]] as const) {
  const none = fight(lv, null, false, true);
  const plain = fight(lv, setOf(tier, () => null), false, true);
  const avg = fight(lv, setOf(tier, () => null), true, true);
  const hp200 = fight(lv, setOf(tier, (s) => (s === "weapon" ? { stat: "attack", value: 15 } : { stat: "maxHp", value: 100 })), false, true);
  now.push({ lv, "沒穿 秒/損失%": `${none.ttk} / ${none.hpLossPct}`, "一整套未鑑定": `${plain.ttk} / ${plain.hpLossPct}`, "一整套＋詞條期望值": `${avg.ttk} / ${avg.hpLossPct}`, "極端（攻擊15%＋6×生命100）": `${hp200.ttk} / ${hp200.hpLossPct}`, "極端生命": hp200.hp });
}
console.log("9.4b 已生效的能力（普通攻擊必中、沒有暴擊；命中／暴擊／格擋詞條不計）");
console.table(now);
