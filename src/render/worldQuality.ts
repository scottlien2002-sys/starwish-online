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
 *
 * Stage 8.8-P2（2026-12-02，使用者核准）：延伸到星芽原野、星廢垃圾場。高畫質同樣 PCF 1024、上限 1.25x，
 * 陰影剔除依地圖決定（不直接套用村莊的半徑）：
 *   village    VillageShadows：以玩家為中心半徑 31.5 m（P1 已驗收，不變）
 *   starsprout shadow-reach：逐一計算投射物「影子能伸多遠」（包圍球半徑＋高度×太陽水平位移），影子可能落進陰影盒才畫；
 *              移動中的物件（怪物等有骨架的網格）多留 10 m
 *   junkyard   map-native：沿用 B 的 JunkyardWorld 地標投射範圍（包圍球邊緣 32 m，已含地標大小），不另外剔除
 * 中、低畫質：三張地圖都維持現行設定。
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
  /** 剔除方式（見檔頭）；none＝不剔除 */
  cullMode: WorldCullMode;
}

export type WorldMapId = "village" | "starsprout" | "junkyard";
export type WorldCullMode = "none" | "village-radius" | "shadow-reach" | "map-native";

export interface WorldQuality extends QualitySettings {
  source: WorldQualitySource;
  world: WorldShadowPlan;
}

/** 陰影正交盒半寬（m）；VillageGame 的 sun.ortho* 使用同一個值 */
export const WORLD_SHADOW_BOX = 22;

/** 陰影盒的半對角線（m）：影子落在盒內任何一點，都在這個距離以內 */
export const WORLD_SHADOW_BOX_HALF_DIAG = Math.hypot(WORLD_SHADOW_BOX, WORLD_SHADOW_BOX);

export function worldQualitySettings(level: QualityLevel, opts: { legacy?: boolean; map?: WorldMapId } = {}): WorldQuality {
  const base = qualitySettings(level);
  const map = opts.map ?? "village";
  if (opts.legacy) {
    // P1 之前：只有高畫質（PCSS）讓場景（村莊建築、原野道具與植被）投射陰影；村莊、原野不剔除；垃圾場本來就有自己的範圍
    const nativeJy = map === "junkyard";
    return { ...base, source: "legacy", world: { worldCasters: base.shadows.filter === "contact", casterCull: nativeJy, range: nativeJy ? 32 : Infinity, cullMode: nativeJy ? "map-native" : "none" } };
  }
  if (level === "high") {
    const t = TIER_PRESETS.high;
    const world: WorldShadowPlan =
      map === "village"
        ? { worldCasters: true, casterCull: t.casterCull, range: t.shadowRange, cullMode: "village-radius" }
        : map === "starsprout"
          ? { worldCasters: true, casterCull: true, range: WORLD_SHADOW_BOX_HALF_DIAG, cullMode: "shadow-reach" }
          : { worldCasters: true, casterCull: true, range: 32, cullMode: "map-native" };
    return {
      ...base,
      maxPixelRatio: t.maxRes,
      shadows: { enabled: true, mapSize: 1024, filter: "pcf", pcfQuality: "medium" },
      source: "stage64",
      world,
    };
  }
  // 中、低：維持現行設定（使用者決策：中畫質不加 18 m 建築陰影）；垃圾場的地標範圍本來就有（中 20 m）
  const nativeJy = map === "junkyard";
  return { ...base, source: "stage64", world: { worldCasters: false, casterCull: nativeJy, range: nativeJy ? 20 : 0, cullMode: nativeJy ? "map-native" : "none" } };
}

/** 網址參數 &wq=legacy → 舊設定對照 */
export function wantsLegacyWorldQuality(params: URLSearchParams): boolean {
  return params.get("wq") === "legacy";
}
