/**
 * 第 11 輪（Claude C）：怪物模型 HQ／Lite 的選擇規則（純邏輯；給 A 的 riggedSpec／StarsproutGame 參考）。
 *
 * 使用者 2026-11-29 決定：iPhone 暫時一律用 Lite（即使選高畫質），HQ 原始資產與切換功能完整保留，最後由 iPhone 實機驗收決定。
 * - 星芽原野 M002～M007：HQ 與 Lite 是**同一個網格、同樣的動作**，只差貼圖（HQ 3 × 2048、Lite 1024／512／1024），所以用 Lite 不降低網格與動畫品質。
 * - 星廢垃圾場 M008～M014：Lite 是另外減面的版本（HQ 10k～18k、Lite 4.5k～8k 面）。
 * - 網址參數 `monlod=hq|lite` 永遠優先（A 的 StarsproutGame 已經有這個參數，對照測試用）。
 * A 目前的遊戲（RC2）：世界模式本來就用 Lite（`this.ws ? "lite" : this.lod`），這份規則和它一致，另外把「iPhone 選高畫質」也明確定成 Lite。
 */
export type MonsterLod = "hq" | "lite";
export type QualityLevel = "high" | "medium" | "low";

export interface MonsterLodInput {
  quality: QualityLevel;
  /** iPhone／iPad（Safari、含 iPadOS 桌面模式） */
  isIOS: boolean;
  /** 網址參數 monlod（hq／lite）；其他值忽略 */
  override?: string | null;
}

export function resolveMonsterLod(i: MonsterLodInput): { lod: MonsterLod; reason: string } {
  if (i.override === "hq" || i.override === "lite") return { lod: i.override, reason: "網址參數 monlod" };
  if (i.isIOS) return { lod: "lite", reason: "iPhone 暫定一律 Lite（等實機驗收）" };
  return i.quality === "high" ? { lod: "hq", reason: "桌機高畫質" } : { lod: "lite", reason: "中／低畫質" };
}

/** iPhone／iPad 偵測（iPadOS 13+ 會回報成 Mac，要看觸控點） */
export function detectIOS(ua: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
}

/** 貼圖 GPU 記憶體估算（未壓縮 RGBA＋mipmap ≈ 寬×高×4×4/3） */
export function textureBytes(w: number, h: number): number {
  return Math.round((w * h * 4 * 4) / 3);
}
