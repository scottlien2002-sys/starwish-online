/**
 * Stage 9.5 技能與魔力：規則層（純邏輯；單機與之後的多人伺服器共用同一份表）。
 * ⚠ 製作端設計的測試設定（不是已定案規則）；理由與模擬在 docs/autonomous/PLAN_9_5_SKILLS_MP.md、tools/sim/skill-sim.ts。
 * 2026-12-25：只有這一層與單元測試——單機的技能還沒有扣魔力，伺服器的六個展示技能消耗仍然是 0（接進遊戲是 9.5 的第 2、3 段）。
 *
 * 設計依據（現在的展示技能倍率、動作長度、冷卻；skill-sim 算的）：打單一目標只有三連斬比普通攻擊強（+27%），其他五個的價值在
 * 範圍、射程、位移 → 消耗定得低，魔力用完回到普通攻擊；每秒回復沿用伺服器一直在用的 2。
 */
export const SKILL_MP_COST: Readonly<Record<string, number>> = Object.freeze({
  triple_slash: 6,
  whirlwind: 6,
  leap_slam: 4,
  charge_burst: 6,
  staff_cast: 2,
  star_meteor: 8,
});

export const MP_RULES = Object.freeze({
  /** 每秒回復（固定值；和多人伺服器 MP_TEST.regenPerSec 相同） */
  regenPerSec: 2,
  /** 坐下休息時另外每秒回復最大魔力的比例（和生命相同的節奏：坐下 2 秒後開始） */
  restPctPerSec: 0.03,
});

/** 技能的魔力消耗；不在表上的技能＝0（輔助測試技能在伺服器另外定義） */
export const skillMpCost = (skillId: string): number => SKILL_MP_COST[skillId] ?? 0;

/** 魔力夠不夠施放 */
export const hasMpFor = (mp: number, skillId: string): boolean => mp >= skillMpCost(skillId);

/** 施放後的魔力；不夠就回傳 null（不扣） */
export function spendMp(mp: number, skillId: string): number | null {
  const c = skillMpCost(skillId);
  return mp >= c ? mp - c : null;
}

/** 經過 dt 秒之後的魔力（不超過上限；resting＝坐下休息已經開始回復） */
export function regenMp(mp: number, maxMp: number, dt: number, resting = false): number {
  if (!(dt > 0)) return Math.min(mp, maxMp);
  return Math.min(maxMp, mp + (MP_RULES.regenPerSec + (resting ? maxMp * MP_RULES.restPctPerSec : 0)) * dt);
}
