/**
 * Stage 7.6：指定目標戰鬥系統（Target Lock）— 目標鎖定與技能施放驗證（Claude A）。
 * 規格文件：docs/target-lock/TARGET_LOCK_SPEC.md（Project：claude/Starwish_Target_Lock_Spec_A_C_D.md）
 *
 * - 同一時間只鎖定一個目標：敵方（怪物）、友方（其他玩家）、自己（預留給允許自我治療的技能）。
 * - 施放前驗證：沒有目標、目標類型錯誤、超出距離、目標死亡／失效 → 不施放（不消耗魔力、不進入冷卻、不播放施法特效）。
 * - 距離：一律使用技能或普通攻擊「現有」的距離設定（本檔不定任何正式數值）。
 * - 不依賴 Babylon，可以單元測試；單人（A）與多人（D 的伺服器）用同一套規則與訊息代碼。
 */

/** 目標種類 */
export type TargetKind = "enemy" | "ally" | "self";

/** 鎖定中的目標。id：怪物 instanceId（單人）／伺服器實體 id（多人，由 D 對應）；self 的 id 固定為 "self" */
export interface LockedTarget {
  kind: TargetKind;
  id: string;
}

/**
 * 技能的目標類型（每個技能一種）：
 * - enemy_single：單體攻擊。只作用於指定敵人。
 * - enemy_area：範圍攻擊。以指定敵人為作用中心（例：星隕落點）。
 * - enemy_front：近戰攻擊。必須指定敵人，面向它出手；命中範圍依技能形狀（扇形／自身周圍），可波及附近其他敵人。
 * - self_area：以自己為中心的範圍攻擊（例：旋風斬）。不需要目標；有鎖定敵人時面向它。
 * - ally_single：單體治療／輔助。必須指定友方玩家（allowSelf＝true 時可以選自己）。
 * - ally_area：群體輔助。作用中心依正式技能規格（預留）。
 * - self：自身輔助。不需要目標。
 */
export type SkillTargetType = "enemy_single" | "enemy_area" | "enemy_front" | "self_area" | "ally_single" | "ally_area" | "self";

export interface SkillTargeting {
  type: SkillTargetType;
  /** 施放距離（公尺，從目標身體外緣算）。null＝不檢查距離（自身、以自己為中心） */
  range: number | null;
  /** ally_single 是否允許選自己（預留：允許自我治療的技能） */
  allowSelf?: boolean;
}

/** 驗證失敗代碼（單人、多人共用；D 的伺服器回應也用同一組代碼） */
export type TargetError = "no_target" | "invalid_target" | "out_of_range" | "target_dead";

export const TARGET_ERROR_TEXT: Record<TargetError, string> = {
  no_target: "請先選擇目標",
  invalid_target: "無效的技能目標",
  out_of_range: "目標距離過遠",
  target_dead: "目標已失效，無法施放",
};

/** 目標的即時狀態（由遊戲提供；多人模式由伺服器快照提供） */
export interface TargetState {
  x: number;
  z: number;
  /** 身體半徑（距離從外緣算） */
  r: number;
  alive: boolean;
  /** 還在同一張地圖、還存在 */
  present: boolean;
}

export interface TargetResolver {
  /** 回傳目標目前狀態；找不到（消失、離開地圖）回傳 null */
  state(t: LockedTarget): TargetState | null;
  self(): { x: number; z: number };
}

export type ValidateResult = { ok: true; target: LockedTarget | null; center: { x: number; z: number } | null } | { ok: false; error: TargetError };

/** 需要指定敵人的類型 */
export function needsEnemy(t: SkillTargetType): boolean {
  return t === "enemy_single" || t === "enemy_area" || t === "enemy_front";
}

/** 需要指定友方的類型 */
export function needsAlly(t: SkillTargetType): boolean {
  return t === "ally_single";
}

export class TargetLock {
  private cur: LockedTarget | null = null;
  /** 鎖定變更紀錄（測試、診斷） */
  readonly stats = { locks: 0, switches: 0, clears: 0, autoClears: 0 };
  private readonly listeners: ((t: LockedTarget | null, reason: string) => void)[] = [];

  get current(): LockedTarget | null {
    return this.cur;
  }

  onChange(fn: (t: LockedTarget | null, reason: string) => void): void {
    this.listeners.push(fn);
  }

  private emit(reason: string): void {
    for (const f of this.listeners) f(this.cur, reason);
  }

  /** 點選目標：沒有鎖定→鎖定；點同一個→維持；點其他→切換（同一時間只有一個） */
  lock(t: LockedTarget): void {
    if (this.cur && this.cur.kind === t.kind && this.cur.id === t.id) return;
    if (this.cur) this.stats.switches++;
    else this.stats.locks++;
    this.cur = { kind: t.kind, id: t.id };
    this.emit("lock");
  }

  /** 預留：選取自己（允許自我治療的技能用） */
  lockSelf(): void {
    this.lock({ kind: "self", id: "self" });
  }

  /** 取消鎖定（玩家按取消、Esc） */
  clear(reason = "cancel"): void {
    if (!this.cur) return;
    this.cur = null;
    if (reason === "cancel") this.stats.clears++;
    else this.stats.autoClears++;
    this.emit(reason);
  }

  /** 每格：目標死亡、消失、離開地圖 → 自動解除 */
  update(res: TargetResolver): void {
    const c = this.cur;
    if (!c || c.kind === "self") return;
    const s = res.state(c);
    if (!s || !s.present) this.clear("gone");
    else if (!s.alive) this.clear("dead");
  }

  /**
   * 施放前驗證（普通攻擊、技能共用）。通過時回傳作用目標與作用中心：
   * - enemy_area：中心＝指定敵人目前位置（星隕落點）
   * - self_area／self：中心＝自己
   * - 其他：中心＝目標位置
   */
  validate(tg: SkillTargeting, res: TargetResolver): ValidateResult {
    const c = this.cur;
    const me = res.self();
    if (tg.type === "self") return { ok: true, target: null, center: me };
    if (tg.type === "self_area") {
      // 不需要目標；鎖定的敵人只用來決定面向
      return { ok: true, target: c && c.kind === "enemy" ? c : null, center: me };
    }
    if (tg.type === "ally_area") {
      // 預留：作用中心依正式技能規格。目前：有鎖定友方→友方；否則自己
      if (c && c.kind === "enemy") return { ok: false, error: "invalid_target" };
      if (c && c.kind === "ally") {
        const s = res.state(c);
        if (!s || !s.present || !s.alive) return { ok: false, error: "target_dead" };
        if (tg.range !== null && dist(me, s) > tg.range) return { ok: false, error: "out_of_range" };
        return { ok: true, target: c, center: { x: s.x, z: s.z } };
      }
      return { ok: true, target: null, center: me };
    }
    if (!c) return { ok: false, error: "no_target" };
    if (needsEnemy(tg.type) && c.kind !== "enemy") return { ok: false, error: "invalid_target" };
    if (needsAlly(tg.type)) {
      if (c.kind === "enemy") return { ok: false, error: "invalid_target" };
      if (c.kind === "self") return tg.allowSelf ? { ok: true, target: c, center: me } : { ok: false, error: "invalid_target" };
    }
    const s = res.state(c);
    if (!s || !s.present || !s.alive) return { ok: false, error: "target_dead" };
    if (tg.range !== null && dist(me, s) > tg.range) return { ok: false, error: "out_of_range" };
    return { ok: true, target: c, center: { x: s.x, z: s.z } };
  }
}

function dist(me: { x: number; z: number }, s: TargetState): number {
  return Math.hypot(s.x - me.x, s.z - me.z) - s.r;
}

/**
 * 現有六段「展示技能」的目標類型（暫定，依各技能現有的命中形狀分類；正式技能由企劃另定）。
 * 距離沿用 C 的 SkillDef.range（現有展示值），本表不新增數值。
 */
export const DEMO_SKILL_TARGET_TYPE: Record<string, SkillTargetType> = {
  triple_slash: "enemy_front", // 近戰三段扇形
  staff_cast: "enemy_single", // 魔法彈：單體、追蹤
  leap_slam: "enemy_front", // 跳向目標方向，落地範圍
  whirlwind: "self_area", // 以自己為中心
  star_meteor: "enemy_area", // 以指定敵人為落點的範圍
  charge_burst: "enemy_front", // 蓄力後往目標衝刺
};

/** 普通攻擊：單體、指定敵人；距離沿用現有普通攻擊距離 */
export const BASIC_ATTACK_TARGET_TYPE: SkillTargetType = "enemy_single";

/**
 * 點選判定（螢幕座標）：在點擊位置附近找最近的候選目標。
 * 半徑依距離調整（遠處小、近處大），最小 radiusMin 像素。純函式，可單元測試。
 */
export function pickNearestOnScreen<T extends { sx: number; sy: number; visible: boolean; screenRadius: number }>(cands: readonly T[], px: number, py: number, radiusMin = 28): T | null {
  let best: T | null = null;
  let bd = Infinity;
  for (const c of cands) {
    if (!c.visible) continue;
    const d = Math.hypot(c.sx - px, c.sy - py);
    if (d <= Math.max(radiusMin, c.screenRadius) && d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

/**
 * 點擊／拖曳區分：按下到放開移動 < moveTol 像素、時間 < maxMs 才算「點選」，
 * 其他（拖曳轉鏡頭、搖桿）不當作選目標。
 */
export function isTap(down: { x: number; y: number; t: number }, up: { x: number; y: number; t: number }, moveTol = 12, maxMs = 450): boolean {
  return Math.hypot(up.x - down.x, up.y - down.y) <= moveTol && up.t - down.t <= maxMs;
}

/**
 * P2-R2：輸入事件發生的時間（毫秒，與 performance.now() 同一時間軸）。
 * 用事件時間判斷「點一下」，主執行緒卡頓時才不會把快速點擊誤判成長按。
 * 舊瀏覽器的 timeStamp 可能是 1970 起算或 0 → 改用現在時間。
 */
export function eventTime(e: { timeStamp: number }, now: number = performance.now()): number {
  const t = e.timeStamp;
  return Number.isFinite(t) && t > 0 && t <= now + 1000 ? t : now;
}
