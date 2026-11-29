/**
 * 第 10 輪（Claude C）：六大職業「辨識度」展示技能 — 每個職業 3 個草稿技能＋1 組合成的動作時間標記（ClipTiming）。
 *
 * ⚠️ 全部是「展示草稿」：技能名稱、傷害、冷卻、範圍、武器外觀都未定案（沿用 classKits 的 TBD 標示）。
 *    只用來檢查：六個職業一眼看得出差別（顏色＋招牌特效）、手機效能負擔、多人同時施放的遮擋與資源釋放。
 *    正式技能由 A／企劃定案後，換成正式 SkillDef 即可；特效系統不用改。
 *
 * 辨識度設計（每職業＝主色＋招牌形狀，不只換色）：
 *   劍士 steel 冷白藍 ＋ 劍氣弧（slashArc 系列、swordWave 飛行劍氣）
 *   騎士 gold 王者金 ＋ 盾（lightShield 光盾、shieldBash 盾擊環、thrustLine 突刺線）
 *   鐵匠 forge 鍛爐銅橘 ＋ 火花與地裂（forgeSparks、groundCrack、debris）
 *   法師 star 奧術紫 ＋ 法陣與魔彈（magicCircle、magicBolt、meteor）
 *   祭司 holy 聖光白綠 ＋ 光柱與治療環（lightPillar、healAura、buffOrbit）
 *   小丑 jester 糖果洋紅青 ＋ 道具爆開與星花（propBurst、starBurst、快速小劍氣）
 */
import type { CombatClassId } from "./classes.ts";
import type { ClipTiming } from "./timeline.ts";
import type { FxKey, Palette, SkillDef, SkillEvent } from "./skills.ts";
import { aoeTemplate, buffTemplate, chargeTemplate, classKit, comboTemplate, dashTemplate, projectileTemplate, type DraftSkill, type AnimCategory } from "./classKits.ts";

/** 合成的動作時間標記（展示頁用；正式動作檔做好後以動作檔的 marks 為準） */
export const SHOWCASE_CLIPS: Readonly<Record<AnimCategory, ClipTiming>> = Object.freeze({
  basicCombo: { duration: 1.05, marks: { hit1: 0.2, trail1: [0.1, 0.24], hit2: 0.48, trail2: [0.38, 0.52], hit3: 0.8, trail3: [0.66, 0.84] } },
  heavy: { duration: 1.1, marks: { windup: [0.1, 0.55], hit: 0.6 } },
  charge: { duration: 1.4, marks: { charge: [0.1, 0.85], release: 0.9, hit: 1.0 } },
  projectile: { duration: 0.9, marks: { cast: 0.1, release: 0.5 } },
  aoe: { duration: 1.3, marks: { cast: 0.1, impact: 0.95 } },
  buff: { duration: 1.1, marks: { cast: 0.1, apply: 0.6 } },
  dash: { duration: 0.8, marks: { start: 0.1, hit: 0.35, end: 0.55 } },
  guard: { duration: 0.8, marks: { raise: 0.1, lower: 0.7 } },
});

export interface ShowcaseSkill {
  cls: CombatClassId;
  skill: DraftSkill;
  clip: ClipTiming;
  /** 這個技能用到的招牌特效（辨識度檢查用） */
  signature: readonly FxKey[];
}

/** 加上職業招牌特效（在模板產生的事件後面加，不改模板本身） */
function withEvents(s: DraftSkill, extra: SkillEvent[], palette?: Palette): DraftSkill {
  return { ...s, ...(palette ? { palette } : {}), events: [...s.events, ...extra] };
}
const pal = (c: CombatClassId): Palette => classKit(c)!.palette;
const acc = (c: CombatClassId): Palette => classKit(c)!.accent;

function build(): ShowcaseSkill[] {
  const out: ShowcaseSkill[] = [];
  const add = (cls: CombatClassId, skill: DraftSkill, signature: FxKey[]) =>
    out.push({ cls, skill, clip: SHOWCASE_CLIPS[skill.draft.category], signature });

  // 劍士：三連斬（冷白）＋蓄力斬（藍色大劍氣）＋飛行劍氣
  add("swordsman", comboTemplate({ id: "sc_sword_combo", cls: "swordsman", hits: 3 }), ["slashArc", "slashArcBig"]);
  add("swordsman", withEvents(chargeTemplate({ id: "sc_sword_charge", cls: "swordsman" }), [
    { kind: "fx", at: "hit", fx: "slashArcBig", anchor: "front", forward: 0.8, scale: 1.3, palette: acc("swordsman") },
  ]), ["slashArcBig", "shockwave"]);
  add("swordsman", projectileTemplate({ id: "sc_sword_wave", cls: "swordsman", projectile: "swordWave", speed: 16 }), ["swordWave"]);

  // 騎士：光盾（跟著角色）＋盾擊＋突刺衝鋒
  add("knight", buffTemplate({ id: "sc_knight_guard", cls: "knight", look: "shield" }), ["lightShield"]);
  add("knight", withEvents(dashTemplate({ id: "sc_knight_thrust", cls: "knight", distance: 3 }), [
    { kind: "fx", at: "hit", fx: "shieldBash", anchor: "front", forward: 0.8 },
    { kind: "fx", at: "hit", fx: "hitRing", anchor: "front", forward: 1.0, palette: acc("knight") },
  ]), ["thrustLine", "shieldBash"]);
  add("knight", withEvents(comboTemplate({ id: "sc_knight_combo", cls: "knight", hits: 2 }), [
    { kind: "fx", at: "hit2", fx: "shieldBash", anchor: "front", forward: 0.7 },
  ]), ["shieldBash"]);

  // 鐵匠：重錘下砸（火花＋地裂）＋地面震波＋鍛造強化
  add("blacksmith", withEvents(chargeTemplate({ id: "sc_smith_slam", cls: "blacksmith" }), [
    { kind: "fx", at: "hit", fx: "forgeSparks", anchor: "front", forward: 1.0 },
    { kind: "fx", at: "hit", fx: "groundCrack", anchor: "front", forward: 1.0, scale: 1.1 },
    { kind: "fx", at: "hit", fx: "debris", anchor: "front", forward: 1.0 },
  ]), ["forgeSparks", "groundCrack"]);
  add("blacksmith", withEvents(aoeTemplate({ id: "sc_smith_quake", cls: "blacksmith", radius: 3 }), [
    { kind: "fx", at: "impact", fx: "forgeSparks", anchor: "target" },
    { kind: "fx", at: "impact", fx: "groundCrack", anchor: "target", scale: 1.2 },
  ]), ["forgeSparks", "groundCrack"]);
  add("blacksmith", withEvents(buffTemplate({ id: "sc_smith_forge", cls: "blacksmith", look: "orbit" }), [
    { kind: "fx", at: "apply", fx: "forgeSparks", anchor: "self", scale: 0.8 },
  ]), ["forgeSparks", "buffOrbit"]);

  // 法師：魔法彈（紫）＋範圍魔法（大法陣＋光柱）＋星隕
  add("mage", projectileTemplate({ id: "sc_mage_bolt", cls: "mage", projectile: "magicBolt" }), ["magicCircle", "magicBolt"]);
  add("mage", withEvents(aoeTemplate({ id: "sc_mage_nova", cls: "mage", radius: 3 }), [
    { kind: "fx", at: "impact", fx: "lightPillar", anchor: "target", scale: 0.9 },
    { kind: "fx", at: "impact", fx: "starShards", anchor: "target", palette: acc("mage") },
  ]), ["magicCircleBig", "lightPillar"]);
  add("mage", projectileTemplate({ id: "sc_mage_meteor", cls: "mage", projectile: "meteor", speed: 18 }), ["magicCircle", "meteor"]);

  // 祭司：治療（綠白光環）＋祝福（環繞光點）＋聖光（目標處光柱）
  add("priest", buffTemplate({ id: "sc_priest_heal", cls: "priest", look: "heal" }), ["healAura", "lightPillar"]);
  add("priest", buffTemplate({ id: "sc_priest_bless", cls: "priest", look: "orbit" }), ["buffOrbit"]);
  add("priest", withEvents(aoeTemplate({ id: "sc_priest_holy", cls: "priest", radius: 2.5 }), [
    { kind: "fx", at: "impact", fx: "lightPillar", anchor: "target", scale: 1.0 },
    { kind: "fx", at: "impact", fx: "hitRing", anchor: "target", palette: acc("priest") },
  ]), ["lightPillar", "hitRing"]);

  // 小丑：快速四連擊（小劍氣）＋道具爆炸（紙花）＋飛牌（快速小魔彈，換成糖果色）
  add("clown", withEvents(comboTemplate({ id: "sc_clown_combo", cls: "clown", hits: 3 }), [
    { kind: "fx", at: "hit3", fx: "starBurst", anchor: "front", forward: 0.8, scale: 0.8 },
  ]), ["slashArc", "starBurst"]);
  add("clown", withEvents(aoeTemplate({ id: "sc_clown_prop", cls: "clown", radius: 2.5 }), [
    { kind: "fx", at: "impact", fx: "propBurst", anchor: "target", scale: 1.1 },
    { kind: "fx", at: "impact", fx: "starBurst", anchor: "target", palette: acc("clown") },
  ]), ["propBurst", "starBurst"]);
  add("clown", projectileTemplate({ id: "sc_clown_cards", cls: "clown", projectile: "magicBolt", speed: 20 }), ["magicBolt"]);

  // 職業色套到所有沒有指定顏色的事件（模板的 skill.palette 已是職業色）
  for (const s of out) if (s.skill.palette !== pal(s.cls)) s.skill = { ...s.skill, palette: pal(s.cls) };
  return out;
}

export const CLASS_SHOWCASE: readonly ShowcaseSkill[] = Object.freeze(build());

/** 每個職業的辨識主色（E2E 用來比較畫面色相） */
export function classPalette(cls: CombatClassId): Palette {
  return pal(cls);
}
