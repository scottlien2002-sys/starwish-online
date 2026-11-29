/**
 * 第 11 輪（Claude C）：寵物動作狀態（純邏輯，沒有 Babylon）。
 * 基本循環：Idle ⇄ Follow（依跟隨速度，有遲滯避免抖動）。
 * 一次性動作（播完回基本循環）：Eat（餵食）→ Happy（餵食成功／鑑定完成的反應）、Hatch（孵化，初始型態）、Evolve（進化）。
 * 優先順序：Evolve ＞ Hatch ＞ Eat ＞ Happy；低優先的請求在高優先播放中會被忽略（不排隊，避免動作越積越多）。
 * ⚠️ 什麼時候餵食成功、什麼時候孵化／進化，一律由 A 的寵物系統（多人時是 D 的伺服器）決定；這裡只負責「收到事件後播哪個動作」。
 */
import type { PetClip } from "./petAssets.ts";

export type PetOneShot = "Eat" | "Happy" | "Hatch" | "Evolve";
const PRIORITY: Readonly<Record<PetOneShot, number>> = { Happy: 1, Eat: 2, Hatch: 3, Evolve: 4 };
/** 預設長度（秒；正式動作檔到貨後用動作檔的長度） */
export const PET_CLIP_DEFAULT_S: Readonly<Record<PetClip, number>> = { Idle: 2.0, Follow: 0.8, Happy: 1.0, Eat: 1.2, Hatch: 1.6, Evolve: 2.0 };
/** Eat 播完自動接 Happy */
const CHAIN: Partial<Record<PetOneShot, PetOneShot>> = { Eat: "Happy" };
/** 跟隨速度門檻（m/s）：> 0.35 進 Follow、< 0.15 回 Idle */
export const FOLLOW_ON = 0.35;
export const FOLLOW_OFF = 0.15;

export interface PetAnimOut { clip: PetClip; fade: number; loop: boolean; started: boolean }

export class PetAnimState {
  private base: "Idle" | "Follow" = "Idle";
  private shot: { clip: PetOneShot; until: number } | null = null;
  private t = 0;
  private current: PetClip = "Idle";
  private readonly durations: Record<PetClip, number>;
  /** 統計（測試用） */
  readonly log: { t: number; clip: PetClip }[] = [];
  readonly ignored: PetOneShot[] = [];

  private readonly hasClip: (c: PetClip) => boolean;

  constructor(durations: Partial<Record<PetClip, number>> = {}, hasClip: (c: PetClip) => boolean = () => true) {
    this.durations = { ...PET_CLIP_DEFAULT_S, ...durations };
    this.hasClip = hasClip;
  }

  /** 事件（餵食、孵化、進化）；回傳 true＝會播放 */
  trigger(c: PetOneShot): boolean {
    if (!this.hasClip(c)) { this.ignored.push(c); return false; }
    if (this.shot && PRIORITY[this.shot.clip] >= PRIORITY[c]) { this.ignored.push(c); return false; }
    this.shot = { clip: c, until: this.t + this.durations[c] };
    return true;
  }

  /** 每格：speed＝寵物目前的水平速度（m/s） */
  update(dt: number, speed: number): PetAnimOut {
    this.t += dt;
    if (this.base === "Idle" && speed > FOLLOW_ON) this.base = "Follow";
    else if (this.base === "Follow" && speed < FOLLOW_OFF) this.base = "Idle";
    if (this.shot && this.t >= this.shot.until) {
      const next = CHAIN[this.shot.clip];
      this.shot = next && this.hasClip(next) ? { clip: next, until: this.t + this.durations[next] } : null;
    }
    const want: PetClip = this.shot ? this.shot.clip : this.base;
    const started = want !== this.current;
    const fade = !started ? 0 : this.shot ? 0.12 : 0.25;
    if (started) { this.current = want; this.log.push({ t: Math.round(this.t * 1000) / 1000, clip: want }); }
    return { clip: want, fade, loop: !this.shot, started };
  }

  get clip(): PetClip { return this.current; }
  get busy(): boolean { return !!this.shot; }
}
