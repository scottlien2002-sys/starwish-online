/**
 * Stage 8.7 配合（Claude C）：M014 Boss 範圍技能的「伺服器事件 → 畫面」對照與時間計畫。
 *
 * - 伺服器（Claude D，`integration/multiplayer-stage8-7`）在 Boss 開始施放時廣播一次 `boss` 事件
 *   `{ bc, m, s, st, x, z, y, r, sh, cx, cz, rad, ang?, tf, tu, hs[], dur }`（公分／毫弧度／毫秒，tf／tu／hs／dur 已經除以播放倍率）。
 * - 客戶端只負責畫面：危險範圍的中心、半徑、角度、方向、預警與命中時間一律用伺服器的值；命中與傷害看伺服器的 mh。
 * - 晚加入／重連：依「伺服器現在 − st」算出已經過的時間，只顯示剩下的部分，不從頭播放。
 *
 * 這個檔案是純函式（沒有 Babylon），CombatFx 與單元測試、D 的事件比對測試共用。
 * ⚠️ 不含任何戰鬥數值：傷害、輪替、冷卻、正式範圍都由 A／D 決定，這裡只讀事件裡的值。
 */
import { BOSS_SKILL_FX, FIELD_ATTACK_FX, JUNKYARD_ATTACK_FX, inCone, type BossConeSkillDef, type MonsterAttackFxDef } from "./monsterFx.ts";

/** D 的 `boss` 事件（multiplayer/shared/protocol.ts CombatEvent k:"boss"） */
export interface BossServerEvent {
  k?: "boss";
  bc: number; m: number; s: string; st: number;
  x: number; z: number; y: number; r: number;
  sh: 1 | 2; cx: number; cz: number; rad: number; ang?: number;
  tf: number; tu: number; hs: number[]; dur: number;
}

/** 解碼後的施放（欄位與 D 的 NetClient.bossCastsActive() 回傳的 BossCastView 相同，A 可以直接傳進來） */
export interface BossCastInfo {
  bc: number;
  nid: number;
  skill: string;
  startedAgoS: number;
  origin: { x: number; z: number };
  yaw: number;
  rate: number;
  shape: "circle" | "cone";
  centre: { x: number; z: number };
  radius: number;
  angleDeg?: number;
  telegraph: { fromS: number; untilS: number };
  hitTimesS: number[];
  durationS: number;
  hitsDone?: number;
}

/** 與 D 的 NetClient 相同的換算（公分→公尺、毫弧度→弧度、毫秒→秒）；serverNowMs＝NetClient.serverNow() */
export function decodeBossEvent(e: BossServerEvent, serverNowMs: number): BossCastInfo {
  return {
    bc: e.bc, nid: e.m, skill: e.s, startedAgoS: Math.max(0, (serverNowMs - e.st) / 1000),
    origin: { x: e.x / 100, z: e.z / 100 }, yaw: e.y / 1000, rate: e.r / 1000,
    shape: e.sh === 1 ? "circle" : "cone", centre: { x: e.cx / 100, z: e.cz / 100 }, radius: e.rad / 100,
    ...(e.ang !== undefined ? { angleDeg: e.ang } : {}),
    telegraph: { fromS: e.tf / 1000, untilS: e.tu / 1000 }, hitTimesS: e.hs.map((h) => h / 1000), durationS: e.dur / 1000,
  };
}

/** 伺服器技能編號 → 動作與特效配方（M014 正式採用 V1.1：兩招都在 V1.1 的 GLB 內） */
export const BOSS_SERVER_SKILLS: Readonly<Record<string, { monster: string; clip: string; shape: "circle" | "cone"; slam?: MonsterAttackFxDef; cone?: BossConeSkillDef }>> = {
  M014_Slam: { monster: "M014", clip: "Attack", shape: "circle", slam: JUNKYARD_ATTACK_FX.M014! },
  M014_CoreBlast: { monster: "M014", clip: "AttackCoreBlast", shape: "cone", cone: BOSS_SKILL_FX.M014_CoreBlast! },
};

/**
 * 星芽原野精英／Boss 的專屬招式（2026-12-28，A；規則在 src/monsters/skills/monsterSkills.ts）：沿用各自的攻擊特效配方，
 * 危險範圍的圓心與半徑用施放資料的值（配方沒有 telegraph → 地面特效不另外縮放）。
 * 和 BOSS_SERVER_SKILLS 分開：那一張表要和 D 的伺服器技能清單一對一（tests/boss-sync-compat）。
 */
export const FIELD_SKILL_FX: Readonly<Record<string, { monster: string; clip: string; shape: "circle"; slam: MonsterAttackFxDef }>> = {
  carrot_king_smash: { monster: "M006", clip: "Attack", shape: "circle", slam: FIELD_ATTACK_FX.M006! },
  crown_hammer_quake: { monster: "M007", clip: "Attack", shape: "circle", slam: FIELD_ATTACK_FX.M007! },
};

/** 技能代號 → 特效配方（伺服器的 Boss 技能，或原野的專屬招式）；沒有就是 undefined（只畫不出特效，不影響判定） */
export function bossSkillFx(id: string): { monster: string; clip: string; shape: "circle" | "cone"; slam?: MonsterAttackFxDef; cone?: BossConeSkillDef } | undefined {
  return BOSS_SERVER_SKILLS[id] ?? FIELD_SKILL_FX[id];
}

/** M014 正式模型（使用者 2026-11-29 指定採用 V1.1；V1 檔案保留不刪） */
export const M014_OFFICIAL_MODEL = Object.freeze({
  version: "V1.1",
  hq: "monsters/m014/M014_ScrapMechKing_Rig_V1_1_HQ.glb",
  lite: "monsters/m014/M014_ScrapMechKing_Rig_V1_1_Lite.glb",
  clips: ["Idle", "Move", "Run", "Attack", "AttackCoreBlast", "Hurt", "Death", "Respawn"] as const,
  previous: { version: "V1", hq: "monsters/m014/M014_ScrapMechKing_Rig_V1_HQ.glb", lite: "monsters/m014/M014_ScrapMechKing_Rig_V1_Lite.glb" },
});

/** 晚到的命中：超過這個秒數就不補畫（避免一進場同時冒出好幾個爆點） */
export const LATE_HIT_GRACE_S = 0.25;
/** 有持續時間的特效：剩不到這個秒數就不顯示 */
export const MIN_REMAINING_S = 0.05;

export type BossPlanKind = "windup" | "charge" | "telegraph" | "release" | "hit" | "end";
/** 時間計畫：at／until 都是「從施放開始算」的秒數（已含播放倍率） */
export interface BossPlanEvent { kind: BossPlanKind; at: number; until?: number; index?: number }

/**
 * 依伺服器事件排出完整的畫面時間計畫。
 * 圓（重拳）：前搖光 → 預警圈 tf～tu → 命中 hs[0] → 結束 dur
 * 扇形（噴射）：核心蓄力 → 扇形預警 tf～tu → 噴射 tu～jetEnd → 命中 hs[] → 結束 dur
 */
export function planBossCast(c: Pick<BossCastInfo, "skill" | "shape" | "rate" | "telegraph" | "hitTimesS" | "durationS">): BossPlanEvent[] {
  const r = c.rate > 0 ? c.rate : 1;
  const map = bossSkillFx(c.skill);
  const ev: BossPlanEvent[] = [];
  if (c.shape === "circle") {
    const w = map?.slam?.windup;
    if (w) ev.push({ kind: "windup", at: w.at / r, until: w.at / r + w.duration / r });
    ev.push({ kind: "telegraph", at: c.telegraph.fromS, until: c.telegraph.untilS });
  } else {
    const d = map?.cone ?? BOSS_SKILL_FX.M014_CoreBlast!;
    const lastHit = c.hitTimesS.length ? c.hitTimesS[c.hitTimesS.length - 1]! : c.telegraph.untilS;
    ev.push({ kind: "charge", at: d.chargeFrom / r, until: c.telegraph.untilS });
    ev.push({ kind: "telegraph", at: c.telegraph.fromS, until: c.telegraph.untilS });
    ev.push({ kind: "release", at: c.telegraph.untilS, until: Math.max(d.jetEnd / r, lastHit + 0.1) });
  }
  c.hitTimesS.forEach((t, i) => ev.push({ kind: "hit", at: t, index: i }));
  ev.push({ kind: "end", at: c.durationS });
  return ev.sort((a, b) => a.at - b.at);
}

/**
 * 晚加入／重連：已經過 ago 秒時，剩下要畫的部分。
 * - 有持續時間的（預警、蓄力、噴射）：還剩 ≥ MIN_REMAINING_S 就從現在開始畫剩下的時間。
 * - 命中（瞬間）：已經過去超過 LATE_HIT_GRACE_S 就不補畫。
 * - end 一定保留（回呼用）。
 */
export function remainingPlan(plan: BossPlanEvent[], ago: number): BossPlanEvent[] {
  const a = Math.max(0, ago);
  const out: BossPlanEvent[] = [];
  for (const e of plan) {
    if (e.kind === "end") { out.push(e); continue; }
    if (e.until !== undefined) {
      if (e.until - a < MIN_REMAINING_S) continue;
      out.push(e);
    } else if (a - e.at <= LATE_HIT_GRACE_S) out.push(e);
  }
  return out;
}

/** 客戶端預測用（只給畫面，例如判斷自己是否在範圍內要不要閃紅邊）；正式命中一律看伺服器 mh */
export function castContains(c: Pick<BossCastInfo, "shape" | "centre" | "yaw" | "radius" | "angleDeg">, p: { x: number; z: number }, bodyRadius = 0): boolean {
  if (c.shape === "circle") return Math.hypot(p.x - c.centre.x, p.z - c.centre.z) - bodyRadius <= c.radius;
  return inCone(p, c.centre, c.yaw, c.radius, c.angleDeg ?? 50);
}

/** 動作：A 播 Boss 動作時，晚加入要從這個時間點開始（秒，動作檔時間＝已過時間 × 倍率） */
export function bossClipTime(c: Pick<BossCastInfo, "startedAgoS" | "rate">): number {
  return Math.max(0, c.startedAgoS) * (c.rate > 0 ? c.rate : 1);
}
