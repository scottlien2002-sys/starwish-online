/**
 * Stage 8.7（Claude C）：把 D 的 NetClient.bossCastsActive() 接到 CombatFx 的小幫手（A 每格呼叫 sync() 即可）。
 *
 *   const bossFx = new BossCastSync(fx, (nid) => bossVisualOf(nid));        // 回傳 { position, yaw, core? } 或 null
 *   // 每格（在 fx.updateVisuals 之前）：
 *   bossFx.sync(net.bossCastsActive());
 *   // 收到 mh 且 p === 自己：照舊用 fx.playerHurt(胸口, d)（傷害數字＋震動；這裡的命中特效不另外震動，避免震兩次）
 *   // 收到 bcancel（NetClient 已經把它從清單拿掉，sync() 也會自動淡出；想立刻淡出可以直接呼叫）：
 *   bossFx.cancel(e.bc);
 *
 * - 同一個 bc（重連時完整同步補送）還在播的話不重播；如果中間清單被清空過（已淡出），再出現時只畫剩下的部分。
 * - 晚加入：依 startedAgoS 只畫剩下的部分；動作請從 bossClipTime(cast) 開始播（onStart 會給）。
 * - 施放在結束前就從清單消失（bcancel、斷線重連後伺服器已經沒有這個施放）→ 0.18 秒淡出。
 */
import type { Vector3 } from "@babylonjs/core";
import type { CombatFx } from "./CombatFx.ts";
import { BOSS_SERVER_SKILLS, bossClipTime, type BossCastInfo } from "../core/bossSync.ts";

type BossSrc = { position(): Vector3; yaw(): number; core?: () => Vector3 };

interface Entry {
  cast: BossCastInfo;
  /** CombatFx 時間：這次施放的開始 */
  t0: number;
  handle: { cancel(o?: { fade?: number }): void };
}

export class BossCastSync {
  private readonly live = new Map<number, Entry>();
  /** 已經播過（含已結束、已取消）的 bc：重連補送時不重播 */
  private readonly seen = new Set<number>();
  readonly stats = { started: 0, duplicates: 0, ended: 0, cancelled: 0 };

  private readonly fx: CombatFx;
  private readonly resolve: (nid: number) => BossSrc | null;
  private readonly opt: { onStart?: (cast: BossCastInfo, clip: string, clipTime: number) => void };

  constructor(fx: CombatFx, resolve: (nid: number) => BossSrc | null, opt: { onStart?: (cast: BossCastInfo, clip: string, clipTime: number) => void } = {}) {
    this.fx = fx;
    this.resolve = resolve;
    this.opt = opt;
  }

  /** 每格呼叫：casts＝NetClient.bossCastsActive()（或 decodeBossEvent 的結果） */
  sync(casts: readonly BossCastInfo[]): void {
    const now = this.fx.time;
    const present = new Set<number>();
    for (const c of casts) {
      present.add(c.bc);
      if (this.live.has(c.bc) || this.seen.has(c.bc)) {
        if (!this.live.has(c.bc)) this.stats.duplicates++;
        continue;
      }
      const src = this.resolve(c.nid);
      if (!src) continue; // Boss 畫面還沒建好：下一格再試
      this.seen.add(c.bc);
      if (this.seen.size > 256) this.seen.delete(this.seen.values().next().value!);
      const e: Entry = { cast: c, t0: now - Math.max(0, c.startedAgoS), handle: { cancel() {} } };
      e.handle = this.fx.bossCast(c, src);
      this.live.set(c.bc, e);
      this.stats.started++;
      const clip = BOSS_SERVER_SKILLS[c.skill]?.clip ?? "Attack";
      this.opt.onStart?.(c, clip, bossClipTime(c));
    }
    for (const [bc, e] of this.live) {
      if (present.has(bc)) {
        if (now - e.t0 > e.cast.durationS + 0.5) { this.live.delete(bc); this.stats.ended++; }
        continue;
      }
      this.live.delete(bc);
      if (now - e.t0 >= e.cast.durationS - 0.05) this.stats.ended++;
      else {
        e.handle.cancel();
        this.stats.cancelled++;
        // 結束前消失（bcancel，或斷線重連時清單短暫清空）：之後若伺服器再送同一個 bc（重連的完整同步），依剩餘時間重新顯示
        this.seen.delete(bc);
      }
    }
  }

  /** 收到 bcancel：立刻淡出（不等下一次 sync）；之後同一個 bc 不再顯示 */
  cancel(bc: number): void {
    const e = this.live.get(bc);
    if (!e) return;
    this.live.delete(bc);
    this.seen.add(bc);
    e.handle.cancel();
    this.stats.cancelled++;
  }

  active(): number[] {
    return [...this.live.keys()];
  }
}
