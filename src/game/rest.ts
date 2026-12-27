/**
 * 坐下休息（使用者 2026-12-23 要求：角色坐下時可以自然回復血量）。純邏輯，單機的村莊與野外共用。
 * 數值是製作端設計（理由見 GDD §坐下休息），不是已定案規則。
 * - 坐下 2 秒後開始，每秒回復最大生命的 3%（至少 1）；從很低的血量回滿約 35 秒
 * - 移動、攻擊、施放技能、受到傷害、倒地 → 站起來（呼叫端呼叫 stand）
 * - 最近 3 秒內打過或被打過 → 不能坐下（戰鬥中要靠藥水）
 */
export const REST = Object.freeze({ delay: 2, interval: 1, pct: 0.03, combatLock: 3 });

export type RestFail = "down" | "busy" | "combat";
export const REST_FAIL_TEXT: Readonly<Record<RestFail, string>> = Object.freeze({
  down: "倒地時不能坐下。",
  busy: "動作結束後才能坐下。",
  combat: "戰鬥中不能坐下，離開戰鬥 3 秒後再試。",
});

export class RestState {
  sitting = false;
  /** 這次坐下累計回復的生命 */
  healed = 0;
  private wait = 0;
  /** 這次坐下已經過了幾秒（update 累計） */
  private sat = 0;
  private lastCombatAt = -Infinity;

  /** 打到怪物或被怪物打到 */
  combat(now: number): void {
    this.lastCombatAt = now;
  }

  /** 最近 3 秒內有沒有打到怪物或被怪物打到（Stage 9.6：HUD 任務追蹤在戰鬥中變淡） */
  inCombat(now: number): boolean {
    return now - this.lastCombatAt < REST.combatLock;
  }

  sit(now: number, s: { down: boolean; busy: boolean }): RestFail | null {
    if (this.sitting) return null;
    const fail: RestFail | null = s.down ? "down" : s.busy ? "busy" : now - this.lastCombatAt < REST.combatLock ? "combat" : null;
    if (fail) return fail;
    this.sitting = true;
    this.healed = 0;
    this.wait = REST.delay;
    this.sat = 0;
    return null;
  }

  /** Stage 9.5：坐下已經超過開始回復的時間（2 秒）＝回復中（魔力的坐下加成用同一個節奏） */
  get recovering(): boolean {
    return this.sitting && this.sat >= REST.delay;
  }

  /** 換地圖（多人：換房間後時鐘不同）：站起來並清掉戰鬥時間 */
  reset(): void {
    this.sitting = false;
    this.healed = 0;
    this.wait = 0;
    this.lastCombatAt = -Infinity;
  }

  /** 回傳這一次是不是真的站起來（原本坐著） */
  stand(): boolean {
    const was = this.sitting;
    this.sitting = false;
    return was;
  }

  /** 每幀：回傳這一幀要加的生命（0＝沒有；不會超過最大生命） */
  update(dt: number, hp: number, maxHp: number): number {
    if (!this.sitting || hp <= 0) return 0;
    this.sat += dt;
    this.wait -= dt;
    let n = 0;
    while (this.wait <= 1e-9) {
      this.wait += REST.interval;
      n += Math.max(1, Math.round(maxHp * REST.pct));
    }
    n = Math.max(0, Math.min(n, maxHp - hp));
    this.healed += n;
    return n;
  }
}
