/**
 * 權威房間（一張地圖的一個分流頻道）。不依賴 WebSocket，可直接單元測試；之後若改用 Colyseus，只要包一層 Room 外殼即可。
 *
 * 每個 tick：
 *   1. 依「時間預算」處理每位玩家排隊的輸入步驟（不會比真實時間快 → 加速外掛無效）
 *   2. 用與單機版相同的碰撞函式移動，並稽核位置是否合法
 *   3. 判定傳送陣（伺服器決定換地圖，不接受客戶端要求）
 *   4. 產生快照：只送有變動的玩家；新加入或要求重新同步的玩家送完整狀態
 */
import { INPUT_BUDGET_MAX_S, INPUT_QUEUE_MAX_STEPS, MOVE_SPEED, STEP } from "../shared/constants.ts";
import { ANIM, toCm, toMrad, type CombatEvent, type MonTuple, type MonMeta, type ActKind, type AnimCode, type AppearanceWire, type Gender, type InputMsg, type MapId, type PlayerMeta, type PlayerTuple, type ServerMsg } from "../shared/protocol.ts";
import type { Occluder } from "../shared/reach.ts";
import { getMap, type MapAuthority, type PortalRule } from "../shared/maps.ts";
import { quantizeLegal, stepMove, type MoveState } from "../shared/sim.ts";
import type { PlayerView, RoomSystem, RoomView } from "./extensions.ts";
import type { FieldCombat } from "./combat/FieldCombat.ts";
import { expToNext } from "../../src/core/progression.ts";
import { PetMerchantPatrolClock, petMerchantPose, PET_MERCHANT } from "../../src/maps/village/petMerchant.ts";
import { RestState } from "../../src/game/rest.ts";
import { regenMp } from "../../src/core/skillRules.ts";

export interface PlayerCounters {
  stepsApplied: number;
  stepsDropped: number;
  staleEpochInputs: number;
  duplicateSteps: number;
  seqGaps: number;
  illegalPositions: number;
  speedViolations: number;
  actsAccepted: number;
  actsRejected: number;
  stepsWhileDown: number;
  /** Stage 8.5：技能位移中收到（照算序號但不移動）的步數 */
  stepsDuringSkill?: number;
  skillMoves?: number;
}

/** 動作事件的最短間隔（秒）：防止洗封包；不影響任何數值 */
export const ACT_MIN_INTERVAL: Record<ActKind, number> = { attack: 0.25, hurt: 0.15, death: 1 };

export interface PlayerCombatState {
  hp: number;
  maxHp: number;
  level: number;
  exp: number;
  gold: number;
  /** 下次可普通攻擊時間、施放中到何時（伺服器房間時間，秒） */
  nextAtk: number;
  busyUntil: number;
  /** 技能冷卻（skillId → 可再次施放的時間） */
  readonly cds: Map<string, number>;
  downAt: number;
  /** 等級／經驗需要存檔 */
  progressDirty: boolean;
  /** 需要送 ps（生命、等級、金幣）給本人 */
  statsDirty: boolean;
  /** Stage 8.6：MP（測試值，伺服器結算；非法施放不扣） */
  mp: number;
  maxMp: number;
  /** Stage 8.6：增益（id → 到期時間、受到傷害倍率、施放者） */
  readonly buffs: Map<string, { until: number; damageTakenMul: number; from: number }>;
  /** Stage 8.7：攻擊／防禦屬性（目前玩家沒有屬性；只有自動測試會設定，客戶端不能送） */
  element?: import("./combat/elements.ts").ElementId;
  /** Stage 9.4c：身上裝備的加成（伺服器從資料庫算出來，登入與穿、脫、鑑定時更新；沒有＝沒有裝備）。客戶端不能送 */
  equip?: import("../../src/economy/equipment.ts").EquipBonus | null;
}

/**
 * Stage 8.7R2：戰鬥時間（nextAtk、busyUntil、cds、downAt、增益到期）都是「所在房間的時鐘」（秒，從房間建立起算）。
 * 每個房間的時鐘不同，換房間時要整批平移，剩餘時間才會不變。
 * 修正前：從時鐘較快的房間換到較慢的房間（例如原野 1 → 原野 2、原野 → 垃圾場），冷卻與施放中會延長「兩個房間時鐘的差距」。
 */
/** 自己的戰鬥資料（snap.ps）：[生命, 最大生命, 等級, 經驗, 下一級所需, 金幣, 倒地, 魔力, 最大魔力, 坐下中（Stage 9.4c）] */
export type StatsTuple = [number, number, number, number, number, number, number, number, number, number];

export function rebaseCombatClock(cs: PlayerCombatState, delta: number): void {
  if (!Number.isFinite(delta) || delta === 0) return;
  cs.nextAtk += delta;
  cs.busyUntil += delta;
  cs.downAt += delta;
  for (const [k, v] of cs.cds) cs.cds.set(k, v + delta);
  for (const b of cs.buffs.values()) b.until += delta;
}

/** Stage 8.7R2：還在冷卻中的技能 → 冷卻結束的伺服器時間（Date.now() 毫秒，與 cast.st 同一個時鐘） */
export function cooldownsWire(cs: PlayerCombatState, roomClock: number, nowMs: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of cs.cds) if (v > roomClock) out[k] = Math.round(nowMs + (v - roomClock) * 1000);
  return out;
}

export function newCombatState(): PlayerCombatState {
  return { hp: 100, maxHp: 100, level: 1, exp: 0, gold: 0, nextAtk: 0, busyUntil: 0, cds: new Map(), downAt: 0, progressDirty: false, statsDirty: true, mp: 40, maxMp: 40, buffs: new Map() };
}

/** Stage 8.5 技能位移：施放時伺服器已驗證好的整條路徑（時間, x, z），每 tick 依時間取點 */
export interface SkillDisplacement {
  castId: number;
  skill: string;
  /** 開始時間（房間時鐘秒） */
  t0: number;
  /** [t, x, z, t, x, z, …]；t 從 0 開始、遞增 */
  path: number[];
  sx: number;
  sz: number;
  ex: number;
  ez: number;
  dur: number;
}

export function samplePath(d: SkillDisplacement, t: number): { x: number; z: number } {
  const a = d.path;
  const n = a.length / 3;
  if (n === 0 || t <= a[0]!) return { x: d.sx, z: d.sz };
  if (t >= a[(n - 1) * 3]!) return { x: d.ex, z: d.ez };
  let i = 1;
  while (i < n && a[i * 3]! < t) i++;
  const t0 = a[(i - 1) * 3]!;
  const t1 = a[i * 3]!;
  const k = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
  return { x: a[(i - 1) * 3 + 1]! + (a[i * 3 + 1]! - a[(i - 1) * 3 + 1]!) * k, z: a[(i - 1) * 3 + 2]! + (a[i * 3 + 2]! - a[(i - 1) * 3 + 2]!) * k };
}

export class ServerPlayer implements PlayerView {
  readonly pid: number;
  readonly characterId: string;
  readonly name: string;
  readonly gender: Gender;
  appearance: AppearanceWire;
  readonly state: MoveState;
  /** 倒地中（Stage 8.2 前由客戶端回報，只影響顯示與移動；復活只能透過伺服器的 respawn） */
  down = false;
  /** Stage 9.4c：坐下休息（伺服器結算回血；和單機同一個狀態機 src/game/rest.ts）。時間用所在房間的時鐘 */
  readonly rest = new RestState();
  /** Stage 8.5：位置稽核紀錄（追蹤異常位置；每位玩家最近 20 筆：種類、時間、座標、細節） */
  readonly audit: { kind: string; at: number; x: number; z: number; detail?: string }[] = [];
  noteAudit(kind: string, detail?: string): void {
    this.audit.push({ kind, at: Date.now(), x: this.state.x, z: this.state.z, ...(detail ? { detail } : {}) });
    if (this.audit.length > 20) this.audit.shift();
  }
  /** Stage 8.5：技能位移中（伺服器驅動位置；一般移動輸入照算序號但不移動） */
  disp: SkillDisplacement | null = null;
  act = 0;
  actSeq = 0;
  readonly lastAct: Record<ActKind, number> = { attack: -1e9, hurt: -1e9, death: -1e9 };
  /** 資料庫版本（樂觀鎖） */
  version: number;
  lockEpoch: number;
  /** Stage 8.8 Final R1：目前連線的前端支援的功能（hello.cf）；舊前端是空的 */
  clientCaps: ReadonlySet<string> = new Set();
  /** 地圖世代 */
  epoch = 0;
  connected = true;
  disconnectedAt = 0;
  /** 下一個期待的輸入序號、已處理到的序號 */
  nextSeq = 1;
  ack = 0;
  readonly queue: [number, number][] = [];
  budget = 0;
  idleTicks = 0;
  needFull = true;
  persistDirty = false;
  lastSent: PlayerTuple | null = null;
  readonly portalArmed = new Map<string, boolean>();
  readonly counters: PlayerCounters = { stepsApplied: 0, stepsDropped: 0, staleEpochInputs: 0, duplicateSteps: 0, seqGaps: 0, illegalPositions: 0, speedViolations: 0, actsAccepted: 0, actsRejected: 0, stepsWhileDown: 0 };
  send: (m: ServerMsg) => void = () => {};
  /** Stage 8.2：伺服器保存的戰鬥狀態（換地圖、斷線重連都沿用；不信任客戶端數值） */
  readonly cs: PlayerCombatState = newCombatState();

  constructor(o: { pid: number; characterId: string; name: string; gender: Gender; appearance?: AppearanceWire; x: number; z: number; yaw: number; version: number; lockEpoch: number }) {
    this.pid = o.pid;
    this.characterId = o.characterId;
    this.name = o.name;
    this.gender = o.gender;
    this.appearance = o.appearance ?? { hair: "hair01", hairColor: null, weapon: "sword" };
    this.state = { x: o.x, z: o.z, yaw: o.yaw, speed: 0, anim: ANIM.Idle };
    this.version = o.version;
    this.lockEpoch = o.lockEpoch;
  }

  get x(): number {
    return this.state.x;
  }
  get z(): number {
    return this.state.z;
  }
  get yaw(): number {
    return this.state.yaw;
  }

  tuple(): PlayerTuple {
    const s = this.state;
    // Stage 9.4c：坐下休息中 → 其他玩家看到坐姿（自己的畫面看 snap.ps 第 10 項）
    const anim = this.down ? ANIM.Death : this.rest.sitting ? ANIM.Sit : s.anim;
    return [this.pid, toCm(s.x), toCm(s.z), toMrad(s.yaw), anim, this.down ? 0 : Math.round(s.speed * 100), this.connected ? 1 : 0, this.act, this.actSeq];
  }
  meta(): PlayerMeta {
    return { id: this.pid, n: this.name, g: this.gender, ap: { ...this.appearance } };
  }
  me(): [number, number, number, number] {
    const s = this.state;
    return [toCm(s.x), toCm(s.z), toMrad(s.yaw), this.down ? ANIM.Death : s.anim];
  }

  /** 動作事件（外觀同步）。回傳是否接受 */
  applyAct(k: ActKind, yawMrad: number | undefined, nowS: number): boolean {
    const ok = (() => {
      if (nowS - this.lastAct[k] < ACT_MIN_INTERVAL[k]) return false;
      if (this.down) return false;
      return true;
    })();
    if (!ok) {
      this.counters.actsRejected++;
      return false;
    }
    this.lastAct[k] = nowS;
    this.counters.actsAccepted++;
    if (yawMrad !== undefined && Number.isInteger(yawMrad) && Math.abs(yawMrad) <= 3142) this.state.yaw = yawMrad / 1000;
    if (k === "death") {
      this.down = true;
      this.queue.length = 0;
      this.state.speed = 0;
      this.state.anim = ANIM.Idle as AnimCode;
      return true;
    }
    this.act = k === "attack" ? ANIM.Attack : ANIM.Hurt;
    this.actSeq++;
    return true;
  }

  /** 收到輸入封包：依序號排入佇列（重複的略過、舊地圖世代的丟棄） */
  enqueue(m: InputMsg): void {
    if (this.down) {
      // 倒地時不能移動：輸入直接丟棄，但序號照算（重送不會在復活後補走）
      this.counters.stepsWhileDown++;
      let n = 0;
      for (const r of m.d) n += r[2];
      this.nextSeq = Math.max(this.nextSeq, m.s + n);
      this.ack = this.nextSeq - 1;
      return;
    }
    if (m.e !== this.epoch) {
      this.counters.staleEpochInputs++;
      this.noteAudit("staleEpoch", `e${m.e}≠${this.epoch} s${m.s}`);
      return;
    }
    let seq = m.s;
    if (seq > this.nextSeq) {
      this.counters.seqGaps++;
      this.noteAudit("seqGap", `${this.nextSeq}→${seq}`);
      this.nextSeq = seq;
    }
    for (const [qx, qz, n] of m.d) {
      for (let i = 0; i < n; i++, seq++) {
        if (seq < this.nextSeq) {
          this.counters.duplicateSteps++;
          continue;
        }
        if (this.queue.length >= INPUT_QUEUE_MAX_STEPS) {
          if (this.counters.stepsDropped++ === 0 || this.counters.stepsDropped % 50 === 0) this.noteAudit("stepsDropped", `total ${this.counters.stepsDropped}`);
        } else {
          this.queue.push([qx, qz]);
        }
        this.nextSeq = seq + 1;
      }
    }
  }
}

export interface TransferRequest {
  player: ServerPlayer;
  to: PortalRule["to"];
}

/**
 * 沒有戰鬥的地圖（星芽村）的 ps。Stage 8.8 Final R1：補上 mp、maxMp（和戰鬥地圖的 FieldCombat.statsOf 相同 9 項）。
 * 之前村莊只送 7 項 → 前端讀到 mp／maxMp＝0（A 觀察 3-1）。伺服器的魔力一直都在，只是沒送；不是刻意設計。
 */
function statsOf(p: ServerPlayer): StatsTuple {
  return [p.cs.hp, p.cs.maxHp, p.cs.level, p.cs.exp, expToNext(p.cs.level), p.cs.gold, p.down ? 1 : 0, Math.floor(p.cs.mp), p.cs.maxMp, p.rest.sitting ? 1 : 0];
}

const sameTuple = (a: PlayerTuple | null, b: PlayerTuple): boolean => !!a && a.every((v, i) => v === b[i]);

export class Room implements RoomView {
  readonly key: string;
  readonly map: MapId;
  readonly auth: MapAuthority;
  readonly capacity: number;
  tick = 0;
  private readonly byPid = new Map<number, ServerPlayer>();
  private readonly gone: number[] = [];
  private readonly added: ServerPlayer[] = [];
  readonly systems: RoomSystem[] = [];
  /** N009 洛恩：巡邏由伺服器時間決定，所有玩家看到同一個位置；有人對話時停下（多人模式有逾時與連續暫停上限） */
  readonly roan: PetMerchantPatrolClock | null;
  roanRejected = 0;
  /** Stage 8.2：原野房間的伺服器權威戰鬥（村莊為 null） */
  combat: FieldCombat | null = null;
  /** 房間時間（秒）：戰鬥冷卻、命中時間、怪物 AI 共用 */
  clock = 0;

  constructor(key: string, map: MapId, capacity: number) {
    this.key = key;
    this.map = map;
    this.auth = getMap(map);
    this.capacity = capacity;
    this.roan = map === "village" ? new PetMerchantPatrolClock({ shared: true, holdTimeoutSec: 10, maxPauseSec: 90, cooldownSec: 20 }) : null;
  }

  /** 玩家開始／結束和洛恩對話。只有站在洛恩互動距離內才接受（伺服器用自己的玩家位置判定） */
  roanHold(p: ServerPlayer, hold: boolean, nowMs: number): boolean {
    if (!this.roan) return false;
    const t = nowMs / 1000;
    if (!hold) {
      this.roan.release(p.characterId, t);
      return true;
    }
    const m = petMerchantPose(this.roan.patrolTime(t));
    if (Math.hypot(m.x - p.x, m.z - p.z) > PET_MERCHANT.interactR + 1.5) {
      this.roanRejected++;
      return false;
    }
    this.roan.hold(p.characterId, t, p.x, p.z);
    return true;
  }

  roanState(nowMs: number): [number, number, number, number] | undefined {
    if (!this.roan) return undefined;
    const t = nowMs / 1000;
    const paused = this.roan.paused(t);
    const tgt = paused ? this.roan.talkTarget(t) : null;
    return [Math.round(this.roan.patrolTime(t) * 1000), paused ? 1 : 0, tgt ? toCm(tgt.x) : 0, tgt ? toCm(tgt.z) : 0];
  }

  get size(): number {
    return this.byPid.size;
  }
  terrainQuery() {
    return this.auth.terrainQuery;
  }
  /**
   * Stage 8.7R3：伺服器可信的站立高度（地圖權威資料：B 的垃圾場含橋面／平台、A 的原野地形）。
   * 攻擊高度判斷用；怪物 y 仍然不同步給客戶端（客戶端貼地），怪物 AI 只用水平距離。
   */
  ground(x: number, z: number): number {
    return this.auth.ground(x, z);
  }
  /** Stage 8.7R3：會擋住攻擊視線的碰撞物 */
  occluders(): readonly Occluder[] | undefined {
    return this.auth.occluders;
  }
  players(): Iterable<ServerPlayer> {
    return this.byPid.values();
  }
  get(pid: number): ServerPlayer | undefined {
    return this.byPid.get(pid);
  }

  add(p: ServerPlayer): void {
    this.byPid.set(p.pid, p);
    this.added.push(p);
    p.needFull = true;
    p.lastSent = null;
    p.portalArmed.clear();
    for (const r of this.auth.portals) p.portalArmed.set(r.id, Math.hypot(p.x - r.x, p.z - r.z) > r.triggerR);
    for (const s of this.systems) s.onPlayerJoin?.(this, p);
  }

  remove(pid: number): ServerPlayer | undefined {
    const p = this.byPid.get(pid);
    if (!p) return undefined;
    this.byPid.delete(pid);
    this.gone.push(pid);
    this.roan?.release(p.characterId, Date.now() / 1000);
    const ai = this.added.indexOf(p);
    if (ai >= 0) this.added.splice(ai, 1);
    for (const s of this.systems) s.onPlayerLeave?.(this, p);
    this.combat?.onPlayerLeave(pid);
    return p;
  }

  /** 外觀改變：下一次快照把新的 meta 送給同房間玩家 */
  metaChanged(p: ServerPlayer): void {
    if (this.byPid.has(p.pid) && !this.added.includes(p)) this.added.push(p);
  }

  /** 推進一個 tick；回傳本 tick 需要換地圖的玩家 */
  step(dt: number, now: number): TransferRequest[] {
    this.tick++;
    const transfers: TransferRequest[] = [];
    // 每 tick 最多處理的步數：真實時間的 1.34 倍（抖動後慢慢追上，不會瞬間爆衝）
    const maxSteps = Math.ceil((dt / STEP) * 1.34) + 1;
    for (const p of this.byPid.values()) {
      p.budget = Math.min(INPUT_BUDGET_MAX_S, p.budget + dt);
      // Stage 9.5 第 3 段：魔力回復（所有地圖；每秒 2，坐下開始回復之後另外每秒 +3% 上限；倒地時不回）。放在最前面：技能位移中（下面會提早進下一位）也要回復。整數變化時才通知本人
      if (!p.down && p.cs.mp < p.cs.maxMp) {
        const before = Math.floor(p.cs.mp);
        p.cs.mp = regenMp(p.cs.mp, p.cs.maxMp, dt, p.rest.recovering);
        if (Math.floor(p.cs.mp) !== before) p.cs.statsDirty = true;
      }
      const x0 = p.state.x;
      const z0 = p.state.z;
      let n = 0;
      if (p.disp && (p.down || !p.connected)) p.disp = null;
      if (p.disp) {
        // 技能位移：輸入照預算消化並回報 ack（客戶端重播不會在結束後補走），位置只跟伺服器驗證過的路徑
        while (p.queue.length > 0 && p.budget >= STEP - 1e-9 && n < maxSteps) {
          p.queue.shift();
          p.budget -= STEP;
          p.ack++;
          n++;
          p.counters.stepsDuringSkill = (p.counters.stepsDuringSkill ?? 0) + 1;
        }
        const d = p.disp;
        const el = this.clock + dt - d.t0;
        const q = samplePath(d, el);
        p.state.x = Math.round(q.x * 100) / 100;
        p.state.z = Math.round(q.z * 100) / 100;
        p.state.speed = 0;
        p.idleTicks = 0;
        p.persistDirty = true;
        if (el >= d.dur) {
          p.disp = null;
          p.counters.skillMoves = (p.counters.skillMoves ?? 0) + 1;
        }
        continue;
      }
      while (p.queue.length > 0 && p.budget >= STEP - 1e-9 && n < maxSteps) {
        const [qx, qz] = p.queue.shift()!;
        stepMove(p.state, qx, qz, this.auth);
        p.budget -= STEP;
        p.ack++;
        n++;
        p.counters.stepsApplied++;
        const portal = this.checkPortals(p);
        if (portal) {
          transfers.push({ player: p, to: portal.to });
          break;
        }
      }
      if (n === 0) {
        p.idleTicks++;
        if (p.idleTicks >= 2) {
          p.state.speed = 0;
          p.state.anim = ANIM.Idle as AnimCode;
        }
      } else {
        p.idleTicks = 0;
        p.persistDirty = true;
      }
      // 量化（與傳給客戶端的值一致，客戶端從這個值重播預測）
      // Stage 8.8 診斷（D）：貼著碰撞邊緣時，單純四捨五入會把合法位置推進不合法區域、下面的稽核再整 tick 退回 → 伺服器卡在牆邊，
      // 客戶端照樣滑過去（CI 原野 20 人 1～1.8 m 校正的主因）。改用「最近的合法公分格點」。
      const q = quantizeLegal(p.state.x, p.state.z, this.auth) ?? { x: x0, z: z0 };
      p.state.x = q.x;
      p.state.z = q.z;
      p.state.yaw = Math.round(p.state.yaw * 1000) / 1000;
      // 稽核：移動距離不可超過速度上限；位置必須在合法區域
      const moved = Math.hypot(p.state.x - x0, p.state.z - z0);
      if (moved > MOVE_SPEED * n * STEP + 0.02) {
        p.counters.speedViolations++;
        p.noteAudit("speed", `${moved.toFixed(3)}m/${n}steps from ${x0.toFixed(2)},${z0.toFixed(2)}`);
      }
      if (n > 0 && !this.auth.legal(p.state.x, p.state.z) && this.auth.legal(x0, z0)) {
        p.counters.illegalPositions++;
        p.noteAudit("illegal", `reverted to ${x0.toFixed(2)},${z0.toFixed(2)}`);
        p.state.x = x0;
        p.state.z = z0;
      }
      // Stage 9.4c 坐下休息：出手或施放中算在戰鬥中；移動、出手、施放、倒地、離線 → 站起來；坐著 2 秒後每秒回復最大生命的 3%
      const busy = p.cs.busyUntil > this.clock;
      if (busy) p.rest.combat(this.clock);
      if (p.rest.sitting) {
        if (busy || p.down || !p.connected || p.disp || Math.hypot(p.state.x - x0, p.state.z - z0) > 0.005) {
          p.rest.stand();
          p.cs.statsDirty = true;
        } else {
          const heal = p.rest.update(dt, p.cs.hp, p.cs.maxHp);
          if (heal > 0) {
            p.cs.hp += heal;
            p.cs.statsDirty = true;
          }
        }
      }
    }
    for (const s of this.systems) s.tick?.(this, dt);
    this.clock += dt;
    this.combat?.tick(dt, this.clock);
    void now;
    return transfers;
  }

  private checkPortals(p: ServerPlayer): PortalRule | null {
    for (const r of this.auth.portals) {
      const d = Math.hypot(p.state.x - r.x, p.state.z - r.z);
      const armed = p.portalArmed.get(r.id) ?? true;
      if (!armed) {
        if (d > r.armR) p.portalArmed.set(r.id, true);
        continue;
      }
      if (d <= r.triggerR) return r;
    }
    return null;
  }

  /** 產生並送出本 tick 的快照 */
  broadcast(now: number): void {
    const changed: PlayerTuple[] = [];
    const all: PlayerTuple[] = [];
    for (const p of this.byPid.values()) {
      const t = p.tuple();
      all.push(t);
      if (!sameTuple(p.lastSent, t)) changed.push(t);
      p.lastSent = t;
    }
    const addMeta = this.added.map((p) => p.meta());
    const gone = this.gone.splice(0);
    this.added.length = 0;
    const metaAll = [...this.byPid.values()].map((p) => p.meta());
    const roan = this.roanState(now);
    // 戰鬥：本 tick 的事件（施放、命中、死亡、掉落…）送給房間內所有人；怪物只送有變動的
    const cb = this.combat;
    const ev = cb ? cb.takeEvents() : [];
    const monChanged = cb ? cb.monsterUpdates(false) : [];
    let monAll: MonTuple[] | null = null;
    let monMeta: MonMeta[] | null = null;
    let lootAll: CombatEvent[] | null = null;
    for (const p of this.byPid.values()) {
      if (!p.connected) continue;
      const full = p.needFull;
      let mon: MonTuple[] | undefined;
      let evs: CombatEvent[] = ev;
      if (cb) {
        if (full) {
          monAll ??= cb.monsterUpdates(true);
          monMeta ??= cb.meta();
          // Stage 8.7：完整同步＝未撿的掉落物＋進行中的 Boss 範圍技能（晚加入、重連的玩家也看得到危險範圍）
          lootAll ??= cb.fullSyncEvents();
          mon = monAll;
          const fullBoss = new Set(lootAll.flatMap((e) => (e.k === "boss" ? [e.bc] : [])));
          evs = [...lootAll, ...ev.filter((e) => e.k !== "loot" && !(e.k === "boss" && fullBoss.has(e.bc)))];
        } else if (monChanged.length) mon = monChanged;
      }
      const ps = full || p.cs.statsDirty ? cb?.statsOf(p) ?? statsOf(p) : undefined;
      p.cs.statsDirty = false;
      const list = (full ? all : changed).filter((t) => t[0] !== p.pid);
      const add = (full ? metaAll : addMeta).filter((m) => m.id !== p.pid);
      p.send({
        t: "snap",
        tick: this.tick,
        st: now,
        ack: p.ack,
        me: p.me(),
        p: list,
        ...(add.length ? { add } : {}),
        ...(gone.length && !full ? { gone } : {}),
        ...(full ? { full: 1 as const } : {}),
        ...(roan ? { roan } : {}),
        ...(mon ? { mon } : {}),
        ...(full && monMeta ? { monMeta } : {}),
        ...(evs.length ? { ev: evs } : {}),
        ...(ps ? { ps } : {}),
      });
      p.needFull = false;
    }
    cb?.markSent();
  }
}
