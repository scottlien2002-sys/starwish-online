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
  /** 屬性（Lv11 起）；星芽原野 Lv1～10 是 "none"（無屬性，只用 palette 的柔和顏色） */
  element: MonsterElementFx | "none";
  /** 特效顏色（不給就用屬性色；無屬性怪物一定要給） */
  palette?: Palette;
  /** 命中點往怪物自己的右方偏多少公尺（Babylon 座標；glTF 檔的 −X＝遊戲裡的右方）：例如王冠重錘兔的錘子落在右前方 */
  side?: number;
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

/** 給 A：依怪物編號取得配方（沒有就回傳 null，使用原本的中性特效）— 只有星廢垃圾場，維持原本行為 */
export function attackFxFor(monsterId: string): MonsterAttackFxDef | null {
  return JUNKYARD_ATTACK_FX[monsterId.slice(0, 4).toUpperCase()] ?? null;
}

/**
 * 第 10 輪：星芽原野 M001～M007 的攻擊特效配方（無屬性，Lv1～10 規則不變；顏色只是配合怪物外型）。
 * 命中時間＝動作檔 extras（M001 星露啵啵＝V3.8R 規則 0.50 s）；reach／side 由離線蒙皮量到的攻擊部位位置（tools/monster-audit）。
 * A 要用時改呼叫 monsterAttackFxFor()（包含原野＋垃圾場）；attackFxFor() 仍只回傳垃圾場，避免現有遊戲畫面突然改變。
 */
export const FIELD_ATTACK_FX: Record<string, MonsterAttackFxDef> = {
  // 星露啵啵：果凍撲壓，小水晶光圈（舊的 V3.8R 規則：命中 0.50 s）
  M001: { id: "M001", element: "none", palette: "azure", hitTime: 0.50, reach: 0.55, scale: 0.6, sfx: "hit", shake: 0.08,
    impact: ["hitFlash", "hitRing"], ground: ["dustRing"] },
  // 苔角獸：低頭用角頂（被動怪，只在被打後反擊）
  M002: { id: "M002", element: "none", palette: "meadow", hitTime: 0.55, reach: 0.82, scale: 0.8, sfx: "hit", shake: 0.10,
    impact: ["hitFlash", "hitSpark"], ground: ["dustRing"] },
  // 雲絨鳥：俯衝啄擊，雲朵白＋星屑
  M003: { id: "M003", element: "none", palette: "steel", hitTime: 0.52, reach: 0.7, scale: 0.7, sfx: "hit", shake: 0.08,
    windup: { key: "gatherMotes", at: 0.10, attach: "body", scale: 0.5, duration: 0.36 },
    impact: ["hitFlash", "starShards"] },
  // 風羽狐：前爪撲擊，風色爪痕
  M004: { id: "M004", element: "none", palette: "azure", hitTime: 0.50, reach: 0.58, scale: 0.8, sfx: "swish", shake: 0.10,
    impact: ["slashArc", "hitSpark"] },
  // 星雲咩咩：低頭衝撞，星雲紫光
  M005: { id: "M005", element: "none", palette: "star", hitTime: 0.50, reach: 0.82, scale: 0.85, sfx: "hitHeavy", shake: 0.14,
    windup: { key: "chargeRings", at: 0.08, attach: "body", scale: 0.55, duration: 0.36 },
    impact: ["hitFlash", "hitRing", "starShards"], ground: ["dustRing"] },
  // 胡蘿蔔大王（Lv9 精英）：舉起權杖砸下
  M006: { id: "M006", element: "none", palette: "gold", hitTime: 0.55, reach: 0.97, scale: 1.1, sfx: "hitHeavy", shake: 0.18,
    windup: { key: "chargeAura", at: 0.12, attach: "front", scale: 0.7, duration: 0.40 },
    impact: ["hitFlash", "hitSpark"], ground: ["shockwave", "dustRing"] },
  // 王冠重錘兔（Lv10 Boss）：重錘砸地（錘頭落在前方 1.27 m、偏右 0.34 m；1.05 s 觸地。
  // glTF 檔內是 x = −0.34；Babylon 載入 glTF 時左右鏡像（+Z 前方不變），所以在遊戲裡是右方 +0.34）
  M007: { id: "M007", element: "none", palette: "gold", hitTime: 1.05, reach: 1.27, side: 0.34, scale: 1.8, sfx: "groundImpact", shake: 0.35,
    windup: { key: "chargeAura", at: 0.20, attach: "body", scale: 1.3, duration: 0.80 },
    impact: ["hitFlash"], ground: ["shockwave", "groundCrack", "debris", "dustRing"] },
};

/** 給 A：原野＋垃圾場都查（M001～M014）；沒有就回傳 null */
export function monsterAttackFxFor(monsterId: string): MonsterAttackFxDef | null {
  const k = monsterId.slice(0, 4).toUpperCase();
  return JUNKYARD_ATTACK_FX[k] ?? FIELD_ATTACK_FX[k] ?? null;
}

/** 配方的特效顏色：palette 優先，否則屬性色 */
export function fxPaletteOf(d: Pick<MonsterAttackFxDef, "element" | "palette">): Palette {
  return d.palette ?? (d.element === "none" ? "meadow" : ELEMENT_PALETTE[d.element]);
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

// ======================================================================= Boss 第二種攻擊（V1.1，獨立開發）
/**
 * M014 廢棄機甲王「魔導核心噴射」（動作 AttackCoreBlast，GLB M014_ScrapMechKing_Rig_V1_1，extras.monster.bossAttack2）。
 * 時間來自動作檔；扇形半徑／角度、命中次數只是「預警美術的建議值」— 正式傷害、距離、冷卻、施放頻率由 A 決定，
 * 伺服器（D）可以在開始事件裡帶入 A 的正式值覆蓋（BossSkillStart.radius / angleDeg）。
 */
export interface BossConeSkillDef {
  id: string;
  monster: string;
  clip: string;
  element: MonsterElementFx;
  /** 蓄力（核心發光＋扇形預警）開始／結束＝噴射開始 */
  chargeFrom: number;
  releaseAt: number;
  /** 噴射結束（命中時窗 releaseAt～jetEnd） */
  jetEnd: number;
  clipEnd: number;
  /** 建議的命中事件時間（多段）；正式段數與傷害由 A 決定 */
  hitTicks: number[];
  /** 核心位置：Chest 骨的區域座標（公尺）；沒有骨骼節點時用 coreFallback（相對怪物原點：上方、前方） */
  coreSocket: { bone: string; localOffset: [number, number, number] };
  coreFallback: { up: number; forward: number };
  /** 建議扇形：頂點在怪物前方 apexForward 公尺的地面 */
  cone: { apexForward: number; radius: number; angleDeg: number };
  /** 噴射往下的角度（度，依動畫胸口朝向量測） */
  jetPitchDownDeg: number;
  sfx: { charge: SfxKey; release: SfxKey; hit: SfxKey };
  shake: number;
}

export const BOSS_SKILL_FX: Record<string, BossConeSkillDef> = {
  M014_CoreBlast: {
    id: "M014_CoreBlast", monster: "M014", clip: "AttackCoreBlast", element: "fire",
    chargeFrom: 0.20, releaseAt: 1.60, jetEnd: 2.30, clipEnd: 3.0, hitTicks: [1.65, 1.90, 2.15],
    coreSocket: { bone: "Chest", localOffset: [0.0, 0.476, 1.048] }, coreFallback: { up: 2.35, forward: 1.24 },
    cone: { apexForward: 1.24, radius: 9.0, angleDeg: 50 }, jetPitchDownDeg: 11.8,
    sfx: { charge: "charge", release: "release", hit: "explosion" }, shake: 0.35,
  },
};

/**
 * 多人同步用的事件表（給 D）：伺服器只需要在 Boss 開始施放時廣播一次
 *   BossSkillStart { monsterId, skill: "M014_CoreBlast", startTime (伺服器時間), origin {x,z}, yaw, rate, radius?, angleDeg? }
 * 每個客戶端用 skillTimeline() 算出同樣的時間點播放動作、預警、噴射；命中結果（誰被打到、傷害）由伺服器在
 * 各個 hit 時間點判定後另外送出（扇形判定可用 inCone()，數值用 A 的正式值）。
 */
export type BossSkillEventKind = "chargeStart" | "telegraphStart" | "release" | "hit" | "jetEnd" | "telegraphEnd" | "end";
export interface BossSkillEvent { t: number; kind: BossSkillEventKind; index?: number }
export interface BossSkillStart {
  monsterId: string; skill: string; startTime: number; origin: { x: number; z: number }; yaw: number; rate?: number;
  radius?: number; angleDeg?: number;
}

export function skillTimeline(def: BossConeSkillDef, rate = 1): BossSkillEvent[] {
  const r = rate > 0 ? rate : 1;
  const ev: BossSkillEvent[] = [
    { t: def.chargeFrom / r, kind: "chargeStart" }, { t: def.chargeFrom / r, kind: "telegraphStart" },
    { t: def.releaseAt / r, kind: "telegraphEnd" }, { t: def.releaseAt / r, kind: "release" },
    ...def.hitTicks.map((h, i) => ({ t: h / r, kind: "hit" as const, index: i })),
    { t: def.jetEnd / r, kind: "jetEnd" }, { t: def.clipEnd / r, kind: "end" },
  ];
  return ev.sort((a, b) => a.t - b.t);
}

/** 扇形判定（XZ 平面）：給伺服器或客戶端預測使用；radius／angleDeg 請用 A 的正式值 */
export function inCone(p: { x: number; z: number }, apex: { x: number; z: number }, yaw: number, radius: number, angleDeg: number): boolean {
  const dx = p.x - apex.x, dz = p.z - apex.z; const d = Math.hypot(dx, dz);
  if (d > radius) return false;
  if (d < 1e-6) return true;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const cos = (dx * fx + dz * fz) / d;
  return cos >= Math.cos((angleDeg * Math.PI) / 360);
}

/** 扇形頂點（地面）：怪物原點往前 apexForward */
export function coneApex(def: BossConeSkillDef, origin: { x: number; z: number }, yaw: number): { x: number; z: number } {
  return { x: origin.x + Math.sin(yaw) * def.cone.apexForward, z: origin.z + Math.cos(yaw) * def.cone.apexForward };
}
