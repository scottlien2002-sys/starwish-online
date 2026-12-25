/**
 * 強化 +1～+10：規則層（純邏輯；2026-12-25 的設計草案。還沒有接到遊戲畫面、存檔與伺服器——EquipItem.plus 仍固定為 0）。
 *
 * 已定案（使用者；docs/CORE_RULES.md）：強化 +1～+10、「平衡型」；成功率、材料、失敗處理待企劃提供；強化紀錄和鑑定、掉落紀錄分開儲存；
 *   數值放在獨立設定檔（src/config/enhance.json）。
 * 製作端設計（未定案；enhance.json 的 test 區塊；理由見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §強化）：
 *   - 「平衡型」的解讀：失敗不會損壞、不會消失、不會歸零。+1～+3 必定成功；+4～+6 失敗維持原本的強化值；+7～+10 失敗退一級
 *   - 每 +1：這一件的基礎能力 +5%（+10＝基礎能力的 1.5 倍）；不影響鑑定詞條
 *   - 費用：只收金幣＝這一件的 NPC 價格 × 該級的百分比（每試一次都收，成功或失敗都一樣）
 * 正式區塊（enhance.json 的 levels）全部是 null → 正式模式不能強化（不自行假設數值）。
 */
import { CORE_RULES } from "../core/rules.ts";
import type { EnhanceConfig } from "../config/validate.ts";

export type EnhanceMode = "official" | "test";
export type EnhanceOnFail = "keep" | "down";

export interface RawEnhanceConfig extends EnhanceConfig {
  test?: {
    bonusPerPlusPct: number;
    levels: { to: number; successRate: number; onFail: EnhanceOnFail; costPctOfPrice: number }[];
  };
}

export interface EnhanceStep {
  /** 這一步成功後的強化值（1～10） */
  to: number;
  /** 成功率（0～100） */
  successRate: number;
  /** 失敗：keep＝維持原本的強化值；down＝退一級 */
  onFail: EnhanceOnFail;
  /** 每試一次的費用＝NPC 價格的百分之幾 */
  costPct: number;
}

export interface EnhanceCfg {
  mode: EnhanceMode;
  maxPlus: number;
  /** null＝未定案（不能強化、強化值不加能力） */
  bonusPerPlusPct: number | null;
  steps: EnhanceStep[] | null;
  missing: string[];
}

export function resolveEnhance(mode: EnhanceMode, raw: RawEnhanceConfig): EnhanceCfg {
  const t = mode === "test" ? raw.test : undefined;
  const cfg: EnhanceCfg = {
    mode,
    maxPlus: CORE_RULES.maxEnhanceLevel,
    bonusPerPlusPct: t ? t.bonusPerPlusPct : null,
    steps: t ? t.levels.map((l) => ({ to: l.to, successRate: l.successRate, onFail: l.onFail, costPct: l.costPctOfPrice })) : null,
    missing: [],
  };
  if (cfg.steps === null) cfg.missing.push("強化成功率、費用與失敗處理");
  if (cfg.bonusPerPlusPct === null) cfg.missing.push("強化加成");
  return cfg;
}

/** 設定檢查：回傳錯誤訊息，空陣列＝通過 */
export function validateEnhance(cfg: EnhanceCfg): string[] {
  const errors: string[] = [];
  if (cfg.maxPlus !== CORE_RULES.maxEnhanceLevel) errors.push(`強化上限必須是 +${CORE_RULES.maxEnhanceLevel}`);
  if (cfg.bonusPerPlusPct !== null && !(cfg.bonusPerPlusPct > 0 && cfg.bonusPerPlusPct <= 20)) errors.push("每 +1 的加成必須在 0～20% 之間");
  if (cfg.steps) {
    if (cfg.steps.length !== cfg.maxPlus) errors.push(`強化表必須剛好 ${cfg.maxPlus} 階`);
    cfg.steps.forEach((s, i) => {
      if (s.to !== i + 1) errors.push(`強化表第 ${i + 1} 列的 to 應為 ${i + 1}`);
      if (!(s.successRate > 0 && s.successRate <= 100)) errors.push(`+${s.to}: 成功率必須大於 0、最多 100（0 會永遠到不了）`);
      if (s.onFail !== "keep" && s.onFail !== "down") errors.push(`+${s.to}: 失敗處理只能是 keep 或 down（平衡型：不會損壞、不會歸零）`);
      if (!(s.costPct > 0)) errors.push(`+${s.to}: 費用必須是正數`);
      // 成功率不能越強化越高；費用不能越強化越便宜
      const prev = cfg.steps![i - 1];
      if (prev && s.successRate > prev.successRate) errors.push(`+${s.to}: 成功率不能比 +${prev.to} 高`);
      if (prev && s.costPct < prev.costPct) errors.push(`+${s.to}: 費用不能比 +${prev.to} 低`);
      // 退一級的那一級必須有「必定成功」以下的落點：+1 失敗不能退到 −1
      if (s.onFail === "down" && s.to === 1) errors.push("+1 的失敗處理不能是退一級");
    });
  }
  return errors;
}

/** 強化後的基礎能力（不四捨五入到整數：全身加總後由 applyEquipment 統一四捨五入；這裡只去掉浮點誤差） */
export function enhancedBase(cfg: EnhanceCfg, base: number, plus: number): number {
  if (cfg.bonusPerPlusPct === null || !(plus > 0)) return base;
  const p = Math.min(cfg.maxPlus, Math.floor(plus));
  return Math.round(base * (100 + cfg.bonusPerPlusPct * p)) / 100;
}

/** 從 plus 強化到 plus+1，試一次的金幣；null＝不能強化（未定案、已經 +10、這一件沒有價格） */
export function enhanceCost(cfg: EnhanceCfg, price: number | null, plus: number): number | null {
  const step = cfg.steps?.[plus];
  if (!step || price === null || !(price > 0)) return null;
  return Math.max(1, Math.round((price * step.costPct) / 100));
}

export type EnhanceFail = "enhance_unset" | "max_plus" | "price_unset" | "not_enough_gold";

/** 能不能強化（和之後的伺服器共用同一個檢查順序） */
export function enhanceBlocked(cfg: EnhanceCfg, price: number | null, plus: number, gold: number): EnhanceFail | null {
  if (!cfg.steps) return "enhance_unset";
  if (plus >= cfg.maxPlus) return "max_plus";
  const cost = enhanceCost(cfg, price, plus);
  if (cost === null) return "price_unset";
  if (gold < cost) return "not_enough_gold";
  return null;
}

export interface EnhanceRoll {
  ok: boolean;
  from: number;
  /** 這一次之後的強化值 */
  to: number;
}

/** 擲一次（r＝0～1 的亂數；r × 100 小於成功率＝成功）。null＝不能強化 */
export function rollEnhance(cfg: EnhanceCfg, plus: number, r: number): EnhanceRoll | null {
  const step = cfg.steps?.[plus];
  if (!step || plus >= cfg.maxPlus) return null;
  const ok = r * 100 < step.successRate;
  return { ok, from: plus, to: ok ? step.to : step.onFail === "down" ? Math.max(0, plus - 1) : plus };
}

/**
 * 從 +0 強化到 +target 的期望值（試幾次、花多少金幣）。
 * 每一級「從 k 到 k+1」的期望：失敗維持＝c／p；失敗退一級＝(c＋(1−p)×上一級的期望)／p。
 */
export function expectedEnhance(cfg: EnhanceCfg, price: number | null, target: number): { attempts: number; gold: number } | null {
  if (!cfg.steps || !(target >= 0 && target <= cfg.maxPlus)) return null;
  const eA: number[] = [];
  const eG: number[] = [];
  let attempts = 0;
  let gold = 0;
  for (let k = 0; k < target; k++) {
    const s = cfg.steps[k]!;
    const c = enhanceCost(cfg, price, k);
    if (c === null) return null;
    const p = s.successRate / 100;
    const back = s.onFail === "down" && k > 0 ? 1 - p : 0;
    eA.push((1 + back * (k > 0 ? eA[k - 1]! : 0)) / p);
    eG.push((c + back * (k > 0 ? eG[k - 1]! : 0)) / p);
    attempts += eA[k]!;
    gold += eG[k]!;
  }
  return { attempts, gold };
}
