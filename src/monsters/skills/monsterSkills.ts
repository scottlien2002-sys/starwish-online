/**
 * 精英與 Boss 的專屬招式——規則層（純計算，沒有 Babylon、沒有網路；單機與伺服器之後共用同一份）。
 * 設計與分段計畫：docs/autonomous/PLAN_FIELD_ELITE_BOSS.md；GDD §精英與 Boss 的專屬招式。
 *
 * ⚠ 全部是製作端設計的「測試設定」（provisional），不是已定案規則；**這一段還沒有接到遊戲與伺服器**。
 *
 * 做法（和垃圾場 M014 的伺服器 Boss 技能同一個樣子：multiplayer/server/junkyard/bossDirector.ts）：
 * - 怪物每發動一次攻擊，依「輪替表」決定這一下是普通攻擊還是招式（第幾次攻擊由 MonsterInstance.attackId 決定，從 1 開始）。
 * - 招式用同一段攻擊動作、放慢播放（rate < 1）→ 前搖變長；前搖期間地面顯示危險範圍（圓形；圓心在怪物前方 forwardM 公尺，
 *   開始施放時就固定，不跟著怪物轉身）。
 * - 命中時間到：身體外緣在圓內的玩家受到傷害；走出圓外就完全不受傷害。
 * - 傷害＝「目標生命上限的一個比例」與「普通攻擊的倍數（照一般的防禦減傷）」兩者取大的 → 防禦再高也有下限。不可格擋。
 */
import { forwardPoint, inCircle, type XZ } from "../../../multiplayer/shared/bossGeometry.ts";

export interface MonsterSkillDef {
  id: string;
  monsterId: string;
  name: string;
  shape: "circle";
  /** 圓心在怪物前方幾公尺（開始施放時的位置與朝向） */
  forwardM: number;
  radiusM: number;
  /** 攻擊動作的播放倍率（< 1＝放慢，前搖變長） */
  rate: number;
  /** 動作檔上的時間（秒，原速）：危險範圍從 from 顯示到 hitTime；hitTime＝命中；duration＝整段動作 */
  clip: { telegraphFrom: number; hitTime: number; duration: number };
  damage: {
    /** 目標生命上限的比例（下限；不吃防禦） */
    pctMaxHp: number;
    /** 普通攻擊的倍數（照一般的防禦減傷） */
    attackMul: number;
  };
  blockable: false;
}

/** 輪替表的一格：null＝普通攻擊 */
export type RotationSlot = string | null;

export interface MonsterSkillSet {
  monsterId: string;
  rotation: readonly RotationSlot[];
  skills: readonly MonsterSkillDef[];
}

/**
 * 星芽原野（測試設定）。動作時間來自 riggedSpec（M006：攻擊 1.3 秒、0.55 秒命中；M007：2.0 秒、1.05 秒命中）；
 * 圓心的前方距離＝攻擊特效配方量到的落點（monsterFx.ts FIELD_ATTACK_FX：M006 0.97 m、M007 1.27 m）。
 */
export const FIELD_MONSTER_SKILLS: readonly MonsterSkillSet[] = Object.freeze([
  {
    monsterId: "carrot_king",
    // 每 4 次攻擊的第 4 次
    rotation: [null, null, null, "carrot_king_smash"],
    skills: [
      {
        id: "carrot_king_smash", monsterId: "carrot_king", name: "權杖重擊", shape: "circle",
        forwardM: 0.97, radiusM: 2.0, rate: 0.5,
        clip: { telegraphFrom: 0.12, hitTime: 0.55, duration: 1.3 },
        damage: { pctMaxHp: 0.15, attackMul: 1.5 },
        blockable: false,
      },
    ],
  },
  {
    monsterId: "crown_hammer_rabbit",
    // 每 3 次攻擊的第 3 次（和垃圾場 M014 的測試輪替同一個節奏）
    rotation: [null, null, "crown_hammer_quake"],
    skills: [
      {
        id: "crown_hammer_quake", monsterId: "crown_hammer_rabbit", name: "重錘震地", shape: "circle",
        forwardM: 1.27, radiusM: 3.0, rate: 0.7,
        clip: { telegraphFrom: 0.2, hitTime: 1.05, duration: 2.0 },
        damage: { pctMaxHp: 0.25, attackMul: 2 },
        blockable: false,
      },
    ],
  },
]);

/** 設定檢查（單元測試與啟動時用）：回傳問題清單，空的＝沒有問題 */
export function validateSkillSets(sets: readonly MonsterSkillSet[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of sets) {
    if (seen.has(s.monsterId)) out.push(`${s.monsterId}：重複的怪物`);
    seen.add(s.monsterId);
    if (s.rotation.length === 0) out.push(`${s.monsterId}：輪替表是空的`);
    if (!s.rotation.some((x) => x === null)) out.push(`${s.monsterId}：輪替表沒有普通攻擊`);
    const ids = new Set(s.skills.map((k) => k.id));
    if (ids.size !== s.skills.length) out.push(`${s.monsterId}：招式代號重複`);
    for (const r of s.rotation) if (r !== null && !ids.has(r)) out.push(`${s.monsterId}：輪替表用到不存在的招式 ${r}`);
    for (const k of s.skills) {
      const at = `${s.monsterId}／${k.id}`;
      if (k.monsterId !== s.monsterId) out.push(`${at}：monsterId 不一致`);
      if (!(k.radiusM > 0) || !(k.forwardM >= 0)) out.push(`${at}：範圍不對`);
      if (!(k.rate > 0 && k.rate <= 1)) out.push(`${at}：播放倍率要在 0～1`);
      if (!(k.clip.telegraphFrom >= 0 && k.clip.telegraphFrom < k.clip.hitTime && k.clip.hitTime < k.clip.duration)) out.push(`${at}：動作時間的順序不對`);
      if (!(k.damage.pctMaxHp > 0 && k.damage.pctMaxHp < 1)) out.push(`${at}：生命比例要在 0～1`);
      if (!(k.damage.attackMul >= 1)) out.push(`${at}：攻擊倍數不能小於 1`);
      if (!s.rotation.includes(k.id)) out.push(`${at}：沒有排進輪替表`);
    }
  }
  return out;
}

export function skillSetOf(sets: readonly MonsterSkillSet[], monsterId: string): MonsterSkillSet | null {
  return sets.find((s) => s.monsterId === monsterId) ?? null;
}

/** 這一次攻擊（attackId 從 1 開始）用哪一招；null＝普通攻擊（沒有招式的怪物、attackId 不對也是 null） */
export function skillForAttack(sets: readonly MonsterSkillSet[], monsterId: string, attackId: number): MonsterSkillDef | null {
  const s = skillSetOf(sets, monsterId);
  if (!s || !Number.isInteger(attackId) || attackId < 1) return null;
  const slot = s.rotation[(attackId - 1) % s.rotation.length];
  return slot ? (s.skills.find((k) => k.id === slot) ?? null) : null;
}

/** 一次施放的時間與範圍（時間是實際秒數＝動作時間 ÷ 播放倍率，從開始施放算起） */
export interface SkillCastPlan {
  skill: MonsterSkillDef;
  origin: XZ;
  yaw: number;
  centre: XZ;
  radiusM: number;
  telegraphFromS: number;
  hitAtS: number;
  durationS: number;
}

/** 開始施放：鎖定怪物當下的位置與朝向（之後怪物轉身、被推開都不改變危險範圍） */
export function planSkillCast(skill: MonsterSkillDef, origin: XZ, yaw: number): SkillCastPlan {
  return {
    skill,
    origin: { x: origin.x, z: origin.z },
    yaw,
    centre: forwardPoint(origin, yaw, skill.forwardM),
    radiusM: skill.radiusM,
    telegraphFromS: skill.clip.telegraphFrom / skill.rate,
    hitAtS: skill.clip.hitTime / skill.rate,
    durationS: skill.clip.duration / skill.rate,
  };
}

/** 命中判定：身體外緣進到圓內就算（和伺服器的 Boss 技能同一個公式） */
export function skillHits(plan: SkillCastPlan, p: XZ, bodyRadius: number): boolean {
  return inCircle(p, plan.centre, plan.radiusM, bodyRadius);
}

/**
 * 傷害：取「生命上限 × 比例（無條件進位）」與「怪物攻擊 × 倍數 × 防禦減傷（四捨五入）」大的那一個，至少 1。
 * damageTakenMul＝一般受傷用的防禦減傷（fieldRules.combatTuningFromStats）。
 */
export function skillDamage(skill: MonsterSkillDef, monsterAttack: number, targetMaxHp: number, damageTakenMul: number): number {
  const floor = Math.ceil(targetMaxHp * skill.damage.pctMaxHp);
  const scaled = Math.round(monsterAttack * skill.damage.attackMul * damageTakenMul);
  return Math.max(1, floor, scaled);
}

/** 從 p 走直線離開危險範圍最少要走幾公尺（已經在外面＝0）。給平衡檢查用 */
export function escapeDistance(plan: SkillCastPlan, p: XZ, bodyRadius: number): number {
  return Math.max(0, plan.radiusM + bodyRadius - Math.hypot(p.x - plan.centre.x, p.z - plan.centre.z));
}
