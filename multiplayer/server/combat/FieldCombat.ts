/**
 * Stage 8.2／8.3：星芽原野的伺服器權威戰鬥（每個原野房間一份）。
 *
 * - 怪物：用 Claude A 的怪物框架（MonsterFactory，不建立模型）在伺服器執行 AI、狀態機、攻擊命中時間、死亡與重生；
 *   出生位置、數量、種類與客戶端相同（星露啵啵 6 隻＋已交付的 M004～M007）。
 * - 仇恨：每隻怪物記錄每位玩家造成的仇恨；目標＝仇恨最高的可攻擊玩家，主動怪沒有仇恨時找最近的玩家。
 * - 玩家攻擊／技能：客戶端只送「我要打哪一隻／用哪個技能」，伺服器驗證冷卻（攻速上限 160）、距離、目標合法，
 *   在命中時間點用伺服器的角色數值判定命中、暴擊、傷害；每段命中以 castId＋hitId＋targetId 只結算一次。
 * - 怪物攻擊：在 A 的命中時間點判定距離、格擋與傷害；玩家生命由伺服器保存，歸零即倒地。
 * - 擊殺：同一隻怪物每次死亡只結算一次（經驗、金幣、掉落）；掉落物有 UUID，同一件只能被撿一次。
 */
import { randomUUID } from "node:crypto";
import { createMonsterRegistry, MonsterFactory, type MonsterController } from "../../../src/monsters/framework/index.ts";
import { FIELD_RIGGED_SPAWNS } from "../../../src/monsters/rigged/riggedSpec.ts";
import { BOBO_PROFILE_IDS } from "../../../src/game/boboVariant.ts";
import { ZONES } from "../../../src/maps/starsprout/layout.ts";
import { FIELD_TEST, baseStatsForLevel, combatTuningFromStats, zoneSpawnPoints } from "../../../src/game/fieldRules.ts";
import { separate } from "../../../src/game/previewCombat.ts";
import { clampAttackSpeed } from "../../../src/core/rules.ts";
import { ANIM_TIMING, attackPlaybackRate } from "../../../src/actors/animTiming.ts";
import { applyDeathPenalty, expToNext, gainExp, levelStats } from "../../../src/core/progression.ts";
import { rollDrops } from "../../../src/pets/petSystem.ts";
import { rollGold } from "../../../src/economy/economyConfig.ts";
import { createRng, type Rng } from "../../../src/core/rng.ts";
import { applyEquipment, rollEquipDrop, type EquipBonus } from "../../../src/economy/equipment.ts";
import { combatRates, type CombatRates } from "../../../src/core/combatRules.ts";
import { FieldKnockback } from "../../../src/game/fieldKnockback.ts";
import type { FieldTerrainQuery } from "../../../src/game/fieldTerrainQuery.ts";
import { skillById, type HitSpec, type SkillDef } from "../../../src/combat-vfx/core/skills.ts";
import { SkillTimeline } from "../../../src/combat-vfx/core/timeline.ts";
import { skillRate } from "../../../src/combat-vfx/core/damage.ts";
import { ANIM, MON_STATES, toCm, toMrad, type CombatEvent, type MonTuple } from "../../shared/protocol.ts";
import type { CharacterStore, InventoryItem } from "../persistence/Store.ts";
import type { ServerPlayer, SkillDisplacement } from "../Room.ts";
import { COMBAT_TEST_RULES as R, SKILL_DISPLACEMENT_TEST as DISP } from "./rules.ts";
import { PLAYER_RADIUS } from "../../../src/maps/starsprout/route.ts";
import { loadCombatData, type CombatData } from "./data.ts";
import { applyElement, NEUTRAL_ELEMENT_RULES, type ElementId, type ElementRules } from "./elements.ts";
import { JY_ANIM, JY_SPAWNS, jyAnimOf, jyDefinition, jySpec } from "../junkyard/junkyardTest.ts";
import { riggedProfile } from "../../../src/monsters/rigged/riggedProfile.ts";
import { BossDirector, bossContains, type BossCast } from "../junkyard/bossDirector.ts";
import { reach as reachCheck, type Occluder, type ReachKind, type ReachResult, type ReachWorld, type ReachWhy } from "../../shared/reach.ts";

/** Stage 8.7R3：沒有仇恨時，只檢查「偵測距離＋3 m」內的玩家（更遠的玩家 AI 本來就不會追；控制運算量，也不改變原野既有行為） */
const ACQUIRE_MARGIN_M = 3;
/** 回給客戶端的細部原因（Target Lock 的 data.why） */
const reachWhy = (w: ReachWhy): string => (w === "height" ? "height_blocked" : "los_blocked");
/** 施放時（指定目標）的判斷類別 */
function castReachKind(def: { jumps?: boolean; events: readonly { kind: string }[] }, tg: { type: string }): ReachKind {
  if (def.jumps) return "jump";
  if (def.events.some((e) => e.kind === "projectile") || tg.type === "enemy_area") return "ranged";
  return "melee";
}
import type { MonMeta } from "../../shared/protocol.ts";
import { BASIC_ATTACK_TARGET_TYPE, MP_TEST, SUPPORT_SKILLS_TEST, needsEnemy, supportBase, targetingOf, type SkillTargeting, type SupportSkillTest, type TargetError, type TargetRef } from "./targeting.ts";

/**
 * Stage 9.4c：身上的裝備改變（登入、穿、脫、鑑定）→ 更新加成與生命上限。
 * 目前生命依新舊上限的比例調整（和單機相同：穿上生命裝備不會憑空回血、脫下不會超過上限）；倒地中維持 0。
 */
export function applyEquipBonus(cs: { level: number; hp: number; maxHp: number; statsDirty: boolean; equip?: EquipBonus | null }, bonus: EquipBonus | null): void {
  const prevMax = Math.max(1, cs.maxHp);
  cs.equip = bonus;
  cs.maxHp = levelStats(cs.level).maxHp + Math.round(bonus?.maxHp ?? 0);
  if (cs.hp > 0 && cs.maxHp !== prevMax) cs.hp = Math.max(1, Math.min(cs.maxHp, Math.round((cs.hp * cs.maxHp) / prevMax)));
  else cs.hp = Math.min(cs.hp, cs.maxHp);
  cs.statsDirty = true;
}

/** 玩家基礎能力值（Claude A 測試設定；寵物加成在 Stage 8.4 移到伺服器前一律不採用客戶端數值） */
export const SERVER_BASE_STATS = FIELD_TEST.baseStats;

/** Stage 9.1：依等級設定生命、魔力上限；refill＝回滿（升級、重新登入），否則只把目前值限制在新上限內 */
export function applyLevelStats(cs: { level: number; hp: number; maxHp: number; mp: number; maxMp: number; statsDirty: boolean; equip?: EquipBonus | null }, refill: boolean): void {
  const s = levelStats(cs.level);
  // Stage 9.4c：生命上限＝等級基礎＋身上裝備（和單機 applyEquipment 相同：相加）
  cs.maxHp = s.maxHp + Math.round(cs.equip?.maxHp ?? 0);
  cs.maxMp = s.maxMp;
  if (refill) {
    cs.hp = cs.maxHp;
    cs.mp = s.maxMp;
  } else {
    cs.hp = Math.min(cs.hp, cs.maxHp);
    cs.mp = Math.min(cs.mp, s.maxMp);
  }
  cs.statsDirty = true;
}

export interface ServerMonster {
  nid: number;
  ctl: MonsterController;
  threat: Map<number, number>;
  dmgBy: Map<number, number>;
  lastSent: MonTuple | null;
  deaths: number;
  settledDeath: number;
  /** Stage 8.6R：第幾條命（每次由活轉死＋1，不論死因）。施放時記下，命中時不同＝原目標已失效（重生後的新個體不算同一個目標） */
  life: number;
  aliveSeen: boolean;
  /** 最近一次死亡的位置（星隕落在目標最後位置） */
  lastDeathX?: number;
  lastDeathZ?: number;
  /** Stage 8.7：屬性（垃圾場測試表；星芽原野怪物＝none）、階級、垃圾場編號（M008…） */
  element: ElementId;
  rank: "normal" | "elite" | "boss";
  code?: string;
  /** Stage 8.7：上一格的位置（測試場景用來限制怪物不穿過岩石與邊界） */
  prevX?: number;
  prevZ?: number;
  /** Stage 8.7R3：地圖決定的活動區域（例如 Boss 戰鬥場）；怪物不能離開 */
  area?: { x: number; z: number; r: number; why: string };
  /** Stage 8.7R3：沒有仇恨時選目標的快取（每 0.5 秒重新檢查高度／視線） */
  acq?: { at: number; pid: number };
}

/** Stage 8.7：戰鬥房間的設定（星芽原野＝預設；junkyard_test＝星廢垃圾場獨立測試場景） */
export interface FieldCombatOptions {
  plan?: "starsprout" | "junkyard_test";
  elements?: ElementRules;
  /** Stage 8.7R2：垃圾場的怪物出生點（B 的正式垃圾場 60 點）；沒給就用 JY_SPAWNS（80 m 測試平地） */
  jySpawns?: readonly { code: string; x: number; z: number }[];
  /** Stage 8.7R3：怪物 AI 的個別覆寫（測試用；預設＝JY_BEHAVIOR_OVERRIDES，目前是空的） */
  jyOverrides?: Readonly<Record<string, import("../junkyard/junkyardTest.ts").JyBehaviorOverride>>;
  /** Stage 8.7R3：與 jySpawns 一一對應的活動區域（地圖資料；null＝沒有限制） */
  jyAreas?: readonly ({ x: number; z: number; r: number; why: string } | null)[];
  /** Stage 9.2b：正式垃圾場擊倒怪物掉金幣（economy.json 金幣表；不掉寵物道具，與單機一致）。jytest 測試場景不設定 → 維持不掉落 */
  jyGoldDrops?: boolean;
  /**
   * Stage 9.4c：打倒怪物會掉未鑑定的裝備（equipment.json 的掉落率；和單機同一個 rollEquipDrop）。
   * 預設關閉：前端還沒有裝備畫面，舊前端也不認得這種掉落物。前端做完、發 equip 功能旗標時一起打開。
   */
  equipDrops?: boolean;
}

export interface LootEntity {
  uid: string;
  defId: string;
  qty: number;
  x: number;
  z: number;
  ownerPid: number;
  ownerChar: string | null;
  ownerUntil: number;
  expiresAt: number;
  claimed: boolean;
  /** Stage 9.4c：裝備掉落（撿取時走 grantEquip：一件一格、背包滿了留在地上）；src＝掉落來源（寫進掉落紀錄） */
  eq?: boolean;
  src?: string;
}

interface PendingHit {
  at: number;
  castId: number;
  hitId: string;
  pid: number;
  skill: SkillDef | null;
  spec: HitSpec | null;
  targetNid: number;
  /** Stage 8.6R：施放時目標的「第幾條命」（deaths）。命中時不同＝目標已死亡或重生，視為失效（不打重生後的新個體） */
  targetLife?: number;
  /** 施放時的位置與朝向（範圍判定用） */
  x: number;
  z: number;
  yaw: number;
  /** Stage 8.6R：投射物放出的時間（伺服器時鐘；只有投射物命中才有） */
  releaseAt?: number;
  /** Stage 8.6：support＝輔助效果生效 */
  support?: SupportSkillTest;
  targetPid?: number;
}

/** Stage 8.6：一次施放的目標鎖定（不換目標） */
interface CastLock {
  pid: number;
  targetNid: number;
  targetPid: number;
  targeting: SkillTargeting;
  cancelled: boolean;
}

export interface CombatCounters {
  /** Stage 9.4c：掉了幾件裝備（equipDrops 開啟時才會有） */
  equipDropped?: number;
  attacksAccepted: number;
  attacksRejected: Record<string, number>;
  hitsResolved: number;
  duplicateHitsBlocked: number;
  kills: number;
  killsSettled: number;
  duplicateKillsBlocked: number;
  lootSpawned: number;
  lootPicked: number;
  lootPickRejected: Record<string, number>;
  monsterHits: number;
  playersDowned: number;
  hitsOnDeadTarget?: number;
  knockbacks?: number;
  /** Stage 8.5 技能位移次數、被地形或障礙物擋下的次數 */
  displacements?: number;
  /** Stage 8.6 指定目標：取消的施放、消失的投射物、輔助施放、治療、增益 */
  castsCancelled?: number;
  projectilesFizzled?: number;
  /** Stage 8.7R：客戶端送的朝向與伺服器決定的朝向差超過 20°（伺服器不採用客戶端方向） */
  clientYawIgnored?: number;
  /** Stage 8.7R3：因高度或視線打不到（施放、命中、怪物攻擊、Boss、選目標 × 原因） */
  reachBlocked?: Record<string, number>;
  /** Stage 8.7R3：怪物被拉回地圖活動區域的次數 */
  areaClamped?: number;
  /** Stage 8.6R：輔助效果生效時目標失效而落空 */
  supportFizzled?: number;
  /** Stage 8.6R：目標驗證失敗的細部原因 */
  targetRejectWhy?: Record<string, number>;
  supportCasts?: number;
  heals?: number;
  buffs?: number;
  dispBlocked?: number;
  /** 最近 8 次擊退距離（公尺；0＝依規則不推） */
  lastKnocks?: number[];
}

const STATE_CODE = new Map<string, number>(MON_STATES.map((s, i) => [s, i]));
const sameTuple = (a: readonly number[] | null, b: readonly number[]): boolean => !!a && a.length === b.length && a.every((v, i) => v === b[i]);

export interface CombatHost {
  readonly key: string;
  players(): Iterable<ServerPlayer>;
  get(pid: number): ServerPlayer | undefined;
  ground(x: number, z: number): number;
  /** Stage 8.4：地形判定（擊退不穿過障礙物）；沒有時不擊退 */
  terrainQuery?(): FieldTerrainQuery | undefined;
  /** Stage 8.7R3：會擋住攻擊視線的碰撞物；沒有＝只看地形高度與地形視線 */
  occluders?(): readonly Occluder[] | undefined;
}

/** 星隕落下距離：C 的畫面從目標上方 (−2.2, 9, −1.5) 落下（MpFieldCombat、A 的 fieldSkills 同一個值） */
const SKY_DROP_M = Math.hypot(2.2, 9, 1.5);

export class FieldCombat {
  readonly monsters: ServerMonster[] = [];
  readonly loot = new Map<string, LootEntity>();
  private readonly byNid = new Map<number, ServerMonster>();
  private readonly pending: PendingHit[] = [];
  /** 一段命中對同一目標只結算一次（castId＋hitId＋targetId）。Stage 8.6R：依施放分組，施放全部結算完就清掉（長時間運作不累積） */
  private readonly resolvedByCast = new Map<number, Set<string>>();
  /** Stage 8.6R 稽核：最近 128 筆命中當下的伺服器位置（測試、除錯；不送給用戶端） */
  readonly hitAudit: { c: number; h: string; t: number; at: number; px: number; pz: number; mx: number; mz: number; d: number; ms: 0 | 1 }[] = [];
  private wasResolved(castId: number, key: string): boolean {
    return this.resolvedByCast.get(castId)?.has(key) ?? false;
  }
  private markResolved(castId: number, key: string): void {
    let set = this.resolvedByCast.get(castId);
    if (!set) this.resolvedByCast.set(castId, (set = new Set()));
    set.add(key);
  }
  /** 施放已沒有任何待結算命中：釋放鎖定與去重紀錄 */
  private finishCast(castId: number): void {
    if (this.pending.some((x) => x.castId === castId)) return;
    this.locks.delete(castId);
    this.resolvedByCast.delete(castId);
  }
  /** Stage 8.6：施放中的目標鎖定 */
  private readonly locks = new Map<number, CastLock>();
  /** 測試用：允許不指定目標施放攻擊技能（只有舊的位移測試使用；正式伺服器一律 false） */
  allowUntargetedSkills = false;
  private events: CombatEvent[] = [];
  private castSeq = 0;
  private readonly host: CombatHost;
  private readonly store: CharacterStore;
  private readonly data: CombatData;
  private readonly rng: Rng;
  /** Claude A Stage 7.4 的連擊擊退衰減（第 1 下 100%、第 2 下 50%、之後 0；出手中不推；Boss ×0.25） */
  private readonly kb = new FieldKnockback();
  readonly counters: CombatCounters = { attacksAccepted: 0, attacksRejected: {}, hitsResolved: 0, duplicateHitsBlocked: 0, kills: 0, killsSettled: 0, duplicateKillsBlocked: 0, lootSpawned: 0, lootPicked: 0, lootPickRejected: {}, monsterHits: 0, playersDowned: 0 };
  /** 送背包更新給玩家（GameServer 提供） */
  onInventory: (p: ServerPlayer) => void = () => {};

  /** 戰鬥亂數種子（測試失敗時記錄，方便重現） */
  readonly seed: number;
  /** Stage 9.4c：裝備掉落（預設關閉）與它自己的亂數 */
  readonly equipDrops: boolean;
  private readonly equipRng: Rng;
  /** Stage 8.7 */
  readonly plan: "starsprout" | "junkyard_test";
  /** Stage 9.2b：正式垃圾場掉金幣 */
  readonly jyGoldDrops: boolean;
  readonly elements: ElementRules;
  readonly boss = new BossDirector();

  constructor(host: CombatHost, store: CharacterStore, seed: number = Date.now() >>> 0, opts: FieldCombatOptions = {}) {
    this.seed = seed;
    this.plan = opts.plan ?? "starsprout";
    this.equipDrops = opts.equipDrops === true;
    this.equipRng = createRng((seed ^ 0x9e3779b9) >>> 0);
    this.jyGoldDrops = opts.jyGoldDrops === true;
    this.elements = opts.elements ?? NEUTRAL_ELEMENT_RULES;
    this.host = host;
    this.store = store;
    this.data = loadCombatData();
    this.rng = createRng(seed);
    // 世界模式的規則（Lv1～4 被動、Lv5 以上主動）＝與客戶端 StarsproutGame（ws 模式）相同
    const reg = createMonsterRegistry({ legacyAggressive: false });
    // 與客戶端 StarsproutGame 相同的出生順序與兩個工廠 → instanceId 相同（star_dew_bobo#1…、windfeather_fox#1…）
    const boboFactory = new MonsterFactory(reg);
    const rigFactory = new MonsterFactory(reg);
    const z1 = ZONES.find((z) => z.id === "01")!;
    let nid = 1;
    const add = (ctl: MonsterController): void => {
      const p = ctl.instance.currentPosition;
      p.y = host.ground(p.x, p.z);
      const code = this.plan === "junkyard_test" ? JY_ANIM.find((a) => a.monsterId === ctl.instance.definition.monsterId)?.code : undefined;
      const m: ServerMonster = { nid: nid++, ctl, threat: new Map(), dmgBy: new Map(), lastSent: null, deaths: 0, settledDeath: 0, life: 0, aliveSeen: ctl.instance.isAlive, element: code ? jyAnimOf(code).element : "none", rank: ctl.instance.definition.rank ?? "normal", ...(code ? { code } : {}) };
      this.monsters.push(m);
      this.byNid.set(m.nid, m);
    };
    if (this.plan === "junkyard_test") {
      // Stage 8.7：星廢垃圾場獨立測試場景——M008～M014 用測試參數（不加進 A 的正式怪物定義），動作資料是 C 的交付值
      reg.addDefinitions(JY_ANIM.map((a) => jyDefinition(a, opts.jyOverrides)));
      for (const a of JY_ANIM) reg.addProfile(riggedProfile(jySpec(a)));
      const jyFactory = new MonsterFactory(reg);
      for (const [i, sp] of (opts.jySpawns ?? JY_SPAWNS).entries()) {
        const a = jyAnimOf(sp.code);
        add(jyFactory.create(a.monsterId, { x: sp.x, y: 0, z: sp.z }, { visual: false, brain: { seed: Math.round(sp.x * 31 + sp.z * 17) } }));
        const area = opts.jyAreas?.[i];
        if (area) this.monsters.at(-1)!.area = { ...area };
      }
      return;
    }
    for (const p of zoneSpawnPoints(z1.x, z1.z, z1.r, FIELD_TEST.boboCount)) {
      add(boboFactory.create("star_dew_bobo", { x: p.x, y: 0, z: p.z }, { visual: false, animationProfileId: BOBO_PROFILE_IDS.v38r }));
    }
    for (const { zoneId, spec } of FIELD_RIGGED_SPAWNS) {
      // 只有 GLB 已交付的怪物會出現（HQ／Lite 都要在清單上）；沒交付的區域保持空的
      if (!this.data.deliveredModels.has(spec.files.lite) || !this.data.deliveredModels.has(spec.files.hq)) continue;
      const zone = ZONES.find((z) => z.id === zoneId)!;
      for (const p of zoneSpawnPoints(zone.x, zone.z, zone.r * (zone.cap === 1 ? 0 : 0.75), zone.cap ?? 1)) {
        add(rigFactory.create(spec.monsterId, { x: p.x, y: 0, z: p.z }, { visual: false, brain: { seed: Math.round(p.x * 31 + p.z * 17) } }));
      }
    }
  }

  monster(nid: number): ServerMonster | undefined {
    return this.byNid.get(nid);
  }

  /** 玩家的戰鬥數值（伺服器端；攻速上限 160） */
  tuning(p: ServerPlayer): ReturnType<typeof combatTuningFromStats> & { attackSpeed: number } {
    // Stage 9.1：等級成長（生命、攻擊、防禦）由伺服器依角色等級計算
    // Stage 9.4c：再加上身上的裝備（基礎能力與攻擊 %／防禦 %／生命／攻速詞條；和單機同一個 applyEquipment）
    const b0 = baseStatsForLevel(p.cs.level);
    const b = p.cs.equip ? applyEquipment(b0, p.cs.equip) : b0;
    const s = { attack: b.attack, defense: b.defense, maxHp: b.maxHp, attackSpeed: clampAttackSpeed(b.attackSpeed) };
    return { ...combatTuningFromStats(s), attackSpeed: s.attackSpeed };
  }

  /** Stage 9.4b-2／9.4c：命中、暴擊、格擋機率＝戰鬥規則的基礎值（和 COMBAT_TEST_RULES 相同）＋裝備詞條；沒有裝備＝原本的固定值 */
  rates(p: ServerPlayer): CombatRates {
    return combatRates(p.cs.equip);
  }

  private reject(reason: string): { ok: false; err: string; why?: string } {
    this.counters.attacksRejected[reason] = (this.counters.attacksRejected[reason] ?? 0) + 1;
    return { ok: false, err: reason };
  }

  /** Stage 8.6R：目標驗證失敗＝A 的四個代碼（err）＋伺服器細部原因（why，只給除錯／測試） */
  private rejectTarget(err: TargetError, why: string): { ok: false; err: string; why: string } {
    this.counters.attacksRejected[err] = (this.counters.attacksRejected[err] ?? 0) + 1;
    this.counters.targetRejectWhy = this.counters.targetRejectWhy ?? {};
    this.counters.targetRejectWhy[why] = (this.counters.targetRejectWhy[why] ?? 0) + 1;
    return { ok: false, err, why };
  }

  private canAct(p: ServerPlayer, nowS: number): string | null {
    if (p.down || p.cs.hp <= 0) return "down";
    if (!p.connected) return "offline";
    if (nowS < p.cs.busyUntil - R.cooldownSlack) return "busy";
    return null;
  }

  // ---------------- Stage 8.7R3：高度與視線 ----------------
  private world(): ReachWorld {
    return { ground: (x, z) => this.host.ground(x, z), occluders: this.host.occluders?.() };
  }
  private reachTo(p: ServerPlayer, q: { x: number; z: number }, kind: ReachKind): ReachResult {
    const r = reachCheck(this.world(), { x: p.x, z: p.z }, q, kind);
    if (!r.ok) this.noteReach("casts", r.why);
    return r;
  }
  private noteReach(where: "casts" | "hits" | "monster" | "boss" | "acquire" | "support", why: string): void {
    const c = (this.counters.reachBlocked ??= {});
    const k = `${where}:${why}`;
    c[k] = (c[k] ?? 0) + 1;
  }
  /** 命中判斷的起點與類別：範圍以目標為中心（星隕）＝落點；其他＝施放者目前位置 */
  private hitOrigin(h: PendingHit, p: ServerPlayer): { x: number; z: number; kind: ReachKind } {
    const caster = { x: p.x, z: p.z };
    if (!h.skill) return { ...caster, kind: "melee" };
    if (h.skill.jumps) return { ...caster, kind: "jump" };
    if (h.skill.events.some((e) => e.kind === "projectile" && e.hit.id === h.hitId)) return { ...caster, kind: "ranged" };
    const spec = h.spec;
    if (spec && spec.shape.type === "circle" && spec.shape.center === "target") {
      const t = h.targetNid ? this.byNid.get(h.targetNid) : undefined;
      const dead = !!t && (!t.ctl.instance.isAlive || (h.targetLife !== undefined && t.life !== h.targetLife));
      const c = !t ? caster : dead ? { x: t.lastDeathX ?? t.ctl.instance.currentPosition.x, z: t.lastDeathZ ?? t.ctl.instance.currentPosition.z } : t.ctl.instance.currentPosition;
      return { x: c.x, z: c.z, kind: "area" };
    }
    return { ...caster, kind: spec?.single ? "melee" : "area" };
  }
  /** 沒有仇恨時找目標：由近到遠，選第一個打得到（同一層、沒被擋住）的玩家；偵測距離＋3 m 外照舊（交給 AI 的偵測距離判斷）。每 0.5 秒重新檢查 */
  private acquire(m: ServerMonster, candidates: readonly ServerPlayer[], nowS: number): ServerPlayer | null {
    if (candidates.length === 0) return null;
    const inst = m.ctl.instance;
    const cached = m.acq && nowS - m.acq.at < 0.5 ? candidates.find((c) => c.pid === m.acq!.pid) : undefined;
    if (m.acq && nowS - m.acq.at < 0.5) return m.acq.pid === 0 ? null : (cached ?? null);
    const sorted = [...candidates].map((c) => ({ c, d: Math.hypot(c.x - inst.currentPosition.x, c.z - inst.currentPosition.z) })).sort((a, b) => a.d - b.d);
    let pick: ServerPlayer | null = null;
    const checkM = inst.definition.aggroRange + ACQUIRE_MARGIN_M;
    for (const { c, d } of sorted) {
      if (d > checkM) {
        pick = c;
        break;
      }
      const rc = reachCheck(this.world(), inst.currentPosition, { x: c.x, z: c.z }, "monster");
      if (rc.ok) {
        pick = c;
        break;
      }
      this.noteReach("acquire", rc.why);
    }
    m.acq = { at: nowS, pid: pick?.pid ?? 0 };
    return pick;
  }

  private distToBody(p: ServerPlayer, m: ServerMonster): number {
    const q = m.ctl.instance.currentPosition;
    return Math.hypot(q.x - p.x, q.z - p.z) - (m.ctl.instance.definition.bodyRadius ?? 0);
  }

  // ---------------- 玩家普通攻擊 ----------------
  attack(p: ServerPlayer, targetNid: number, nowS: number): { ok: true; castId: number; hitAt: number } | { ok: false; err: string; why?: string } {
    const why = this.canAct(p, nowS);
    if (why) return this.reject(why);
    // A 規格 §3：普通攻擊（enemy_single）也照同一流程：目標驗證先做
    void BASIC_ATTACK_TARGET_TYPE;
    if (!targetNid) return this.rejectTarget("no_target", "no_target");
    const m = this.byNid.get(targetNid);
    if (!m) return this.rejectTarget("target_dead", "monster_missing");
    if (!m.ctl.instance.isAlive) return this.rejectTarget("target_dead", "monster_dead");
    if (this.distToBody(p, m) > R.attackRange + R.latencySlack) return this.rejectTarget("out_of_range", "out_of_range");
    // Stage 8.7R3：高度與視線（伺服器地形）；擋住時照 Target Lock 回 out_of_range，細部原因在 why
    const rc = this.reachTo(p, m.ctl.instance.currentPosition, "melee");
    if (!rc.ok) return this.rejectTarget("out_of_range", reachWhy(rc.why));
    if (nowS < p.cs.nextAtk - R.cooldownSlack) return this.reject("cooldown");
    const t = this.tuning(p);
    const rate = attackPlaybackRate(t.attackSpeed);
    const hitDelay = ANIM_TIMING.attack.hit / rate;
    p.cs.nextAtk = nowS + t.attackInterval;
    p.cs.busyUntil = nowS + t.attackInterval;
    const castId = ++this.castSeq;
    const q = m.ctl.instance.currentPosition;
    const yaw = Math.atan2(q.x - p.x, q.z - p.z);
    p.state.yaw = yaw;
    p.act = ANIM.Attack;
    p.actSeq++;
    this.counters.attacksAccepted++;
    this.addThreat(m, p.pid, 1);
    this.emit({ k: "cast", c: castId, p: p.pid, s: "attack", t: targetNid, x: toCm(p.x), z: toCm(p.z), y: toMrad(yaw), st: Date.now(), r: Math.round(rate * 1000), dur: Math.round(t.attackInterval * 1000) });
    this.pending.push({ at: nowS + hitDelay, castId, hitId: "a", pid: p.pid, skill: null, spec: null, targetNid, x: p.x, z: p.z, yaw });
    this.pending.push({ at: nowS + t.attackInterval, castId, hitId: "__end", pid: p.pid, skill: null, spec: null, targetNid: 0, x: p.x, z: p.z, yaw });
    return { ok: true, castId, hitAt: hitDelay };
  }

  // ---------------- 技能（Claude C 的展示技能資料；技能不代表正式職業技能） ----------------
  skill(p: ServerPlayer, skillId: string, ref: TargetRef | number, yawMrad: number | null, nowS: number): { ok: true; castId: number; hits: number; duration: number } | { ok: false; err: string; why?: string; cdUntil?: number } {
    const tref: TargetRef = typeof ref === "number" ? { nid: ref, pid: 0 } : ref;
    const why = this.canAct(p, nowS);
    if (why) return this.reject(why);
    const support = SUPPORT_SKILLS_TEST[skillId];
    if (support) return this.supportSkill(p, support, tref, nowS);
    const def = skillById(skillId);
    if (!def) return this.reject("unknown_skill");
    if (def.weapon !== p.appearance.weapon) return this.reject("wrong_weapon");
    // Stage 8.6R：目標驗證＝A 的 Target Lock v1 §3（順序與代碼相同），之後才看冷卻、魔力
    const tg: SkillTargeting = targetingOf(def.id) ?? { type: "enemy_front", mpCost: 0 };
    let target: ServerMonster | undefined;
    if (tg.type === "self_area" || tg.type === "self") {
      // 不需要目標；鎖定的敵人只用來決定面向（A：target＝鎖定的敵人或 null；不會因目標失敗）
      const m = tref.nid ? this.byNid.get(tref.nid) : undefined;
      target = m && m.ctl.instance.isAlive && !tref.pid ? m : undefined;
    } else if (needsEnemy(tg.type)) {
      if (!tref.nid && !tref.pid && !this.allowUntargetedSkills) return this.rejectTarget("no_target", "no_target");
      if (tref.pid) return this.rejectTarget("invalid_target", tref.pid === p.pid ? "self_for_enemy_skill" : "ally_for_enemy_skill");
      if (tref.nid) {
        const m = this.byNid.get(tref.nid);
        if (!m) return this.rejectTarget("target_dead", "monster_missing");
        if (!m.ctl.instance.isAlive) return this.rejectTarget("target_dead", "monster_dead");
        if (this.distToBody(p, m) > def.range + R.latencySlack) return this.rejectTarget("out_of_range", "out_of_range");
        const rc = this.reachTo(p, m.ctl.instance.currentPosition, castReachKind(def, tg));
        if (!rc.ok) return this.rejectTarget("out_of_range", reachWhy(rc.why));
        target = m;
      }
    } else return this.rejectTarget("invalid_target", "unsupported_target_type");
    const targetNid = target?.nid ?? 0;
    const cdUntil = p.cs.cds.get(def.id) ?? 0;
    if (nowS < cdUntil - R.cooldownSlack) return { ...this.reject("skill_cooldown"), cdUntil };
    if (p.cs.mp < tg.mpCost) return this.reject("no_mp");
    const clip = this.data.clips[p.gender][def.clip];
    if (!clip) return this.reject("no_clip");
    const t = this.tuning(p);
    const rate = skillRate(def.aspdScaled, t.attackSpeed);
    // Stage 8.7R：方向由伺服器決定——有目標一律面向目標（伺服器位置）；沒有目標（旋風斬）用伺服器記錄的目前朝向。
    // 客戶端送的 y 不採用（只有舊的位移測試 allowUntargetedSkills 模式沿用，正式伺服器不開）
    let yaw = p.yaw;
    if (target) {
      const q = target.ctl.instance.currentPosition;
      yaw = Math.atan2(q.x - p.x, q.z - p.z);
    } else if (this.allowUntargetedSkills && yawMrad !== null && Number.isFinite(yawMrad)) yaw = yawMrad / 1000;
    if (yawMrad !== null && Number.isFinite(yawMrad) && Math.abs(Math.atan2(Math.sin(yawMrad / 1000 - yaw), Math.cos(yawMrad / 1000 - yaw))) > 0.35) this.counters.clientYawIgnored = (this.counters.clientYawIgnored ?? 0) + 1;
    p.state.yaw = yaw;
    p.act = ANIM.Attack;
    p.actSeq++;
    // 用 C 的 SkillTimeline 算出每段命中（含頓幀）的實際時間；投射物＝放出時間＋飛行距離／速度
    const tl = new SkillTimeline(def, clip, rate);
    const castId = ++this.castSeq;
    let el = 0;
    let n = 0;
    const step = 1 / 240;
    // 技能位移（根運動）取樣：[實際秒, 前進距離]（頓幀期間時間軸暫停，位移也跟著停）
    const fwd: number[] = [0, 0];
    let nextSample = DISP.sampleStep;
    while (!tl.done && el < 12) {
      el += step;
      if (el >= nextSample - 1e-9) {
        fwd.push(el, tl.rootMotion().forward);
        nextSample += DISP.sampleStep;
      }
      for (const fe of tl.advance(step)) {
        if (fe.event.kind === "hit") {
          this.pending.push({ at: nowS + el, castId, hitId: fe.event.hit.id, pid: p.pid, skill: def, spec: fe.event.hit, targetNid, targetLife: target?.life, x: p.x, z: p.z, yaw });
          tl.hitstop(fe.event.hit.hitstopMs);
          n++;
        } else if (fe.event.kind === "projectile") {
          const q = target?.ctl.instance.currentPosition;
          // 飛行距離：一般投射物＝施放者到目標；從天而降（星隕）＝與畫面相同的高空落點距離（C 的落下起點：目標上方 (−2.2, 9, −1.5)）
          const dist = fe.event.from === "sky" ? SKY_DROP_M : q ? Math.min(fe.event.maxRange, Math.hypot(q.x - p.x, q.z - p.z)) : fe.event.maxRange;
          // Stage 8.6R（A §7）：放出前目標失效也不取消——照常放出，命中時找不到目標就落空（不換目標）
          this.pending.push({ at: nowS + el + dist / fe.event.speed, releaseAt: nowS + el, castId, hitId: fe.event.hit.id, pid: p.pid, skill: def, spec: fe.event.hit, targetNid, targetLife: target?.life, x: p.x, z: p.z, yaw });
          n++;
        }
      }
    }
    const duration = el;
    fwd.push(el, tl.rootMotion().forward);
    const disp = this.planDisplacement(p, def.id, castId, yaw, fwd, nowS);
    p.cs.cds.set(def.id, nowS + Math.max(def.cooldown, 0));
    if (tg.mpCost > 0) {
      p.cs.mp -= tg.mpCost;
      p.cs.statsDirty = true;
    }
    this.locks.set(castId, { pid: p.pid, targetNid, targetPid: 0, targeting: tg, cancelled: false });
    p.cs.busyUntil = nowS + duration;
    p.cs.nextAtk = Math.max(p.cs.nextAtk, nowS + duration);
    this.counters.attacksAccepted++;
    if (target) this.addThreat(target, p.pid, 1);
    const ctr = tg.type === "enemy_area" && target ? target.ctl.instance.currentPosition : tg.type === "self_area" ? { x: p.x, z: p.z } : target ? target.ctl.instance.currentPosition : null;
    this.emit({ k: "cast", c: castId, p: p.pid, s: def.id, t: targetNid, ...(ctr ? { cx: toCm(ctr.x), cz: toCm(ctr.z) } : {}), x: toCm(p.x), z: toCm(p.z), y: toMrad(yaw), st: Date.now(), r: Math.round(rate * 1000), dur: Math.round(duration * 1000), cd: Math.round(Math.max(def.cooldown, 0) * 1000), ...(disp ? { ex: toCm(disp.ex), ez: toCm(disp.ez), md: Math.round(disp.dur * 1000) } : {}) });
    this.pending.push({ at: nowS + duration, castId, hitId: "__end", pid: p.pid, skill: def, spec: null, targetNid: 0, x: p.x, z: p.z, yaw });
    return { ok: true, castId, hits: n, duration };
  }

  /**
   * Stage 8.6：輔助技能（測試替身 test_heal／test_guard）。驗證順序與攻擊技能相同：
   * 狀態 → 冷卻 → 目標類型（玩家／自己）→ 目標存在、在同一張地圖、在線、未倒地 → 距離 → MP；全部通過才扣 MP、進冷卻。
   */
  private supportSkill(p: ServerPlayer, s: SupportSkillTest, ref: TargetRef, nowS: number): { ok: true; castId: number; hits: number; duration: number } | { ok: false; err: string; why?: string; cdUntil?: number } {
    // A §3＋§6.6：ally_single 目標必須是同地圖的友方玩家（allowSelf 時可以是自己）；self 不需要目標
    const tg = s.targeting;
    let target: ServerPlayer | undefined;
    if (tg.type === "self") {
      if (ref.nid) return this.rejectTarget("invalid_target", "monster_for_self_skill");
      if (ref.pid && ref.pid !== p.pid) return this.rejectTarget("invalid_target", "ally_for_self_skill");
      target = p;
    } else {
      if (ref.nid) return this.rejectTarget("invalid_target", "monster_for_ally_skill");
      if (!ref.pid) return this.rejectTarget("no_target", "no_target");
      if (ref.pid === p.pid && !tg.allowSelf) return this.rejectTarget("invalid_target", "self_not_allowed");
      target = this.host.get(ref.pid);
      if (!target) return this.rejectTarget("target_dead", "player_not_here"); // 不存在或不在同一張地圖（房間）
      if (!target.connected) return this.rejectTarget("target_dead", "player_offline");
      if (target.down || target.cs.hp <= 0) return this.rejectTarget("target_dead", "player_down");
      if (target !== p && Math.hypot(target.x - p.x, target.z - p.z) > s.range + R.latencySlack) return this.rejectTarget("out_of_range", "out_of_range");
      // Stage 8.8：輔助技能也不能跨樓層、穿牆（斜坡、階梯算同一層）
      if (target !== p) {
        const rc = this.reachTo(p, { x: target.x, z: target.z }, "support");
        if (!rc.ok) return this.rejectTarget("out_of_range", reachWhy(rc.why));
      }
    }
    const cdUntil = p.cs.cds.get(s.id) ?? 0;
    if (nowS < cdUntil - R.cooldownSlack) return { ...this.reject("skill_cooldown"), cdUntil };
    if (p.cs.mp < tg.mpCost) return this.reject("no_mp");
    const base = supportBase(s);
    const clip = this.data.clips[p.gender][base.clip];
    if (!clip) return this.reject("no_clip");
    // 生效時間＝借用動作的放出標記；施放時間＝動作長度
    const tl = new SkillTimeline(base, clip, 1);
    let el = 0;
    let release = -1;
    while (!tl.done && el < 12) {
      el += 1 / 240;
      for (const fe of tl.advance(1 / 240)) if (fe.event.kind === "projectile" && release < 0) release = el;
    }
    if (release < 0) release = el * 0.5;
    const castId = ++this.castSeq;
    p.cs.cds.set(s.id, nowS + s.cooldown);
    p.cs.mp -= tg.mpCost;
    p.cs.statsDirty = true;
    p.cs.busyUntil = nowS + el;
    p.cs.nextAtk = Math.max(p.cs.nextAtk, nowS + el);
    const yaw = target === p ? p.yaw : Math.atan2(target.x - p.x, target.z - p.z);
    p.state.yaw = yaw;
    p.act = ANIM.Attack;
    p.actSeq++;
    this.locks.set(castId, { pid: p.pid, targetNid: 0, targetPid: target.pid, targeting: tg, cancelled: false });
    this.emit({ k: "cast", c: castId, p: p.pid, s: s.id, t: 0, tp: target.pid, x: toCm(p.x), z: toCm(p.z), y: toMrad(yaw), st: Date.now(), r: 1000, dur: Math.round(el * 1000), cd: Math.round(s.cooldown * 1000) });
    this.pending.push({ at: nowS + release, castId, hitId: "effect", pid: p.pid, skill: null, spec: null, targetNid: 0, x: p.x, z: p.z, yaw, support: s, targetPid: target.pid });
    this.pending.push({ at: nowS + el, castId, hitId: "__end", pid: p.pid, skill: null, spec: null, targetNid: 0, x: p.x, z: p.z, yaw });
    this.counters.supportCasts = (this.counters.supportCasts ?? 0) + 1;
    return { ok: true, castId, hits: 1, duration: el };
  }

  /** 輔助效果生效：目標仍在同一張地圖、在線、未倒地、在距離內才套用；否則取消（不換目標） */
  private resolveSupport(h: PendingHit, p: ServerPlayer, nowS: number): void {
    const s = h.support!;
    const key = `${h.castId}|effect|p${h.targetPid}`;
    if (this.wasResolved(h.castId, key)) {
      this.counters.duplicateHitsBlocked++;
      return;
    }
    this.markResolved(h.castId, key);
    const t = h.targetPid ? this.host.get(h.targetPid) : undefined;
    // A §7：已施放的照常播完；生效時目標失效 → 效果落空（不換目標、不退還 MP／冷卻）
    let lost: 0 | 1 | 2 | 3 | 4 = !t ? 1 : !t.connected ? 2 : t.down || t.cs.hp <= 0 ? 3 : t !== p && Math.hypot(t.x - p.x, t.z - p.z) > s.range + R.latencySlack + R.impactSlack ? 4 : 0;
    // Stage 8.8：生效時再看高度與視線（施放後目標走到別的樓層或牆後 → 落空，mr＝4）
    if (!lost && t && t !== p) {
      const rc = reachCheck(this.world(), { x: p.x, z: p.z }, { x: t.x, z: t.z }, "support");
      if (!rc.ok) {
        this.noteReach("support", rc.why);
        lost = 4;
      }
    }
    if (lost) {
      this.counters.supportFizzled = (this.counters.supportFizzled ?? 0) + 1;
      if (s.effect.kind === "heal") this.emit({ k: "heal", c: h.castId, p: p.pid, t: h.targetPid ?? 0, n: 0, hp: t?.cs.hp ?? 0, ms: 1, mr: lost as 1 | 2 | 3 | 4 });
      else this.emit({ k: "buff", c: h.castId, p: p.pid, t: h.targetPid ?? 0, id: "guard", dur: 0, ms: 1, mr: lost as 1 | 2 | 3 | 4 });
      return;
    }
    if (!t) return;
    if (s.effect.kind === "heal") {
      const before = t.cs.hp;
      t.cs.hp = Math.min(t.cs.maxHp, t.cs.hp + s.effect.amount);
      t.cs.statsDirty = true;
      this.counters.heals = (this.counters.heals ?? 0) + 1;
      this.emit({ k: "heal", c: h.castId, p: p.pid, t: t.pid, n: t.cs.hp - before, hp: t.cs.hp });
    } else {
      t.cs.buffs.set("guard", { until: nowS + s.effect.seconds, damageTakenMul: s.effect.damageTakenMul, from: p.pid });
      this.counters.buffs = (this.counters.buffs ?? 0) + 1;
      this.emit({ k: "buff", c: h.castId, p: p.pid, t: t.pid, id: "guard", dur: Math.round(s.effect.seconds * 1000) });
    }
  }

  /**
   * Stage 8.5 技能位移：起點＝伺服器位置、方向＝施放朝向、距離＝根運動×測試倍率（上限 DISP.maxDistance）。
   * 每段都用 A 的 FieldTerrainQuery.clampMove（每 5 cm 檢查地形與碰撞物）；一旦被擋住就停在擋住前的點，之後不再前進（不滑行、不穿牆）。
   * 路徑在施放時就整條算好 → 所有玩家收到同一個終點，伺服器每 tick 依時間取點。
   */
  private planDisplacement(p: ServerPlayer, skillId: string, castId: number, yaw: number, fwd: number[], nowS: number): SkillDisplacement | null {
    if (!DISP.enabled) return null;
    const tq = this.host.terrainQuery?.();
    if (!tq) return null;
    const scale = DISP.scale[skillId] ?? DISP.defaultScale;
    const total = Math.min(DISP.maxDistance, Math.max(0, (fwd[fwd.length - 1] ?? 0) * scale));
    if (total < DISP.minDistance) return null;
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    const sx = p.x;
    const sz = p.z;
    const r = PLAYER_RADIUS * 0.9;
    const path: number[] = [0, sx, sz];
    let cx = sx;
    let cz = sz;
    let blocked = false;
    let endT = 0;
    for (let i = 2; i < fwd.length; i += 2) {
      const t = fwd[i]!;
      const f = Math.min(DISP.maxDistance, Math.max(0, fwd[i + 1]! * scale));
      if (!blocked) {
        const want = { x: sx + dx * f, z: sz + dz * f };
        const got = tq.clampMove({ x: cx, z: cz }, want, r);
        if (Math.hypot(got.x - want.x, got.z - want.z) > 0.005) blocked = true;
        if (Math.hypot(got.x - cx, got.z - cz) > 1e-4) endT = t;
        cx = got.x;
        cz = got.z;
      }
      path.push(t, cx, cz);
    }
    const moved = Math.hypot(cx - sx, cz - sz);
    if (blocked) {
      this.counters.dispBlocked = (this.counters.dispBlocked ?? 0) + 1;
      p.noteAudit("dispBlocked", `${skillId} ${Math.hypot(cx - sx, cz - sz).toFixed(2)}/${total.toFixed(2)}m end ${cx.toFixed(2)},${cz.toFixed(2)}`);
    }
    if (moved < DISP.minDistance) return null;
    // 終點之後的取樣點都相同：路徑截到最後一次移動
    let cut = path.length;
    while (cut > 6 && path[cut - 3]! > endT + 1e-9) cut -= 3;
    const d: SkillDisplacement = { castId, skill: skillId, t0: nowS, path: path.slice(0, cut), sx, sz, ex: cx, ez: cz, dur: path[cut - 3]! };
    p.disp = d;
    this.counters.displacements = (this.counters.displacements ?? 0) + 1;
    return d;
  }

  /** 命中範圍內的怪物（技能範圍判定用；單體或普通攻擊只打目標） */
  private targetsFor(h: PendingHit): ServerMonster[] {
    const tgtAny = h.targetNid ? this.byNid.get(h.targetNid) : undefined;
    // 同一個目標（同一條命）才算；重生後的新個體不是這次施放的目標
    if (tgtAny) this.syncLife(tgtAny);
    const tgt = tgtAny && (h.targetLife === undefined || tgtAny.life === h.targetLife) ? tgtAny : undefined;
    const spec = h.spec;
    const type = this.locks.get(h.castId)?.targeting.type;
    // A §2／§6.4：enemy_single（魔法彈、普通攻擊）只結算指定目標，途中或附近其他怪物不受影響
    if (!spec || spec.single || type === "enemy_single") return tgt ? [tgt] : [];
    const p = this.host.get(h.pid);
    const cx = p?.x ?? h.x;
    const cz = p?.z ?? h.z;
    const out: ServerMonster[] = [];
    for (const m of this.monsters) {
      if (!m.ctl.instance.isAlive) continue;
      const q = m.ctl.instance.currentPosition;
      const br = m.ctl.instance.definition.bodyRadius ?? 0;
      if (spec.shape.type === "circle") {
        // 以目標為中心（星隕）：命中時目標的伺服器位置（A §6.3）；目標已死亡＝死亡時的最後位置（A §7）
        const dead = !!tgtAny && (!tgtAny.ctl.instance.isAlive || (h.targetLife !== undefined && tgtAny.life !== h.targetLife));
        const tc = !tgtAny ? null : dead ? { x: tgtAny.lastDeathX ?? tgtAny.ctl.instance.currentPosition.x, z: tgtAny.lastDeathZ ?? tgtAny.ctl.instance.currentPosition.z } : tgtAny.ctl.instance.currentPosition;
        const ox = spec.shape.center === "target" && tc ? tc.x : cx;
        const oz = spec.shape.center === "target" && tc ? tc.z : cz;
        if (Math.hypot(q.x - ox, q.z - oz) - br <= spec.shape.radius + R.latencySlack) out.push(m);
      } else {
        const d = Math.hypot(q.x - cx, q.z - cz);
        if (d - br > spec.shape.radius + R.latencySlack) continue;
        const ang = Math.atan2(q.x - cx, q.z - cz);
        const diff = Math.abs(Math.atan2(Math.sin(ang - h.yaw), Math.cos(ang - h.yaw)));
        if (d < 0.6 || diff <= (spec.shape.angleDeg * Math.PI) / 360) out.push(m);
      }
    }
    // 投射物（有目標）一定打得到目標本身
    if (tgt && tgt.ctl.instance.isAlive && !out.includes(tgt) && h.skill?.events.some((e) => e.kind === "projectile" && e.hit.id === h.hitId)) out.push(tgt);
    return out;
  }

  /** 這一下結算完後，若動作已結束且沒有剩下的命中，就清除鎖定（避免記憶體累積） */
  private releaseLockLater(castId: number): void {
    queueMicrotask(() => {
      this.finishCast(castId);
    });
  }

  /** 中斷一次施放剩下的命中（A §7：只有施放者倒地／離開地圖才中斷；只送一次 cancel；不換目標、不退 MP、冷卻照算，因為施放本身合法） */
  private cancelCast(castId: number, pid: number, why: string): void {
    const lk = this.locks.get(castId);
    if (lk?.cancelled) return;
    if (lk) lk.cancelled = true;
    this.counters.castsCancelled = (this.counters.castsCancelled ?? 0) + 1;
    this.emit({ k: "cancel", c: castId, p: pid, why });
  }

  private resolveHit(h: PendingHit, nowS: number): void {
    const p = this.host.get(h.pid);
    if (h.hitId === "__end") {
      // 動作結束；投射物可能還在飛（星隕、遠距離魔法彈）→ 鎖定保留到最後一下命中結算完
      this.finishCast(h.castId);
      this.emit({ k: "end", c: h.castId, p: h.pid });
      return;
    }
    this.releaseLockLater(h.castId);
    const lk = this.locks.get(h.castId);
    if (lk?.cancelled) return;
    // 施放者倒地或離開地圖：之後的命中取消。
    // 斷線（保留期間內）不取消：已送出的攻擊照常結算（Stage 8.2 已驗收的規則，重連後狀態一致）
    if (!p || p.down) {
      if (lk) this.cancelCast(h.castId, h.pid, !p ? "caster_left" : "caster_down");
      return;
    }
    if (h.support) return this.resolveSupport(h, p, nowS);
    const tgt = h.targetNid ? this.byNid.get(h.targetNid) : undefined;
    if (tgt) this.syncLife(tgt);
    const targetOk = !!tgt && tgt.ctl.instance.isAlive && (h.targetLife === undefined || tgt.life === h.targetLife);
    // A §7：後續命中找不到目標就落空——enemy_single 的投射物消失（不打途中或附近其他怪物）
    const isProjectile = !!h.skill?.events.some((e) => e.kind === "projectile" && e.hit.id === h.hitId);
    if (h.targetNid && !targetOk && (lk?.targeting.type === "enemy_single" || (isProjectile && lk?.targeting.type !== "enemy_area"))) {
      this.counters.projectilesFizzled = (this.counters.projectilesFizzled ?? 0) + 1;
      const key = `${h.castId}|${h.hitId}|${h.targetNid}`;
      if (!this.wasResolved(h.castId, key)) {
        this.markResolved(h.castId, key);
        this.emit({ k: "hit", c: h.castId, h: h.hitId, p: p.pid, t: h.targetNid, d: 0, cr: 0, ms: 1, mr: 2, hp: tgt?.ctl.instance.currentHp ?? 0, kl: 0 });
      }
      return;
    }
    const list = this.targetsFor(h);
    const t = this.tuning(p);
    for (const m of list) {
      const key = `${h.castId}|${h.hitId}|${m.nid}`;
      if (this.wasResolved(h.castId, key)) {
        this.counters.duplicateHitsBlocked++;
        continue;
      }
      this.markResolved(h.castId, key);
      // 命中時目標已經死亡（被別人先打倒）：不結算、不送傷害
      if (!m.ctl.instance.isAlive) {
        this.counters.hitsOnDeadTarget = (this.counters.hitsOnDeadTarget ?? 0) + 1;
        continue;
      }
      // Stage 8.7R3：命中時用「當下」的伺服器位置再判斷高度與視線（範圍技能從範圍中心判斷）
      {
        const o = this.hitOrigin(h, p);
        const rc = reachCheck(this.world(), o, m.ctl.instance.currentPosition, o.kind);
        if (!rc.ok) {
          this.noteReach("hits", rc.why);
          // 指定的目標才送「打不到」；範圍內其他怪物照「不在範圍」處理（不送事件）
          if (m.nid === h.targetNid) this.emit({ k: "hit", c: h.castId, h: h.hitId, p: p.pid, t: m.nid, d: 0, cr: 0, ms: 1, mr: 3, bl: rc.why === "height" ? 1 : 2, hp: m.ctl.instance.currentHp, kl: 0 });
          continue;
        }
      }
      // 普通攻擊、單體近戰技能：命中時再確認距離（目標跑掉就揮空，不改打別隻）
      const meleeSingle = !h.skill || (!!h.spec?.single && !h.skill.events.some((e) => e.kind === "projectile" && e.hit.id === h.hitId));
      const reach = h.skill ? h.skill.range : R.attackRange;
      if (meleeSingle && this.distToBody(p, m) > reach + R.impactSlack + R.latencySlack) {
        this.emit({ k: "hit", c: h.castId, h: h.hitId, p: p.pid, t: m.nid, d: 0, cr: 0, ms: 1, mr: 3, hp: m.ctl.instance.currentHp, kl: 0 });
        continue;
      }
      const rates = this.rates(p);
      const miss = !h.spec?.forceCrit && this.rng.next() > rates.hit;
      const crit = !miss && (!!h.spec?.forceCrit || this.rng.next() < rates.crit);
      const mult = h.spec?.mult ?? 1;
      // Stage 8.7：屬性判定（預設規則倍率 1.0＝不改變傷害；玩家目前沒有屬性）
      const er = this.elements.resolve(p.cs.element ?? "none", m.element);
      const dmg = miss ? 0 : applyElement(Math.max(1, Math.round(t.attackDamage * mult * (crit ? R.critMult : 1))), er);
      const inst = m.ctl.instance;
      let killed = false;
      if (dmg > 0) {
        const r = inst.receiveDamage(dmg, nowS, "normal");
        killed = r.killed;
        if (r.applied) {
          m.dmgBy.set(p.pid, (m.dmgBy.get(p.pid) ?? 0) + dmg);
          this.addThreat(m, p.pid, dmg);
        }
      }
      this.counters.hitsResolved++;
      // Stage 8.6R 稽核：命中當下的施放者／怪物位置（伺服器判定用的值；最近 128 筆）
      {
        const mq = inst.currentPosition;
        this.hitAudit.push({ c: h.castId, h: h.hitId, t: m.nid, at: +nowS.toFixed(3), px: +p.x.toFixed(2), pz: +p.z.toFixed(2), mx: +mq.x.toFixed(2), mz: +mq.z.toFixed(2), d: dmg, ms: miss ? 1 : 0 });
        if (this.hitAudit.length > 128) this.hitAudit.shift();
      }
      this.emit({ k: "hit", c: h.castId, h: h.hitId, p: p.pid, t: m.nid, d: dmg, cr: crit ? 1 : 0, ms: miss ? 1 : 0, ...(miss ? { mr: 1 as const } : {}), hp: inst.currentHp, kl: killed ? 1 : 0, ...(!miss && er.rel !== 0 ? { el: er.rel } : {}) });
      // 普通攻擊的輕微擊退（與單機 Stage 7.4 相同規則；位置由伺服器決定，客戶端用插值顯示）
      if (!h.skill && dmg > 0 && !killed) this.knock(m, p, nowS);
      if (killed) {
        this.kb.reset(inst.instanceId);
        this.onKilled(m, p, nowS);
      }
    }
  }

  private knock(m: ServerMonster, p: ServerPlayer, nowS: number): void {
    const tq = this.host.terrainQuery?.();
    if (!tq) return;
    const inst = m.ctl.instance;
    const ip = inst.currentPosition;
    const k = this.kb.distance(inst.instanceId, nowS, { attacking: inst.currentState === "attack", boss: inst.definition.rank === "boss" });
    const log = (this.counters.lastKnocks ??= []);
    log.push(+k.toFixed(4));
    if (log.length > 8) log.shift();
    if (k <= 0) return;
    const dx = ip.x - p.x;
    const dz = ip.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const to = tq.clampMove({ x: ip.x, z: ip.z }, { x: ip.x + (dx / d) * k, z: ip.z + (dz / d) * k }, inst.definition.bodyRadius ?? 0.5);
    ip.x = to.x;
    ip.z = to.z;
    this.counters.knockbacks = (this.counters.knockbacks ?? 0) + 1;
  }

  /**
   * Stage 8.6R 診斷／測試：一次施放目前的階段。windup＝投射物還沒放出；released＝已放出、還有命中沒結算；done＝都結算完了。
   * 也回報伺服器內部是否還留著這次施放的鎖定或待結算命中（狀態一致性檢查用）。
   */
  castPhase(castId: number, nowS: number): { phase: "windup" | "released" | "done"; pending: number; locked: boolean } {
    const ps = this.pending.filter((h) => h.castId === castId);
    const proj = ps.filter((h) => h.releaseAt !== undefined);
    const phase = ps.length === 0 ? "done" : proj.length && proj.every((h) => h.releaseAt! > nowS) ? "windup" : "released";
    return { phase, pending: ps.length, locked: this.locks.has(castId) };
  }
  /** Stage 8.7R：長時間運作的累積檢查（每項都應該有上限或回到 0） */
  internalSizes(): Record<string, number> {
    let threat = 0;
    let dmgBy = 0;
    for (const m of this.monsters) {
      threat += m.threat.size;
      dmgBy += m.dmgBy.size;
    }
    let buffs = 0;
    for (const p of this.host.players()) buffs += p.cs.buffs.size;
    return { pending: this.pending.length, locks: this.locks.size, resolvedCasts: this.resolvedByCast.size, events: this.events.length, loot: this.loot.size, bossActive: this.boss.activeCasts().length, bossLog: this.boss.log.length, hitAudit: this.hitAudit.length, threat, dmgBy, buffs };
  }

  /** Stage 8.6R 診斷：伺服器內部還留著的鎖定與待結算命中數（施放全部結束後應為 0） */
  internalState(): { locks: number; pending: number; resolvedKeys: number; casts: number } {
    return { locks: this.locks.size, pending: this.pending.length, resolvedKeys: [...this.resolvedByCast.values()].reduce((a, x) => a + x.size, 0), casts: this.resolvedByCast.size };
  }

  /** Stage 8.6R：偵測「活→死」（玩家打死、其他原因都算），記下第幾條命與死亡位置 */
  private syncLife(m: ServerMonster): void {
    const alive = m.ctl.instance.isAlive;
    if (m.aliveSeen && !alive) {
      m.life++;
      const dp = m.ctl.instance.currentPosition;
      m.lastDeathX = dp.x;
      m.lastDeathZ = dp.z;
    }
    m.aliveSeen = alive;
  }

  private addThreat(m: ServerMonster, pid: number, v: number): void {
    m.threat.set(pid, (m.threat.get(pid) ?? 0) + v);
  }

  // ---------------- 擊殺：每次死亡只結算一次 ----------------
  private onKilled(m: ServerMonster, killer: ServerPlayer, _nowS: number): void {
    this.counters.kills++;
    this.syncLife(m);
    m.deaths++;
    if (m.settledDeath >= m.deaths) {
      this.counters.duplicateKillsBlocked++;
      return;
    }
    m.settledDeath = m.deaths;
    this.counters.killsSettled++;
    const inst = m.ctl.instance;
    const def = inst.definition;
    const q = { x: inst.currentPosition.x, z: inst.currentPosition.z };
    this.emit({ k: "die", m: m.nid, by: killer.pid, l: m.life });
    // 經驗（測試設定：造成過傷害且在 30 m 內的玩家各得全額）
    const exp = def.experience ?? 0;
    for (const [pid] of m.dmgBy) {
      const pl = this.host.get(pid);
      if (!pl || Math.hypot(pl.x - q.x, pl.z - q.z) > R.expContributorRange || exp <= 0) continue;
      const prog = { level: pl.cs.level, exp: pl.cs.exp };
      const ups = gainExp(prog, exp);
      pl.cs.level = prog.level;
      pl.cs.exp = prog.exp;
      // Stage 9.1：升級 → 生命、魔力上限提升並回滿（倒地中只提升上限）
      if (ups > 0) applyLevelStats(pl.cs, !pl.down);
      pl.cs.progressDirty = true;
      pl.cs.statsDirty = true;
      this.emit({ k: "exp", p: pid, n: exp, lv: pl.cs.level, sm: m.nid, sl: m.life });
    }
    // 掉落歸屬：傷害最高的玩家（測試設定：30 秒後任何人可撿）
    let top = killer.pid;
    let best = -1;
    for (const [pid, d] of m.dmgBy) if (d > best) [best, top] = [d, pid];
    const owner = this.host.get(top);
    // Stage 8.7：測試場景不掉落道具、金幣（測試資料不進正式背包）；擊殺、經驗結算照常（經驗不存檔）
    // Stage 9.2b：正式垃圾場（jyGoldDrops）只掉金幣，不掉寵物道具（與單機一致）；jytest 測試場景照舊不掉落
    if (this.plan === "junkyard_test" && !this.jyGoldDrops) {
      m.threat.clear();
      m.dmgBy.clear();
      return;
    }
    const items: { defId: string; qty: number; eq?: boolean }[] = this.plan === "junkyard_test" ? [] : rollDrops(this.rng, this.data.petTuning).map((k) => ({ defId: String(k), qty: 1 }));
    const gold = rollGold(this.data.economy, def.monsterId, this.rng.next());
    if (gold > 0) items.push({ defId: "gold", qty: gold });
    // Stage 9.4c：裝備掉落（獨立的亂數，不動到上面道具與金幣的亂數順序）
    // e2eForceEquipDrop（E2E 掛鉤 dev_eq force；只有測試伺服器設得到）：下一隻被打倒的怪物「掉不掉」那一次擲骰固定為 0（一定掉），
    // 掉哪一件照舊用亂數；亂數的消耗次數不變。用過一次就清掉。
    const forced = this.e2eForceEquipDrop;
    if (forced) this.e2eForceEquipDrop = false;
    const eqR1 = this.equipDrops ? this.equipRng.next() : 1;
    const eqDrop = this.equipDrops ? rollEquipDrop(this.data.equip, def.level, def.rank === "boss" || def.rank === "elite" ? def.rank : "normal", forced ? 0 : eqR1, this.equipRng.next()) : null;
    if (eqDrop) {
      items.push({ defId: eqDrop, qty: 1, eq: true });
      this.counters.equipDropped = (this.counters.equipDropped ?? 0) + 1;
    }
    const nowMs = Date.now();
    items.forEach((it, i) => {
      const a = (i / Math.max(1, items.length)) * Math.PI * 2 + 0.7;
      const r = items.length > 1 ? 0.55 : 0;
      const e: LootEntity = { uid: randomUUID(), defId: it.defId, qty: it.qty, x: q.x + Math.cos(a) * r, z: q.z + Math.sin(a) * r, ownerPid: top, ownerChar: owner?.characterId ?? null, ownerUntil: nowMs + R.lootOwnerSeconds * 1000, expiresAt: nowMs + R.lootLifetime * 1000, claimed: false, ...(it.eq ? { eq: true, src: `monster:${def.monsterId}` } : {}) };
      this.loot.set(e.uid, e);
      this.counters.lootSpawned++;
      this.emit(this.lootEvent(e));
    });
    m.threat.clear();
    m.dmgBy.clear();
  }

  lootEvent(e: LootEntity): CombatEvent {
    return { k: "loot", u: e.uid, i: e.defId, n: e.qty, x: toCm(e.x), z: toCm(e.z), o: e.ownerPid, ou: e.ownerUntil, ex: e.expiresAt, ...(e.eq ? { eq: 1 as const } : {}) };
  }

  // ---------------- 撿取：同一件只會成功一次 ----------------
  async pick(p: ServerPlayer, uid: string): Promise<{ ok: true; defId: string; qty: number; gold?: number; item?: InventoryItem } | { ok: false; err: string }> {
    const rej = (e: string): { ok: false; err: string } => {
      this.counters.lootPickRejected[e] = (this.counters.lootPickRejected[e] ?? 0) + 1;
      return { ok: false, err: e };
    };
    const e = this.loot.get(uid);
    if (!e) return rej("gone");
    if (e.claimed) return rej("already_claimed");
    if (p.down) return rej("down");
    if (Math.hypot(p.x - e.x, p.z - e.z) > R.pickupRadius) return rej("out_of_range");
    if (Date.now() < e.ownerUntil && e.ownerChar && e.ownerChar !== p.characterId) return rej("not_owner");
    // 先在記憶體標記（Node 單執行緒：同時到達的兩個要求只有第一個會通過）
    e.claimed = true;
    try {
      // 資料庫寫入以掉落物 uid 為 requestId：重送或重試也只會入帳一次
      if (e.defId === "gold") {
        const r = await this.store.changeGold(p.characterId, `loot-${uid}`, e.qty, "monster_drop");
        if (!r.ok) throw new Error(r.err);
        p.cs.gold = r.balance;
        p.cs.statsDirty = true;
        this.finishPick(e, p);
        this.onInventory(p);
        return { ok: true, defId: e.defId, qty: e.qty, gold: r.balance };
      }
      if (e.eq) {
        // Stage 9.4c：裝備一件一格；裝備背包滿了 → 不給、留在地上（之後騰出空位可以再撿）
        const g = await this.store.grantEquip(p.characterId, `loot-${uid}`, e.defId, this.data.equip.bagSize, e.src ?? "monster");
        if (!g.ok) {
          e.claimed = false;
          return rej(g.err);
        }
        this.finishPick(e, p);
        this.onInventory(p);
        return { ok: true, defId: e.defId, qty: 1, ...(g.item ? { item: g.item } : {}) };
      }
      const r = await this.store.grantItem(p.characterId, `loot-${uid}`, e.defId, e.qty);
      if (!r.ok) throw new Error(r.err);
      this.finishPick(e, p);
      this.onInventory(p);
      return { ok: true, defId: e.defId, qty: e.qty, ...(r.item ? { item: r.item } : {}) };
    } catch (err) {
      e.claimed = false;
      return rej(`store_error:${String(err instanceof Error ? err.message : err)}`);
    }
  }

  private finishPick(e: LootEntity, p: ServerPlayer): void {
    this.loot.delete(e.uid);
    this.counters.lootPicked++;
    this.emit({ k: "lgone", u: e.uid, by: p.pid });
  }

  // ---------------- 每 tick ----------------
  tick(dt: number, nowS: number): void {
    // 0. MP 回復（測試值；整數變化時才通知本人）
    for (const pl of this.host.players()) {
      if (pl.cs.mp >= pl.cs.maxMp || pl.down) continue;
      const before = Math.floor(pl.cs.mp);
      pl.cs.mp = Math.min(pl.cs.maxMp, pl.cs.mp + MP_TEST.regenPerSec * dt);
      if (Math.floor(pl.cs.mp) !== before) pl.cs.statsDirty = true;
    }
    // 0b. Stage 8.6R：每 tick 同步每隻怪物「第幾條命」（任何原因死亡都會讓舊的施放目標失效）
    for (const m of this.monsters) this.syncLife(m);
    // 1. 到時間的命中
    if (this.pending.length) {
      this.pending.sort((a, b) => a.at - b.at);
      while (this.pending.length && this.pending[0]!.at <= nowS) this.resolveHit(this.pending.shift()!, nowS);
    }
    // 2. 怪物 AI
    const candidates = [...this.host.players()].filter((p) => p.connected && !p.down && p.cs.hp > 0);
    for (const m of this.monsters) {
      const inst = m.ctl.instance;
      // 仇恨：只保留還在場、可攻擊的玩家
      for (const pid of [...m.threat.keys()]) if (!candidates.some((c) => c.pid === pid)) m.threat.delete(pid);
      let target: ServerPlayer | null = null;
      let bestT = 0;
      for (const [pid, t] of m.threat) {
        const c = candidates.find((x) => x.pid === pid);
        if (c && t > bestT) [bestT, target] = [t, c];
      }
      // 沒有仇恨 → 最近的玩家（被動怪物是否追擊由 A 的 AI 判斷：Lv.1～4 只有被打過才反擊）
      if (!target) target = this.acquire(m, candidates, nowS);
      const px = inst.currentPosition.x;
      const pz = inst.currentPosition.z;
      const frame = m.ctl.update(dt, nowS, target ? { id: String(target.pid), x: target.x, z: target.z, alive: true } : null);
      // Stage 8.7 測試場景：怪物移動也不能穿過岩石與場景邊界（星芽原野維持原本行為）
      if (this.plan === "junkyard_test") {
        const tq = this.host.terrainQuery?.();
        const q = inst.currentPosition;
        if (tq && (q.x !== px || q.z !== pz) && inst.isAlive) {
          const r = tq.clampMove({ x: px, z: pz }, { x: q.x, z: q.z }, Math.min(1, inst.definition.bodyRadius ?? 0.5));
          q.x = r.x;
          q.z = r.z;
        }
      }
      // Stage 8.7R3：地圖的活動區域（Boss 戰鬥場等）——怪物不能離開
      if (m.area && inst.isAlive) {
        const q = inst.currentPosition;
        const lim = Math.max(0, m.area.r - (inst.definition.bodyRadius ?? 0));
        const dd = Math.hypot(q.x - m.area.x, q.z - m.area.z);
        if (dd > lim) {
          q.x = m.area.x + ((q.x - m.area.x) / dd) * lim;
          q.z = m.area.z + ((q.z - m.area.z) / dd) * lim;
          this.counters.areaClamped = (this.counters.areaClamped ?? 0) + 1;
        }
      }
      inst.currentPosition.y = this.host.ground(inst.currentPosition.x, inst.currentPosition.z);
      // Boss（M014）的攻擊由 BossDirector 結算（範圍技能），不走一般單體攻擊
      if (frame.effects.includes("attackImpact") && inst.claimAttackImpact() !== null && m.rank !== "boss") this.monsterImpact(m, nowS);
      // 死亡動畫結束、重生後：清掉仇恨
      if (inst.currentState === "respawn") {
        m.threat.clear();
        m.dmgBy.clear();
      }
    }
    // 2b. Stage 8.7：Boss 範圍技能
    if (this.plan === "junkyard_test") this.bossTick(nowS);
    // 3. 怪物彼此保持距離（與單機版相同的處理）
    const alive = this.monsters.filter((m) => m.ctl.instance.isAlive).map((m) => m.ctl.instance.currentPosition);
    separate(alive, 1.0);
    // 4. 過期掉落物
    const nowMs = Date.now();
    for (const e of this.loot.values()) {
      if (!e.claimed && nowMs >= e.expiresAt) {
        this.loot.delete(e.uid);
        this.emit({ k: "lgone", u: e.uid, by: 0 });
      }
    }
  }

  private monsterImpact(m: ServerMonster, nowS: number): void {
    const inst = m.ctl.instance;
    const pid = Number(inst.currentTarget);
    const p = Number.isFinite(pid) ? this.host.get(pid) : undefined;
    if (!p || p.down || p.cs.hp <= 0) return;
    const d = Math.hypot(inst.currentPosition.x - p.x, inst.currentPosition.z - p.z);
    if (d > inst.definition.attackRange + R.impactSlack + R.latencySlack) return;
    // Stage 8.7R3：怪物也不能跨樓層、穿牆攻擊玩家
    const rc = reachCheck(this.world(), inst.currentPosition, { x: p.x, z: p.z }, "monster");
    if (!rc.ok) {
      this.noteReach("monster", rc.why);
      return;
    }
    const blocked = this.rng.next() < this.rates(p).block;
    this.damagePlayer(m, p, inst.definition.attack, blocked, nowS);
  }

  /** 怪物對玩家造成傷害（一般攻擊、Boss 範圍技能共用）：受傷倍率、增益、屬性、倒地 */
  private damagePlayer(m: ServerMonster, p: ServerPlayer, base: number, blocked: boolean, nowS: number, boss?: { bc: number; hi: number }): number {
    const t = this.tuning(p);
    // Stage 8.6：增益（守護：受到傷害倍率；伺服器結算，到期自動失效）
    let buffMul = 1;
    for (const [id, b] of p.cs.buffs) {
      if (b.until <= nowS) p.cs.buffs.delete(id);
      else buffMul *= b.damageTakenMul;
    }
    // Stage 8.7：屬性（怪物屬性 vs 玩家屬性；預設規則倍率 1.0）
    const er = this.elements.resolve(m.element, p.cs.element ?? "none");
    const dmg = blocked ? 0 : applyElement(Math.max(1, Math.floor(base * t.damageTakenMul * buffMul)), er);
    // Stage 9.4c 坐下休息：被打到（包含被格擋的那一下）算在戰鬥中，坐著會站起來
    p.rest.combat(nowS);
    p.rest.stand();
    p.cs.hp = Math.max(0, p.cs.hp - dmg);
    p.cs.statsDirty = true;
    this.counters.monsterHits++;
    this.emit({ k: "mh", m: m.nid, p: p.pid, d: dmg, b: blocked ? 1 : 0, hp: p.cs.hp, ...(boss ? { bc: boss.bc, hi: boss.hi } : {}), ...(!blocked && er.rel !== 0 ? { el: er.rel } : {}) });
    if (dmg > 0 && p.cs.hp > 0) {
      p.act = ANIM.Hurt;
      p.actSeq++;
    }
    if (p.cs.hp === 0) this.markDown(p, nowS);
    return dmg;
  }

  /** 生命歸零 → 倒地（怪物攻擊、Boss 技能、E2E 掛鉤共用同一段） */
  private markDown(p: ServerPlayer, nowS: number): void {
    const wasDown = p.down;
    p.down = true;
    p.cs.downAt = nowS;
    p.queue.length = 0;
    p.state.speed = 0;
    p.disp = null;
    this.counters.playersDowned++;
    // Stage 9.2c：死亡懲罰（伺服器權威；每次倒地只結算一次——已經倒地時再被標記倒地（E2E 掛鉤重送）不重複扣）。Lv.5 以上損失 5% 升級經驗、不降級、不扣金幣
    const prog = { level: p.cs.level, exp: p.cs.exp };
    const lost = wasDown ? 0 : applyDeathPenalty(prog);
    if (lost > 0) {
      p.cs.exp = prog.exp;
      p.cs.progressDirty = true;
      p.cs.statsDirty = true;
    }
    this.emit({ k: "down", p: p.pid, ...(lost > 0 ? { xl: lost } : {}) });
    for (const mm of this.monsters) mm.threat.delete(p.pid);
  }

  /** Stage 8.8：E2E 掛鉤（GameServer 已檢查 MP_E2E_HOOKS 與資料區）：生命歸零並倒地，之後照一般規則自動回村 */
  forceDown(p: ServerPlayer, nowS: number): void {
    p.cs.hp = 0;
    p.cs.statsDirty = true;
    this.markDown(p, nowS);
  }

  /** Stage 9.4c 補測：E2E 掛鉤 dev_eq force 設定（見 onMonsterDefeated 的裝備掉落） */
  e2eForceEquipDrop = false;

  /**
   * Stage 9.4c 補測：E2E 掛鉤 dev_eq drop（GameServer 已檢查 MP_E2E_HOOKS 與資料區）。
   * 在玩家旁邊放一件裝備掉落物：歸屬、存在時間、事件、撿取（grantEquip、背包滿了留在地上）都和怪物掉落走同一條路。
   */
  e2eDropEquip(p: ServerPlayer, defId: string, dx: number, dz: number): { uid: string; x: number; z: number } {
    const nowMs = Date.now();
    const e: LootEntity = { uid: randomUUID(), defId, qty: 1, x: p.x + dx, z: p.z + dz, ownerPid: p.pid, ownerChar: p.characterId, ownerUntil: nowMs + R.lootOwnerSeconds * 1000, expiresAt: nowMs + R.lootLifetime * 1000, claimed: false, eq: true, src: "e2e" };
    this.loot.set(e.uid, e);
    this.counters.lootSpawned++;
    this.counters.equipDropped = (this.counters.equipDropped ?? 0) + 1;
    this.emit(this.lootEvent(e));
    return { uid: e.uid, x: e.x, z: e.z };
  }

  /** Stage 8.7：Boss 範圍技能（開始、到時間的命中、取消、結束） */
  private bossTick(nowS: number): void {
    const nowMs = Date.now();
    for (const m of this.monsters) {
      if (m.rank !== "boss" || !m.code) continue;
      const inst = m.ctl.instance;
      if (this.boss.observe(m.nid, inst.currentState, inst.attackId, inst.isAlive)) {
        const c = this.boss.start(m.nid, inst.attackId, { x: inst.currentPosition.x, z: inst.currentPosition.z }, inst.yaw, 1, nowS, nowMs, this.forceBossSkill ?? undefined);
        this.emit(c.startEvent);
      }
    }
    // 到時間的命中：用「當下」的玩家伺服器位置判定
    for (const [c, i] of this.boss.due(nowS)) {
      const m = this.byNid.get(c.nid);
      if (!m) continue;
      const pids: number[] = [];
      for (const p of this.host.players()) {
        if (!p.connected || p.down || p.cs.hp <= 0) continue;
        if (!bossContains(c, { x: p.x, z: p.z }, PLAYER_RADIUS)) continue;
        // Stage 8.7R3：Boss 範圍技能也看高度與視線（從 Boss 施放位置判斷）
        const rc = reachCheck(this.world(), c.origin, { x: p.x, z: p.z }, "boss");
        if (!rc.ok) {
          this.noteReach("boss", rc.why);
          continue;
        }
        pids.push(p.pid);
        const blocked = c.def.blockable && this.rng.next() < this.rates(p).block;
        this.damagePlayer(m, p, c.def.damage, blocked, nowS, { bc: c.b, hi: i });
        this.addThreat(m, p.pid, 1);
      }
      this.boss.noteHit(c, i, pids);
      this.emit({ k: "bhit", bc: c.b, m: c.nid, i, n: pids.length });
    }
    for (const e of this.boss.finish(nowS)) this.emit(e);
    // 取消：Boss 死亡、攻擊被中斷（離開攻擊狀態或換了攻擊序號）、脫戰重置
    for (const c of this.boss.activeCasts()) {
      const inst = this.byNid.get(c.nid)?.ctl.instance;
      if (!inst) continue;
      const left = !inst.isAlive || inst.attackId !== c.attackId || inst.currentState !== "attack";
      if (!left) continue;
      // 命中全部結算完才離開攻擊狀態（收招最後一格與伺服器 tick 對齊誤差）＝正常結束，不是取消
      if (inst.isAlive && c.nextHit >= c.def.hits.length) {
        this.emit(this.boss.endNow(c));
        continue;
      }
      const why = !inst.isAlive ? "dead" : inst.attackId !== c.attackId || inst.currentTarget ? "interrupted" : "reset";
      this.emit(this.boss.cancel(c, why));
    }
  }
  /** 測試用：指定下一次 Boss 技能（null＝照測試輪替） */
  forceBossSkill: "M014_Slam" | "M014_CoreBlast" | null = null;

  /** 房間內戰鬥事件序號（Stage 8.5：用戶端用來去重） */
  private evSeq = 0;
  emit(e: CombatEvent): void {
    this.events.push({ ...e, q: ++this.evSeq });
  }

  takeEvents(): CombatEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  tuple(m: ServerMonster): MonTuple {
    const i = m.ctl.instance;
    return [m.nid, toCm(i.currentPosition.x), toCm(i.currentPosition.z), toMrad(Math.atan2(Math.sin(i.yaw), Math.cos(i.yaw))), i.currentHp, STATE_CODE.get(i.currentState) ?? 0, i.attackId, i.hitReactionSeq, Number(i.currentTarget) || 0];
  }

  /** 有變動的怪物（full＝全部） */
  monsterUpdates(full: boolean): MonTuple[] {
    const out: MonTuple[] = [];
    for (const m of this.monsters) {
      const t = this.tuple(m);
      if (full || !sameTuple(m.lastSent, t)) out.push(t);
    }
    return out;
  }

  markSent(): void {
    for (const m of this.monsters) m.lastSent = this.tuple(m);
  }

  meta(): MonMeta[] {
    // Stage 8.7：垃圾場怪物多送等級、屬性、階級（星芽原野維持 4 個欄位，舊客戶端不受影響）
    return this.monsters.map((m): MonMeta => {
      const d = m.ctl.instance.definition;
      return m.code ? [m.nid, m.ctl.instance.instanceId, d.monsterId, d.maxHp, d.level, m.element, m.rank] : [m.nid, m.ctl.instance.instanceId, d.monsterId, d.maxHp];
    });
  }

  /** Stage 8.7：完整同步時要補送的事件（未撿的掉落物＋進行中的 Boss 範圍技能；晚加入、重連的玩家用開始時間補上已經過的時間） */
  fullSyncEvents(): CombatEvent[] {
    return [...[...this.loot.values()].filter((e) => !e.claimed).map((e) => this.lootEvent(e)), ...this.boss.activeCasts().map((c) => c.startEvent)];
  }

  /** 玩家離開房間：清掉仇恨（掉落物保留給原主到歸屬時間結束） */
  onPlayerLeave(pid: number): void {
    for (const m of this.monsters) m.threat.delete(pid);
  }

  statsOf(p: ServerPlayer): import("../Room.ts").StatsTuple {
    return [p.cs.hp, p.cs.maxHp, p.cs.level, p.cs.exp, expToNext(p.cs.level), p.cs.gold, p.down ? 1 : 0, Math.floor(p.cs.mp), p.cs.maxMp, p.rest.sitting ? 1 : 0];
  }
}
