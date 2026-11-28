/**
 * 星廢垃圾場怪物（M008～M014）的攻擊特效配方 — 只描述「畫面」：用哪些現有特效、什麼屬性色、放在哪裡、什麼時間。
 *
 * ⚠️ 不含任何戰鬥規則：傷害、命中判定、範圍大小的正式數值、屬性相剋、冷卻都由 A（遊戲規則）／D（伺服器）決定。
 * 這裡的時間（windupAt、hitTime）來自 C 交付的動作檔（GLB extras.monster.clips.Attack.hitTime），
 * Boss 的危險範圍只是依動畫拳頭落點量出來的「建議值」（GLB extras.monster.bossAttack.suggestedZone）。
 * monsterRules.ts 的 elementForLevel（Lv1～10 無屬性）沒有修改；Lv11 起的屬性由怪物資料提供。
 */
import type { FxKey, Palette, SfxKey } from "./skills.ts";

export type MonsterElementFx = "water" | "fire" | "wood" | "light" | "dark";

/** 屬性 → 特效顏色（規格書配色） */
export const ELEMENT_PALETTE: Record<MonsterElementFx, Palette> = {
  water: "tide", fire: "ember", wood: "leaf", light: "radiant", dark: "umbra",
};

export interface MonsterAttackFxDef {
  id: string;
  element: MonsterElementFx;
  /** 動作檔的命中時間（秒，原速播放） */
  hitTime: number;
  /** 前搖特效（從攻擊開始算的秒數；attach：在怪物身上哪裡） */
  windup?: { key: FxKey; at: number; attach: "body" | "front" | "ground"; scale: number; duration: number };
  /** 命中點（目標身上或怪物前方 reach 公尺）的特效 */
  impact: FxKey[];
  /** 地面衝擊（放在命中點正下方的地面） */
  ground?: FxKey[];
  /** 怪物前方多遠是命中點（公尺，依動畫量測；沒有目標時用） */
  reach: number;
  /** 特效大小倍率（依怪物身高） */
  scale: number;
  sfx: SfxKey;
  /** 自己被打中時的鏡頭震動（0＝不震） */
  shake: number;
  /** Boss：攻擊前搖期間顯示危險範圍（CombatFx.zone("bossWarning")），一定顯示 */
  telegraph?: { from: number; until: number; centreForward: number; radius: number };
}

export const JUNKYARD_ATTACK_FX: Record<string, MonsterAttackFxDef> = {
  // 垃圾史萊姆（水）：膨脹後向前撲壓，水花
  M008: { id: "M008", element: "water", hitTime: 0.62, reach: 0.55, scale: 0.8, sfx: "hitHeavy", shake: 0.10,
    windup: { key: "chargeRings", at: 0.15, attach: "body", scale: 0.6, duration: 0.45 },
    impact: ["hitFlash", "hitRing"], ground: ["dustRing"] },
  // 鐵罐機兵（火）：發條直拳
  M009: { id: "M009", element: "fire", hitTime: 0.50, reach: 0.6, scale: 0.8, sfx: "hit", shake: 0.10,
    windup: { key: "chargeAura", at: 0.10, attach: "front", scale: 0.45, duration: 0.35 },
    impact: ["hitFlash", "hitSpark"] },
  // 廢材獵犬（木）：撲擊咬合
  M010: { id: "M010", element: "wood", hitTime: 0.58, reach: 0.9, scale: 0.9, sfx: "hit", shake: 0.12,
    impact: ["hitFlash", "hitRing", "hitSpark"] },
  // 回收無人機（光）：眼睛蓄光、衝刺夾擊
  M011: { id: "M011", element: "light", hitTime: 0.55, reach: 0.6, scale: 0.8, sfx: "magicHit", shake: 0.10,
    windup: { key: "gatherMotes", at: 0.05, attach: "body", scale: 0.6, duration: 0.40 },
    impact: ["hitFlash", "hitSpark", "starShards"] },
  // 垃圾堆巨人（木）：雙拳砸地
  M012: { id: "M012", element: "wood", hitTime: 0.78, reach: 1.6, scale: 1.4, sfx: "groundImpact", shake: 0.25,
    impact: ["hitFlash"], ground: ["shockwave", "dustRing", "debris"] },
  // 廢鐵鐮螂（暗）：舉鐮、雙鐮劈下
  M013: { id: "M013", element: "dark", hitTime: 0.62, reach: 1.4, scale: 1.2, sfx: "swishHeavy", shake: 0.18,
    windup: { key: "chargeAura", at: 0.10, attach: "front", scale: 0.8, duration: 0.40 },
    impact: ["slashArcBig", "hitFlash"], ground: ["groundCrack"] },
  // 廢棄機甲王（火，Boss）：長前搖＋危險範圍提示，雙拳砸地
  M014: { id: "M014", element: "fire", hitTime: 1.35, reach: 0.83, scale: 2.6, sfx: "explosion", shake: 0.45,
    windup: { key: "chargeAura", at: 0.15, attach: "body", scale: 1.8, duration: 1.15 },
    impact: ["hitFlash"], ground: ["shockwave", "areaBlast", "groundCrack", "debris", "dustRing"],
    telegraph: { from: 0.15, until: 1.35, centreForward: 0.83, radius: 4.1 } },
};

/** 給 A：依怪物編號取得配方（沒有就回傳 null，使用原本的中性特效） */
export function attackFxFor(monsterId: string): MonsterAttackFxDef | null {
  return JUNKYARD_ATTACK_FX[monsterId.slice(0, 4).toUpperCase()] ?? null;
}

/** 攻速改變時（rate>1 播得較快）各時間點等比例縮短，與 SkillTimeline 一樣 */
export function scaledTimes(def: MonsterAttackFxDef, rate = 1): { windupAt: number | null; hitTime: number; telegraph: { from: number; until: number } | null } {
  const r = rate > 0 ? rate : 1;
  return {
    windupAt: def.windup ? def.windup.at / r : null,
    hitTime: def.hitTime / r,
    telegraph: def.telegraph ? { from: def.telegraph.from / r, until: def.telegraph.until / r } : null,
  };
}
