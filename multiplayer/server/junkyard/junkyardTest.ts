/**
 * Stage 8.7（Claude D）：星廢垃圾場 M008～M014 的「多人伺服器測試設定」與獨立測試場景（jytest）。
 *
 * ⚠️ 這裡分兩種資料，來源不同：
 *  1. 動作資料（JY_ANIM）：Claude C 交付的 GLB extras.monster（assets/monster-rigs-m008-m014 @ 5f3b44b、
 *     V1.1 @ assets/monster-m014-coreblast 4d1c35a）——動作長度、命中時間、原生移動速度、碰撞半徑、高度、等級、屬性。
 *     CI（tests/junkyard-compat）直接讀 C 分支的 GLB 逐項比對，不一致就失敗。
 *  2. 戰鬥數值（JY_TEST_PARAMS、JY_BOSS_TEST）：**測試參數，不是正式數值**。血量、攻擊、防禦、速度、距離、冷卻、
 *     重生時間、經驗、精英倍率、Boss 技能傷害／範圍／輪替——全部標示 testOnly／provisional，正式值由 Claude A 決定。
 *     沒有修改 A 的 monsterRules.ts、怪物定義（MONSTER_DEFINITIONS）或任何正式數值檔。
 *
 * 測試場景 jytest：80 × 80 m 平地＋幾塊測試岩石，只在伺服器開啟 junkyardTest（與 dev）時可以進入；
 * 不寫入正式存檔位置（不會把測試位置混進玩家資料）。正式垃圾場地圖由 B 開發中，完成後換成 B 的地形與出生區。
 */
import type { MonsterDefinition } from "../../../src/monsters/framework/types.ts";
import type { RiggedMonsterSpec, RigClipKey } from "../../../src/monsters/rigged/riggedSpec.ts";
import type { ElementId } from "../combat/elements.ts";

export const JY_TEST_NOTE = "Stage 8.7 星廢垃圾場多人測試參數（testOnly／provisional；正式數值由 Claude A 決定）";

/** C 交付的動作資料（GLB extras.monster；秒、公尺） */
export interface JyAnim {
  code: string;
  monsterId: string;
  label: string;
  modelId: string;
  files: { hq: string; lite: string };
  joints: number;
  durations: Record<RigClipKey, number>;
  attackHitTime: number;
  moveNativeMps: number;
  runNativeMps: number;
  /** C 的切換門檻（規格書 §2 表） */
  runThresholdMps: number;
  /** C 的建議碰撞半徑（M008／M009 的 GLB 沒寫，取交付文件 §2 表的建議值） */
  bodyRadius: number;
  heightM: number;
  /** C 的等級（字串，可能是範圍）與屬性 */
  levelText: string;
  element: Exclude<ElementId, "none">;
  cls: "normal" | "boss";
}

const files = (dir: string, base: string): { hq: string; lite: string } => ({ hq: `monsters/${dir}/${base}_HQ.glb`, lite: `monsters/${dir}/${base}_Lite.glb` });

export const JY_ANIM: readonly JyAnim[] = [
  { code: "M008", monsterId: "junk_slime", label: "M008 垃圾史萊姆", modelId: "m008_junk_slime_v1", files: files("m008", "M008_JunkSlime_Rig_V1"), joints: 10, durations: { idle: 2.4, move: 0.9, run: 0.55, attack: 1.4, hurt: 0.55, death: 1.8, respawn: 1.2 }, attackHitTime: 0.62, moveNativeMps: 0.6, runNativeMps: 1.6, runThresholdMps: 1.1, bodyRadius: 0.55, heightM: 0.9, levelText: "11-12", element: "water", cls: "normal" },
  { code: "M009", monsterId: "tin_soldier", label: "M009 鐵罐機兵", modelId: "m009_tin_soldier_v1", files: files("m009", "M009_TinSoldier_Rig_V1"), joints: 14, durations: { idle: 2.0, move: 0.56, run: 0.32, attack: 1.2, hurt: 0.5, death: 1.4, respawn: 1.0 }, attackHitTime: 0.5, moveNativeMps: 0.45, runNativeMps: 1.3, runThresholdMps: 0.88, bodyRadius: 0.45, heightM: 1.2, levelText: "13-14", element: "fire", cls: "normal" },
  { code: "M010", monsterId: "scrap_hound", label: "M010 廢材獵犬", modelId: "m010_scrap_hound_v1", files: files("m010", "M010_ScrapHound_Rig_V1"), joints: 29, durations: { idle: 3.0, move: 0.6, run: 0.42, attack: 1.4, hurt: 0.5, death: 1.3, respawn: 1.2 }, attackHitTime: 0.58, moveNativeMps: 0.7, runNativeMps: 1.8, runThresholdMps: 1.25, bodyRadius: 0.6, heightM: 1.0, levelText: "15", element: "wood", cls: "normal" },
  { code: "M011", monsterId: "recycle_drone", label: "M011 回收無人機", modelId: "m011_recycle_drone_v1", files: files("m011", "M011_RecycleDrone_Rig_V1"), joints: 11, durations: { idle: 2.0, move: 1.0, run: 0.6, attack: 1.3, hurt: 0.5, death: 1.6, respawn: 1.5 }, attackHitTime: 0.55, moveNativeMps: 1.0, runNativeMps: 2.6, runThresholdMps: 1.8, bodyRadius: 0.45, heightM: 0.8, levelText: "16", element: "light", cls: "normal" },
  { code: "M012", monsterId: "junk_giant", label: "M012 垃圾堆巨人", modelId: "m012_junk_giant_v1", files: files("m012", "M012_JunkGiant_Rig_V1"), joints: 14, durations: { idle: 3.0, move: 1.1, run: 0.76, attack: 1.9, hurt: 0.6, death: 2.0, respawn: 1.6 }, attackHitTime: 0.78, moveNativeMps: 0.6, runNativeMps: 1.3, runThresholdMps: 0.95, bodyRadius: 1.0, heightM: 2.4, levelText: "17-18", element: "wood", cls: "normal" },
  { code: "M013", monsterId: "scrap_mantis", label: "M013 廢鐵鐮螂", modelId: "m013_scrap_mantis_v1", files: files("m013", "M013_ScrapMantis_Rig_V1"), joints: 24, durations: { idle: 3.0, move: 0.72, run: 0.44, attack: 1.5, hurt: 0.5, death: 1.6, respawn: 1.4 }, attackHitTime: 0.62, moveNativeMps: 1.0, runNativeMps: 2.4, runThresholdMps: 1.7, bodyRadius: 0.85, heightM: 1.9, levelText: "19", element: "dark", cls: "normal" },
  // Stage 8.7R：正式採用 V1.1（7 組動作與 V1 完全相同＋AttackCoreBlast；C 的 assets/monster-m014-coreblast）
  { code: "M014", monsterId: "scrap_mech_king", label: "M014 廢棄機甲王", modelId: "m014_scrap_mech_king_v1_1", files: files("m014", "M014_ScrapMechKing_Rig_V1_1"), joints: 16, durations: { idle: 3.6, move: 1.4, run: 0.96, attack: 2.6, hurt: 0.7, death: 2.6, respawn: 2.0 }, attackHitTime: 1.35, moveNativeMps: 1.2, runNativeMps: 2.6, runThresholdMps: 1.9, bodyRadius: 2.0, heightM: 4.5, levelText: "20", element: "fire", cls: "boss" },
];

/** M014 第二招「魔導核心噴射」（Stage 8.7R 起正式採用 V1.1；動作 AttackCoreBlast，C 的 V1.1 GLB extras.monster.bossAttack2）。保留重拳震地，不新增第三招 */
export const JY_M014_CORE_BLAST_CLIP = Object.freeze({ clip: "AttackCoreBlast", duration: 3.0, chargeStart: 0.2, releaseTime: 1.6, jetEnd: 2.3, clipEnd: 3.0, hitTicks: [1.65, 1.9, 2.15], apexForwardM: 1.24, radiusM: 9.0, angleDeg: 50, showFrom: 0.2, showUntil: 1.6 });
/** M014 V1 重拳震地（C 的 V1 GLB extras.monster.bossAttack.suggestedZone） */
export const JY_M014_SLAM_CLIP = Object.freeze({ clip: "Attack", duration: 2.6, telegraphStart: 0.15, hitTime: 1.35, centreForwardM: 0.83, radiusM: 4.1, showFrom: 0.15, showUntil: 1.35 });

/**
 * 戰鬥測試參數（⚠️ 不是正式數值）。等級取 C 的範圍下限；精英／Boss 依使用者指定（M013 Lv19 暗屬性精英、M014 Boss）。
 * 倍率類（精英）只套在這張測試表，不改 A 的規則。
 */
export interface JyTestParams {
  level: number;
  rank: "normal" | "elite" | "boss";
  maxHp: number;
  attack: number;
  defense: number;
  moveSpeed: number;
  attackRange: number;
  aggroRange: number;
  attackCooldown: number;
  respawnTime: number;
  experience: number;
}
// Stage 9.2a（2026-12-22）：生命與攻擊依成長模擬重新平衡（同級一般怪擊殺 5～8 秒、每隻損失生命 10～20%；精英約 30 秒；Boss 約 100 秒）；M012 經驗 140 → 180（Lv.17～19 每級 4～6 分鐘）。
// Stage 9.1：經驗依成長模擬調整（tools/sim/growth-sim.ts）：同級怪約 27～37 隻升一級（原值要 69～130 隻）
export const JY_TEST_PARAMS: Readonly<Record<string, JyTestParams>> = Object.freeze({
  M008: { level: 11, rank: "normal", maxHp: 470, attack: 24, defense: 3, moveSpeed: 1.2, attackRange: 1.3, aggroRange: 7, attackCooldown: 2.2, respawnTime: 6, experience: 55 },
  M009: { level: 13, rank: "normal", maxHp: 510, attack: 27, defense: 4, moveSpeed: 1.1, attackRange: 1.3, aggroRange: 7, attackCooldown: 2.0, respawnTime: 6, experience: 75 },
  M010: { level: 15, rank: "normal", maxHp: 550, attack: 29, defense: 4, moveSpeed: 1.8, attackRange: 1.6, aggroRange: 9, attackCooldown: 1.8, respawnTime: 6, experience: 100 },
  M011: { level: 16, rank: "normal", maxHp: 540, attack: 33, defense: 3, moveSpeed: 2.0, attackRange: 1.4, aggroRange: 9, attackCooldown: 1.8, respawnTime: 6, experience: 115 },
  M012: { level: 17, rank: "normal", maxHp: 700, attack: 50, defense: 7, moveSpeed: 1.0, attackRange: 2.6, aggroRange: 8, attackCooldown: 2.6, respawnTime: 8, experience: 180 },
  // 精英（使用者指定：M013 Lv19 暗屬性精英）。Stage 9.2a 起數值由成長模擬決定（約 30 秒擊殺），不再用 JY_ELITE_TEST 的倍率
  M013: { level: 19, rank: "elite", maxHp: 2900, attack: 40, defense: 9, moveSpeed: 1.8, attackRange: 2.3, aggroRange: 10, attackCooldown: 2.0, respawnTime: 20, experience: 500 },
  M014: { level: 20, rank: "boss", maxHp: 10000, attack: 40, defense: 12, moveSpeed: 1.4, attackRange: 4.6, aggroRange: 14, attackCooldown: 2.4, respawnTime: 30, experience: 2000 },
});
/** 精英測試倍率（只用來產生上表的測試值，記錄在報告裡；正式精英規則由 A 決定） */
export const JY_ELITE_TEST = Object.freeze({ hpMul: 3, attackMul: 1.5, note: "測試倍率，不是正式精英規則" });

/** Boss 技能測試參數（⚠️ 傷害、輪替、可否格擋都是測試值；範圍＝C 依動畫量出的建議值） */
export const JY_BOSS_TEST = Object.freeze({
  slam: { damage: 55, radiusM: JY_M014_SLAM_CLIP.radiusM, centreForwardM: JY_M014_SLAM_CLIP.centreForwardM, blockable: false },
  coreBlast: { damagePerHit: 22, radiusM: JY_M014_CORE_BLAST_CLIP.radiusM, angleDeg: JY_M014_CORE_BLAST_CLIP.angleDeg, apexForwardM: JY_M014_CORE_BLAST_CLIP.apexForwardM, blockable: false },
  /** 輪替：每 3 次攻擊中第 3 次用魔導核心噴射（測試設定） */
  rotation: ["slam", "slam", "coreBlast"] as const,
  note: "Boss 測試參數：傷害、輪替、不可格擋都是測試值；正式 Boss 規則由 A 決定",
});

/** 由動作資料＋測試參數產生 A 怪物框架用的 RiggedMonsterSpec（只在伺服器測試使用，沒有加進 A 的 RIGGED_MONSTERS） */
export function jySpec(a: JyAnim): RiggedMonsterSpec {
  // M014 的攻擊狀態要容納較長的魔導核心噴射（3.0 s）：狀態機用兩者較長者；重拳震地的動作 2.6 s 後停在待機姿勢
  const attackState = a.code === "M014" ? Math.max(a.durations.attack, JY_M014_CORE_BLAST_CLIP.duration) : a.durations.attack;
  return Object.freeze({
    modelId: a.modelId,
    monsterId: a.monsterId,
    label: `${a.label}（Stage 8.7 伺服器測試）`,
    files: a.files,
    clips: { idle: "Idle", move: "Move", run: "Run", attack: "Attack", hurt: "Hurt", death: "Death", respawn: "Respawn" },
    expect: { joints: a.joints, durations: { ...a.durations, attack: attackState } },
    locomotion: { moveNativeMps: a.moveNativeMps, runNativeMps: a.runNativeMps, runThresholdMps: a.runThresholdMps, hysteresisMps: 0.06, stopMps: 0.05, ratioMin: 0.6, ratioMax: 1.5 },
    attackHitTime: a.attackHitTime,
    fades: { normal: 0.15, locomotion: 0.12, urgent: 0.05 },
    deathHold: a.cls === "boss" ? 2.0 : 1.2,
    deathFade: 0.6,
    bodyRadius: a.bodyRadius,
    hpBarHeight: a.heightM + 0.3,
    heightM: a.heightM,
  });
}

/**
 * Stage 8.7R3：怪物 AI 規則的來源（使用者 2026-11-29 決定）
 * - 偵測距離（aggroRange）、追擊距離（leashRange）、攻擊距離（attackRange）、主動／被動（aggressive）、巡邏半徑：**怪物資料**
 *   （這裡＝JY_TEST_PARAMS 測試參數；正式值由 A 定案）。
 * - 出生位置、活動區域、特殊區域限制（Boss 戰鬥場）：**地圖資料**（B 的 monsterSpawnPoints／arena，見 officialMap.ts）。
 *   B 表中每區的 leash、aggroR 不作為數值來源。
 * - 特殊怪物、Boss 的個別覆寫：JY_BEHAVIOR_OVERRIDES（依怪物編號）。**目前沒有任何確定的覆寫值，所以是空的。**
 */
export type JyBehaviorKey = "aggroRange" | "attackRange" | "leashRange" | "aggressive" | "patrolRadius";
export type JyBehaviorOverride = Partial<Pick<MonsterDefinition, JyBehaviorKey>>;
export const JY_BEHAVIOR_OVERRIDES: Readonly<Record<string, JyBehaviorOverride>> = Object.freeze({});

/** 最後採用的 AI 規則與每一項的來源（monster＝怪物資料、override＝個別覆寫、default＝A 的框架預設） */
export function jyBehaviorOf(code: string, overrides: Readonly<Record<string, JyBehaviorOverride>> = JY_BEHAVIOR_OVERRIDES): { values: Required<JyBehaviorOverride>; source: Record<JyBehaviorKey, "monster" | "override" | "default"> } {
  const t = JY_TEST_PARAMS[code]!;
  const o = overrides[code] ?? {};
  const base = { aggroRange: t.aggroRange, attackRange: t.attackRange, aggressive: true };
  const aggro = o.aggroRange ?? base.aggroRange;
  const values: Required<JyBehaviorOverride> = {
    aggroRange: aggro,
    attackRange: o.attackRange ?? base.attackRange,
    aggressive: o.aggressive ?? base.aggressive,
    // A 的 MonsterBrain 預設：leash＝aggro × 2.5、巡邏半徑 3 m
    leashRange: o.leashRange ?? aggro * 2.5,
    patrolRadius: o.patrolRadius ?? 3,
  };
  const src = (k: JyBehaviorKey, fromMonster: boolean): "monster" | "override" | "default" => (o[k] !== undefined ? "override" : fromMonster ? "monster" : "default");
  return { values, source: { aggroRange: src("aggroRange", true), attackRange: src("attackRange", true), aggressive: src("aggressive", true), leashRange: src("leashRange", false), patrolRadius: src("patrolRadius", false) } };
}

export function jyDefinition(a: JyAnim, overrides: Readonly<Record<string, JyBehaviorOverride>> = JY_BEHAVIOR_OVERRIDES): MonsterDefinition {
  const t = JY_TEST_PARAMS[a.code]!;
  const o = overrides[a.code] ?? {};
  return {
    monsterId: a.monsterId,
    name: a.label.slice(5),
    level: t.level,
    maxHp: t.maxHp,
    attack: t.attack,
    defense: t.defense,
    moveSpeed: t.moveSpeed,
    attackRange: t.attackRange,
    aggroRange: t.aggroRange,
    attackCooldown: t.attackCooldown,
    respawnTime: t.respawnTime,
    experience: t.experience,
    dropTableId: "none",
    modelId: a.modelId,
    animationProfileId: a.modelId,
    bodyRadius: a.bodyRadius,
    height: a.heightM,
    aggressive: true,
    rank: t.rank,
    provisional: true,
    testOnly: true,
    note: JY_TEST_NOTE,
    // 個別覆寫最後套用（沒有覆寫＝怪物資料）
    ...pickDefined(o),
  };
}
const pickDefined = (o: JyBehaviorOverride): JyBehaviorOverride => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as JyBehaviorOverride;

// ---------------- 測試場景 jytest ----------------
export { JY_ARENA } from "../../shared/junkyardArena.ts";

/** 怪物出生點（依規格書分區的測試配置：山丘 M008～M010、回收區 M011～M012、工廠 M013、熔煉場 M014） */
export const JY_SPAWNS: readonly { code: string; x: number; z: number }[] = [
  { code: "M008", x: -24, z: -18 },
  { code: "M008", x: -20, z: -14 },
  { code: "M009", x: -12, z: -20 },
  { code: "M009", x: -8, z: -16 },
  { code: "M010", x: 4, z: -20 },
  { code: "M011", x: 14, z: -16 },
  { code: "M011", x: 18, z: -12 },
  { code: "M012", x: 26, z: -2 },
  { code: "M013", x: -22, z: 12 },
  { code: "M014", x: 0, z: 26 },
];

export const jyAnimOf = (code: string): JyAnim => JY_ANIM.find((a) => a.code === code)!;
export const jyCodeOfMonsterId = (monsterId: string): string | undefined => JY_ANIM.find((a) => a.monsterId === monsterId)?.code;
