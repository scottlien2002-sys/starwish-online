/**
 * Stage 8.6（Claude D）：指定目標戰鬥的伺服器端驗證規則。
 *
 * ⚠ 這是「測試設定」：技能名稱、目標類型、MP 消耗、目標失效時的處理，正式規格由 Claude A 的指定目標戰鬥系統決定。
 *   A 交付正式技能目標類型與事件介面後，只要替換這張表（或由 A 的技能資料提供同名欄位），伺服器驗證流程不用改。
 *
 * 規則（使用者 2026-11-28 指示）：
 *  - 攻擊技能必須先指定敵方目標；輔助技能必須指定符合條件的玩家；自身輔助可選自己。
 *  - 沒有指定目標不得施放；目標失效不得自動改打其他怪物。
 *  - 範圍技能仍會傷害範圍內其他合法敵人，施放中心依技能設定（self／target）。
 *  - 非法施放不扣 MP、不進冷卻。傷害、暴擊、命中、治療、增益都由伺服器結算。
 */
import type { SkillDef } from "../../../src/combat-vfx/core/skills.ts";
import { skillById } from "../../../src/combat-vfx/core/skills.ts";

/** 目標類型：enemy＝怪物；ally＝其他玩家；self＝只能自己；allyOrSelf＝玩家（含自己） */
export type TargetType = "enemy" | "ally" | "self" | "allyOrSelf";

/** 施放中目標失效（死亡、離線、換地圖、離開合法範圍）時的處理 */
export interface TargetLostPolicy {
  /** 投射物放出（或輔助效果生效）之前失效：取消整個施放剩下的命中（不換目標） */
  beforeRelease: "cancel";
  /** 投射物已放出後失效：單體＝消失不造成傷害；以目標為中心的範圍＝在目標最後位置落地 */
  afterRelease: "fizzle" | "landAtLastPosition";
}

export interface SkillTargeting {
  type: TargetType;
  /** true＝一定要指定目標才能施放 */
  requireTarget: boolean;
  /** MP 消耗（測試值） */
  mpCost: number;
  lost: TargetLostPolicy;
}

export const TARGETING_TEST_NOTE = "Stage 8.6 指定目標測試設定（目標類型、MP、失效處理待 Claude A 正式規格）";

/** C 的 6 個展示技能：全部是攻擊技能＝必須指定敵方目標。MP 消耗未定案，先設 0（只驗證機制，不改變目前遊戲平衡） */
export const SKILL_TARGETING_TEST: Readonly<Record<string, SkillTargeting>> = Object.freeze({
  triple_slash: { type: "enemy", requireTarget: true, mpCost: 0, lost: { beforeRelease: "cancel", afterRelease: "fizzle" } },
  leap_slam: { type: "enemy", requireTarget: true, mpCost: 0, lost: { beforeRelease: "cancel", afterRelease: "fizzle" } },
  whirlwind: { type: "enemy", requireTarget: true, mpCost: 0, lost: { beforeRelease: "cancel", afterRelease: "fizzle" } },
  charge_burst: { type: "enemy", requireTarget: true, mpCost: 0, lost: { beforeRelease: "cancel", afterRelease: "fizzle" } },
  staff_cast: { type: "enemy", requireTarget: true, mpCost: 0, lost: { beforeRelease: "cancel", afterRelease: "fizzle" } },
  star_meteor: { type: "enemy", requireTarget: true, mpCost: 0, lost: { beforeRelease: "cancel", afterRelease: "landAtLastPosition" } },
});

/**
 * 輔助技能「測試替身」：只給自動測試驗證治療／增益的伺服器流程（目標類型、MP、冷卻、失效）。
 * 不是正式技能，不在用戶端技能列、不會出現在遊戲裡；動作時間借用 C 的魔法彈施法動作（Skill_StaffCast）。
 */
export interface SupportSkillTest {
  id: string;
  /** 借用的動作片段與「生效」時間標記（release） */
  clipOf: string;
  weapon: "sword" | "staff" | "any";
  range: number;
  cooldown: number;
  targeting: SkillTargeting;
  effect: { kind: "heal"; amount: number } | { kind: "guard"; damageTakenMul: number; seconds: number };
}
export const SUPPORT_SKILLS_TEST: Readonly<Record<string, SupportSkillTest>> = Object.freeze({
  test_heal: { id: "test_heal", clipOf: "staff_cast", weapon: "any", range: 8, cooldown: 3, targeting: { type: "allyOrSelf", requireTarget: true, mpCost: 8, lost: { beforeRelease: "cancel", afterRelease: "fizzle" } }, effect: { kind: "heal", amount: 30 } },
  test_guard: { id: "test_guard", clipOf: "staff_cast", weapon: "any", range: 0, cooldown: 6, targeting: { type: "self", requireTarget: true, mpCost: 5, lost: { beforeRelease: "cancel", afterRelease: "fizzle" } }, effect: { kind: "guard", damageTakenMul: 0.7, seconds: 8 } },
});

/** MP（測試值）：上限、每秒回復 */
export const MP_TEST = Object.freeze({ max: 40, regenPerSec: 2 });

export function targetingOf(skillId: string): SkillTargeting | null {
  return SKILL_TARGETING_TEST[skillId] ?? SUPPORT_SKILLS_TEST[skillId]?.targeting ?? null;
}
/** 輔助測試技能借用的 C 技能定義（動作時間） */
export function supportBase(s: SupportSkillTest): SkillDef {
  return skillById(s.clipOf)!;
}

/** 指定目標：怪物編號（t）或玩家編號（tp），兩者最多一個 */
export interface TargetRef {
  nid: number;
  pid: number;
}
