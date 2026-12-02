/**
 * Stage 8.8-P2：動態解析度 v2 的判斷邏輯（純邏輯、不依賴 Babylon；時間由呼叫端提供 → 可自動化測試）。
 * PerfOverlay（正式遊戲頁）每幀呼叫 decide()；回傳 up／down 時由 PerfOverlay 換解析度階梯。
 *
 * 規則（P1 已實機驗收「載入後不降級、解析度穩定」；回升尚未在實機觸發）：
 *   - 載入完成（可操作＋地圖美術＋Shader）後再等 gateDelayS 才開始；沒有收到載入完成時 gateFallbackS 後開始
 *   - 2 秒平均 < downFps 持續 downSustainS → 降一級（距上次調整 ≥ downCooldownS）
 *   - 5 秒平均 ≥ upFps 持續 upSustainS → 升一級（距上次調整 ≥ upCooldownS，且不在暫停升級期間）
 *   - 升級後 bounceWindowS 內又降級：暫停升級 upBlockBaseS 秒，之後每次加倍，最多 upBlockMaxS
 */
export const DYNRES_V2 = Object.freeze({
  gateDelayS: 2,
  gateFallbackS: 90,
  downFps: 40,
  downSustainS: 2,
  upFps: 55,
  upSustainS: 5,
  downCooldownS: 3,
  upCooldownS: 8,
  bounceWindowS: 10,
  upBlockBaseS: 30,
  upBlockMaxS: 240,
});

export interface DynResInput {
  /** 現在時間（ms，同 performance.now()） */
  now: number;
  /** 載入完成時間（ms）；還沒完成 null */
  loadedAt: number | null;
  /** 最近 2 秒、5 秒平均 FPS */
  fps2: number;
  fps5: number;
  /** 目前階梯位置（0＝最高解析度）與最低一級的位置 */
  stepIndex: number;
  lastIndex: number;
  /** 使用者鎖定解析度時不調整 */
  locked: boolean;
}

export interface DynResDecision {
  dir: "up" | "down";
  why: string;
}

export class DynResController {
  private lowSec = 0;
  private highSec = 0;
  private lastAt = 0;
  private changeAt = -1e9;
  private lastChange: "up" | "down" | null = null;
  private upBlockedUntil = 0;
  private upBlockS: number = DYNRES_V2.upBlockBaseS;

  /** 每幀呼叫；需要換解析度時回傳方向（呼叫端負責實際套用） */
  decide(i: DynResInput): DynResDecision | null {
    const P = DYNRES_V2;
    // 呼叫端的遊戲 dt 會被截短；這裡用真實經過時間，低 FPS 時才不會低估持續時間
    const dt = this.lastAt > 0 ? Math.min(1, (i.now - this.lastAt) / 1000) : 0;
    this.lastAt = i.now;
    if (i.locked) return null;
    const open = i.loadedAt !== null ? i.now - i.loadedAt >= P.gateDelayS * 1000 : i.now >= P.gateFallbackS * 1000;
    if (!open) {
      this.lowSec = this.highSec = 0;
      return null;
    }
    const since = (i.now - this.changeAt) / 1000;
    this.lowSec = i.fps2 < P.downFps ? this.lowSec + dt : 0;
    this.highSec = i.fps5 >= P.upFps ? this.highSec + dt : 0;
    if (this.lowSec > P.downSustainS && since >= P.downCooldownS && i.stepIndex < i.lastIndex) {
      const bounced = this.lastChange === "up" && since < P.bounceWindowS;
      const why = bounced ? `down（升級後 ${since.toFixed(1)} s 又低於 ${P.downFps}；暫停升級 ${this.upBlockS} s）` : `down（2 秒平均 ${i.fps2.toFixed(1)} FPS）`;
      if (bounced) {
        this.upBlockedUntil = i.now + this.upBlockS * 1000;
        this.upBlockS = Math.min(P.upBlockMaxS, this.upBlockS * 2);
      }
      this.mark(i.now, "down");
      return { dir: "down", why };
    }
    if (this.highSec > P.upSustainS && since >= P.upCooldownS && i.stepIndex > 0 && i.now >= this.upBlockedUntil) {
      this.mark(i.now, "up");
      return { dir: "up", why: `up（5 秒平均 ${i.fps5.toFixed(1)} FPS）` };
    }
    return null;
  }

  /** 暫停升級到何時（ms）；測試與報告用 */
  get upBlockedUntilMs(): number {
    return this.upBlockedUntil;
  }

  private mark(now: number, dir: "up" | "down"): void {
    this.changeAt = now;
    this.lastChange = dir;
    this.lowSec = this.highSec = 0;
  }
}

/** 測試用：依幀時間序列算最近 windowS 秒的平均 FPS（和 PerfOverlay.avgFps 相同的定義） */
export class FrameWindow {
  private readonly t: number[] = [];
  push(nowMs: number): void {
    this.t.push(nowMs);
    while (this.t.length > 2 && nowMs - this.t[0]! > 6000) this.t.shift();
  }
  fps(windowS: number, nowMs: number): number {
    let n = 0;
    let first = nowMs;
    for (let k = this.t.length - 1; k >= 0; k--) {
      if (nowMs - this.t[k]! > windowS * 1000) break;
      n++;
      first = this.t[k]!;
    }
    const span = (nowMs - first) / 1000;
    return n > 1 && span > 0 ? (n - 1) / span : 0;
  }
}
