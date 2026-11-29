import type { CombatFx } from "./src/combat-vfx/integration/index.ts";
import { SKILLS as C_SKILLS } from "./src/combat-vfx/integration/index.ts";
import type { SkillDef as CSkillDef, ClipTiming as CClip } from "./src/combat-vfx/integration/index.ts";
import type { CombatFxPort } from "../../src/net/mpCombatFxBridge.ts";
import type { SkillDef as DSkillDef } from "../../src/combat-vfx/core/skills.ts";
import type { ClipTiming as DClip } from "../../src/combat-vfx/core/timeline.ts";
import type { Vector3 } from "@babylonjs/core";
declare const fx: CombatFx;
// C 的 CombatFx 直接接到 D 的橋接
export const port: CombatFxPort<Vector3> = fx;
// 技能定義與動作時間：C 與伺服器使用的結構雙向相容
export const a: DSkillDef = C_SKILLS[0]!;
declare const ds: DSkillDef;
export const b: CSkillDef = ds;
declare const cc: CClip;
declare const dc: DClip;
export const c1: DClip = cc;
export const c2: CClip = dc;
