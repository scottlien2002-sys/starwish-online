/**
 * Stage 8.8-P1：正式遊戲（?play=world）的畫質設定唯一來源 — 純資料與邏輯，不依賴 Babylon，可單元測試。
 *
 * 背景（2026-12-01 iPhone 診斷）：正式遊戲星芽村一直讀舊表 quality.ts，高畫質是 PCSS 2048／最高取樣、
 * 全村投射陰影、不做距離剔除、解析度上限 2x；Stage 6.4 定案（graphicsTiers.ts TIER_PRESETS，獨立村莊頁在用）沒有套用。
 *
 * 使用者 2026-12-01 決策：
 *   高：套用 Stage 6.4 定案 — PCF 1024、陰影投射物距離剔除（陰影盒 ±22 m；剔除半徑＝盒的半對角線 31.5 m，避免盒角的建築影子消失）、
 *       解析度上限 1.25x；保留建築、NPC 陰影；HQ 模型與正式貼圖不變。
 *   中：暫時維持現行設定（PCF 1024，不加 18 m 建築陰影），手機預設。
 *   低：暫時維持現行設定。
 * 後製、抗鋸齒、色調映射照舊（正式遊戲預設 p3：不用後製管線、畫布 MSAA）。
 *
 * 對照：網址 &wq=legacy 回到 P1 之前的舊設定（只用於實機前後對照，不保存）。
 */
import { TIER_PRESETS } from "./graphicsTiers.ts";
import { type QualityLevel, type QualitySettings, qualitySettings } from "./quality.ts";

export type WorldQualitySource = "stage64" | "legacy";

export interface WorldShadowPlan {
  /** 建築、場景物件、NPC 是否投射陰影（玩家角色另由 charshadow 決定，預設腳底柔邊陰影） */
  worldCasters: boolean;
  /** 陰影投射物距離剔除 */
  casterCull: boolean;
  /** 剔除半徑（以玩家為中心，m） */
  range: number;
}

export interface WorldQuality extends QualitySettings {
  source: WorldQualitySource;
  world: WorldShadowPlan;
}

/** 陰影正交盒半寬（m）；VillageGame 的 sun.ortho* 使用同一個值 */
export const WORLD_SHADOW_BOX = 22;

export function worldQualitySettings(level: QualityLevel, opts: { legacy?: boolean } = {}): WorldQuality {
  const base = qualitySettings(level);
  if (opts.legacy) {
    // P1 之前：只有高畫質（PCSS）讓場景投射陰影，而且不剔除
    return { ...base, source: "legacy", world: { worldCasters: base.shadows.filter === "contact", casterCull: false, range: Infinity } };
  }
  if (level === "high") {
    const t = TIER_PRESETS.high;
    return {
      ...base,
      maxPixelRatio: t.maxRes,
      shadows: { enabled: true, mapSize: 1024, filter: "pcf", pcfQuality: "medium" },
      source: "stage64",
      world: { worldCasters: true, casterCull: t.casterCull, range: t.shadowRange },
    };
  }
  // 中、低：維持現行設定（使用者決策：中畫質不加 18 m 建築陰影）
  return { ...base, source: "stage64", world: { worldCasters: false, casterCull: false, range: 0 } };
}

/** 網址參數 &wq=legacy → 舊設定對照 */
export function wantsLegacyWorldQuality(params: URLSearchParams): boolean {
  return params.get("wq") === "legacy";
}
