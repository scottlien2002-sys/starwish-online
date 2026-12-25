/**
 * Stage 8.6R（Claude D）：指定目標戰鬥的伺服器端驗證規則 —— 對齊 Claude A 的 Target Lock 規格 v1
 * （Project：claude/Starwish_Target_Lock_Spec_A_C_D.md；A 的實作 src/game/targetLock.ts @ integration/stage76-target-lock 507b0df）。
 *
 * 不另立第二套規格：
 *  - 技能目標類型、錯誤代碼、驗證順序、施放中失效的處理，全部照 A 的規格（名稱一字不差）。
 *  - 六段展示技能的分類＝A 的 DEMO_SKILL_TARGET_TYPE（CI 會拿 A 分支的檔案逐項比對，見 tests/target-lock-compat.mjs）。
 *  - 施放距離沿用 C 的 SkillDef.range（現有展示值）；本檔不新增任何正式數值。
 *
 * 伺服器另外保留的（A 規格沒有、但伺服器權威需要的）：
 *  - 細部原因 why（例如 target_dead 細分為怪物不存在／玩家離線／不在同一張地圖），只放在回應的 data.why，給除錯與測試用；
 *    用戶端顯示一律用 A 的四個代碼。
 *  - 魔力：A 規格「之後有魔力系統時，扣除在驗證之後」。目前只有測試用 MP（攻擊技能消耗 0），驗證全部通過才扣。
 */
import type { SkillDef } from "../../../src/combat-vfx/core/skills.ts";
import { skillById } from "../../../src/combat-vfx/core/skills.ts";
import { MP_RULES, skillMpCost } from "../../../src/core/skillRules.ts";

/** A 的 SkillTargetType（src/game/targetLock.ts） */
export type SkillTargetType = "enemy_single" | "enemy_area" | "enemy_front" | "self_area" | "ally_single" | "ally_area" | "self";

/** A 的 TargetError：伺服器回應 err 一律是這四個之一（目標驗證失敗時） */
export type TargetError = "no_target" | "invalid_target" | "out_of_range" | "target_dead";

export interface SkillTargeting {
  type: SkillTargetType;
  /** ally_single 是否允許選自己（A：allowSelf） */
  allowSelf?: boolean;
  /** 魔力消耗（測試值；Stage 9.5 起攻擊技能用 src/core/skillRules.ts 的表） */
  mpCost: number;
}

/** A 的 needsEnemy／needsAlly */
export const needsEnemy = (t: SkillTargetType): boolean => t === "enemy_single" || t === "enemy_area" || t === "enemy_front";
export const needsAlly = (t: SkillTargetType): boolean => t === "ally_single";

export const TARGETING_NOTE = "Stage 8.6R 對齊 A 的 Target Lock v1（目標類型與錯誤代碼）；MP 為測試值";

/** A 的 DEMO_SKILL_TARGET_TYPE（逐字相同；CI 比對） */
export const DEMO_SKILL_TARGET_TYPE: Readonly<Record<string, SkillTargetType>> = Object.freeze({
  triple_slash: "enemy_front",
  staff_cast: "enemy_single",
  leap_slam: "enemy_front",
  whirlwind: "self_area",
  star_meteor: "enemy_area",
  charge_burst: "enemy_front",
});

/** A 的 BASIC_ATTACK_TARGET_TYPE */
export const BASIC_ATTACK_TARGET_TYPE: SkillTargetType = "enemy_single";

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
  test_heal: { id: "test_heal", clipOf: "staff_cast", weapon: "any", range: 8, cooldown: 3, targeting: { type: "ally_single", allowSelf: true, mpCost: 8 }, effect: { kind: "heal", amount: 30 } },
  test_guard: { id: "test_guard", clipOf: "staff_cast", weapon: "any", range: 0, cooldown: 6, targeting: { type: "self", mpCost: 5 }, effect: { kind: "guard", damageTakenMul: 0.7, seconds: 8 } },
});

/** MP（測試值）：每秒回復。上限在成長表（applyLevelStats）；Stage 9.5 起和單機同一份規則（src/core/skillRules.ts） */
export const MP_TEST = Object.freeze({ regenPerSec: MP_RULES.regenPerSec });

export function targetingOf(skillId: string): SkillTargeting | null {
  const t = DEMO_SKILL_TARGET_TYPE[skillId];
  // Stage 9.5 第 3 段：六個展示技能的消耗用和單機同一份表（之前是 0）。前端由功能旗標 "skillMp" 得知
  if (t) return { type: t, mpCost: skillMpCost(skillId) };
  return SUPPORT_SKILLS_TEST[skillId]?.targeting ?? null;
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

/**
 * A 規格 §7「施放中目標失效」（伺服器同左）：
 *  - 已施放的照常播完（不取消、不換目標）；
 *  - 後續命中找不到目標就落空：enemy_single 投射物消失（mr=2）、星隕（enemy_area）落在目標最後位置，範圍內其他敵人照常判定；
 *  - 目標離開範圍（施放後）：近戰依技能形狀判定；投射物照常追蹤；
 *  - 自己倒地：中斷施放（cancel why=caster_down）。
 * 輔助技能目標失效：效果落空（heal n=0 ms=1），不換目標。
 */
export const LOST_POLICY_NOTE = "A Target Lock v1 §7";
