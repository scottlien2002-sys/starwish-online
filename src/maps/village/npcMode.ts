/**
 * 村莊 NPC 動作模式（2026-11-28 使用者決定）：
 * - 生活化動畫、小範圍走動、巡邏、隨機 Pose 全部暫緩 → 村莊各設施 NPC 維持靜態站姿（模型原本的姿勢）。
 * - 例外（2026-11-29 使用者確認）：寵物商人洛恩維持 Stage 6.7 繞星願之泉巡走（Idle／Walk／Talk／Turn）。
 * - 保留原有位置、名稱、職責與互動；對話時只轉動整個 NPC 面向玩家，結束後轉回原方向。
 * - 網址 &npcanim=1：恢復各設施 NPC 的 Stage 6.7 骨架動作（對照用）。
 */
export function npcAnimEnabled(): boolean {
  if (typeof location === "undefined") return false;
  return new URLSearchParams(location.search).get("npcanim") === "1";
}
