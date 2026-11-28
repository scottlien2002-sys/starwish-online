/**
 * 村莊 NPC 動作模式：
 * - 2026-11-28 使用者決定：生活化動畫、小範圍走動、巡邏、隨機 Pose 暫緩。
 * - 2026-11-29 使用者確認：
 *   - 寵物商人洛恩維持 Stage 6.7 繞星願之泉巡走（Idle／Walk／Talk／Turn）；
 *   - 設施 NPC 恢復「原地活動」：Idle 呼吸、Talk、Turn、職業小動作 Act（Stage 6.7 動作）。不走動。
 *   - 商會掌櫃 NPC010 是靜態模型（沒有骨架）→ 維持靜態站姿，對話時整體轉向玩家。
 * - 網址 &npcanim=0：所有設施 NPC 改回靜態站姿（對照用）。
 */
export function npcAnimEnabled(): boolean {
  if (typeof location === "undefined") return true;
  return new URLSearchParams(location.search).get("npcanim") !== "0";
}
