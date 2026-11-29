/**
 * Combat VFX 正式接入入口（A、D 只需要 import 這個檔案）。
 * 說明文件：docs/combat-vfx/INTEGRATION_MODULE_A_D.md
 */
export { CombatFx, type CombatFxConfig, type FxActor, type SkillHooks, type SkillFxHandle, type PrewarmReport } from "./CombatFx.ts";
export { SKILLS, type SkillDef, type SkillEvent, type HitSpec, type FxKey, type SfxKey, type Palette, type ClassId } from "../core/skills.ts";
export { SkillTimeline, resolveAt, type ClipTiming } from "../core/timeline.ts";
export { VFX_QUALITY, parseTier, type VfxTier, type VfxQualityConfig } from "../core/quality.ts";
export { VfxBudget, type VfxOwner, type VfxPriority } from "../core/budget.ts";
export { CLASS_KITS, classKit, clipName, comboTemplate, chargeTemplate, projectileTemplate, aoeTemplate, buffTemplate, dashTemplate, validateSkillDef, FX_KEY_LIST, SFX_KEY_LIST, TBD } from "../core/classKits.ts";
export { CLASS_VFX } from "../core/classes.ts";
export { type DamageStyle } from "../fx/DamageNumbers.ts";
export { JUNKYARD_ATTACK_FX, FIELD_ATTACK_FX, monsterAttackFxFor, fxPaletteOf, ELEMENT_PALETTE, attackFxFor, scaledTimes, type MonsterAttackFxDef, type MonsterElementFx,
  BOSS_SKILL_FX, skillTimeline, inCone, coneApex, type BossConeSkillDef, type BossSkillEvent, type BossSkillEventKind, type BossSkillStart } from "../core/monsterFx.ts";
export { decodeBossEvent, planBossCast, remainingPlan, castContains, bossClipTime, BOSS_SERVER_SKILLS, M014_OFFICIAL_MODEL, LATE_HIT_GRACE_S, MIN_REMAINING_S,
  type BossServerEvent, type BossCastInfo, type BossPlanEvent, type BossPlanKind } from "../core/bossSync.ts";
export { BossCastSync } from "./BossCastSync.ts";
export { MONSTER_ANIM_HINTS, monsterAnimHint, type MonsterAnimHint } from "../core/monsterAnimHints.ts";
export { CLASS_SHOWCASE, SHOWCASE_CLIPS, classPalette, type ShowcaseSkill } from "../core/classShowcase.ts";
