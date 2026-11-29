/**
 * 第 11 輪（Claude C）：寵物跟隨的「遠距離與換地圖」規則（純邏輯）。
 *
 * 跟隨位置本身是 A 的 PetFollower（Stage 7.1 已驗收：耳朵旁、間距 15～25 cm、轉身沿圓弧繞過頭）——這裡不重寫、不修改。
 * 這裡補上 A 的跟隨沒處理的情況，給 A 參考接入（建議值，A 決定）：
 *   - 角色瞬間移動（復活、傳送、拉回）：頭部一格內跳超過 SNAP_JUMP_M → 寵物直接出現在新位置＋「重新出現」特效（不要飛越整張地圖）。
 *   - 寵物落後太遠（卡住、低 FPS 掉格）：距離 > CATCHUP_M → 追趕（跟隨速度 ×CATCHUP_GAIN）；> SNAP_FAR_M → 直接重新出現。
 *   - 換地圖：新地圖第一格 → 重新出現在角色旁（PetFollower 新建時本來就會直接放好，這裡只負責發出特效事件）。
 */
export const SNAP_JUMP_M = 4;
export const CATCHUP_M = 1.5;
export const CATCHUP_GAIN = 2.5;
export const SNAP_FAR_M = 8;

export type PetMotionEvent = { kind: "reappear"; reason: "teleport" | "far" | "map" } | { kind: "catchup"; on: boolean };

export interface V2 { x: number; z: number }

export class PetMotionPolicy {
  private lastHead: V2 | null = null;
  private mapId: string | null = null;
  private catching = false;
  readonly events: PetMotionEvent[] = [];

  /**
   * 每格呼叫（在 PetFollower.update 之前）：head＝這格的頭部位置；pet＝上一格寵物位置；mapId＝目前地圖。
   * 回傳：snap＝這格要把寵物直接放到角色旁（A：PetFollower 加一個 place() / placed=false）；gain＝這格跟隨速度倍率。
   */
  step(head: V2, pet: V2 | null, mapId: string): { snap: boolean; gain: number; reason?: "teleport" | "far" | "map" } {
    let snap = false;
    let reason: "teleport" | "far" | "map" | undefined;
    if (this.mapId !== mapId) { snap = true; reason = "map"; }
    else if (this.lastHead && Math.hypot(head.x - this.lastHead.x, head.z - this.lastHead.z) > SNAP_JUMP_M) { snap = true; reason = "teleport"; }
    else if (pet && Math.hypot(head.x - pet.x, head.z - pet.z) > SNAP_FAR_M) { snap = true; reason = "far"; }
    this.mapId = mapId;
    this.lastHead = { x: head.x, z: head.z };
    if (snap) {
      this.events.push({ kind: "reappear", reason: reason! });
      if (this.catching) { this.catching = false; this.events.push({ kind: "catchup", on: false }); }
      return { snap, gain: 1, reason };
    }
    const d = pet ? Math.hypot(head.x - pet.x, head.z - pet.z) : 0;
    const want = d > CATCHUP_M;
    if (want !== this.catching) { this.catching = want; this.events.push({ kind: "catchup", on: want }); }
    return { snap: false, gain: want ? CATCHUP_GAIN : 1 };
  }
}
