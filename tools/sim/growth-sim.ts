/**
 * Stage 9.1 成長模擬（純計算，不開遊戲）：各等級玩家打「同級怪」的手感數字。
 * 用法：node tools/sim/growth-sim.ts [--json out.json]
 * 模型：普通攻擊連打（命中 95%、暴擊 10%×1.5，與伺服器測試規則相同）；怪物每 attackCooldown 打一下；不含技能、藥水、寵物、裝備。
 * 輸出：擊殺時間 ttk、打一隻損失的生命比例、能連續打幾隻才倒、升到下一級要打幾隻、估計升級分鐘（擊殺＋找怪 6 秒）。
 */
import { writeFileSync } from "node:fs";
import { MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";
import { JY_TEST_PARAMS } from "../../multiplayer/server/junkyard/junkyardTest.ts";
import { EXP_TABLE, MAX_LEVEL, expToNext } from "../../src/core/progression.ts";
import { baseStatsForLevel, combatTuningFromStats } from "../../src/game/fieldRules.ts";

interface Mon { id: string; level: number; rank: string; maxHp: number; attack: number; cd: number; exp: number }
const mons: Mon[] = [
  ...MONSTER_DEFINITIONS.filter((m) => (m.experience ?? 0) > 0).map((m) => ({ id: m.name, level: m.level, rank: m.rank ?? "normal", maxHp: m.maxHp, attack: m.attack, cd: m.attackCooldown, exp: m.experience ?? 0 })),
  ...Object.entries(JY_TEST_PARAMS).map(([k, m]) => ({ id: k, level: m.level, rank: m.rank, maxHp: m.maxHp, attack: m.attack, cd: m.attackCooldown, exp: m.experience })),
].sort((a, b) => a.level - b.level);

const HIT = 0.95, CRIT = 0.1, CRIT_MUL = 1.5, SEARCH_S = 6;
const rows = [];
for (let lv = 1; lv <= MAX_LEVEL; lv++) {
  const t = combatTuningFromStats(baseStatsForLevel(lv));
  const dps = (t.attackDamage * HIT * (1 + CRIT * (CRIT_MUL - 1))) / t.attackInterval;
  // 同級怪：等級 ≤ 玩家等級的一般怪裡最高的那一種
  const pool = mons.filter((m) => m.rank === "normal" && m.level <= lv);
  const m = pool[pool.length - 1]!;
  const ttk = m.maxHp / dps;
  const dmgTaken = Math.max(1, Math.round(m.attack * t.damageTakenMul)) * (ttk / m.cd);
  const need = expToNext(lv);
  const kills = need ? Math.ceil(need / m.exp) : 0;
  rows.push({ lv, hp: t.maxHp, dmg: t.attackDamage, vs: `${m.id} Lv${m.level}`, ttk: +ttk.toFixed(1), hpLossPct: +((dmgTaken / t.maxHp) * 100).toFixed(0), killsBeforeDown: +(t.maxHp / dmgTaken).toFixed(1), killsToLevel: kills, minutesToLevel: +((kills * (ttk + SEARCH_S)) / 60).toFixed(1) });
}
const bosses = mons.filter((m) => m.rank !== "normal").map((m) => {
  const t = combatTuningFromStats(baseStatsForLevel(m.level));
  const dps = (t.attackDamage * HIT * (1 + CRIT * (CRIT_MUL - 1))) / t.attackInterval;
  const ttk = m.maxHp / dps;
  const taken = Math.max(1, Math.round(m.attack * t.damageTakenMul)) * (ttk / m.cd);
  return { boss: `${m.id} Lv${m.level} ${m.rank}`, playerLv: m.level, ttk: +ttk.toFixed(0), hpLossPct: +((taken / t.maxHp) * 100).toFixed(0) };
});
const total = rows.reduce((s, r) => s + r.minutesToLevel, 0);
console.table(rows);
console.table(bosses);
console.log(`Lv1→10 約 ${rows.slice(0, 9).reduce((s, r) => s + r.minutesToLevel, 0).toFixed(0)} 分鐘；Lv1→20 約 ${total.toFixed(0)} 分鐘（只算打同級怪，不含任務、Boss、技能）`);
const i = process.argv.indexOf("--json");
if (i > 0) writeFileSync(process.argv[i + 1]!, JSON.stringify({ expTable: EXP_TABLE, rows, bosses }, null, 1));
