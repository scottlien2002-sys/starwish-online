/**
 * 第 11 輪（Claude C）：寵物的視覺表現提示（孵化、進化、餵食反應、重新出現）— 純資料。
 * 只用現有的共用特效（CombatFx.spawn），顏色依物種；特效縮小到寵物的大小。不含任何數值或規則。
 */
import type { FxKey, Palette } from "../combat-vfx/core/skills.ts";
import type { PetAssetSpec } from "./petAssets.ts";

export type PetCue = "hatch" | "evolve" | "feed" | "happy" | "reappear";
export interface PetFxStep { at: number; key: FxKey; scale: number; palette: "main" | "accent"; up: number; duration?: number }

/** at＝事件後幾秒；up＝在寵物中心上方幾倍高度；scale＝相對寵物高度 0.22 m 的倍率 */
export const PET_FX: Readonly<Record<PetCue, readonly PetFxStep[]>> = Object.freeze({
  // 孵化：蛋（或種子）位置聚光 → 光爆 → 星屑
  hatch: [
    { at: 0, key: "gatherMotes", scale: 0.6, palette: "main", up: 0, duration: 0.9 },
    { at: 0.9, key: "chargeFlash", scale: 0.6, palette: "accent", up: 0 },
    { at: 0.95, key: "starBurst", scale: 0.5, palette: "main", up: 0 },
    { at: 1.0, key: "starShards", scale: 0.5, palette: "accent", up: 0.3 },
  ],
  // 進化：收束環＋光柱 → 光爆（新外觀在光爆那一刻換上）
  evolve: [
    { at: 0, key: "chargeRings", scale: 0.6, palette: "main", up: 0, duration: 1.4 },
    { at: 0.2, key: "lightPillar", scale: 0.35, palette: "accent", up: -2, duration: 1.4 },
    { at: 1.5, key: "chargeFlash", scale: 0.7, palette: "accent", up: 0 },
    { at: 1.55, key: "starBurst", scale: 0.7, palette: "main", up: 0 },
  ],
  feed: [{ at: 0.35, key: "hitRing", scale: 0.35, palette: "main", up: 0 }],
  happy: [{ at: 0.1, key: "starShards", scale: 0.35, palette: "accent", up: 0.6 }],
  reappear: [
    { at: 0, key: "chargeFlash", scale: 0.45, palette: "accent", up: 0 },
    { at: 0.02, key: "starShards", scale: 0.35, palette: "main", up: 0 },
  ],
});

/** 孵化／進化時，什麼時間換外觀（秒） */
export const PET_SWAP_AT: Readonly<Partial<Record<PetCue, number>>> = { hatch: 0.95, evolve: 1.55 };

export function petCuePalette(a: Pick<PetAssetSpec, "palette" | "accent">, which: "main" | "accent"): Palette {
  return which === "main" ? a.palette : a.accent;
}
