/**
 * Stage 9.5 技能與魔力：規則層（純邏輯；單機與之後的多人伺服器共用同一份表）。
 * ⚠ 製作端設計的測試設定（不是已定案規則）；理由與模擬在 docs/autonomous/PLAN_9_5_SKILLS_MP.md、tools/sim/skill-sim.ts。
 * 2026-12-25：規則層與單元測試。2026-12-26（第 2 段）：單機世界模式的技能會扣魔力（存檔的 character.mp；WorldSession、FieldSkills）。
 * 多人伺服器的六個展示技能消耗仍然是 0（第 3 段，要和 Render 更新一起）。
 *
 * 設計依據（現在的展示技能倍率、動作長度、冷卻；skill-sim 算的）：打單一目標只有三連斬比普通攻擊強（+27%），其他五個的價值在
 * 範圍、射程、位移 → 消耗定得低，魔力用完回到普通攻擊；每秒回復沿用伺服器一直在用的 2。
 */
import { levelStats } from "./progression.ts";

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

// ---------------- Stage 9.5 第 2 段：角色存檔上的魔力（單機） ----------------
/** 存檔裡和魔力有關的欄位（mp＝null 表示滿的，和生命的存法相同） */
export interface ManaHolder {
  level: number;
  mp: number | null;
}

/** 魔力上限（只看等級；裝備與寵物目前不加魔力） */
export const manaMax = (c: ManaHolder): number => levelStats(c.level).maxMp;

/** 目前的魔力（0～上限） */
export function manaNow(c: ManaHolder): number {
  const max = manaMax(c);
  return c.mp === null ? max : Math.max(0, Math.min(max, c.mp));
}

/** 設定魔力（滿了存成 null） */
export function manaSet(c: ManaHolder, v: number): void {
  const max = manaMax(c);
  c.mp = v >= max ? null : Math.max(0, v);
}

/** 經過 dt 秒的自然回復；回傳實際增加的量（已經滿了＝0） */
export function manaTick(c: ManaHolder, dt: number, resting = false): number {
  if (c.mp === null) return 0;
  const before = manaNow(c);
  const after = regenMp(before, manaMax(c), dt, resting);
  manaSet(c, after);
  return after - before;
}

/** 施放技能扣魔力：夠才扣並回傳 true；不夠不扣、回傳 false */
export function manaPay(c: ManaHolder, skillId: string): boolean {
  const left = spendMp(manaNow(c), skillId);
  if (left === null) return false;
  manaSet(c, left);
  return true;
}

/** 讀存檔：合法的數字（≥ 0）才保留，其他（舊存檔沒有這個欄位）＝滿的 */
export const parseSavedMp = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
