/**
 * Stage 9.5 技能與魔力的模擬（純計算，不開遊戲）。用來定技能的魔力消耗（設計草案：docs/autonomous/PLAN_9_5_SKILLS_MP.md）。
 * 用法：node tools/sim/skill-sim.ts [--cost triple_slash=6,whirlwind=6,…] [--regen 2] [--aspd 100]
 *
 * 資料來源（都是遊戲現在用的值，這裡不另外定義）：
 * - 技能倍率、冷卻、是否受攻速影響：src/combat-vfx/core/skills.ts（C 的展示設定）
 * - 動作長度：public/models/novice_n75_male.json 的 clips[clip].seconds
 * - 普通攻擊間隔、魔力上限：src/game/fieldRules.ts、src/core/progression.ts
 * 模型（簡化；沒有命中／暴擊——技能與普通攻擊用同一份規則，比例不變）：
 * - 「每秒輸出」的單位是「一下普通攻擊的傷害」
 * - 範圍技能打到 n 隻：每一段都算 n 次；單體技能只算 1 次
 * - 長期：魔力夠就放這個技能（受冷卻限制），其餘時間普通攻擊；魔力每秒回 regen
 * 消耗表是候選值（預設＝草案的值），不是遊戲裡的設定。
 */
import { readFileSync } from "node:fs";
import { SKILLS } from "../../src/combat-vfx/core/skills.ts";
import { skillRate } from "../../src/combat-vfx/core/damage.ts";
import { baseStatsForLevel, combatTuningFromStats } from "../../src/game/fieldRules.ts";
import { levelStats } from "../../src/core/progression.ts";

const arg = (k: string): string | undefined => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const clips = (JSON.parse(readFileSync(new URL("../../public/models/novice_n75_male.json", import.meta.url), "utf8")) as { clips: Record<string, { seconds: number }> }).clips;
const cost: Record<string, number> = { triple_slash: 6, whirlwind: 6, leap_slam: 4, charge_burst: 6, staff_cast: 2, star_meteor: 8 };
for (const kv of (arg("cost") ?? "").split(",").filter(Boolean)) {
  const [k, v] = kv.split("=");
  if (k && v !== undefined && k in cost) cost[k] = Number(v);
}
const regen = Number(arg("regen") ?? 2);
const aspd = Number(arg("aspd") ?? 100);
/** 範圍技能（一段可以打到多隻）：看技能事件裡有沒有範圍形狀太細，這裡照設計文件的分類 */
const AOE = new Set(["whirlwind", "star_meteor"]);

export interface SkillSimRow {
  id: string;
  label: string;
  weapon: string;
  cooldown: number;
  seconds: number;
  mult: number;
  cost: number;
  /** 一直放這個技能（不管魔力）的每秒輸出，打 1／2／3 隻 */
  spam: [number, number, number];
  /** 有魔力限制的長期每秒輸出（打 1／2／3 隻）；普通攻擊＝basic */
  sustained: [number, number, number];
  /** Lv.1 滿魔力可以連放幾次 */
  castsLv1: number;
}

export function simulate(costs: Record<string, number>, regenPerSec: number, attackSpeed: number): { basic: number; rows: SkillSimRow[] } {
  const t = combatTuningFromStats({ ...baseStatsForLevel(1), attackSpeed });
  const basic = 1 / t.attackInterval;
  const rows = SKILLS.map((s): SkillSimRow => {
    let mult = 0;
    for (const e of s.events ?? []) {
      const h = (e as { hit?: { mult: number } }).hit;
      if ((e.kind === "hit" || e.kind === "projectile") && h) mult += h.mult;
    }
    const seconds = clips[s.clip]!.seconds / skillRate(s.aspdScaled, attackSpeed);
    const c = costs[s.id] ?? 0;
    const period = Math.max(seconds, s.cooldown); // 連放時兩次之間最短的間隔（動作放完、冷卻也好了）
    const per = (n: number): [number, number] => {
      const m = mult * (AOE.has(s.id) ? n : 1);
      const spam = (m + (period - seconds) * basic) / period;
      // 長期：每 T 秒放一次（T＝消耗 ÷ 回復，但不能比 period 短；沒有消耗就是 period）
      const T = Math.max(period, c > 0 && regenPerSec > 0 ? c / regenPerSec : period);
      return [spam, (m + (T - seconds) * basic) / T];
    };
    const r = [per(1), per(2), per(3)];
    return { id: s.id, label: s.short, weapon: s.weapon, cooldown: s.cooldown, seconds: +seconds.toFixed(2), mult: +mult.toFixed(2), cost: c, spam: r.map((x) => +x[0].toFixed(3)) as [number, number, number], sustained: r.map((x) => +x[1].toFixed(3)) as [number, number, number], castsLv1: c > 0 ? Math.floor(levelStats(1).maxMp / c) : Infinity };
  });
  return { basic: +basic.toFixed(2), rows };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!)) {
  const { basic, rows } = simulate(cost, regen, aspd);
  const pct = (v: number): string => `${v >= basic ? "+" : ""}${Math.round((v / basic - 1) * 100)}%`;
  console.log(`普通攻擊每秒 ${basic}（攻速 ${aspd}）；魔力每秒回 ${regen}；Lv.1 魔力 ${levelStats(1).maxMp}、Lv.10 ${levelStats(10).maxMp}、Lv.20 ${levelStats(20).maxMp}`);
  console.log("技能｜武器｜冷卻｜動作｜倍率｜消耗｜一直放（1／2／3 隻）｜有魔力限制的長期（1／2／3 隻）｜Lv.1 滿魔力連放");
  for (const r of rows) console.log(`${r.label}｜${r.weapon}｜${r.cooldown}｜${r.seconds}｜${r.mult}｜${r.cost}｜${r.spam.map((v) => `${v.toFixed(2)}(${pct(v)})`).join(" ")}｜${r.sustained.map((v) => `${v.toFixed(2)}(${pct(v)})`).join(" ")}｜${r.castsLv1} 次`);
}
