/**
 * Stage 8.7（Claude D）：M014 廢棄機甲王的 Boss 範圍技能（伺服器權威）。
 *
 * 流程（照 C 交付文件 §8／§10 的同步方式）：
 *  1. A 的怪物 AI 進入攻擊狀態的那一格（attackId 改變）→ 伺服器決定這次用哪一招（測試輪替 JY_BOSS_TEST.rotation），
 *     鎖定 Boss 原點、朝向，廣播一次 boss 事件（開始時間、形狀、中心、半徑、角度、預警時間、每段命中時間）。
 *     所有玩家看到的危險範圍＝伺服器判定用的範圍（不會因為 Boss 之後轉身而改變）。
 *  2. 到每段命中時間：用「當下」的玩家伺服器位置判定是否在範圍內（扇形＝C 的 inCone；圓＝身體外緣），結算傷害（測試值），
 *     每位被打到的玩家送 mh（bc、hi），再送一筆 bhit（打到幾人）。
 *  3. Boss 死亡、攻擊被中斷（狀態離開攻擊、attackId 變了）、脫戰重置 → bcancel，剩下的命中不結算。
 *  4. 正常結束 → bend。晚加入／重連的玩家在完整同步時會收到進行中的 boss 事件（同一個 b，用開始時間補上已經過去的時間）。
 *
 * 時間來源：C 的動作檔（junkyardTest.ts 的 JY_M014_SLAM_CLIP／JY_M014_CORE_BLAST_CLIP，CI 與 C 的 GLB 比對）。
 * 傷害、輪替、不可格擋：測試參數（JY_BOSS_TEST）。
 */
import type { CombatEvent } from "../../shared/protocol.ts";
import { toCm, toMrad } from "../../shared/protocol.ts";
import { forwardPoint, inCircle, inCone, type XZ } from "../../shared/bossGeometry.ts";
import { JY_BOSS_TEST, JY_M014_CORE_BLAST_CLIP, JY_M014_SLAM_CLIP } from "./junkyardTest.ts";

export type BossSkillId = "M014_Slam" | "M014_CoreBlast";

export interface BossSkillDef {
  id: BossSkillId;
  shape: "circle" | "cone";
  /** 圓心（圓）或頂點（扇形）在 Boss 前方幾公尺 */
  forwardM: number;
  radiusM: number;
  angleDeg?: number;
  telegraph: { from: number; until: number };
  hits: number[];
  duration: number;
  damage: number;
  blockable: boolean;
}

export const BOSS_SKILLS: Readonly<Record<BossSkillId, BossSkillDef>> = Object.freeze({
  M014_Slam: {
    id: "M014_Slam",
    shape: "circle",
    forwardM: JY_BOSS_TEST.slam.centreForwardM,
    radiusM: JY_BOSS_TEST.slam.radiusM,
    telegraph: { from: JY_M014_SLAM_CLIP.showFrom, until: JY_M014_SLAM_CLIP.showUntil },
    hits: [JY_M014_SLAM_CLIP.hitTime],
    duration: JY_M014_SLAM_CLIP.duration,
    damage: JY_BOSS_TEST.slam.damage,
    blockable: JY_BOSS_TEST.slam.blockable,
  },
  M014_CoreBlast: {
    id: "M014_CoreBlast",
    shape: "cone",
    forwardM: JY_BOSS_TEST.coreBlast.apexForwardM,
    radiusM: JY_BOSS_TEST.coreBlast.radiusM,
    angleDeg: JY_BOSS_TEST.coreBlast.angleDeg,
    telegraph: { from: JY_M014_CORE_BLAST_CLIP.showFrom, until: JY_M014_CORE_BLAST_CLIP.showUntil },
    hits: [...JY_M014_CORE_BLAST_CLIP.hitTicks],
    duration: JY_M014_CORE_BLAST_CLIP.clipEnd,
    damage: JY_BOSS_TEST.coreBlast.damagePerHit,
    blockable: JY_BOSS_TEST.coreBlast.blockable,
  },
});

export interface BossCast {
  b: number;
  nid: number;
  def: BossSkillDef;
  /** 房間時鐘（秒）的開始時間 */
  startS: number;
  /** 伺服器時間（毫秒，Date.now）的開始時間：給客戶端算已經過了多久 */
  startMs: number;
  attackId: number;
  origin: XZ;
  yaw: number;
  rate: number;
  centre: XZ;
  nextHit: number;
  /** 每段打到的玩家（測試與稽核用） */
  hitLog: { i: number; pids: number[] }[];
  startEvent: Extract<CombatEvent, { k: "boss" }>;
}

/** 判定一位玩家是否在這次施放的範圍內（伺服器判定；客戶端預警用同一個 shared/bossGeometry） */
export function bossContains(c: Pick<BossCast, "def" | "centre" | "yaw">, p: XZ, bodyRadius: number): boolean {
  return c.def.shape === "circle" ? inCircle(p, c.centre, c.def.radiusM, bodyRadius) : inCone(p, c.centre, c.yaw, c.def.radiusM, c.def.angleDeg!);
}

export class BossDirector {
  private seq = 0;
  private readonly active = new Map<number, BossCast>();
  private readonly lastAttackId = new Map<number, number>();
  private readonly rotation = new Map<number, number>();
  readonly counters = { started: 0, ended: 0, cancelled: 0, hitTicks: 0, playersHit: 0, bySkill: {} as Record<string, number>, cancelWhy: {} as Record<string, number> };
  /** 最近 32 次施放的紀錄（測試、稽核） */
  readonly log: { b: number; nid: number; skill: BossSkillId; startMs: number; ended: "end" | "dead" | "interrupted" | "reset" | null; hits: { i: number; pids: number[] }[] }[] = [];

  /** 每 tick：偵測新的攻擊開始 */
  observe(nid: number, state: string, attackId: number, alive: boolean): boolean {
    const prev = this.lastAttackId.get(nid);
    this.lastAttackId.set(nid, attackId);
    return alive && state === "attack" && prev !== undefined && prev !== attackId && !this.activeOf(nid);
  }

  activeOf(nid: number): BossCast | undefined {
    for (const c of this.active.values()) if (c.nid === nid) return c;
    return undefined;
  }

  activeCasts(): BossCast[] {
    return [...this.active.values()];
  }

  /** 開始一次 Boss 範圍技能；回傳要廣播的 boss 事件 */
  start(nid: number, attackId: number, origin: XZ, yaw: number, rate: number, nowS: number, nowMs: number, force?: BossSkillId): BossCast {
    const k = this.rotation.get(nid) ?? 0;
    this.rotation.set(nid, k + 1);
    const pick = force ?? (JY_BOSS_TEST.rotation[k % JY_BOSS_TEST.rotation.length] === "coreBlast" ? "M014_CoreBlast" : "M014_Slam");
    const def = BOSS_SKILLS[pick];
    const r = rate > 0 ? rate : 1;
    const centre = forwardPoint(origin, yaw, def.forwardM);
    const b = ++this.seq;
    const startEvent: Extract<CombatEvent, { k: "boss" }> = {
      k: "boss",
      bc: b,
      m: nid,
      s: def.id,
      st: nowMs,
      x: toCm(origin.x),
      z: toCm(origin.z),
      y: toMrad(Math.atan2(Math.sin(yaw), Math.cos(yaw))),
      r: Math.round(r * 1000),
      sh: def.shape === "circle" ? 1 : 2,
      cx: toCm(centre.x),
      cz: toCm(centre.z),
      rad: toCm(def.radiusM),
      ...(def.angleDeg !== undefined ? { ang: def.angleDeg } : {}),
      tf: Math.round((def.telegraph.from / r) * 1000),
      tu: Math.round((def.telegraph.until / r) * 1000),
      hs: def.hits.map((h) => Math.round((h / r) * 1000)),
      dur: Math.round((def.duration / r) * 1000),
    };
    const c: BossCast = { b, nid, def, startS: nowS, startMs: nowMs, attackId, origin: { ...origin }, yaw, rate: r, centre, nextHit: 0, hitLog: [], startEvent };
    this.active.set(b, c);
    this.counters.started++;
    this.counters.bySkill[def.id] = (this.counters.bySkill[def.id] ?? 0) + 1;
    this.log.push({ b, nid, skill: def.id, startMs: nowMs, ended: null, hits: c.hitLog });
    if (this.log.length > 32) this.log.shift();
    return c;
  }

  /** 到期的命中段：回傳 [施放, 第幾段]（呼叫端判定範圍、結算傷害） */
  due(nowS: number): [BossCast, number][] {
    const out: [BossCast, number][] = [];
    for (const c of this.active.values()) {
      while (c.nextHit < c.def.hits.length && c.startS + c.def.hits[c.nextHit]! / c.rate <= nowS) out.push([c, c.nextHit++]);
    }
    return out;
  }

  noteHit(c: BossCast, i: number, pids: number[]): void {
    c.hitLog.push({ i, pids });
    this.counters.hitTicks++;
    this.counters.playersHit += pids.length;
  }

  /** 結束到時間的施放；回傳 bend 事件 */
  finish(nowS: number): Extract<CombatEvent, { k: "bend" }>[] {
    const out: Extract<CombatEvent, { k: "bend" }>[] = [];
    for (const c of [...this.active.values()]) {
      if (c.nextHit >= c.def.hits.length && c.startS + c.def.duration / c.rate <= nowS) {
        this.active.delete(c.b);
        this.counters.ended++;
        const l = this.log.find((x) => x.b === c.b);
        if (l) l.ended = "end";
        out.push({ k: "bend", bc: c.b, m: c.nid });
      }
    }
    return out;
  }

  /** 命中都結算完、Boss 已離開攻擊狀態：提早正常結束 */
  endNow(c: BossCast): Extract<CombatEvent, { k: "bend" }> {
    this.active.delete(c.b);
    this.counters.ended++;
    const l = this.log.find((x) => x.b === c.b);
    if (l) l.ended = "end";
    return { k: "bend", bc: c.b, m: c.nid };
  }

  cancel(c: BossCast, why: "dead" | "interrupted" | "reset"): Extract<CombatEvent, { k: "bcancel" }> {
    this.active.delete(c.b);
    this.counters.cancelled++;
    this.counters.cancelWhy[why] = (this.counters.cancelWhy[why] ?? 0) + 1;
    const l = this.log.find((x) => x.b === c.b);
    if (l) l.ended = why;
    return { k: "bcancel", bc: c.b, m: c.nid, why };
  }
}
