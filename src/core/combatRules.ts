/**
 * Stage 9.4b-2：命中／暴擊／格擋的戰鬥規則（純邏輯；單機與伺服器共用同一份數值）。
 *
 * 製作端設計（不是已定案規則；GDD §裝備「9.4b-2」）：
 * - 命中率：基礎 95%（怪物沒有閃避值）＋武器詞條「命中率」百分點；上限 100%。
 * - 暴擊率：基礎 10%＋武器詞條「暴擊率」百分點；上限 50%。暴擊傷害 ×1.5。
 * - 格擋率：基礎 0%＋防具詞條「格擋率」百分點合計；上限 50%。格擋＝這一下完全不受傷害。
 * - 沒有命中就沒有暴擊；必定暴擊的技能段（forceCrit）不會落空。
 *
 * 基礎值和多人伺服器既有的測試規則（multiplayer/server/combat/rules.ts：命中 0.95、暴擊 0.1×1.5、格擋 0）相同，
 * 9.2a 的怪物平衡（tools/sim/growth-sim.ts）也是用這組數字算的。判定順序、比較方式和伺服器 FieldCombat 相同
 * （命中：亂數 > 命中率＝落空；暴擊：亂數 < 暴擊率；格擋：亂數 < 格擋率）。
 */

export const COMBAT_RULES = Object.freeze({
  baseHit: 0.95,
  hitCap: 1,
  baseCrit: 0.1,
  critCap: 0.5,
  critMult: 1.5,
  baseBlock: 0,
  blockCap: 0.5,
});

/** 機率（0～1） */
export interface CombatRates {
  hit: number;
  crit: number;
  block: number;
}

const pts = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const clamp01 = (v: number, cap: number): number => Math.max(0, Math.min(cap, v));

/** 裝備詞條的加成（百分點）→ 實際機率。沒有裝備＝基礎值 */
export function combatRates(bonus?: { hitRate?: number; critRate?: number; blockRate?: number } | null): CombatRates {
  const R = COMBAT_RULES;
  return {
    hit: clamp01(R.baseHit + pts(bonus?.hitRate) / 100, R.hitCap),
    crit: clamp01(R.baseCrit + pts(bonus?.critRate) / 100, R.critCap),
    block: clamp01(R.baseBlock + pts(bonus?.blockRate) / 100, R.blockCap),
  };
}

export interface AttackRoll {
  miss: boolean;
  crit: boolean;
}

/**
 * 玩家的一下攻擊（普通攻擊或技能的一段）。next＝[0,1) 亂數。
 * 和伺服器相同：先判定命中（forceCrit 不判定、不消耗亂數）；命中後才判定暴擊（forceCrit 不消耗亂數）。
 */
export function rollAttack(rates: CombatRates, next: () => number, forceCrit = false): AttackRoll {
  const miss = !forceCrit && next() > rates.hit;
  const crit = !miss && (forceCrit || next() < rates.crit);
  return { miss, crit };
}

/** 玩家受到一下可以格擋的攻擊：true＝格擋（不受傷害）。格擋率 0 時不消耗亂數以外的任何狀態 */
export function rollBlock(rates: CombatRates, next: () => number): boolean {
  return next() < rates.block;
}

/** 傷害：max(1, 四捨五入(每下傷害 × 技能倍率 × 暴擊倍率))——和伺服器的算式相同（屬性相剋在這之後，單機目前沒有） */
export function attackDamage(base: number, mult: number, crit: boolean): number {
  return Math.max(1, Math.round(base * mult * (crit ? COMBAT_RULES.critMult : 1)));
}

/** 長期平均的傷害倍率（模擬器用）：命中率 ×(1＋暴擊率 ×(暴擊倍率 − 1)) */
export function expectedDamageFactor(rates: CombatRates): number {
  return rates.hit * (1 + rates.crit * (COMBAT_RULES.critMult - 1));
}

/** 畫面用：「命中 95%｜暴擊 10%（×1.5）｜格擋 0%」 */
export function combatRatesText(rates: CombatRates): string {
  const p = (v: number): string => `${Math.round(v * 1000) / 10}%`;
  return `命中 ${p(rates.hit)}｜暴擊 ${p(rates.crit)}（傷害 ×${COMBAT_RULES.critMult}）｜格擋 ${p(rates.block)}`;
}
