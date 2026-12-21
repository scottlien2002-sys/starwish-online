/**
 * 角色等級、經驗與成長（Stage 9.1）。
 *
 * 已定案（使用者）：第一版等級 Lv.1～20（CORE_RULES.maxLevel）。
 * 其餘由製作端設計（使用者 2026-12-21 授權自主設計未定案的數值；設計理由見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §成長）：
 *   - 升級所需經驗：Lv.1～9 沿用實測過的節奏（同級怪 9～19 隻升一級），Lv.10～19 逐級增加（同級怪約 25～35 隻）。
 *   - 每升一級：生命 +20、攻擊 +8%、防禦 +3、魔力 +5；升級時生命與魔力回滿。
 *     Lv.10 ≈ 生命 280／攻擊 172%；Lv.20 ≈ 生命 480／攻擊 252%。成長是線性的，不會指數膨脹。
 *   - Lv.20 封頂：經驗不再累積。
 * 數值驗證：tools/sim/growth-sim.ts（各等級打同級怪的擊殺時間、可承受時間、升級所需擊殺數）。
 */
import { CORE_RULES } from "./rules.ts";

export const MAX_LEVEL = CORE_RULES.maxLevel;

/** Lv.n → n+1 所需經驗（索引 0＝Lv.1） */
export const EXP_TABLE: readonly number[] = [100, 150, 220, 300, 400, 520, 660, 820, 1000, 1250, 1500, 1800, 2100, 2500, 2900, 3400, 3900, 4500, 5200];
/** 舊名稱（Stage 7.2 測試表＝正式表的前 9 級） */
export const EXP_TABLE_TEST: readonly number[] = EXP_TABLE.slice(0, 9);
export const PROGRESSION_PROVISIONAL = false;

/** 升到下一級所需經驗；已滿級回傳 0（畫面顯示 MAX） */
export function expToNext(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  if (lv >= MAX_LEVEL) return 0;
  return EXP_TABLE[lv - 1]!;
}

export interface Progress {
  level: number;
  exp: number;
}

/** 加經驗（可連升多級，Lv.20 封頂）。回傳升了幾級 */
export function gainExp(p: Progress, amount: number): number {
  const add = Math.max(0, Math.floor(amount));
  if (!add) return 0;
  if (p.level >= MAX_LEVEL) {
    p.level = MAX_LEVEL;
    p.exp = 0;
    return 0;
  }
  p.exp += add;
  let ups = 0;
  while (p.level < MAX_LEVEL && p.exp >= expToNext(p.level)) {
    p.exp -= expToNext(p.level);
    p.level++;
    ups++;
  }
  if (p.level >= MAX_LEVEL) p.exp = 0;
  return ups;
}

/**
 * Stage 9.2c 死亡懲罰（製作端設計；理由見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §死亡懲罰）：
 *   倒地時損失「目前等級升級所需經驗」的 5%（無條件捨去，至少 1）；經驗最低扣到 0，**不會降級**；不扣金幣、不掉道具。
 *   Lv.1～4（新手保護）與滿級（沒有經驗條）免除。單機與多人伺服器共用這個函式。
 */
export const DEATH_PENALTY = Object.freeze({ expLossRate: 0.05, exemptBelowLevel: 5 });

/** 套用死亡懲罰（直接修改 p.exp）。回傳實際損失的經驗（免除或沒有經驗可扣 → 0） */
export function applyDeathPenalty(p: Progress): number {
  const lv = Math.max(1, Math.floor(Number(p.level)) || 1);
  if (lv < DEATH_PENALTY.exemptBelowLevel || lv >= MAX_LEVEL) return 0;
  const cur = Math.max(0, Math.floor(Number(p.exp)) || 0);
  const loss = Math.min(cur, Math.max(1, Math.floor(expToNext(lv) * DEATH_PENALTY.expLossRate)));
  p.exp = cur - loss;
  return loss;
}

export function sanitizeProgress(level: unknown, exp: unknown): Progress {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(level)) || 1));
  const ex = Math.max(0, Math.floor(Number(exp)) || 0);
  return { level: lv, exp: lv >= MAX_LEVEL ? 0 : Math.min(ex, expToNext(lv) - 1) };
}

/** 等級基礎能力（裝備、寵物加成之前） */
export interface LevelStats {
  /** 攻擊力（%；普通攻擊傷害＝基礎傷害 × 攻擊力／100） */
  attack: number;
  /** 攻擊速度（上限 160；等級不提升攻速，攻速來自裝備與寵物） */
  attackSpeed: number;
  defense: number;
  maxHp: number;
  maxMp: number;
}

export const LEVEL_GROWTH = Object.freeze({
  base: Object.freeze({ attack: 100, attackSpeed: 100, defense: 50, maxHp: 100, maxMp: 40 }),
  perLevel: Object.freeze({ attack: 8, defense: 3, maxHp: 20, maxMp: 5 }),
});

export function levelStats(level: number): LevelStats {
  const n = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(level)) || 1)) - 1;
  const b = LEVEL_GROWTH.base, g = LEVEL_GROWTH.perLevel;
  return { attack: b.attack + g.attack * n, attackSpeed: b.attackSpeed, defense: b.defense + g.defense * n, maxHp: b.maxHp + g.maxHp * n, maxMp: b.maxMp + g.maxMp * n };
}
