/**
 * 村莊 NPC 動作模式（2026-11-28 使用者決定）：
 * - 生活化動畫、小範圍走動、巡邏、隨機 Pose 全部暫緩 → 所有村莊人物 NPC 維持靜態站姿（模型原本的姿勢）。
 * - 保留原有位置、名稱、職責與互動；對話時只轉動整個 NPC 面向玩家，結束後轉回原方向。
 * - 網址 &npcanim=1：恢復 Stage 6.7 的骨架動作與洛恩巡走（對照用）。
 */
export function npcAnimEnabled(): boolean {
  if (typeof location === "undefined") return false;
  return new URLSearchParams(location.search).get("npcanim") === "1";
}
