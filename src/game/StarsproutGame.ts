import {
  Color3,
  DirectionalLight,
  type Engine,
  HemisphericLight,
  type Mesh,
  MeshBuilder,
  Frustum,
  Plane,
  ReflectionProbe,
  RenderTargetTexture,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Vector3,
} from "@babylonjs/core";
import { TUNING } from "../config/tuning.ts";
import { InputState } from "../input/InputState.ts";
import { VirtualJoystick } from "../input/VirtualJoystick.ts";
import { CameraTouchControl } from "../input/CameraTouchControl.ts";
import { KeyboardInput } from "../input/KeyboardInput.ts";
import { Hud } from "../ui/Hud.ts";
import { inputToWorld, turnTowards } from "../actors/movement.ts";
import { ThirdPersonCamera } from "../camera/ThirdPersonCamera.ts";
import { SKY_COLORS, createEngine, createShadows, createSkyDome, pickQuality, setupRendering, type RenderSetup } from "../render/RenderQuality.ts";
import { PerfOverlay } from "../render/PerfOverlay.ts";
import type { QualitySettings } from "../render/quality.ts";
import { WORLD_SHADOW_BOX, WORLD_SHADOW_BOX_HALF_DIAG, type WorldQuality, wantsLegacyWorldQuality, worldQualitySettings } from "../render/worldQuality.ts";
import { ShadowReachCuller } from "../render/shadowCull.ts";
import { summarizeFrames } from "../render/benchmark.ts";
import { MAIN_ROUTE, ZONES } from "../maps/starsprout/layout.ts";
import { StarsproutTerrain, resolveMove, type Collider } from "../maps/starsprout/terrain.ts";
import { MAP_COLLIDERS, PLAYER_RADIUS } from "../maps/starsprout/route.ts";
import { buildStarsproutWorld, type MapLod, type StarsproutWorld } from "../maps/starsprout/StarsproutWorld.ts";
import { VEG_HQ, VEG_LITE, buildVegetation } from "../maps/starsprout/vegetation.ts";
import { buildVegetationView, type VegetationView } from "../maps/starsprout/StarsproutVegetation.ts";
import { propColliders, propExclusions } from "../maps/starsprout/props.ts";
import { buildPropsView, type PropsView } from "../maps/starsprout/StarsproutProps.ts";
import { CameraObstacleQuery, cameraObstaclesFrom } from "../maps/starsprout/cameraObstacles.ts";
import { createMonsterRegistry, MonsterFactory, type MonsterController, type MonsterInstance } from "../monsters/framework/index.ts";
import type { MonsterTarget } from "../monsters/framework/types.ts";
import { registerBabylonVisuals } from "../monsters/babylon/registerVisuals.ts";
import { BOBO_MODEL_IDS, BOBO_PROFILE_IDS } from "./boboVariant.ts";
import { PreviewCombat, PREVIEW_COMBAT, separate, type PlayerAttackResult } from "./previewCombat.ts";
import { TargetLock, TARGET_ERROR_TEXT, DEMO_SKILL_TARGET_TYPE, BASIC_ATTACK_TARGET_TYPE, pickNearestOnScreen, isTap, eventTime, type TargetResolver, type TargetError, type SkillTargeting } from "./targetLock.ts";
import { baseStatsForLevel, combatTuningFromStats, FIELD_TEST, zoneSpawnPoints } from "./fieldRules.ts";
import { FieldLoot, type LootDrop } from "./fieldLoot.ts";
import { modularAvailable, NoviceAvatar, type CharShadowMode, type NoviceGender, type NoviceLod } from "../characters/NoviceAvatar.ts";
import { runRate } from "../actors/animTiming.ts";
import { createRng } from "../core/rng.ts";
import { attackDamage as rolledDamage, COMBAT_RULES, combatRates, combatRatesText, rollAttack, rollBlock, type CombatRates } from "../core/combatRules.ts";
import { CORE_RULES } from "../core/rules.ts";
import petCfgJson from "../config/pets.json";
import { affixText, bonusScale, canEvolve, ITEM_IDS, stageCount, type CharacterStats, type FeedId, type ItemId, type PetConfig, type PetSourceId } from "../pets/petSystem.ts";
import { PetManager } from "../pets/PetManager.ts";
import { PetFollower } from "../pets/PetFollower.ts";
import { createPetMerchantService, type PetMerchantService } from "../pets/petMerchantAdapter.ts";
import { createPetAppraisalService, type PetAppraisalService } from "../pets/petAppraisalService.ts";
import { isSoul } from "../pets/petSystem.ts";
import type { WorldSession } from "./worldSession.ts";
import { REST_FAIL_TEXT, RestState, type RestFail } from "./rest.ts";
import { diffNames, isMonsterTempMaterial } from "./sceneDiff.ts";
import { WorldPanel } from "../ui/WorldPanel.ts";
import { QuestHud } from "../ui/QuestHud.ts";
import { MODEL_LOD_LABEL, pickModelLod } from "./modelLod.ts";
import { expToNext, gainExp, levelStats } from "../core/progression.ts";
import { skillMpCost } from "../core/skillRules.ts";
import { FieldCombatFx } from "./fieldCombatFx.ts";
import { MpBossSync } from "./bossSyncBridge.ts";
import { skillById, type SkillDef } from "../combat-vfx/core/skills.ts";
import type { ClipTiming as CfxClipTiming, SkillFxHandle } from "../combat-vfx/integration/index.ts";
import { contactShadowQuality, renderExperimentsFromSearch } from "../render/renderExperiments.ts";
import { type DetailTier, detailFor, pickTier, sphereInFrustum } from "./monsterDetail.ts";
import { FieldKnockback } from "./fieldKnockback.ts";
import { buildStaff, buildSword, type WeaponRig } from "../combat-vfx/weapons.ts";
import { FieldTerrainQuery } from "./fieldTerrainQuery.ts";
import { isAggressive } from "../monsters/framework/types.ts";
import { defaultAppearance } from "../core/gameSave.ts";
import { FIELD_RIGGED_SPAWNS } from "../monsters/rigged/riggedSpec.ts";
import { riggedAssetAvailable, RiggedMonsterVisual } from "../monsters/rigged/RiggedMonsterVisual.ts";
import { noviceVersionFor } from "./noviceVersion.ts";
import { MpFieldCombat } from "../net/MpFieldCombat.ts";
import { applyNoviceLook, tintNoviceHair, type AppliedLook } from "../net/mpAppearance.ts";
import { FIELD_CAMP_ARRIVAL } from "../maps/village/mapLinks.ts";
import { PortalTrigger } from "./portalTrigger.ts";
import { registerStarsprout } from "../../multiplayer/shared/maps.ts";
import { FIELD_CAMP_PORTAL, FIELD_NORTH_PORTAL_OPEN, JUNKYARD_ENTRY_PORTAL } from "./worldPortals.ts";
import { JunkyardField, sharedJunkyardField, type FieldGround, type FieldScenery } from "./junkyardField.ts";
import { JUNKYARD_RIGS } from "../monsters/rigged/junkyardRigs.ts";
import { riggedProfile } from "../monsters/rigged/riggedProfile.ts";
import { MAP_NAME } from "../core/gameSave.ts";
import type { TerrainQuery } from "../combat-vfx/core/terrain.ts";
import type { PortalSpec } from "./portalTrigger.ts";
import { buildCampPortal, type CampPortal } from "./CampPortal.ts";
import { RESPAWN_SLOTS } from "../maps/village/layout.ts";
import { nextLootUid } from "../core/gameSave.ts";
import { rollGold } from "../economy/economyConfig.ts";
import { USE_FAIL_TEXT, findConsumable, isManaPotion, pickQuickPotion, totalPotions, useBlocked, type UseFail } from "../economy/consumables.ts";
import { FieldSkills, type SkillHost, type SkillTarget } from "./fieldSkills.ts";
import type { ClipTiming } from "../combat-vfx/core/timeline.ts";
import { questProgressToast } from "../quests/questRules.ts";
import { FIELD_MONSTER_SKILLS, planSkillCast, skillDamage, skillForAttack, skillHits, skillSetOf, type SkillCastPlan } from "../monsters/skills/monsterSkills.ts";
import type { BossCastInfo } from "../combat-vfx/core/bossSync.ts";
import { FileTools, Matrix } from "@babylonjs/core";

/**
 * Stage 5.6 正式遊戲整合（?play=starsprout）：男女初心者在星芽原野實際遊玩。
 * - 地圖：已驗收的星芽原野（地形、植被、營地、胡蘿蔔園、碰撞、鏡頭避障；地圖檔案不修改）
 * - 角色：C1.0-B5 系列 GLB（骨架＋Idle／Run／Jump／Attack／Hurt），移動 5 m/s、跑步動畫依速度調整
 * - 怪物：星露草坪 6 隻星露啵啵 V3.8R（已驗收的 AI、狀態機、命中規則）；其他 6 種怪物還沒有模型，不放替代品
 * - 戰鬥：攻擊 0.5 秒一下、0.2 秒命中，依攻速加快（上限 160）；數值為「測試設定」（fieldRules.ts）
 * - 掉落、背包、寵物（孵化、時間成長、餵食、進化、方案 A 鑑定、裝備、跟隨、屬性加成）
 * - 寵物設定：預設用明確標示的「測試設定」；&pets=official 使用正式設定（缺值時寵物停用、遊戲照常）
 * 網址：&g=female、&lod=lite、&charshadow=realtime、&p3=0、&ver=c10b5、&autoplay=fight&duration=60
 */

const ITEM_LABEL: Record<ItemId, string> = { seed: "種子", egg: "孵化蛋", birdEgg: "鳥蛋", monsterMaterial: "怪物材料", shopFeed: "商店飼料" };
const ITEM_COLOR: Record<ItemId, string> = { seed: "#7bd96a", egg: "#fff3d6", birdEgg: "#9fd3ff", monsterMaterial: "#c79bff", shopFeed: "#ffcf6b" };
const SAVE_KEY = "starwish.stage56.pets.v1";
const ZONE01 = ZONES.find((z) => z.id === "01")!;
/** 羽風高地（Lv.7 風羽狐，上限 4 隻；layout 既定） */
const START = MAIN_ROUTE[0]!;

export interface PlayApi {
  ready: boolean;
  /** Stage 8.8-P2 效能量測（唯讀；陰影投射、Draw Calls、階段、解析度） */
  diag?: () => Record<string, unknown>;
  /** Stage 8.8-P2 量測用：暫時關閉陰影，計算陰影佔多少繪製 */
  setShadowEnabled?: (on: boolean) => void;
  info(): {
    gender: NoviceGender;
    lod: NoviceLod;
    file: string;
    /** Stage 7.2：角色模型（新版 Tripo 模組化／上一版） */
    avatarModel: { modular: boolean; weapon: string | null; bones: number; triangles: number; parts: { kind: string; file: string; meshes: number; remapped: boolean }[]; clips: string[]; attackClips: string[]; allClips: string[]; version: string; sockets: { R: boolean; L: boolean }; secondary: string[]; loco: string; selfSkillStarts?: number };
    state: string;
    pos: number[];
    hp: number;
    maxHp: number;
    down: boolean;
    speed: number;
    runRate: number;
    slide: number;
    attack: { interval: number; hitAt: number; attackSpeed: number; damage: number };
    stats: CharacterStats;
    kills: number;
    hits: number;
    /** 遊戲時間（秒；每幀最多前進 0.1 秒，低 FPS 時比實際時間慢） */
    gameTime: number;
    drops: number;
    picked: number;
    loot: number;
    monsters: ({ id: string; state: string; hp: number; x: number; z: number } & Record<string, unknown>)[];
    /** Stage 7.2：羽風高地的怪物狀態 */
    foxStatus: string;
    /** Stage 7.2：原野各區的骨骼動畫怪物（已交付／未交付） */
    fieldMonsters: { zone: string; zoneName: string; monster: string; delivered: boolean; count: number; status: string }[];
    /** Stage 7.4：怪物距離分級（各等級隻數） */
    monsterDetail: { on: boolean; near: number; mid: number; far: number; hidden: number; offscreen: number };
    /** Stage 7.3：戰鬥特效計數 */
    combatFx: { tier: string; hitFx: number; numbers: number; hurt: number; respawnFx: number; damageShown: number; knockbacks: number; knockSkipped: number } | null;
    pets: { enabled: boolean; mode: string; reason: string; items: Record<ItemId, number>; count: number; equipped: number | null; followerVisible: boolean; followerDist: number; follower: { gap: number; facing: number; playerYaw: number; pos: [number, number, number]; head: [number, number, number]; player: [number, number, number] } };
    render: { p3: boolean; pipeline: boolean; charShadow: CharShadowMode; drawCalls: number; fps: number; contextLost: number; triangles: number; veg: ReturnType<VegetationView["stats"]> | null };
  };
  setMove(x: number, y: number): void;
  /** skill：多人模式的武器展示技能（短劍三連斬／法杖魔法彈；&mpskill= 可換），一樣要先選目標 */
  press(a: "attack" | "jump" | "skill"): void;
  /** Stage 7.6 指定目標（測試用；遊戲內是點選怪物） */
  lockTarget(id: string | null, kind?: "enemy" | "ally" | "self"): boolean;
  lockNearest(): string | null;
  lockState(): { current: { kind: string; id: string } | null; ring: boolean; ringColor: number[]; cancelButton: boolean; stats: unknown; rejects: unknown[]; log: unknown[]; lastTap?: unknown };
  /** 在畫布座標（CSS 像素）點一下＝選目標；screenOf：怪物在畫布上的位置（CSS 像素） */
  tapScreen(x: number, y: number): string | null;
  screenOf(id: string): { x: number; y: number; visible: boolean } | null;
  teleport(x: number, z: number): void;
  toZone01(): void;
  /** 測試用：玩家生命回滿（解除倒地以外的狀態不變） */
  heal(): void;
  /** Stage 7.5：武器掛載測試（Claude C 展示武器）；回傳掛點與手骨世界座標 */
  weaponTest(kind: "sword" | "staff" | null, hand?: "R" | "L"): { attached: boolean; socket: number[] | null; hand: number[] | null; dist: number | null };
  /** Stage 7.5 第二階段：多位玩家共用模型貼圖（載入 n 個共用 n75 Lite，回報貼圖／材質數，之後移除） */
  sharedAvatarTest(n: number): Promise<{ n: number; texBefore: number; texAfterFirst: number; texAfterAll: number; materials: number; usedTextures: number; meshes: number; containers: number }>;
  /** Stage 7.5 第二階段：本地玩家技能（測試用） */
  skill(id: string): { ok: boolean; reason?: string; targetId?: string | null; rate?: number };
  skillState(): { enabled: boolean; busy: boolean; active: string | null; t: number; stats: unknown; cooldowns: Record<string, number>; log: unknown[]; audio: boolean; trail: boolean; fx: unknown; combatFx: unknown; prewarmMs: number | null; loop: { started: boolean; frames: number; now: number }; hitLog: { id: string; dmg: number; hpBefore: number; hpAfter: number; t: number }[] };
  /** 戰鬥 HUD 設定（暫定）：畫面閃光、鏡頭震動倍率、傷害數字；以及預留的戰鬥文字樣式測試 */
  combatHud(p?: { flash?: boolean; shake?: number; numbers?: boolean }): unknown;
  combatText(kind: "damage" | "crit" | "heal" | "miss" | "block" | "hurt", value: number | string): boolean;
  /** 切換畫質 high → low → medium → 原畫質：回報貼圖／材質數變化、是否有材質引用到已刪除的貼圖 */
  combatFxQualityCycle(): Promise<unknown>;
  setAttackStyle(style: string): boolean;
  previewClip(name: string): boolean;
  secondary(): Record<string, { pitch: number; roll: number }>;
  /** 測試用（Stage 7.4 持續普攻測試）：設定某隻怪物的血量（不改上限、不影響其他規則） */
  setMonsterHp(id: string, hp: number): boolean;
  pet: {
    give(item: ItemId, n?: number): void;
    hatch(source: PetSourceId): number | null;
    timeWarp(seconds: number): void;
    feed(food: FeedId): boolean;
    appraise(): Promise<boolean>;
    evolve(): boolean;
    equip(id: number | null): boolean;
    reset(): void;
    list(): { id: number; stage: number; affixes: unknown }[];
    bag(): { id: string; kind: string; affixes: unknown }[];
    appraiseItem(itemId: string): Promise<{ ok: boolean; affixes: unknown }>;
    hatchItem(itemId: string): number | null;
  };
  bench(seconds: number): Promise<BenchReport>;
  perf: { session(): ReturnType<PerfOverlay["session"]>; reset(): void };
  /** Stage 7（?play=world）才有 */
  world?: { info(): Record<string, unknown>; toVillage(): void; setHp(hp: number): void; mana(): Record<string, unknown>; setMp(mp: number): void; skyPeek(on: boolean): void; potions(): Record<string, unknown>; usePotion(id?: string): Record<string, unknown>; givePotion(id: string, n: number): boolean; dropEquip(def: string, dx?: number, dz?: number): boolean; equipCmd(cmd: string, arg: string): { ok: boolean; fail: string | null } | null | Promise<{ ok: boolean; fail: string | null }>; mpEquip(): Record<string, unknown> | null; quests(): Record<string, unknown> | null; questHud(): Record<string, unknown> | null; skillCasts(): Record<string, unknown>; rest(): Record<string, unknown>; combat(force?: "hit" | "miss" | "crit" | "block" | null): Record<string, unknown> };
}

interface BenchReport {
  seconds: number;
  avgFps: number;
  low1Fps: number;
  minFps: number;
  avgDraw: number;
  kills: number;
  contextLost: number;
  first30: number;
  last30: number;
  quality: string;
  gender: string;
  lod: string;
  charShadow: string;
}

declare global {
  interface Window {
    __starwishPlay?: PlayApi;
  }
}

/** world：Stage 7 完整遊戲（?play=world）；沒有 = Stage 5.6 整合測試頁（?play=starsprout，行為不變） */
export async function startStarsproutGame(canvas: HTMLCanvasElement, hudRoot: HTMLElement, world: WorldSession | null = null): Promise<void> {
  const g = new StarsproutGame(canvas, hudRoot, world);
  await g.init();
  g.start();
}

class StarsproutGame {
  private readonly params = new URLSearchParams(location.search);
  private gender: NoviceGender = this.params.get("g") === "female" ? "female" : "male";
  private lod: NoviceLod & MapLod = this.params.get("lod") === "lite" ? "lite" : "hq";
  private readonly charShadow: CharShadowMode = this.params.get("charshadow") === "realtime" ? "realtime" : "blob";
  private readonly p3 = this.params.get("p3") !== "0";
  private version: string = this.params.get("ver") === "c10b5" ? "c10b5" : "c10b5a";
  /** Stage 7 完整遊戲的共用存檔（null = Stage 5.6 測試頁） */
  private readonly ws: WorldSession | null;
  private wpanel: WorldPanel | null = null;
  private questHud: QuestHud | null = null;
  private downAt: number | null = null;
  /** Stage 9.2c：這次進入原野後因倒地損失的經驗（測試用） */
  private expLostOnDeath = 0;
  /** Stage 8.2：多人模式的伺服器權威戰鬥（單機為 null） */
  private mpField: MpFieldCombat | null = null;
  private look: AppliedLook | null = null;
  /** Stage 8.8：天空方向檢查用（測試 API；正常遊玩永遠 false） */
  private skyPeek = false;
  private northHinted = false;
  /** Stage 8.8：單機髮色染色的材質數（n75＝0） */
  hairTinted = 0;
  /** 倒地：多人模式以伺服器為準 */
  private get isDownNow(): boolean {
    const c = this.mpField?.client;
    return c ? !!c.self?.down || c.down : this.combat.isDown;
  }
  private leaving = false;
  private goldDropped = 0;
  private goldPicked = 0;
  private lootGold = new Map<number, { uid: string; gold: number; from: string }>();
  /** Stage 9.4b：地上的裝備掉落物（單機）：掉落物編號 → 裝備 id、來源怪物 */
  private lootEquip = new Map<number, { def: string; from: string }>();
  private lootEquipMat: StandardMaterial | null = null;
  private equipDropped = 0;
  private equipPicked = 0;
  private bagFullToastAt = -Infinity;
  private readonly quality: QualitySettings;
  /** Stage 8.8-P2：正式遊戲畫質（唯一來源 worldQuality.ts；依地圖決定陰影剔除） */
  private readonly wq: WorldQuality;
  /** 星芽原野高畫質：陰影投射物依「影子能伸多遠」剔除 */
  private shadowCull: ShadowReachCuller | null = null;
  private readonly engine: Engine;
  private readonly scene: Scene;
  /** Stage 8.8：這張野外地圖（星芽原野／星廢垃圾場；同一套野外遊戲） */
  private readonly mapId: "starsprout" | "junkyard";
  /** 星廢垃圾場轉接（B 的地形、碰撞、場景）；星芽原野為 null */
  private readonly jy: JunkyardField | null;
  /** 星芽原野地形（移動用 resolveMove）；垃圾場為 null */
  private readonly fieldTerrain: StarsproutTerrain | null;
  private readonly terrain: FieldGround;
  private readonly world: FieldScenery;
  private readonly sun: DirectionalLight;
  private readonly shadows: ShadowGenerator;
  private readonly render: RenderSetup;
  private readonly camera: ThirdPersonCamera;
  private readonly hud: Hud;
  private readonly perf: PerfOverlay;
  private readonly input = new InputState();
  private readonly keyboard: KeyboardInput;
  private readonly joystick: VirtualJoystick;
  private camObs: CameraObstacleQuery | null = null;
  private veg: VegetationView | null = null;
  private props: PropsView | null = null;
  private colliders: readonly Collider[] = MAP_COLLIDERS;
  private readonly pos = new Vector3();
  private yaw = 0;
  private now = 0;
  private contextLost = 0;
  private avatar!: NoviceAvatar;
  private monsters: MonsterController[] = [];
  /** Stage 7.2：羽風高地的怪物狀態（畫面與測試顯示） */
  private foxStatus = "";
  /** Stage 7.3：戰鬥特效（完整遊戲） */
  private fx: FieldCombatFx | null = null;
  private readonly alivePos: { x: number; y: number; z: number }[] = [];
  private readonly sepPlayer = { x: 0, z: 0, minDist: 0.85 };
  private _instances: MonsterInstance[] | null = null;
  /** 怪物實例陣列（怪物清單建立後不變；每幀不重新 map） */
  private get monsterInstances(): MonsterInstance[] {
    if (!this._instances || this._instances.length !== this.monsters.length) this._instances = this.monsters.map((m) => m.instance);
    return this._instances;
  }
  private knockbacks = 0;
  private knockSkipped = 0;
  private readonly kb = new FieldKnockback();
  private get tq(): TerrainQuery {
    return (this._tq ??= this.jy ? this.jy.tq : new FieldTerrainQuery(this.terrain, this.colliders));
  }
  private _tq: TerrainQuery | null = null;
  /** Stage 8.8：一步移動（地圖各自的碰撞與坡度規則） */
  private moveStep(x0: number, z0: number, x1: number, z1: number): { x: number; z: number } {
    if (this.jy) return this.jy.move(x0, z0, x1, z1);
    return resolveMove(this.fieldTerrain!, this.colliders, PLAYER_RADIUS, x0, z0, x1, z1);
  }
  /** 沒有世界存檔（舊預覽）時的等級與經驗 */
  private readonly localProgress = { level: 1, exp: 0 };
  private expGained = 0;
  /** Stage 7.2：原野各區的骨骼動畫怪物（已交付／未交付） */
  private readonly fieldStatus: { zone: string; zoneName: string; monster: string; delivered: boolean; count: number; status: string }[] = [];
  private readonly combat = new PreviewCombat();
  private stats: CharacterStats = { ...FIELD_TEST.baseStats };
  private readonly rng = createRng(Number(this.params.get("seed") ?? Date.now()) >>> 0);
  /** Stage 9.4b：裝備掉落用自己的亂數（不動到原本掉落、金幣的亂數順序） */
  private readonly equipRng = createRng((Number(this.params.get("seed") ?? Date.now()) ^ 0x9e3779b9) >>> 0);
  /** Stage 9.4b-2：命中／暴擊／格擋用自己的亂數（不動到原本掉落、金幣、裝備掉落的亂數順序） */
  private readonly combatRng = createRng((Number(this.params.get("seed") ?? Date.now()) ^ 0x51ed270b) >>> 0);
  /** 目前的命中／暴擊／格擋機率（單機世界模式才有；多人由伺服器判定、舊預覽頁沒有這些規則） */
  private combatRates: CombatRates | null = null;
  /** 自動測試：固定判定結果（null＝照機率擲） */
  private forcedRoll: "hit" | "miss" | "crit" | "block" | null = null;
  private readonly pets: PetManager;
  private readonly merchant: PetMerchantService;
  /** 星靈鑑定服務（Claude B 鑑定視窗規格 V2.1）；整合頁暫時在背包直接呼叫 */
  private readonly appraisal: PetAppraisalService;
  private reqSeq = 0;
  private readonly follower: PetFollower;
  private readonly loot = new FieldLoot(FIELD_TEST.pickupRadius, FIELD_TEST.lootLifetime);
  private readonly lootMeshes = new Map<number, Mesh>();
  private readonly lootMats = new Map<ItemId, StandardMaterial>();
  private goldMat: StandardMaterial | null = null;
  private lockRing!: Mesh;
  private pending: { jump?: boolean; attack?: boolean; hurt?: boolean } = {};
  private attackTargetId: string | null = null;
  private downT = 0;
  private curSpeed = 0;
  private kills = 0;
  /**
   * 精英／Boss 的專屬招式（單機世界模式的星芽原野；規則與數值在 src/monsters/skills/monsterSkills.ts，測試設定）。
   * 進行中的施放：怪物代號 → 範圍與時間（開始施放時鎖定）。多人模式由伺服器決定（還沒做）；舊預覽頁沒有。
   */
  private readonly skillCasts = new Map<string, { plan: SkillCastPlan; attackId: number; startedAt: number; handle: { cancel(): void } | null }>();
  private skillCastSeq = 0;
  private readonly skillStats = { casts: 0, hits: 0, dodged: 0, cancelled: 0, last: null as null | { monster: string; skill: string; result: "hit" | "dodged" | "cancelled"; damage: number; at: number } };
  private hits = 0;
  private dropCount = 0;
  private picked = 0;
  private petClock = Date.now();
  /** 測試 API 快轉的寵物時間（world 模式用真實時間 + 快轉量） */
  private petSkew = 0;
  private petTick = 0;
  private fpsTimer = 0;
  private panel!: HTMLDivElement;
  private panelBody!: HTMLDivElement;
  private panelTab: "bag" | "pet" | "perf" = "bag";
  private panelMsg = "";
  /** Stage 9.6：這一次打倒怪物帶來的任務進度文字（接在擊敗提示後面） */
  private questNote = "";
  /** 剛剛的任務進度（給緊接著的「撿到…」提示帶上） */
  private questNoteCarry: { text: string; at: number } | null = null;
  private benchRun: { dts: number[]; draws: number[]; t: number; dur: number; kills0: number; resolve: (r: BenchReport) => void } | null = null;
  private autoFight = false;
  private lastBench: BenchReport | null = null;

  private readonly hudRoot: HTMLElement;
  private readonly earTmp = new Vector3();
  private rememberT = 0;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement, ws: WorldSession | null = null) {
    this.hudRoot = hudRoot;
    this.ws = ws;
    this.mapId = ws?.save.character.map === "junkyard" ? "junkyard" : "starsprout";
    this.jy = this.mapId === "junkyard" ? sharedJunkyardField() : null;
    this.fieldTerrain = this.jy ? null : new StarsproutTerrain();
    this.terrain = this.jy ? this.jy.ground : this.fieldTerrain!;
    if (ws) {
      this.gender = ws.gender;
      this.version = noviceVersionFor(this.gender, this.params);
      this.lod = pickModelLod(this.params);
    }
    // Stage 8.8-P2：畫質從 worldQuality.ts 取得（有 WorldSession＝正式遊戲；獨立頁維持舊表）；&wq=legacy＝改善前對照
    this.wq = ws
      ? worldQualitySettings(pickQuality().level, { legacy: wantsLegacyWorldQuality(this.params), map: this.mapId })
      : (() => {
          const q = pickQuality();
          return { ...q, source: "legacy" as const, world: { worldCasters: q.shadows.filter === "contact", casterCull: false, range: Infinity, cullMode: "none" as const } };
        })();
    const base: QualitySettings = this.wq;
    // P3-2：不建立半浮點 HDR 後製管線、改用畫布原生 MSAA（&p3=0 回到原設定對照）
    this.quality = this.p3 && base.postProcess ? { ...base, postProcess: false, canvasAntialias: true } : base;
    this.engine = createEngine(canvas, this.quality);
    this.engine.onContextLostObservable.add(() => this.contextLost++);
    const scene = new Scene(this.engine);
    this.scene = scene;
    const dome = createSkyDome(scene);
    scene.ambientColor = new Color3(0.35, 0.33, 0.4);
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogStart = this.lod === "hq" ? 55 : 40;
    scene.fogEnd = this.lod === "hq" ? 150 : 110;
    scene.fogColor = SKY_COLORS.fog.clone();
    scene.skipPointerMovePicking = true;
    const hemi = new HemisphericLight("skyLight", new Vector3(0.2, 1, 0.1), scene);
    hemi.intensity = 0.78;
    hemi.diffuse = new Color3(1, 0.98, 1);
    hemi.groundColor = new Color3(0.62, 0.7, 0.6);
    this.sun = new DirectionalLight("sun", new Vector3(-0.45, -1, 0.35).normalize(), scene);
    this.sun.intensity = 0.75;
    this.sun.diffuse = new Color3(1, 0.95, 0.86);
    this.sun.autoUpdateExtends = false;
    this.sun.orthoLeft = -WORLD_SHADOW_BOX;
    this.sun.orthoRight = WORLD_SHADOW_BOX;
    this.sun.orthoTop = WORLD_SHADOW_BOX;
    this.sun.orthoBottom = -WORLD_SHADOW_BOX;
    this.sun.shadowMinZ = 1;
    this.sun.shadowMaxZ = 90;
    this.shadows = createShadows(this.sun, this.quality);
    this.shadows.darkness = 0.35;
    // Stage 7.4：高畫質柔和陰影改用 Stage 5.3 已驗收的 PCSS32（取樣品質中；陰影類型、柔和範圍、貼圖 2048、偏移、濃度都不變）。
    // 原本原野沿用 PCSS64，和已驗收的遊戲設定不一致。&shadowq=original 可改回比較
    const contactQ = contactShadowQuality(this.quality.shadows.filter, "v38r", renderExperimentsFromSearch(location.search));
    if (contactQ && this.shadows.useContactHardeningShadow) this.shadows.filteringQuality = contactQ === "medium" ? ShadowGenerator.QUALITY_MEDIUM : ShadowGenerator.QUALITY_HIGH;

    // Stage 8.8：星廢垃圾場的霧與天空色（B 的預覽頁數值）
    const jyFogEnd = this.jy ? JunkyardField.sceneLook(scene, this.quality.level) : 0;
    this.pos.set(START.x, this.terrain.surface(START.x, START.z), START.z);
    this.yaw = Math.atan2(MAIN_ROUTE[1]!.x - START.x, MAIN_ROUTE[1]!.z - START.z);
    if (ws) {
      // Stage 7：存檔位置（同一張地圖）或傳送抵達點（原野＝營地；垃圾場＝入口傳送陣北側）
      const c = ws.save.character;
      const arrival = this.mapId === "junkyard" ? JUNKYARD_ENTRY_PORTAL.arrival : FIELD_CAMP_ARRIVAL;
      const saved = c.map === this.mapId && c.x !== null && c.z !== null && (!this.jy || this.jy.grid.walkable(c.x, c.z));
      const x = saved ? c.x! : arrival.x;
      const z = saved ? c.z! : arrival.z;
      this.pos.set(x, this.terrain.surface(x, z), z);
      this.yaw = saved && c.yaw !== null ? c.yaw : arrival.yaw;
    }
    this.camera = new ThirdPersonCamera(scene, this.pos, (x, z) => this.terrain.surface(x, z), {
      keepPitch: true,
      obstruct: (tx, ty, tz, dx, dy, dz, maxR) => (this.camObs ? this.camObs.distance(tx, ty, tz, dx, dy, dz, maxR) : maxR),
    });
    scene.activeCamera = this.camera.camera;
    this.camera.snap(this.pos, this.alphaBehind(this.yaw), TUNING.camera.defaultBeta, TUNING.camera.distance);
    this.render = setupRendering(scene, this.camera.camera, this.quality);
    if (this.jy) {
      // Stage 8.8：星廢垃圾場（B 的 JunkyardWorld＋地標＋卡通材質）；天空球縮到遠裁切面以內（與 B 的預覽頁相同）
      this.camera.camera.maxZ = jyFogEnd + 30;
      dome.scaling.setAll(((jyFogEnd + 30) * 0.9) / 300);
      if (this.render.glow) this.render.glow.isEnabled = false;
      this.world = this.jy.build(scene, this.quality.level, this.shadows, this.pos.x, this.pos.z);
      this.colliders = this.jy.circles;
    } else {
      const fieldTerrain = this.fieldTerrain!;
      this.world = buildStarsproutWorld(scene, fieldTerrain, this.shadows, this.render.glow, this.lod);
      if (this.wq.world.cullMode === "shadow-reach")
        this.shadowCull = new ShadowReachCuller(this.shadows, { boxHalfDiag: WORLD_SHADOW_BOX_HALF_DIAG, sunDir: this.sun.direction, ground: (x, z) => fieldTerrain.surface(x, z) });
      // 道具、植被投射陰影：高畫質（P2 之前以「PCSS」判斷＝只有高畫質；改成看畫質設定，PCF 之後仍然保留）
      const contactShadows = this.wq.world.worldCasters ? this.shadows : null;
      let colliders: Collider[] = [...MAP_COLLIDERS];
      this.props = buildPropsView(scene, fieldTerrain, this.lod, contactShadows);
      colliders = colliders.concat(propColliders());
      const layout = buildVegetation(fieldTerrain, this.lod === "hq" ? VEG_HQ : VEG_LITE, undefined, propExclusions());
      this.veg = buildVegetationView(scene, layout, this.lod, contactShadows);
      colliders = colliders.concat(layout.colliders);
      this.colliders = colliders;
      // Stage 8.1：多人模式的移動預測直接沿用這份地形與碰撞（與伺服器相同的 MAP_COLLIDERS＋道具＋植被）
      if (ws?.mp) registerStarsprout(fieldTerrain, colliders);
    }
    this.camObs = new CameraObstacleQuery(cameraObstaclesFrom(this.colliders as Collider[], (x, z) => this.terrain.surface(x, z)), TUNING.camera.maxDistance);
    this.world.setLabels(false);

    // 寵物：預設測試設定（明確標示）；&pets=official → 正式設定（缺值時停用，遊戲照常）
    const mode = this.params.get("pets") === "official" ? "official" : "preview";
    let saved: string | null = null;
    try {
      saved = ws ? null : localStorage.getItem(SAVE_KEY);
    } catch {
      saved = null;
    }
    this.pets = ws ? ws.pets : new PetManager(petCfgJson as unknown as PetConfig, this.rng, mode, saved);
    this.merchant = createPetMerchantService(this.pets);
    this.appraisal = ws ? ws.appraisal : createPetAppraisalService(this.pets);
    if (!ws) this.pets.on(() => this.persist());
    this.follower = new PetFollower(scene, this.pets.cfg.visual?.stageSize);

    this.hud = new Hud(hudRoot);
    this.hud.setLevel(1);
    const build = hudRoot.querySelector<HTMLSpanElement>(".hud-build");
    if (build) build.textContent = ws ? `Stage 8.8 ${MAP_NAME[this.mapId]} ${this.gender === "male" ? "男" : "女"}・${this.lod === "hq" ? "HQ" : "Lite"}${ws.mode === "test" ? "・測試設定" : ""}` : `Stage 5.6 整合測試 ${this.gender === "male" ? "男" : "女"}・${this.lod === "hq" ? "HQ" : "Lite"}・${this.version.toUpperCase()}`;
    const relabel = (cls: string, text: string, hide = false): void => {
      const b = hudRoot.querySelector<HTMLButtonElement>(cls);
      if (b) {
        b.textContent = text;
        if (hide) b.style.display = "none";
      }
    };
    if (ws?.mp) {
      // Stage 8.2：多人模式第三顆按鈕＝展示技能（Claude C 的技術展示技能，不是正式職業技能）
      relabel(".skill-1", "背包");
      relabel(".skill-2", "寵物");
      relabel(".skill-3", "技能");
    } else if (ws) {
      // Stage 7：一般移動沒有跳躍按鈕（企劃規則）；跳躍動畫保留給技能
      relabel(".skill-1", "背包");
      relabel(".skill-2", "寵物");
      this.hud.useRestButton();
    } else {
      relabel(".skill-1", "跳躍");
      relabel(".skill-2", "背包");
      relabel(".skill-3", "寵物");
    }
    // Stage 9.3：藥水快捷鍵（世界模式才有；多人模式要伺服器支援商店功能才顯示，連線後在 updatePotionButton 補上）
    if (ws && !ws.mp) this.hud.addPotionButton();
    this.hud.events.on("skillPressed", ({ slot }) => {
      if (slot === "attack") this.tryAttack(true);
      else if (slot === "potion") this.usePotionQuick();
      else if (slot === "rest") this.toggleRest();
      else if (ws?.mp && slot === "skill3") this.castSkill(this.mpWeaponSkill());
      else if (ws) {
        if (slot === "skill1") this.wpanel?.open("bag");
        else if (slot === "skill2") this.wpanel?.open("pet");
        else if (slot === "skill3") this.toggleRest();
      } else if (slot === "skill1") this.pending.jump = true;
      else if (slot === "skill2") this.openPanel("bag");
      else this.openPanel("pet");
    });
    this.joystick = new VirtualJoystick(this.hud.joystickZone, this.input, TUNING.joystick.radius, TUNING.joystick.deadZone);
    new CameraTouchControl(canvas, this.input, TUNING.camera.rotateSensitivity, TUNING.camera.pitchSensitivity, TUNING.camera.pinchSensitivity);
    // Stage 7.6：點選怪物鎖定目標（點擊才算；拖曳轉鏡頭、雙指縮放不會選目標）
    this.setupTargetPicking(canvas);
    const block = (e: Event): void => e.preventDefault();
    for (const ev of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(ev, block, { passive: false });
    canvas.addEventListener("contextmenu", block);
    this.keyboard = new KeyboardInput(this.input, () => this.joystick.active);
    window.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !ws) this.pending.jump = true;
      if (e.code === "KeyJ" || e.code === "Enter") this.tryAttack(true);
    });
    // Stage 8.8-P2／P3：正式遊戲（有 WorldSession）用動態解析度 v2＋階段量測
    this.perf = new PerfOverlay(this.engine, scene, this.quality, hudRoot, { world: !!ws });
    if (ws) this.perf.setLabels({ model: MODEL_LOD_LABEL[this.lod], map: MAP_NAME[this.mapId] });
    window.addEventListener("resize", () => this.engine.resize());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.engine.stopRenderLoop(this.frame);
      else this.engine.runRenderLoop(this.frame);
    });
    if (ws?.quests) {
      // Stage 9.6：任務提示（單機）。打怪的進度接在擊敗提示後面；新任務、其他進度另外提示；任務獎勵升級 → 重新套用能力、回滿生命
      ws.quests.on((n) => {
        if (n.kind === "progress") {
          this.questNote = questProgressToast(n.text, n.completed);
          window.setTimeout(() => {
            // 不是打怪帶來的進度（例如到達地圖、穿上裝備）→ 沒有人接走，自己提示
            if (this.questNote) this.hud.toast(this.questNote, 2200);
            this.questNote = "";
          }, 0);
        } else if (n.kind === "accepted") window.setTimeout(() => this.hud.toast(`新任務：${n.title}（選單 → 任務）`, 2600), 2400);
        // Stage 9.6 第 5 段（多人）：領取的結果是伺服器回覆之後才知道的（單機在按下去的當下就提示了）
        else if (n.kind === "claimed" && ws.mp) this.hud.toast(`任務完成：${n.title}｜${n.reward}`, 2600);
        else if (n.kind === "failed") this.hud.toast(n.message, 2400);
      });
      ws.onQuestLevelUp = () => {
        this.applyStats(true);
        window.setTimeout(() => this.hud.toast(`升級！Lv.${ws.progress.level}　生命、攻擊、防禦提升`, 1800), 1500);
      };
    }
    if (ws) {
      this.wpanel = new WorldPanel(hudRoot, ws, {
        clock: () => this.petClock,
        changed: (msg) => this.afterPetChange(msg),
        perf: () => this.perf,
        potions: () => (ws.mp && !ws.mp.shopSupported ? [] : ws.potionCfg.items.map((d) => ({ id: d.id, name: d.name, heal: d.heal, mana: d.mana ?? 0, minLevel: d.minLevel, qty: this.potionBag()[d.id] ?? 0 }))),
        usePotion: (id) => void this.usePotionQuick(id),
        stats: () => {
          const t = this.combat.tuning;
          return { base: baseStatsForLevel(this.ws ? this.ws.progress.level : this.localProgress.level), now: this.stats, combat: `戰鬥（測試設定）：每下 ${t.attackDamage} 傷害、${t.attackInterval.toFixed(3)} 秒一下、受到傷害 ×${t.damageTakenMul.toFixed(2)}｜擊倒 ${this.kills}、撿到金幣 ${this.goldPicked}` };
        },
        extra: (_body, btn) => {
          const go = (k: string, v: string | null): void => {
            this.rememberPos();
            const q = new URLSearchParams(location.search);
            if (v === null) q.delete(k);
            else q.set(k, v);
            location.search = q.toString();
          };
          btn(`模型 LOD：${MODEL_LOD_LABEL[this.lod]} → 換 ${this.lod === "hq" ? "Lite" : "HQ"}`, () => go("lod", this.lod === "hq" ? "lite" : "hq"));
          btn(this.charShadow === "blob" ? "角色即時陰影" : "腳下柔邊陰影", () => go("charshadow", this.charShadow === "blob" ? "realtime" : null));
          if (!this.jy) {
            btn("傳送到星露草坪", () => this.toZone01());
            btn("回營地", () => this.teleport(FIELD_CAMP_ARRIVAL.x, FIELD_CAMP_ARRIVAL.z));
          } else btn("回垃圾場入口", () => this.teleport(JUNKYARD_ENTRY_PORTAL.arrival.x, JUNKYARD_ENTRY_PORTAL.arrival.z));
          for (const sec of [60, 180]) btn(`實玩效能測試 ${sec} 秒`, () => {
            this.wpanel?.close();
            void this.bench(sec);
          }, !this.benchRun);
          if (this.lastBench) {
            const r = this.lastBench;
            const ta = document.createElement("textarea");
            ta.readOnly = true;
            ta.style.cssText = "width:100%;height:60px;font-size:11px";
            ta.value = JSON.stringify(r);
            _body.appendChild(ta);
          }
        },
      });
      // Stage 9.6 第 3 段：HUD 任務追蹤、完成橫幅（單機；&hud=classic＝不顯示，HUD 和原本相同）
      if (ws.quests?.enabled && this.params.get("hud") !== "classic") {
        const qh = new QuestHud(hudRoot, ws.quests, {
          openPanel: () => this.wpanel?.open("quest"),
          afterClaim: (ok, msg) => {
            this.hud.toast(msg, ok ? 2600 : 2400);
            if (ok) this.afterPetChange(msg);
          },
        });
        this.questHud = qh;
        ws.quests.on((n) => {
          if (n.kind === "progress" && n.completed) qh.notifyCompleted(n.id);
        });
      }
      window.addEventListener("pagehide", () => this.rememberPos());
    } else this.buildPanel();
  }

  /** Stage 7：記錄目前位置與生命（切換頁面、定期） */
  private rememberPos(): void {
    if (!this.ws || this.leaving) return;
    this.saveCooldowns();
    this.ws.remember(this.mapId, this.pos.x, this.pos.z, this.yaw, this.combat.isDown ? null : this.combat.hp);
    this.ws.persist();
  }

  async init(): Promise<void> {
    const scene = this.scene;
    // ---------- 角色 ----------
    // 角色模型：已驗收的初心者 C1.0-B5b（Stage 7.2 新版 Tripo 美術驗收不通過，已封存）。
    // 模組化換裝載入程式保留；只有網址加 &nv72=1 且封存的檔案有部署時才會使用（正式預覽不部署那些檔案）
    const modelsUrl = `${import.meta.env.BASE_URL}models/`;
    const useNew = this.params.get("nv72") === "1" && (await modularAvailable(modelsUrl, this.gender, this.lod));
    this.avatar = useNew
      ? await NoviceAvatar.loadModular(scene, { gender: this.gender, lod: this.lod, baseUrl: modelsUrl, appearance: this.ws?.save.character.appearance ?? defaultAppearance() })
      : await NoviceAvatar.load(scene, { gender: this.gender, lod: this.lod, baseUrl: `${import.meta.env.BASE_URL}models/`, version: this.version });
    this.avatar.setupShadow(this.charShadow, scene, this.shadows);
    this.setupStage75(scene);
    // Stage 8.2：多人模式套用伺服器保存的外觀（髮色、武器）；與其他玩家看到的一致
    // n75 是單一網格（沒有分開的頭髮／武器零件）→ 不套 C1.0-B5b 的外觀零件；武器改用骨骼掛點（Weapon_R），種類沿用伺服器保存的外觀
    if (this.ws?.mp && !useNew && this.version !== "n75") this.look = await applyNoviceLook(scene, this.avatar, this.gender, this.ws.save.character.appearance);
    if (this.ws && !this.ws.mp && !useNew) this.hairTinted = tintNoviceHair(this.avatar, this.ws.save.character.appearance.hairColor);
    if (this.ws?.mp && this.version === "n75") this.equipTestWeapon(this.ws.save.character.appearance.weapon === "staff" ? "staff" : "sword", "R");
    const sky = scene.getMeshByName("PH_skyDome");
    if (sky) {
      const probe = new ReflectionProbe("playEnv", 128, scene, true, true);
      probe.position = new Vector3(0, 0.8, 0);
      probe.renderList!.push(sky);
      probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      this.avatar.setMetalReflection(probe.cubeTexture);
    }
    this.avatar.root.position.copyFrom(this.pos);
    this.avatar.root.rotation.y = this.yaw;

    // ---------- 怪物：星露草坪 6 隻星露啵啵 V3.8R ----------
    const quality = this.quality.level;
    const registry = registerBabylonVisuals(createMonsterRegistry({ legacyAggressive: !this.ws }), { scene, shadows: this.shadows, quality });
    const factory = new MonsterFactory(registry);
    if (this.jy) {
      await this.spawnJunkyard(scene, quality);
    } else {
      this.monsters = zoneSpawnPoints(ZONE01.x, ZONE01.z, ZONE01.r, FIELD_TEST.boboCount).map((p) =>
        factory.create("star_dew_bobo", { x: p.x, y: this.terrain.surface(p.x, p.z), z: p.z }, { modelId: BOBO_MODEL_IDS.v38r, animationProfileId: BOBO_PROFILE_IDS.v38r, ...(this.ws?.mp ? { ai: false } : {}) }),
      );
      // ---------- Stage 7.2：骨骼動畫怪物（M004～M007；GLB 列在 models/monsters/manifest.json 才會出現，沒交付的區域保持空的） ----------
      // &rigfixture=1（只供自動測試）：風羽狐檔案還沒交付時，用灰色方塊的接口測試替身驗證 AI、命中與重生（只放羽風高地）
      // Stage 7.3 效能：原野同時有 6 種骨骼動畫怪物（21 隻）。HQ 每種 3 張 2048 貼圖，6 種約 18 張 → iPhone 記憶體風險高；
      // 怪物一律用 Lite（貼圖 1024／512、量化頂點，外觀與動畫相同）。&monlod=hq 可切回 HQ 比較。
      const rigLod = this.params.get("monlod") === "hq" ? "hq" : this.params.get("monlod") === "lite" ? "lite" : this.ws ? "lite" : this.lod;
      const rigReg = registerBabylonVisuals(createMonsterRegistry({ legacyAggressive: !this.ws }), { scene, shadows: this.shadows, quality, modelLod: rigLod });
      const rigFactory = new MonsterFactory(rigReg);
      for (const { zoneId, spec } of FIELD_RIGGED_SPAWNS) {
        const zone = ZONES.find((z) => z.id === zoneId)!;
        const ok = await riggedAssetAvailable(import.meta.env.BASE_URL, spec, rigLod);
        const id = ok ? spec.monsterId : zoneId === "04" && this.params.get("rigfixture") === "1" ? "rig_contract_fixture" : null;
        const name = rigReg.definition(spec.monsterId).name;
        const status = ok ? `${spec.label} ${rigLod === "hq" ? "HQ" : "Lite"}` : id ? `接口測試替身（${name}檔案未交付）` : `${name}檔案未交付（${zone.name}暫時沒有怪物）`;
        if (zoneId === "04") this.foxStatus = ok ? `M004 風羽狐 ${rigLod === "hq" ? "HQ" : "Lite"}` : status;
        let count = 0;
        if (id) {
          const pts = zoneSpawnPoints(zone.x, zone.z, zone.r * (zone.cap === 1 ? 0 : 0.75), zone.cap ?? 1);
          for (const p of pts) {
            const mc = rigFactory.create(id, { x: p.x, y: this.terrain.surface(p.x, p.z), z: p.z }, { brain: { seed: Math.round(p.x * 31 + p.z * 17) }, ...(this.ws?.mp ? { ai: false } : {}) });
            this.monsters.push(mc);
            // 精英／Boss 的專屬招式：只有單機世界模式（多人的怪物由伺服器控制；舊預覽頁維持原本的行為）
            if (this.ws && !this.ws.mp && skillSetOf(FIELD_MONSTER_SKILLS, id)) mc.attackRateFor = (attackId) => this.beginSkillCast(mc, attackId);
            count++;
          }
        }
        this.fieldStatus.push({ zone: zoneId, zoneName: zone.name, monster: name, delivered: ok, count, status });
      }
    }
    await Promise.all(this.monsters.map((m) => m.visual?.load() ?? Promise.resolve()));
    // Stage 7.3：戰鬥特效（Claude C Combat VFX Stage 2）：命中火花、傷害數字、受傷紅框、重生光柱。完整遊戲才開；&fx=0 關閉（比較用）
    // Claude C 正式接入模組 CombatFx：一張地圖一個實例（FieldCombatFx 轉接）。&fx=0 關閉（比較用）
    if (this.ws && this.params.get("fx") !== "0") {
      this.fx = new FieldCombatFx(scene, this.camera.camera, this.hudRoot, this.lod === "hq" ? "high" : "medium", (x, z) => this.terrain.surface(x, z));
      // 離開地圖（換頁）時釋放
      window.addEventListener("pagehide", () => this.fx?.dispose(), { once: true });
    }
    // Stage 7.5 第二階段：C 的六段展示技能接到本地玩家（新版男性初心者 n75 才有 Skill_* 動作）。&skills=0 關閉
    if (this.fx && this.params.get("skills") !== "0" && this.avatar.clips.has("Skill_TripleSlash")) await this.setupSkills();
    if (this.fx) this.registerSelfFx();
    this.perf.setExtra(() => ({
      monsterDetail: this.detailOn ? { ...this.tierCount } : "關閉（&mlod=0）",
      monsters: this.monsters.length,
      shadow: `${this.shadows.useContactHardeningShadow ? "PCSS" : "PCF"} ${this.quality.shadows.mapSize}（取樣 ${this.shadows.filteringQuality === ShadowGenerator.QUALITY_HIGH ? "高" : this.shadows.filteringQuality === ShadowGenerator.QUALITY_MEDIUM ? "中" : "低"}）`,
      shadowCasters: this.shadows.getShadowMap()?.renderList?.length ?? 0,
      // Stage 8.8-P2：畫質來源與陰影剔除（原野：影子可及範圍；垃圾場：地圖自己的地標範圍）
      worldQuality: { source: this.wq.source, cullMode: this.wq.world.cullMode, maxPixelRatio: this.quality.maxPixelRatio, cull: this.shadowCull?.stats() ?? null },
      // Stage 8.4：多人資訊一起放進「複製報告」（同場人數、延遲、其他玩家遠近分級、伺服器戰鬥統計）
      ...(this.ws?.mp ? { mp: { ...this.ws.mp.perfInfo(), field: this.mpField ? { attacksOk: this.mpField.stats.attacksOk, hitsShown: this.mpField.stats.hitsShown, remoteCasts: this.mpField.stats.remoteCastsShown, audio: this.mpField.audio?.played ?? null } : null } } : {}),
      fx: this.fx ? { ...this.fx.stats, texts: { ...this.fx.stats.texts }, particles: this.fx.vfx.stats.particles, prewarmMs: this.prewarmMs, prewarm: this.params.get("prewarm") !== "0" } : null,
    }));
    this.lockRing = MeshBuilder.CreateTorus("PH_lockRing", { diameter: 1.1, thickness: 0.05, tessellation: 40 }, scene);
    const ringMat = new StandardMaterial("PH_lockRingMat", scene);
    ringMat.disableLighting = true;
    // 敵方紅色；友方／自己時改成綠色（applyLockColor）
    ringMat.emissiveColor = new Color3(1, 0.22, 0.18);
    ringMat.alpha = 0.85;
    this.lockRing.material = ringMat;
    this.lockRing.isPickable = false;
    this.lockRing.setEnabled(false);
    this.buildLockCancelButton();
    // Stage 9.4b：裝備掉落物的材質（一開始就建立，之後不會再增加材質數）
    this.lootEquipMat = new StandardMaterial("lootEquipMat", scene);
    this.lootEquipMat.diffuseColor = new Color3(0.72, 0.82, 1);
    this.lootEquipMat.emissiveColor = new Color3(0.3, 0.36, 0.6);
    this.lootEquipMat.specularColor = new Color3(0.9, 0.9, 1);
    for (const k of ITEM_IDS) {
      const m = new StandardMaterial(`lootMat_${k}`, scene);
      m.diffuseColor = Color3.FromHexString(ITEM_COLOR[k]);
      m.emissiveColor = Color3.FromHexString(ITEM_COLOR[k]).scale(0.45);
      m.specularColor = new Color3(0.3, 0.3, 0.3);
      this.lootMats.set(k, m);
    }

    this.syncFollower();
    this.applyStats(true);
    if (this.ws) {
      // 存檔的生命（null = 滿血）
      const hp = this.ws.save.character.hp;
      if (hp !== null) this.combat.hp = Math.min(this.combat.tuning.maxHp, Math.max(1, hp));
      void this.buildCampPortal();
      this.avatar.on((e) => {
        if (e.type === "deathEnd") this.hud.toast("你倒下了……稍後在星芽村的星願之泉復活", 2200);
      });
    }
    this.installApi();
    const mp = this.ws?.mp;
    if (mp) {
      mp.attach(scene, this.lod, (x, z) => this.terrain.surface(x, z), () => this.perf.avgFps(2));
      mp.onMap((map, me) => {
        if (map === this.mapId || !this.ws) return;
        this.leaving = true;
        this.mpCastEnd(-1, true);
        this.bossSync = null;
        this.fx?.dispose();
        this.ws.travelTo({ map, x: me.x, z: me.z, yaw: me.yaw }, this.isDownNow ? null : this.combat.hp, this.isDownNow ? "death" : "travel");
      });
      this.mpField = new MpFieldCombat(
        mp.client,
        {
          scene,
          hudRoot: this.hudRoot,
          surface: (x, z) => this.terrain.surface(x, z),
          monsters: this.monsters,
          me: () => ({ x: this.pos.x, z: this.pos.z, yaw: this.yaw }),
          remotePose: (pid) => mp.remotePose(pid),
          playAttack: (id) => {
            this.attackTargetId = id;
            this.pending.attack = true;
          },
          playHurt: () => {
            if (this.curSpeed < 0.05 && this.avatar.state !== "Attack") this.pending.hurt = true;
          },
          toast: (m, ms) => this.hud.toast(m, ms),
          equipName: (def) => this.ws?.equip.cfg.defs.find((d) => d.id === def)?.name ?? null,
          weapon: () => this.look?.weapon ?? null,
          lite: this.lod === "lite",
          fx: this.fx,
          remoteSkill: (pid, clip, t) => mp.remoteSkill(pid, clip, t),
          remoteSkillEnd: (pid) => mp.remoteSkillEnd(pid),
          // Stage 8.7：自己的施放由伺服器 cast 事件開始 → A 用 C 的 CombatFx 播完整特效與 n75 技能動作（命中、傷害仍等伺服器 hit 事件）
          selfCast: (def, clip, rate, c, targetNid) => this.mpCastStart(def, clip, rate, c, targetNid),
          selfCastEnd: (c, cancelled) => this.mpCastEnd(c, cancelled),
          // Stage 8.7R：方向由伺服器決定（cast.y）
          faceYaw: (y) => {
            this.yaw = y;
          },
          bossCancel: (bc) => this.bossSync?.cancel(bc),
          rightDir: () => {
            const d = this.camera.camera.getDirection(Vector3.Right());
            return { x: d.x, z: d.z };
          },
        },
        this.gender,
      );
      mp.onCommand((id, ok, err) => this.mpField?.onCommandResult(id, ok, err));
      // Stage 8.7 RC2：Boss 範圍技能的伺服器同步畫面（C 的 BossCastSync＋A 的 playFrom）。目前地圖沒有 Boss，接好待用
      if (this.fx) {
        const f = this.mpField;
        this.bossSync = new MpBossSync(
          this.fx.fx,
          (nid) => {
            const mc = f.monsterOf(nid);
            return mc ? { x: () => mc.instance.currentPosition.x, z: () => mc.instance.currentPosition.z, yaw: () => mc.instance.yaw, visual: mc.visual } : null;
          },
          (x, z) => this.terrain.surface(x, z),
        );
      }
      mp.perf = this.perf;
      this.hud.toast("多人戰鬥（Stage 8.2 測試）：怪物、傷害、經驗、掉落都由伺服器判定", 4000);
    }
    await scene.whenReadyAsync();
    // CombatFx 預熱：地圖載入期間（載入畫面還沒關掉、遊戲迴圈還沒開始前）。&prewarm=0 關閉（比較用）
    // 一定要在 whenReadyAsync 之後：預熱建立的粒子系統要真的畫過才算「就緒」，放在前面會讓場景一直等不到就緒
    if (this.fx && this.params.get("prewarm") !== "0") {
      const t0 = performance.now();
      await this.fx.prewarm();
      this.prewarmMs = Math.round(performance.now() - t0);
    }
    const auto = this.params.get("autoplay");
    if (auto === "fight") {
      const dur = Math.max(10, Math.min(300, Number(this.params.get("duration") ?? 60) || 60));
      window.setTimeout(() => void this.bench(dur), 1500);
    }
  }

  /** 診斷：遊戲迴圈是否已開始、已跑幾格 */
  loopStarted = false;
  frames = 0;

  start(): void {
    this.loopStarted = true;
    this.engine.runRenderLoop(this.frame);
    // Stage 8.8-P3：原野／垃圾場的地圖在 init 完成時已建好 → 可操作＝地圖就緒；之後等全部 Shader 編譯完成
    this.perf.phase("playable");
    this.perf.phase("mapReady");
    void this.scene.whenReadyAsync().then(() => this.perf.phase("shadersReady"));
    const petNote = this.pets.enabled ? (this.pets.mode === "preview" ? "寵物：測試設定" : "寵物：正式設定") : this.pets.disabledReason;
    if (this.ws && this.jy) this.hud.toast("星廢垃圾場（Lv11～20，怪物數值為測試設定）：回星芽原野走進南端入口傳送陣", 4000);
    else if (this.ws) this.hud.toast("星芽原野：往東走到「星露草坪」打星露啵啵。回星芽村：走進營地的藍色傳送陣；北端傳送門通往星廢垃圾場", 4000);
    else this.hud.toast(`星芽原野整合測試：往東走到「星露草坪」打星露啵啵，撿掉落物、培育寵物（${petNote}）`, 4500);
  }

  private alphaBehind(yaw: number): number {
    return Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
  }

  // ---------------- 每幀 ----------------
  private frame = (): void => {
    const rawDt = this.engine.getDeltaTime() / 1000;
    const dt = Math.min(rawDt, 0.1);
    this.now += dt;
    this.frames++;
    this.keyboard.update();
    if (this.autoFight) this.autoDrive();
    const down = this.isDownNow;
    const m = down ? { x: 0, y: 0 } : this.input.getMove();
    const w = inputToWorld(m.x, m.y, this.camera.forwardYaw);
    const l = Math.hypot(w.x, w.z);
    const s = l > 1 ? 1 / l : 1;
    const mx = w.x * s;
    const mz = w.z * s;
    const speed01 = Math.min(1, l);
    if (down && this.skills?.busy) {
      this.skills.cancel();
      this.avatar.stopClip();
    }
    if (down || speed01 > 0.05 || this.skills?.busy) this.standUp();
    this.updateRest(dt);
    this.syncMpRest();
    // Stage 9.5：單機的魔力自然回復（倒地時不回；坐下開始回復之後另外加成）
    if (this.ws?.manaActive && !down) this.ws.tickMana(dt, this.rest.recovering);
    const casting = !!this.skills?.busy || !!this.mpCast;
    const attacking = this.avatar.state === "Attack" || casting;
    this.curSpeed = 0;
    const mp = this.ws?.mp;
    if (mp) {
      // Stage 8.1：移動交給多人連線（攻擊中、倒地時不移動，與單機規則相同）
      const go = speed01 > 0.05 && !attacking && !down;
      const st = mp.step(dt, go ? mx * speed01 : 0, go ? mz * speed01 : 0);
      this.pos.x = st.x;
      this.pos.z = st.z;
      if (!attacking) this.yaw = st.yaw;
      this.curSpeed = st.speed;
    } else if (speed01 > 0.05 && !attacking && !down) {
      const sp = TUNING.player.moveSpeed * speed01;
      const nx = this.pos.x + mx * sp * dt;
      const nz = this.pos.z + mz * sp * dt;
      const r = this.moveStep(this.pos.x, this.pos.z, nx, nz);
      this.curSpeed = Math.hypot(r.x - this.pos.x, r.z - this.pos.z) / Math.max(dt, 1e-4);
      this.pos.x = r.x;
      this.pos.z = r.z;
      this.yaw = turnTowards(this.yaw, mx, mz, TUNING.player.turnSharpness, dt);
    }
    // 攻擊中面向目標
    const tgt = attacking ? this.monsters.find((x) => x.instance.instanceId === this.attackTargetId && x.instance.isAlive) : undefined;
    if (tgt) {
      const p = tgt.instance.currentPosition;
      this.yaw = turnTowards(this.yaw, p.x - this.pos.x, p.z - this.pos.z, 24, dt);
    }
    // 技能：時間軸（動作、命中、特效、音效同一個時鐘）＋技能位移（經地形碰撞）
    // C 的 CombatFx 先推進（技能時間軸、命中事件、特效），FieldSkills 再讀同一個時間軸（動作時間、技能位移）
    // Stage 8.7（C 的 7.5 修正版）：fx.advance → 依技能時間軸設定動作 → fx.updateVisuals（拖尾與特效取這一格的姿勢）
    this.fx?.advance(dt, this.pos);
    if (this.skills) {
      this.skills.update(dt);
      this.updateSkillBar();
    }
    this.updateMpCast(dt);
    const groundY = this.terrain.surface(this.pos.x, this.pos.z);
    this.pos.y = groundY;
    const deathClip = this.avatar.hasDeathClip;
    const h = this.avatar.update(dt, { speed: this.curSpeed, jump: this.pending.jump && !down, attack: this.pending.attack, hurt: this.pending.hurt && !down, die: down && deathClip && this.avatar.state !== "Death", revive: !down && this.avatar.state === "Death" }, groundY);
    this.pending = {};
    const root = this.avatar.root;
    root.position.set(this.pos.x, groundY + h, this.pos.z);
    root.rotation.y = this.yaw;
    // 倒地：有死亡動作（C1.0-B5b）就播死亡動作；舊模型沒有死亡動作時才用整個角色往後倒代替
    this.downT = down && !deathClip ? Math.min(1, this.downT + dt / 0.4) : 0;
    root.rotation.x = this.downT > 0 ? -(Math.PI / 2) * 0.92 * (1 - Math.pow(1 - this.downT, 3)) : 0;
    if (this.downT > 0) root.position.y += 0.18 * this.downT;
    if (this.bossSync && this.mpField) this.bossSync.update(this.mpField.client.bossCastsActive());
    if (this.fx) this.camera.shakeOffset = this.fx.updateVisuals(dt);

    this.camera.update(dt, this.pos, this.input.consumeCamera());
    // Stage 8.8 天空方向檢查（測試 API skyPeek）：鏡頭暫時從角色頭上直直往上看
    if (this.skyPeek) {
      const c = this.camera.camera;
      c.position.set(this.pos.x, this.pos.y + 2, this.pos.z);
      c.setTarget(new Vector3(this.pos.x + 0.01, this.pos.y + 60, this.pos.z));
    }
    this.sun.position.copyFrom(this.pos).subtractInPlace(this.sun.direction.scale(45));
    this.shadowCull?.update(performance.now() / 1000, this.pos.x, this.pos.z);
    this.updateMonsters(dt);
    this.updateLoot(dt);
    this.follower.update(dt, this.avatar.petAnchor(this.earTmp), this.yaw, this.avatar.headHalfWidth);
    if (this.ws) this.worldFrame(dt);
    mp?.update(dt);
    this.world.update(dt, this.pos.x, this.pos.z);
    this.veg?.update(this.pos.x, this.pos.z, false);
    this.props?.update(this.pos.x, this.pos.z, false, dt);
    this.scene.render();
    this.perf.update(dt);
    // Stage 9.6：任務追蹤在戰鬥中（3 秒內打到怪物或被打）變淡；選單開著時完成橫幅先不出現
    this.questHud?.update(this.rest.inCombat(this.now), !!this.wpanel?.isOpen, performance.now());
    if (this.benchRun) this.benchFrame(rawDt);
    this.petTick += rawDt;
    if (this.petTick >= 1) {
      this.petClock = this.ws ? Date.now() + this.petSkew : this.petClock + Math.round(this.petTick * 1000);
      this.petTick = 0;
      this.tickPets();
    }
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      this.fpsTimer = 0;
      this.hud.setFps(this.ws ? this.perf.avgFps(2) : this.engine.getFps());
      this.updatePotionButton();
      if (this.ws) this.wpanel?.refresh();
      else if (this.panel.classList.contains("open") && this.panelTab !== "perf") this.renderPanel();
    }
  };

  // ---------------- 戰鬥 ----------------
  private tryAttack(fromPlayer: boolean): boolean {
    if (this.avatar.state === "Attack" || this.skills?.busy || this.mpCast) return false;
    // Stage 7.6 指定目標：普通攻擊只打玩家鎖定的敵人（距離沿用現有普通攻擊距離）
    const v = this.targetLock.validate(this.basicTargeting, this.targetResolver);
    if (!v.ok) {
      this.rejectCast("attack", v.error, fromPlayer);
      return false;
    }
    // Stage 8.7 多人：送「攻擊鎖定的敵人」請求（D 的 attackLocked）；命中、傷害由伺服器判定，本機先播動作。不會改打別隻
    if (this.mpField) {
      if (!this.mpField.attackLocked(v.target!)) return false;
      this.attackTargetId = v.target!.id;
      this.pending.attack = true;
      this.fx?.basicSwing(this.testWeapon?.kind === "staff", this.avatar.getAttackTiming().hitAt + 0.08);
      return true;
    }
    const lockedInst = this.monsterInstances.filter((m) => m.instanceId === v.target!.id);
    const t = this.avatar.getAttackTiming();
    const r = this.combat.startAttack(this.now, this.pos.x, this.pos.z, lockedInst, t.hitAt - 1e-6);
    if (r.ok) {
      this.standUp();
      this.attackTargetId = r.targetId;
      this.pending.attack = true;
      // 普通攻擊：C 的揮擊拖尾（有武器時）＋揮擊音效，到命中後一點點結束
      this.fx?.basicSwing(this.testWeapon?.kind === "staff", t.hitAt + 0.08);
      return true;
    }
    if (fromPlayer && r.reason === "no-target") this.rejectCast("attack", "out_of_range", true);
    return false;
  }

  private onHit(r: PlayerAttackResult, fromSkill = false): void {
    if (!r.ok) {
      // Stage 9.4b-2：命中判定沒過 → 怪物身上顯示「未命中」（目標已死亡／離開範圍的落空不顯示，和原本相同）
      if (r.reason === "miss" && r.rolled && r.targetId) this.showMiss(r.targetId);
      return;
    }
    this.hits++;
    this.rest.combat(this.now);
    const mc = this.monsters.find((x) => x.instance.instanceId === r.targetId);
    if (!mc) return;
    const i = mc.instance;
    const ip = i.currentPosition;
    if (!fromSkill) this.fx?.playerHit(ip.x, this.terrain.surface(ip.x, ip.z), ip.z, i.definition.height ?? 1, r.damage, r.killed, r.crit === true);
    // 怪物死亡：C 的塵環＋星光碎片（死亡動作、淡出由怪物模組自己播）
    if (r.killed) this.fx?.death(ip.x, ip.z, Math.max(0.8, Math.min(1.8, (i.definition.height ?? 1) / 0.9)));
    // Stage 7.3：普通攻擊的輕微擊退（Claude C 受擊反應 V2：0.12＋震動×0.75，普通攻擊震動 0.14 → 約 0.22 m；Boss ×0.25）。
    // 用 FieldTerrainQuery：撞到岩石、溪流、地圖邊界就停在前面
    if (this.ws && !r.killed && this.params.get("fx") !== "0") {
      const dx = ip.x - this.pos.x;
      const dz = ip.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      // Stage 7.4：連擊衰減（第 1 下 100%、第 2 下 50%、之後 0；出手中不推）→ 持續普攻不會讓怪物一直被推出攻擊範圍
      const k = this.kb.distance(i.instanceId, this.now, { attacking: i.currentState === "attack", boss: i.definition.rank === "boss" });
      if (k > 0) {
        const to = this.tq.clampMove({ x: ip.x, z: ip.z }, { x: ip.x + (dx / d) * k, z: ip.z + (dz / d) * k }, i.definition.bodyRadius ?? 0.5);
        ip.x = to.x;
        ip.z = to.z;
        this.knockbacks++;
      } else this.knockSkipped++;
    }
    if (r.killed) this.kb.reset(i.instanceId);
    if (r.killed) {
      this.kills++;
      // Stage 9.2b：垃圾場只掉金幣（economy.json 的金幣表；與多人伺服器一致），不掉寵物道具（垃圾場的道具掉落表還沒設計）。原野照舊用測試掉落
      const items = this.jy ? [] : this.pets.onMonsterKilled(false); // 地上掉落物：撿起時才放進背包
      if (items.length) {
        this.dropCount += items.length;
        for (const d of this.loot.spawn(items, i.currentPosition.x, i.currentPosition.z, this.now)) this.spawnLootMesh(d);
      }
      // Stage 7：金幣掉落（測試設定的範圍；正式值未定案 → 不掉金幣）。每個掉落物有唯一編號，只能撿一次
      let gold = 0;
      if (this.ws) {
        gold = rollGold(this.ws.economy, i.definition.monsterId, this.rng.next());
        if (gold > 0) {
          const [d] = this.loot.spawn(["shopFeed"], i.currentPosition.x + 0.35, i.currentPosition.z - 0.35, this.now);
          this.lootGold.set(d!.id, { uid: nextLootUid(this.ws.save), gold, from: i.definition.monsterId });
          this.goldDropped += gold;
          this.spawnLootMesh(d!, true);
        }
      }
      // Stage 9.4b：裝備掉落（單機；未鑑定。一般 3%／精英 25%／Boss 必掉，依怪物等級決定階級；多人模式等伺服器權威 9.4c）
      if (this.ws && this.ws.localEquip) {
        const def = this.ws.equip.rollDrop(i.definition.level, i.definition.rank ?? "normal", this.equipRng.next(), this.equipRng.next());
        if (def) this.spawnEquipDrop(def, i.currentPosition.x - 0.4, i.currentPosition.z - 0.3, i.definition.monsterId);
      }
      // Stage 9.6：任務進度（單機；多人模式沒有 quests）。進度文字接在「擊敗…」的提示後面，不另外跳一則
      this.questNote = "";
      this.ws?.quests?.kill(i.definition.monsterId);
      // Stage 7.2：經驗（怪物經驗與升級表都是測試設定）
      let expMsg = "";
      const exp = i.definition.experience;
      if (exp > 0) {
        const ups = this.ws ? this.ws.addExp(exp) : gainExp(this.localProgress, exp);
        this.expGained += exp;
        expMsg = ` 經驗 +${exp}`;
        if (ups > 0) {
          // Stage 9.1：升級提升生命、攻擊、防禦，並回滿生命（多人模式由伺服器結算，不走這裡）
          if (!this.mpField) this.applyStats(true);
          window.setTimeout(() => this.hud.toast(`升級！Lv.${this.ws ? this.ws.progress.level : this.localProgress.level}　生命、攻擊、防禦提升`, 1800), 1500);
        }
      }
      const questMsg = this.questNote ? `｜${this.questNote}` : "";
      // 站在掉落物旁邊時「撿到…」的提示會馬上蓋掉這一則 → 記下來，2.5 秒內的撿取提示後面也帶上任務進度
      this.questNoteCarry = this.questNote ? { text: this.questNote, at: performance.now() } : null;
      this.questNote = "";
      this.hud.toast((items.length || gold ? `擊敗${i.definition.name}！掉落：${[...(gold ? [`${gold} 金幣`] : []), ...items.map((k) => ITEM_LABEL[k])].join("、")}` : `擊敗${i.definition.name}！`) + expMsg + questMsg, questMsg ? 2200 : 1400);
    } else if (!this.fx) {
      // 有戰鬥特效時傷害數字已經顯示在怪物頭上；每下都更新提示文字會多一次版面重排（Stage 7.4）
      this.hud.toast(`${i.definition.name} -${r.damage}（HP ${i.currentHp}/${i.maxHp}）`, 800);
    }
  }

  // ---------------- Stage 7.4：怪物距離分級（monsterDetail.ts） ----------------
  private readonly planes = [0, 1, 2, 3, 4, 5].map(() => new Plane(0, 0, 0, 0));
  private readonly tiers = new Map<MonsterController, DetailTier>();
  /** 測試／效能面板用：各等級隻數 */
  readonly tierCount: Record<DetailTier, number> = { near: 0, mid: 0, far: 0, hidden: 0, offscreen: 0 };
  /** &mlod=0：關閉距離分級（優化前比較用） */
  private get detailOn(): boolean {
    return this.params.get("mlod") !== "0";
  }

  private updateMonsterDetail(): void {
    if (!this.detailOn) return;
    Frustum.GetPlanesToRef(this.scene.getTransformMatrix(), this.planes);
    const tc = this.tierCount;
    tc.near = tc.mid = tc.far = tc.hidden = tc.offscreen = 0;
    for (const m of this.monsters) {
      const p = m.instance.currentPosition;
      const h = m.instance.definition.height ?? 1;
      const dist = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
      const inView = sphereInFrustum(this.planes, p.x, p.y + h * 0.5, p.z, Math.max(0.8, h * 0.75));
      const tier = pickTier(dist, inView, this.tiers.get(m) ?? null);
      this.tiers.set(m, tier);
      tc[tier]++;
      const d = detailFor(tier, dist);
      m.visualStride = d.stride;
      const v = m.visual;
      if (v instanceof RiggedMonsterVisual) {
        v.setAnimMode(d.anim);
        v.setShadowCasting(d.shadow);
        v.setRenderVisible(d.render);
      }
    }
  }

  /**
   * 精英／Boss 發動一次新的攻擊（MonsterController 問這一下的播放倍率）：輪到專屬招式 → 鎖定範圍、顯示危險範圍、回傳放慢的倍率；
   * 普通攻擊回傳 1。
   */
  private beginSkillCast(m: MonsterController, attackId: number): number {
    const inst = m.instance;
    const old = this.skillCasts.get(inst.instanceId);
    if (old) this.endSkillCast(m, "cancelled", 0);
    const k = skillForAttack(FIELD_MONSTER_SKILLS, inst.definition.monsterId, attackId);
    if (!k) return 1;
    const ip = inst.currentPosition;
    const plan = planSkillCast(k, { x: ip.x, z: ip.z }, inst.yaw);
    const bc = ++this.skillCastSeq;
    const info: BossCastInfo = {
      bc, nid: bc, skill: k.id, startedAgoS: 0, origin: plan.origin, yaw: plan.yaw, rate: k.rate, shape: "circle", centre: plan.centre, radius: plan.radiusM,
      telegraph: { fromS: plan.telegraphFromS, untilS: plan.hitAtS }, hitTimesS: [plan.hitAtS], durationS: plan.durationS,
    };
    const at = new Vector3();
    const handle = this.fx?.fx.bossCast(info, { position: () => at.set(ip.x, this.terrain.surface(ip.x, ip.z), ip.z), yaw: () => plan.yaw }, { selfInside: () => skillHits(plan, { x: this.pos.x, z: this.pos.z }, PLAYER_RADIUS) }) ?? null;
    this.skillCasts.set(inst.instanceId, { plan, attackId, startedAt: this.now, handle });
    this.skillStats.casts++;
    this.hud.toast(`${inst.definition.name}：${k.name}！離開地上的紅色範圍`, 1400);
    return k.rate;
  }

  private endSkillCast(m: MonsterController, result: "hit" | "dodged" | "cancelled", damage: number): void {
    const id = m.instance.instanceId;
    const c = this.skillCasts.get(id);
    if (!c) return;
    this.skillCasts.delete(id);
    // 命中或閃開：特效照計畫播完；中斷：危險範圍淡出
    if (result === "cancelled") c.handle?.cancel();
    this.skillStats[result === "hit" ? "hits" : result]++;
    this.skillStats.last = { monster: m.instance.definition.monsterId, skill: c.plan.skill.id, result, damage, at: Math.round(this.now * 100) / 100 };
  }

  private updateMonsters(dt: number): void {
    this.updateMonsterDetail();
    if (this.mpField) return this.updateMonstersMp(dt);
    const hit = this.combat.resolvePending(this.now, this.pos.x, this.pos.z, this.monsterInstances);
    if (hit) this.onHit(hit);
    if (this.ws) {
      // Stage 7：生命歸零 → 死亡動作 → 約 3 秒後在星芽村星願之泉復活（存檔：死亡次數、滿血）
      if (this.combat.isDown && this.downAt === null) {
        this.downAt = this.now;
        this.ws.mp?.act("death");
        // Stage 9.2c：死亡懲罰（單機在這裡結算一次；多人由伺服器結算，前端只顯示）
        if (!this.ws.mp) {
          const lost = this.ws.applyDeathPenalty();
          this.expLostOnDeath += lost;
          if (lost > 0) this.hud.toast(`倒地：損失 ${lost} 經驗（Lv.5 以上，升級所需的 5%；不會降級）`, 2600);
        }
      }
      if (this.downAt !== null && this.now - this.downAt >= 3 && !this.leaving) this.respawnInVillage();
    } else if (this.combat.update(this.now)) {
      // 倒地 2 秒後在營地復活（測試規則）
      this.teleport(START.x, START.z);
      this.hud.toast("已在新手營地復活（測試規則）", 1500);
    }
    const target: MonsterTarget = { id: "player", x: this.pos.x, z: this.pos.z, alive: !this.combat.isDown };
    for (const m of this.monsters) {
      const p = m.instance.currentPosition;
      p.y = this.terrain.surface(p.x, p.z);
      const before = m.instance.currentState;
      const frame = m.update(dt, this.now, target);
      if (before !== "respawn" && m.instance.currentState === "respawn") this.fx?.respawn(p.x, this.terrain.surface(p.x, p.z), p.z, Math.max(0.8, (m.instance.definition.bodyRadius ?? 0.5) * 1.6), m.instance.definition.rank === "boss");
      p.y = this.terrain.surface(p.x, p.z);
      const cast = this.skillCasts.get(m.instance.instanceId);
      // 招式被中斷（怪物被打出硬直、倒下、重生）→ 危險範圍淡出，這一下不結算
      if (cast && (m.instance.currentState !== "attack" || m.instance.attackId !== cast.attackId)) this.endSkillCast(m, "cancelled", 0);
      if (frame.effects.includes("attackImpact") && m.instance.claimAttackImpact() !== null) {
        let dmg: number;
        const sc = this.skillCasts.get(m.instance.instanceId);
        if (sc) {
          // 專屬招式：命中時間到，身體外緣在圓內才受傷（不看攻擊距離、不可格擋）；傷害有生命上限比例的下限
          this.combat.lastImpactBlocked = false;
          const inside = !this.combat.isDown && skillHits(sc.plan, { x: this.pos.x, z: this.pos.z }, PLAYER_RADIUS);
          dmg = inside ? this.combat.skillImpact(this.now, skillDamage(sc.plan.skill, m.instance.definition.attack, this.combat.tuning.maxHp, this.combat.tuning.damageTakenMul)) : 0;
          this.endSkillCast(m, dmg > 0 ? "hit" : "dodged", dmg);
          if (dmg > 0 && !this.combat.isDown) this.hud.toast(`被${sc.plan.skill.name}打中 -${dmg}（看到地上的紅色範圍要走出去）`, 1800);
          else if (dmg === 0 && !this.combat.isDown) this.hud.toast(`閃開了${sc.plan.skill.name}`, 1000);
        } else dmg = this.combat.monsterImpact(this.now, m.instance, this.pos.x, this.pos.z);
        if (dmg === 0 && this.combat.lastImpactBlocked) {
          // Stage 9.4b-2：格擋——不受傷害、不播受傷動作；仍算在戰鬥中（坐著會站起來、3 秒內不能坐下）
          this.rest.combat(this.now);
          this.standUp();
          this.fx?.text("block", new Vector3(this.pos.x, this.pos.y + 1.4, this.pos.z), "格擋");
        }
        if (dmg > 0) {
          this.rest.combat(this.now);
          this.standUp();
          this.fx?.playerHurt(this.pos.x, this.pos.y, this.pos.z, dmg);
          // 普通攻擊不打斷移動、攻擊（已定案規則）：站著不動時才播受傷動作
          if (this.curSpeed < 0.05 && this.avatar.state !== "Attack") this.pending.hurt = true;
          if (this.combat.isDown || !this.fx) this.hud.toast(this.combat.isDown ? (this.ws ? "你倒下了…" : "你倒下了…（測試規則：2 秒後在營地復活）") : `受到${m.instance.definition.name}攻擊 -${dmg}`, 900);
        }
      }
    }
    // Stage 7.4：重複使用陣列（每幀不配置新陣列）
    const alive = this.alivePos;
    alive.length = 0;
    for (const m of this.monsters) if (m.instance.isAlive) alive.push(m.instance.currentPosition);
    this.sepPlayer.x = this.pos.x;
    this.sepPlayer.z = this.pos.z;
    separate(alive, 1.0, this.sepPlayer);
    for (const p of alive) p.y = this.terrain.surface(p.x, p.z);
    this.updateLockRing(dt);
    const pg = this.ws ? this.ws.progress : { ...this.localProgress, expToNext: expToNext(this.localProgress.level) };
    const lvMp = levelStats(pg.level).maxMp;
    // Stage 9.5：單機世界模式顯示真正的魔力（無條件捨去，和多人伺服器送來的值一樣；顯示 5 的時候放不出要 6 的技能）；舊預覽頁沒有魔力 → 滿的
    this.hud.setBars({ hp: this.combat.hp, maxHp: this.combat.tuning.maxHp, mp: this.ws?.manaActive ? Math.floor(this.ws.mana) : lvMp, maxMp: lvMp, exp: pg.exp, expToNext: pg.expToNext });
    this.hud.setLevel(pg.level);
  }

  // ---------------- Stage 9.3：藥水 ----------------
  // ---------------- 坐下休息（單機；多人模式的生命由伺服器管理，尚未支援） ----------------
  private readonly rest = new RestState();
  private mpRestBusy = false;
  private mpRestBtn = false;
  /**
   * Stage 9.4c：多人模式的坐下休息。能不能坐、回血、什麼時候站起來都由伺服器決定；這裡只有按鈕與坐姿。
   * 伺服器沒有這個功能（舊版本）→ 沒有按鈕，和原本一樣。
   */
  private syncMpRest(): void {
    const mp = this.ws?.mp;
    if (!mp || !mp.restSupported) return;
    if (!this.mpRestBtn) {
      this.mpRestBtn = true;
      this.hud.addRestButton();
    }
    const sit = mp.resting;
    if (sit !== this.avatar.sitting) {
      this.avatar.sitting = sit;
      this.hud.setRest(sit);
    }
  }
  private async mpToggleRest(): Promise<void> {
    const mp = this.ws!.mp!;
    if (this.mpRestBusy) return;
    this.mpRestBusy = true;
    const r = await mp.setRest(!mp.resting);
    this.mpRestBusy = false;
    if (!r.ok) this.hud.toast(REST_FAIL_TEXT[r.err as RestFail] ?? `現在不能坐下（${r.err}）`, 1400);
    else if (r.on) this.hud.toast("坐下休息：慢慢回復生命，移動或攻擊會站起來", 1800);
  }
  toggleRest(): { sitting: boolean; reason?: string } {
    if (this.ws?.mp?.restSupported) {
      void this.mpToggleRest();
      return { sitting: this.ws.mp.resting, reason: "pending" };
    }
    if (!this.ws || this.ws.mp) return { sitting: false, reason: "unsupported" };
    if (this.rest.sitting) this.standUp();
    else {
      const fail = this.rest.sit(this.now, { down: this.isDownNow, busy: this.avatar.state === "Attack" || !!this.skills?.busy });
      if (fail) {
        this.hud.toast(REST_FAIL_TEXT[fail], 1400);
        return { sitting: false, reason: fail };
      }
      this.avatar.sitting = true;
      this.hud.setRest(true);
      this.hud.toast("坐下休息：慢慢回復生命，移動或攻擊會站起來", 1800);
    }
    return { sitting: this.rest.sitting };
  }
  private standUp(): void {
    if (!this.rest.stand()) return;
    this.avatar.sitting = false;
    this.hud.setRest(false);
  }
  private updateRest(dt: number): void {
    const n = this.rest.update(dt, this.combat.hp, this.combat.tuning.maxHp);
    if (n <= 0) return;
    this.combat.hp += n;
    this.fx?.text("heal", new Vector3(this.pos.x, this.pos.y + 1.4, this.pos.z), n);
  }

  private potionBusy = false;
  private potionBtnAdded = false;
  /** 藥水數量（單機＝存檔；多人＝伺服器背包） */
  private potionBag(): Record<string, number> {
    const ws = this.ws!;
    return ws.mp ? ws.mp.itemCounts() : ws.save.consumables;
  }
  /** 每幀更新藥水鍵的數量與冷卻（數值沒變不寫 DOM） */
  private updatePotionButton(): void {
    const ws = this.ws;
    if (!ws) return;
    if (ws.mp) {
      if (!ws.mp.shopSupported) return;
      if (!this.potionBtnAdded) {
        this.potionBtnAdded = true;
        this.hud.addPotionButton();
      }
    }
    this.hud.setPotion({ count: totalPotions(ws.potionCfg, this.potionBag()), cooldownLeft: ws.mp ? ws.mp.potionCooldownLeft() : ws.potionCooldownLeft() });
  }
  /** 按下藥水鍵：自動選一瓶（不浪費的最大瓶）。回傳結果給自動測試 */
  usePotionQuick(id?: string): { ok: boolean; reason?: string; healed?: number; restored?: number; item?: string; pending?: boolean } {
    const ws = this.ws;
    if (!ws) return { ok: false, reason: "no_world" };
    const cfg = ws.potionCfg;
    const mpSelf = ws.mp ? (this.mpField?.client.self ?? null) : null;
    if (ws.mp && (!ws.mp.shopSupported || !mpSelf)) {
      this.hud.toast("伺服器尚未更新，還不能使用藥水。", 1600);
      return { ok: false, reason: "unsupported" };
    }
    const level = mpSelf ? mpSelf.level : ws.progress.level;
    const hp = mpSelf ? mpSelf.hp : this.combat.hp;
    const maxHp = mpSelf ? mpSelf.maxHp : this.combat.tuning.maxHp;
    // Stage 9.5 第 4 段：魔力（單機＝存檔；多人＝伺服器）。一顆藥水鍵：生命不滿先用治療藥水，生命是滿的、魔力不滿才用魔力藥水
    const mana = mpSelf ? mpSelf.mp : ws.mana;
    const maxMana = mpSelf ? mpSelf.maxMp : ws.maxMana;
    const bag = this.potionBag();
    const def = id ? findConsumable(cfg, id) : (pickQuickPotion(cfg, bag, level, hp, maxHp, mana, maxMana) ?? cfg.items[0]);
    const fail = useBlocked(def, { hp, maxHp, mp: mana, maxMp: maxMana, down: this.isDownNow, level, qty: def ? (bag[def.id] ?? 0) : 0, cooldownLeft: ws.mp ? ws.mp.potionCooldownLeft() : ws.potionCooldownLeft() });
    if (fail || !def) {
      const why = fail ?? "unknown_item";
      this.hud.toast(USE_FAIL_TEXT[why], 1400);
      return { ok: false, reason: why };
    }
    const done = (healed: number, left: number, restored = 0): void => {
      if (isManaPotion(def)) this.hud.toast(`${def.name}：魔力 +${Math.round(restored)}（剩 ${left} 瓶）`, 1400);
      else {
        this.fx?.text("heal", new Vector3(this.pos.x, this.pos.y + 1.4, this.pos.z), healed);
        this.hud.toast(`${def.name}：生命 +${healed}（剩 ${left} 瓶）`, 1400);
      }
      this.updatePotionButton();
    };
    if (ws.mp) {
      // 多人：伺服器扣道具、補血、決定冷卻；血量由伺服器的狀態更新帶回來
      if (this.potionBusy) return { ok: false, reason: "busy" };
      this.potionBusy = true;
      void ws.mp
        .usePotion(def.id)
        .then((r) => {
          if (r.ok) done(r.healed, r.left, r.restored);
          else this.hud.toast(USE_FAIL_TEXT[r.err as UseFail] ?? (r.err === "timeout" ? "伺服器沒有回應，請再試一次。" : `不能使用（${r.err}）。`), 1400);
        })
        .finally(() => (this.potionBusy = false));
      return { ok: true, pending: true };
    }
    const r = ws.usePotion(def.id, { hp, maxHp, down: this.isDownNow });
    if (!r.ok) {
      this.hud.toast(r.message, 1400);
      return { ok: false, reason: r.fail };
    }
    this.combat.hp = r.hp;
    done(r.healed, r.left, r.restored);
    return { ok: true, healed: r.healed, restored: r.restored, item: def.id };
  }

  /** 多人模式：怪物、血量、經驗、金幣全部照伺服器 */
  private updateMonstersMp(dt: number): void {
    const f = this.mpField!;
    f.update(dt, this.now);
    const self = f.client.self;
    if (self) {
      this.combat.hp = self.hp;
      this.hud.setBars({ hp: self.hp, maxHp: self.maxHp, mp: self.maxMp ? self.mp : 40, maxMp: self.maxMp || 40, exp: self.exp, expToNext: self.expNext });
      this.hud.setLevel(self.level);
    }
    const down = this.isDownNow;
    if (down && this.downAt === null) this.downAt = this.now;
    if (!down) this.downAt = null;
    if (this.downAt !== null && this.now - this.downAt >= 3 && !this.leaving) this.respawnInVillage();
    // Stage 8.7：多人也用 Target Lock（不再自動圈最近的怪）；目標死亡、離開、離線 → 自動解除，不改選別的
    this.updateLockRing(dt);
  }

  // ---------------- 掉落物 ----------------
  /** Stage 9.4b：在地上放一件裝備（走近自動撿起；裝備背包滿了就留在地上，放太久會消失） */
  private spawnEquipDrop(def: string, x: number, z: number, from: string): void {
    const [d] = this.loot.spawn(["monsterMaterial"], x, z, this.now);
    this.lootEquip.set(d!.id, { def, from });
    this.equipDropped++;
    const box = MeshBuilder.CreateBox(`loot_${d!.id}`, { size: 0.2 }, this.scene);
    box.rotation.x = Math.PI / 5;
    box.material = this.lootEquipMat;
    box.isPickable = false;
    box.position.set(d!.x, this.terrain.surface(d!.x, d!.z) + 0.25, d!.z);
    this.lootMeshes.set(d!.id, box);
  }

  private spawnLootMesh(d: LootDrop, gold = false): void {
    const egg = d.item === "egg" || d.item === "birdEgg";
    if (gold) {
      const coin = MeshBuilder.CreateCylinder(`loot_${d.id}`, { diameter: 0.2, height: 0.035, tessellation: 18 }, this.scene);
      coin.rotation.x = Math.PI / 2;
      if (!this.goldMat) {
        this.goldMat = new StandardMaterial("lootGoldMat", this.scene);
        this.goldMat.diffuseColor = new Color3(1, 0.82, 0.25);
        this.goldMat.emissiveColor = new Color3(0.55, 0.42, 0.08);
        this.goldMat.specularColor = new Color3(0.9, 0.8, 0.4);
      }
      coin.material = this.goldMat;
      coin.isPickable = false;
      coin.position.set(d.x, this.terrain.surface(d.x, d.z) + 0.25, d.z);
      this.lootMeshes.set(d.id, coin);
      return;
    }
    const mesh =
      d.item === "monsterMaterial"
        ? MeshBuilder.CreatePolyhedron(`loot_${d.id}`, { type: 1, size: 0.09 }, this.scene)
        : MeshBuilder.CreateSphere(`loot_${d.id}`, { diameter: egg ? 0.2 : 0.16, segments: 10 }, this.scene);
    if (egg) mesh.scaling.y = 1.3;
    mesh.material = this.lootMats.get(d.item)!;
    mesh.isPickable = false;
    mesh.position.set(d.x, this.terrain.surface(d.x, d.z) + 0.25, d.z);
    this.lootMeshes.set(d.id, mesh);
  }

  private updateLoot(dt: number): void {
    if (this.mpField) return; // 多人：掉落物由伺服器管理（MpFieldCombat）
    const t = this.now;
    for (const d of this.loot.drops) {
      const m = this.lootMeshes.get(d.id);
      if (!m) continue;
      m.rotation.y += dt * 1.6;
      m.position.y = this.terrain.surface(d.x, d.z) + 0.25 + Math.sin((t - d.born) * 3 + d.id) * 0.05;
    }
    if (this.isDownNow) return;
    // Stage 9.4b：裝備背包滿了 → 裝備留在地上（不撿）
    const equipFull = !!this.ws && this.ws.equip.bagFull;
    const { picked, expired } = this.loot.update(t, this.pos.x, this.pos.z, equipFull ? (d) => !this.lootEquip.has(d.id) : undefined);
    if (equipFull && t - this.bagFullToastAt > 4 && this.loot.drops.some((d) => this.lootEquip.has(d.id) && Math.hypot(d.x - this.pos.x, d.z - this.pos.z) <= FIELD_TEST.pickupRadius)) {
      this.bagFullToastAt = t;
      this.hud.toast("裝備背包已滿，撿不起來", 1400);
    }
    for (const d of [...picked, ...expired]) {
      this.lootMeshes.get(d.id)?.dispose();
      this.lootMeshes.delete(d.id);
    }
    if (picked.length) {
      const names: string[] = [];
      for (const d of picked) {
        const g = this.lootGold.get(d.id);
        if (g) {
          this.lootGold.delete(d.id);
          if (this.ws && this.ws.pickGold(g.uid, g.gold, g.from)) {
            this.goldPicked += g.gold;
            names.push(`${g.gold} 金幣`);
          }
          continue;
        }
        const e = this.lootEquip.get(d.id);
        if (e) {
          this.lootEquip.delete(d.id);
          const got = this.ws?.equip.pickUp(e.def, e.from);
          if (got) {
            this.equipPicked++;
            names.push(`${got.name}（未鑑定）`);
          }
          continue;
        }
        this.picked += 1;
        if (this.ws) {
          const uid = nextLootUid(this.ws.save);
          this.ws.pickItem(uid, () => this.pets.giveItem(d.item, 1));
        } else this.pets.giveItem(d.item, 1);
        names.push(ITEM_LABEL[d.item]);
      }
      if (names.length) {
        // Stage 9.6：剛剛打倒怪物帶來的任務進度（擊敗的提示被這一則蓋掉時，接在後面）
        const carry = this.questNoteCarry && performance.now() - this.questNoteCarry.at < 2500 ? `｜${this.questNoteCarry.text}` : "";
        this.questNoteCarry = null;
        this.hud.toast(`撿到 ${names.join("、")}${carry}`, carry ? 2200 : 1100);
      }
      this.wpanel?.refresh();
    }
    for (const d of expired) {
      this.lootGold.delete(d.id);
      this.lootEquip.delete(d.id);
    }
  }

  // ---------------- 寵物 ----------------
  private persist(): void {
    if (this.ws) {
      this.ws.persistSoon();
      return;
    }
    try {
      localStorage.setItem(SAVE_KEY, this.pets.serialize());
    } catch {
      /* 無法儲存時略過 */
    }
  }

  private tickPets(): void {
    const before = this.pets.save.pets.map((p) => p.stage);
    this.pets.tick(this.petClock);
    const hatched = this.pets.save.pets.some((p, i) => p.stage !== before[i]);
    if (hatched) {
      this.syncFollower();
      this.hud.toast("寵物孵化了！到背包的「寵物」頁可以鑑定、餵食、裝備", 2000);
    }
    this.applyStats(false);
    this.persist();
  }

  private syncFollower(): void {
    const p = this.pets.enabled ? this.pets.equipped() : null;
    const sp = p ? this.pets.cfg.species.find((s) => s.id === p.species) : null;
    this.follower.setLook(p && sp && (this.ws ? p.stage > 0 : true) ? { species: p.species, stage: p.stage, motion: sp.motion, soul: isSoul(p) } : null);
  }

  /** 寵物加成 → 角色屬性 → 戰鬥參數（傷害、生命、受傷倍率、攻擊間隔）與攻擊動畫速度 */
  private applyStats(resetHp: boolean): void {
    const st = this.pets.characterStats(this.ws ? this.ws.statsBeforePets() : baseStatsForLevel(this.localProgress.level));
    const prevMax = this.combat.tuning.maxHp;
    this.stats = st;
    Object.assign(this.combat.tuning, combatTuningFromStats(st));
    this.avatar.setAttackSpeed(st.attackSpeed);
    this.applyCombatRolls();
    if (resetHp) this.combat.hp = this.combat.tuning.maxHp;
    else if (this.combat.tuning.maxHp !== prevMax && !this.combat.isDown) this.combat.hp = Math.min(this.combat.tuning.maxHp, Math.round((this.combat.hp * this.combat.tuning.maxHp) / prevMax));
  }

  /**
   * Stage 9.4b-2：命中／暴擊／格擋（單機世界模式）。機率＝戰鬥規則的基礎值＋身上裝備的詞條（src/core/combatRules.ts）。
   * 多人模式由伺服器判定（伺服器已有同一組基礎值；裝備詞條要等 9.4c）；舊預覽頁（沒有世界存檔）維持必中、沒有暴擊與格擋。
   */
  private applyCombatRolls(): void {
    const ws = this.ws;
    if (!ws || ws.mp) {
      this.combatRates = null;
      this.combat.rolls = null;
      return;
    }
    this.combatRates = combatRates(ws.localEquip ? ws.equip.bonus() : null);
    this.combat.rolls ??= {
      attack: () => this.rollPlayerAttack(false),
      critDamage: (base) => rolledDamage(base, 1, true),
      block: () => this.forcedRoll === "block" || (this.forcedRoll === null && rollBlock(this.combatRates!, () => this.combatRng.next())),
    };
  }

  private rollPlayerAttack(forceCrit: boolean): { miss: boolean; crit: boolean } {
    if (this.forcedRoll === "miss") return { miss: !forceCrit, crit: forceCrit };
    if (this.forcedRoll === "crit") return { miss: false, crit: true };
    if (this.forcedRoll === "hit" || this.forcedRoll === "block") return { miss: false, crit: forceCrit };
    return rollAttack(this.combatRates!, () => this.combatRng.next(), forceCrit);
  }

  /** 「未命中」文字（怪物身上） */
  private showMiss(targetId: string): void {
    this.rest.combat(this.now);
    const mc = this.monsters.find((x) => x.instance.instanceId === targetId);
    if (!mc || !this.fx) return;
    const ip = mc.instance.currentPosition;
    this.fx.text("miss", new Vector3(ip.x, this.terrain.surface(ip.x, ip.z) + Math.max(0.35, (mc.instance.definition.height ?? 1) * 0.55), ip.z), "未命中");
  }

  /** Stage 9.4b（測試與選單）：裝備狀態摘要 */
  private equipInfo(): Record<string, unknown> | null {
    const ws = this.ws;
    if (!ws) return null;
    const t = this.combat.tuning;
    return { active: ws.localEquip, bag: ws.equip.bag(), worn: ws.equip.worn().map((x) => ({ slot: x.slot, item: x.item })), dropped: this.equipDropped, picked: this.equipPicked, onGround: this.lootEquip.size, stats: { ...this.stats }, tuning: { maxHp: t.maxHp, attackDamage: t.attackDamage, attackInterval: t.attackInterval, damageTakenMul: t.damageTakenMul } };
  }

  private afterPetChange(msg: string): void {
    this.panelMsg = msg;
    this.syncFollower();
    this.applyStats(false);
    this.persist();
    if (this.ws) this.wpanel?.refresh();
    else this.renderPanel();
  }

  // ---------------- Stage 7：星願石（返回星芽村）、死亡復活、定期存檔 ----------------
  private campPortal: CampPortal | null = null;
  /**
   * Stage 8.8 三地圖：這張地圖的傳送陣（踩入自動傳送、只觸發一次）。
   * 星芽原野：營地傳送陣 → 星芽村、北端傳送門 → 星廢垃圾場；星廢垃圾場：入口傳送陣 → 星芽原野北端。
   * portal（第一個）沿用舊名稱給測試 API。
   */
  private _portals: { trig: PortalTrigger; to: { map: "village" | "starsprout" | "junkyard"; x: number; z: number; yaw: number } }[] | null = null;
  private get portals(): { trig: PortalTrigger; to: { map: "village" | "starsprout" | "junkyard"; x: number; z: number; yaw: number } }[] {
    if (!this._portals) {
      const list: { spec: PortalSpec; to: { map: "village" | "starsprout" | "junkyard"; x: number; z: number; yaw: number } }[] =
        this.mapId === "junkyard" ? [{ spec: JUNKYARD_ENTRY_PORTAL, to: JUNKYARD_ENTRY_PORTAL.to }] : [{ spec: FIELD_CAMP_PORTAL, to: FIELD_CAMP_PORTAL.to }, { spec: FIELD_NORTH_PORTAL_OPEN, to: FIELD_NORTH_PORTAL_OPEN.to }];
      this._portals = list.map((q) => ({ trig: new PortalTrigger(q.spec), to: q.to }));
    }
    return this._portals;
  }
  private get portal(): PortalTrigger {
    return this.portals[0]!.trig;
  }

  /** Stage 7.1：營地傳送陣（取代星願石；踩入自動回星芽村）。垃圾場的入口傳送陣外觀在 B 的 JunkyardWorld 裡 */
  private async buildCampPortal(): Promise<void> {
    if (this.jy) return;
    this.campPortal = await buildCampPortal(this.scene, {
      x: FIELD_CAMP_PORTAL.x,
      z: FIELD_CAMP_PORTAL.z,
      radius: FIELD_CAMP_PORTAL.visualR,
      surface: (x, z) => this.terrain.surface(x, z),
      baseUrl: import.meta.env.BASE_URL,
      lite: this.lod === "lite",
    });
  }

  private toVillage(): void {
    if (this.mapId === "junkyard") return;
    this.travelVia(this.portals[0]!.to);
  }

  /** Stage 8.8：走進傳送陣 → 先存檔（位置、生命、冷卻）再換地圖 */
  private travelVia(to: { map: "village" | "starsprout" | "junkyard"; x: number; z: number; yaw: number }): void {
    if (!this.ws || this.leaving || this.ws.leaving || this.ws.mp) return;
    this.leaving = true;
    this.saveCooldowns();
    this.fx?.dispose();
    this.ws.travelTo({ ...to }, this.combat.hp);
  }

  /** Stage 8.8：單機技能冷卻寫進存檔（實際時間）；換地圖、重新整理後還原 */
  private saveCooldowns(): void {
    if (!this.ws || this.ws.mp || !this.skills) return;
    const out: Record<string, number> = {};
    const now = Date.now();
    for (const d of FieldSkills.list()) {
      const left = this.skills.cooldownLeft(d.id);
      if (left > 0) out[d.id] = now + Math.round(left * 1000);
    }
    // 施放中（冷卻在技能結束時才開始計算）：先記成「現在起滿冷卻」，避免施放中重新整理就跳過冷卻
    const act = this.skills.active;
    if (act) out[act.def.id] = Math.max(out[act.def.id] ?? 0, now + Math.round(act.def.cooldown * 1000));
    this.ws.save.character.cooldowns = out;
  }

  private respawnInVillage(): void {
    if (!this.ws || this.leaving) return;
    this.leaving = true;
    if (this.ws.mp) {
      // 多人模式：請伺服器送回星芽村（伺服器確認倒地才接受）；收到換地圖通知後切換（CombatFx 在換地圖時釋放）
      this.ws.save.character.deaths += 1;
      this.ws.mp.respawn();
      return;
    }
    this.fx?.dispose();
    this.ws.save.character.deaths += 1;
    const slot = RESPAWN_SLOTS[this.ws.save.character.deaths % RESPAWN_SLOTS.length]!;
    this.ws.travelTo({ map: "village", x: slot.x, z: slot.z, yaw: slot.yaw }, null, "death");
  }

  private worldFrame(dt: number): void {
    this.campPortal?.update(dt);
    // 踩進營地傳送陣 → 直接回星芽村（先存檔；倒地時不觸發；只觸發一次）
    // 多人模式：傳送陣由伺服器判定
    // Stage 8.8：每個傳送陣各自判定（多人模式由伺服器判定；伺服器還沒有垃圾場正式地圖 → 北端傳送門在多人模式不開放）
    // 多人：伺服器沒有開放垃圾場（welcome.build.features 沒有 junkyard）→ 走到北端傳送門只提示，不會傳送
    const mpw = this.ws?.mp;
    if (mpw && this.mapId === "starsprout" && !mpw.junkyardOpen) {
      const near = Math.hypot(this.pos.x - FIELD_NORTH_PORTAL_OPEN.x, this.pos.z - FIELD_NORTH_PORTAL_OPEN.z) < FIELD_NORTH_PORTAL_OPEN.triggerR + 1.5;
      if (near && !this.northHinted) this.hud.toast("這個伺服器尚未開放星廢垃圾場（北端傳送門暫停）", 3000);
      this.northHinted = near;
    }
    if (!this.ws?.mp && !this.isDownNow) {
      for (const q of this.portals) if (q.trig.update(this.pos.x, this.pos.z)) {
        this.travelVia(q.to);
        break;
      }
    }
    this.rememberT += dt;
    if (this.rememberT >= 5 && !this.isDownNow) {
      this.rememberT = 0;
      this.saveCooldowns();
      this.ws!.remember(this.mapId, this.pos.x, this.pos.z, this.yaw, this.combat.hp);
    }
  }

  // ---------------- Stage 7.5：新版男性初心者驗收工具 ----------------
  private testWeapon: WeaponRig | null = null;

  /** &weapon=sword|staff：手上拿展示武器（Claude C 程式建模，不是正式裝備美術）；&atk=<類型>：普通攻擊動作；&anim=1：動作預覽面板 */
  private setupStage75(scene: Scene): void {
    const w = this.params.get("weapon");
    if (w === "sword" || w === "staff") this.equipTestWeapon(w, "R");
    const atk = this.params.get("atk");
    if (atk) this.avatar.setAttackStyle(atk);
    if (this.params.get("anim") === "1" && this.avatar.clips.size) this.buildClipPanel();
    void scene;
  }

  equipTestWeapon(kind: "sword" | "staff" | null, hand: "R" | "L"): { attached: boolean; socket: number[] | null; hand: number[] | null; dist: number | null } {
    if (this.testWeapon) {
      for (const m of this.testWeapon.meshes) m.dispose();
      this.testWeapon.root.dispose();
      this.testWeapon = null;
    }
    if (!kind) {
      this.registerSelfFx();
      return { attached: false, socket: null, hand: null, dist: null };
    }
    const rig = kind === "sword" ? buildSword(this.scene, "test75") : buildStaff(this.scene, "test75");
    const ok = this.avatar.attachWeapon(rig.root, hand);
    if (!ok) {
      for (const m of rig.meshes) m.dispose();
      rig.root.dispose();
      return { attached: false, socket: null, hand: null, dist: null };
    }
    this.testWeapon = rig;
    for (const m of rig.meshes) m.isPickable = false;
    // 武器換了 → CombatFx 重新登記（拖尾取樣點跟新武器）
    this.registerSelfFx();
    const sk = this.avatar.sockets[hand]!;
    sk.computeWorldMatrix(true);
    const sp = sk.getAbsolutePosition();
    const hb = this.avatar.skinnedRef?.skeleton?.bones.find((b) => b.name === `${hand}_Hand`);
    const hp = hb && this.avatar.skinnedRef ? hb.getAbsolutePosition(this.avatar.skinnedRef) : null;
    return { attached: true, socket: [sp.x, sp.y, sp.z], hand: hp ? [hp.x, hp.y, hp.z] : null, dist: hp ? Vector3.Distance(sp, hp) : null };
  }

  // ---------------- Stage 7.5 第二階段：本地玩家技能（Claude C 六段展示技能） ----------------
  private skills: FieldSkills | null = null;
  /** 預熱花費（毫秒；&prewarm=0 時為 null） */
  prewarmMs: number | null = null;
  private skillBtns: { id: string; el: HTMLButtonElement; cd: HTMLElement; cdNum: HTMLElement; mpMark: HTMLElement; last: string }[] = [];
  private skillBarT = 0;
  readonly skillLog: { skill: string; ok: boolean; reason?: string; t: number }[] = [];

  private async setupSkills(): Promise<void> {
    const fx = this.fx!;
    let clips: Record<string, ClipTiming>;
    try {
      const url = FileTools.PreprocessUrl(`${import.meta.env.BASE_URL}combat-vfx/novice_combat_male.json`);
      const j = (await (await fetch(url)).json()) as { clips: Record<string, ClipTiming> };
      clips = j.clips;
    } catch {
      return;
    }
    const targets: SkillTarget[] = [];
    const host: SkillHost = {
      now: () => this.now,
      player: () => ({ x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, down: this.combat.isDown }),
      setYaw: (y) => {
        this.yaw = y;
      },
      move: (dx, dz) => {
        const r = this.moveStep(this.pos.x, this.pos.z, this.pos.x + dx, this.pos.z + dz);
        const d = Math.hypot(r.x - this.pos.x, r.z - this.pos.z);
        this.pos.x = r.x;
        this.pos.z = r.z;
        return d;
      },
      targets: () => {
        targets.length = 0;
        for (const m of this.monsters) {
          const i = m.instance;
          const p = i.currentPosition;
          targets.push({ id: i.instanceId, x: p.x, z: p.z, r: i.definition.bodyRadius ?? 0.5, h: i.definition.height ?? 1, alive: i.isAlive });
        }
        return targets;
      },
      damage: (id, mult, crit, hit) => {
        const mc = this.monsters.find((x) => x.instance.instanceId === id);
        if (!mc || !mc.instance.isAlive) return false;
        // 單人模式：傷害由遊戲戰鬥規則決定＝目前普通攻擊傷害 × C 的展示倍率（測試值，不是正式技能數值）
        const dmg = Math.max(1, Math.round(this.combat.tuning.attackDamage * mult));
        const hp0 = mc.instance.currentHp;
        const r = mc.instance.receiveDamage(dmg, this.now, "normal");
        if (!r.applied) return false;
        this.skillHitLog.push({ id, dmg, hpBefore: hp0, hpAfter: mc.instance.currentHp, t: this.now });
        if (this.skillHitLog.length > 80) this.skillHitLog.shift();
        const ip = mc.instance.currentPosition;
        const h = mc.instance.definition.height ?? 1;
        const gy = this.terrain.surface(ip.x, ip.z);
        fx.hit(new Vector3(ip.x, gy + Math.max(0.35, h * 0.55), ip.z), hit.fx, {
          damage: dmg,
          crit,
          sfx: hit.sfx,
          shake: hit.shake,
          ground: hit.ground ? new Vector3(hit.ground.x, this.terrain.surface(hit.ground.x, hit.ground.z), hit.ground.z) : undefined,
        });
        this.onHit({ ok: true, targetId: id, killed: r.killed, damage: dmg }, true);
        return true;
      },
      // Stage 9.4b-2：單機世界模式的技能也用同一份命中／暴擊規則（多人由伺服器判定；舊預覽頁回傳 null＝維持 C 的展示值）
      roll: (forceCrit) => (this.combatRates ? { ...this.rollPlayerAttack(forceCrit), critMult: COMBAT_RULES.critMult } : null),
      missed: (id) => {
        this.skillMisses.push({ id, t: this.now });
        if (this.skillMisses.length > 80) this.skillMisses.shift();
        this.showMiss(id);
      },
      attackSpeed: () => this.stats?.attackSpeed ?? 100,
      playClip: (name) => this.avatar.playSkill(name, clips[name]?.duration ?? 1),
      clipTime: (t) => this.avatar.setSkillTime(t),
      endClip: () => this.avatar.stopClip(),
      equipWeapon: (kind) => {
        if (this.testWeapon?.kind !== kind) this.equipTestWeapon(kind, "R");
      },
      // C 的 CombatFx：依動作檔時間播放特效、拖尾、投射物外觀、施放音效、震動；命中時間通知 FieldSkills 判定
      startFx: (def, clip, rate, hooks) =>
        fx.playSkill(def, clip, rate, {
          onHit: hooks.onHit,
          // C 的投射物外觀用 Babylon Vector3；FieldSkills 不依賴 Babylon → 這裡轉接
          onProjectile: (ev, vis, t) =>
            hooks.onProjectile(
              ev,
              vis
                ? {
                    get alive() {
                      return vis.alive;
                    },
                    steer: (p, k) => vis.steer(new Vector3(p.x, p.y, p.z), k),
                    dispose: (burst) => vis.dispose(burst),
                  }
                : null,
              t,
            ),
          onEnd: hooks.onEnd,
        }),
      validate: (def) => {
        const v = this.targetLock.validate(this.skillTargeting(def.id, def.range), this.targetResolver);
        return v.ok ? { ok: true, targetId: v.target?.kind === "enemy" ? v.target.id : null } : v;
      },
      groundY: (x, z) => this.terrain.surface(x, z),
      // Stage 9.5：單機世界模式的技能要花魔力（舊預覽頁沒有存檔 → 不用魔力；多人模式不走 FieldSkills.cast）
      ...(this.ws?.manaActive ? { canPay: (def: { id: string }) => this.ws!.canPayMana(def.id), pay: (def: { id: string }) => void this.ws!.payMana(def.id) } : {}),
      focus: () => {
        const f = this.testWeapon?.focus;
        if (!f) return null;
        const p = f.getAbsolutePosition();
        return { x: p.x, y: p.y, z: p.z };
      },
    };
    this.skills = new FieldSkills(host, clips);
    // Stage 8.8：單機冷卻還原（存檔的實際結束時間 → 剩餘秒數）；多人模式以伺服器為準（MpFieldCombat）
    if (this.ws && !this.ws.mp) {
      const now = Date.now();
      for (const [id, until] of Object.entries(this.ws.save.character.cooldowns)) this.skills.restoreCooldown(id, (until - now) / 1000);
    }
    this.buildSkillBar();
  }

  /** 本地玩家登記到 CombatFx（武器拖尾取樣點：C 的展示武器 base／tip；法杖頭 focus） */
  private registerSelfFx(): void {
    if (!this.fx) return;
    const w = this.testWeapon;
    const tgtPos = new Vector3();
    this.fx.registerSelf(
      this.avatar.root,
      () => this.pos,
      () => this.yaw,
      w ? { base: w.base, tip: w.tip, focus: w.focus } : null,
      () => {
        const mc = this.attackTargetId ? this.monsters.find((x) => x.instance.instanceId === this.attackTargetId && x.instance.isAlive) : undefined;
        if (!mc) return null;
        const p = mc.instance.currentPosition;
        return tgtPos.set(p.x, this.terrain.surface(p.x, p.z) + Math.max(0.35, (mc.instance.definition.height ?? 1) * 0.55), p.z);
      },
    );
  }

  // ---------------- Stage 7.6：指定目標戰鬥系統（Target Lock） ----------------
  readonly targetLock = new TargetLock();
  /** 普通攻擊：單體、指定敵人；距離＝現有普通攻擊距離 */
  private readonly basicTargeting: SkillTargeting = { type: BASIC_ATTACK_TARGET_TYPE, range: PREVIEW_COMBAT.playerAttackRange };
  readonly castRejects: { what: string; error: TargetError; t: number }[] = [];
  private lockBtn: HTMLButtonElement | null = null;
  private rejectToastAt = 0;

  /** 技能的目標設定：類型依現有展示技能分類，距離沿用 C 的 SkillDef.range（不新增數值） */
  private skillTargeting(id: string, range: number): SkillTargeting {
    const type = DEMO_SKILL_TARGET_TYPE[id] ?? "enemy_single";
    return { type, range: type === "self_area" || type === "self" ? null : range };
  }

  private readonly targetResolver: TargetResolver = {
    state: (t) => {
      // Stage 8.7 多人：怪物用伺服器快照（D 的 targetState；nid 對應不到＝已不存在），隊友用遠端玩家快照
      if (this.mpField && t.kind !== "self") return this.mpField.targetState(t);
      if (t.kind === "self") return { x: this.pos.x, z: this.pos.z, r: 0, alive: !this.combat.isDown, present: true };
      if (t.kind === "enemy") {
        const m = this.monsters.find((x) => x.instance.instanceId === t.id);
        if (!m) return null;
        const p = m.instance.currentPosition;
        return { x: p.x, z: p.z, r: m.instance.definition.bodyRadius ?? 0.5, alive: m.instance.isAlive, present: true };
      }
      // 友方玩家：單人模式沒有其他玩家（多人模式由 D 提供）
      return null;
    },
    self: () => ({ x: this.pos.x, z: this.pos.z }),
  };

  /** 驗證失敗：提示訊息（不消耗、不冷卻、不播放施法特效） */
  private rejectCast(what: string, error: TargetError, show: boolean): void {
    this.castRejects.push({ what, error, t: this.now });
    if (this.castRejects.length > 50) this.castRejects.shift();
    if (show && this.now - this.rejectToastAt > 0.6) {
      this.rejectToastAt = this.now;
      this.hud.toast(TARGET_ERROR_TEXT[error], 1100);
    }
  }

  /** 點選目標：點擊（不是拖曳）位置附近最近的怪物；點空地不改變鎖定 */
  private setupTargetPicking(canvas: HTMLCanvasElement): void {
    let down: { x: number; y: number; t: number; id: number } | null = null;
    let pointers = 0;
    canvas.addEventListener("pointerdown", (e) => {
      pointers++;
      // P2-R2：用事件本身的時間（輸入發生的時間），不用處理當下的時間。
      // 畫面卡一下（例如著色器編譯、CI 幀數低）時，按下與放開的處理可能隔超過 450 ms，快速點一下會被誤判成長按而沒選到目標。
      down = pointers === 1 ? { x: e.clientX, y: e.clientY, t: eventTime(e), id: e.pointerId } : null;
    });
    const up = (e: PointerEvent): void => {
      pointers = Math.max(0, pointers - 1);
      const d = down;
      if (!d || d.id !== e.pointerId) return;
      down = null;
      if (e.type !== "pointerup") return;
      const upT = eventTime(e);
      const tap = isTap(d, { x: e.clientX, y: e.clientY, t: upT });
      const r = canvas.getBoundingClientRect();
      const hit = tap ? this.pickAt(e.clientX - r.left, e.clientY - r.top) : null;
      this.lastTap = { pressMs: Math.round(upT - d.t), moved: Math.round(Math.hypot(e.clientX - d.x, e.clientY - d.y)), tap, hit, x: Math.round(e.clientX - r.left), y: Math.round(e.clientY - r.top) };
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    window.addEventListener("keydown", (e) => {
      if (e.code === "Escape") this.targetLock.clear("cancel");
      // Tab：鎖定最近的敵人（鍵盤操作用）
      if (e.code === "Tab") {
        e.preventDefault();
        this.lockNearestEnemy();
      }
    });
    this.targetLock.onChange((t) => this.onLockChanged(t));
  }

  /** 螢幕座標（CSS 像素，相對畫布左上角）→ 選目標。回傳選到的怪物 id */
  pickAt(cssX: number, cssY: number): string | null {
    const eng = this.engine;
    const canvas = eng.getRenderingCanvas()!;
    const sx = eng.getRenderWidth() / Math.max(1, canvas.clientWidth);
    const sy = eng.getRenderHeight() / Math.max(1, canvas.clientHeight);
    const cam = this.camera.camera;
    const vp = cam.viewport.toGlobal(eng.getRenderWidth(), eng.getRenderHeight());
    const tm = this.scene.getTransformMatrix();
    const id = Matrix.IdentityReadOnly;
    const cands = this.monsters
      .filter((m) => m.instance.isAlive)
      .map((m) => {
        const p = m.instance.currentPosition;
        const h = m.instance.definition.height ?? 1;
        const gy = this.terrain.surface(p.x, p.z);
        const c = Vector3.Project(new Vector3(p.x, gy + h * 0.5, p.z), id, tm, vp);
        const top = Vector3.Project(new Vector3(p.x, gy + h * 0.5 + Math.max(0.45, (m.instance.definition.bodyRadius ?? 0.5) + 0.2), p.z), id, tm, vp);
        return { id: m.instance.instanceId, sx: c.x / sx, sy: c.y / sy, visible: c.z > 0 && c.z < 1, screenRadius: Math.hypot(top.x - c.x, top.y - c.y) / sy };
      });
    // Stage 8.7 多人：其他玩家也可以點選（友方，綠色圈；給輔助技能用）。id＝玩家 pid
    const mp = this.ws?.mp;
    if (this.mpField && mp) {
      for (const r of this.mpField.client.remotes()) {
        const pose = mp.remotePose(r.id);
        if (!pose) continue;
        const gy = this.terrain.surface(pose.x, pose.z);
        const c = Vector3.Project(new Vector3(pose.x, gy + 0.8, pose.z), id, tm, vp);
        const top = Vector3.Project(new Vector3(pose.x, gy + 1.55, pose.z), id, tm, vp);
        cands.push({ id: `ally:${r.id}`, sx: c.x / sx, sy: c.y / sy, visible: c.z > 0 && c.z < 1, screenRadius: Math.hypot(top.x - c.x, top.y - c.y) / sy });
      }
    }
    const hit = pickNearestOnScreen(cands, cssX, cssY, 30);
    if (hit?.id.startsWith("ally:")) {
      const pid = hit.id.slice(5);
      this.targetLock.lock({ kind: "ally", id: pid });
      return pid;
    }
    if (hit) this.targetLock.lock({ kind: "enemy", id: hit.id });
    return hit?.id ?? null;
  }

  lockNearestEnemy(): string | null {
    let best: string | null = null;
    let bd = Infinity;
    for (const m of this.monsters) {
      if (!m.instance.isAlive) continue;
      const p = m.instance.currentPosition;
      const d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
      if (d < bd) {
        bd = d;
        best = m.instance.instanceId;
      }
    }
    if (best) this.targetLock.lock({ kind: "enemy", id: best });
    return best;
  }

  private onLockChanged(t: { kind: string; id: string } | null): void {
    const mat = this.lockRing.material as StandardMaterial;
    mat.emissiveColor = t?.kind === "enemy" ? new Color3(1, 0.22, 0.18) : new Color3(0.3, 1, 0.45);
    // CombatFx 的目標（投射物方向、星隕落點）＝鎖定的敵人
    this.attackTargetId = t?.kind === "enemy" ? t.id : null;
    if (this.lockBtn) this.lockBtn.style.display = t ? "block" : "none";
    this.lockLog.push({ t: this.now, kind: t?.kind ?? null, id: t?.id ?? null });
    if (this.lockLog.length > 50) this.lockLog.shift();
  }

  readonly lockLog: { t: number; kind: string | null; id: string | null }[] = [];
  /** 最後一次在畫布上的點擊判斷（測試／診斷用） */
  lastTap: { pressMs: number; moved: number; tap: boolean; hit: string | null; x: number; y: number } | null = null;
  /** 技能命中紀錄（測試用：每一下的傷害與扣血前後） */
  readonly skillHitLog: { id: string; dmg: number; hpBefore: number; hpAfter: number; t: number }[] = [];
  /** Stage 9.4b-2：技能命中判定落空的紀錄（不放進 skillHitLog：那份只記實際扣血） */
  readonly skillMisses: { id: string; t: number }[] = [];

  private buildLockCancelButton(): void {
    const b = document.createElement("button");
    b.className = "sw-lock-cancel";
    b.textContent = "✕ 取消鎖定";
    b.style.cssText = "position:absolute;right:calc(12px + env(safe-area-inset-right));bottom:calc(296px + env(safe-area-inset-bottom));z-index:31;display:none;padding:5px 10px;border-radius:14px;border:1.5px solid rgba(255,230,220,.9);background:rgba(120,20,20,.72);color:#fff;font:700 12px -apple-system,'PingFang TC',sans-serif;pointer-events:auto;touch-action:manipulation";
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.targetLock.clear("cancel");
    });
    this.hudRoot.appendChild(b);
    this.lockBtn = b;
  }

  // ---------------- Stage 8.7：多人技能（Target Lock → D 的伺服器驗證 → 伺服器 cast 事件 → C 的 CombatFx） ----------------
  /** 自己正在播的多人施放（伺服器 cast 事件開始；命中、傷害、MP、冷卻都由伺服器決定） */
  private bossSync: MpBossSync | null = null;
  private mpCast: { c: number; def: SkillDef; handle: SkillFxHandle | null; t: number; dur: number; targetNid: number } | null = null;
  /** 自己的投射物外觀：星隕在飛行中追同一個目標（伺服器以命中當下的目標位置判定）；目標死亡後不再追（落在最後位置），重生的怪物不算原目標 */
  private readonly mpShots: { vis: { alive: boolean; pos: Vector3; steer(to: Vector3, k: number): void; dispose(burst?: boolean): void }; targetNid: number; origNid: number; sky: boolean; life: number }[] = [];
  readonly mpCastLog: { c: number; skill: string; target: number; t: number; end?: string }[] = [];

  /** 多人：武器的展示技能（&mpskill= 可換成同武器的其他展示技能；正式職業技能未定案） */
  mpWeaponSkill(): string {
    const w = this.ws?.save.character.appearance.weapon === "staff" ? "staff" : "sword";
    const pick = this.params.get("mpskill");
    const d = pick ? skillById(pick) : undefined;
    return d && d.weapon === w ? d.id : w === "staff" ? "staff_cast" : "triple_slash";
  }

  /** 多人施放：先做跟單人相同的 Target Lock 驗證（失敗：不送出、不扣 MP、不冷卻、不播特效），通過才送 D 的 castLocked */
  private castSkillMp(id: string): ReturnType<FieldSkills["cast"]> | { ok: false; reason: "offline" } {
    const log = (ok: boolean, reason?: string): void => {
      this.skillLog.push({ skill: id, ok, reason, t: this.now });
      if (this.skillLog.length > 50) this.skillLog.shift();
    };
    const def = skillById(id);
    if (!def) {
      log(false, "unknown");
      return { ok: false, reason: "unknown" };
    }
    if (this.avatar.state === "Attack" || this.mpCast) {
      log(false, "busy");
      return { ok: false, reason: "busy" };
    }
    const v = this.targetLock.validate(this.skillTargeting(id, def.range), this.targetResolver);
    if (!v.ok) {
      this.rejectCast(id, v.error, true);
      log(false, v.error);
      return { ok: false, reason: v.error };
    }
    const cmd = this.mpField!.castLocked(id, v.target ?? null);
    if (!cmd) {
      log(false, "offline");
      return { ok: false, reason: "offline" };
    }
    if (v.target?.kind === "enemy") this.attackTargetId = v.target.id;
    log(true);
    return { ok: true, skill: id, targetId: v.target?.kind === "enemy" ? v.target.id : null, rate: 1 };
  }

  /** 伺服器確認施放（自己的 cast 事件）→ C 的 CombatFx 播特效、拖尾、投射物外觀、施放音效；n75 播技能動作。回傳 false＝改由 D 的簡化畫面處理 */
  private mpCastStart(def: SkillDef, clip: CfxClipTiming, rate: number, c: number, targetNid: number): boolean {
    if (!this.fx || !this.avatar.clips.has(def.clip)) return false;
    this.mpCastEnd(-1, true);
    const mc = targetNid ? this.mpField?.monsterOf(targetNid) : undefined;
    if (mc) this.attackTargetId = mc.instance.instanceId;
    const handle = this.fx.playSkill(def, clip, rate, {
      // 多人：命中、傷害、暴擊由伺服器 hit 事件決定（MpFieldCombat 收到後才畫命中與數字）
      onHit: () => undefined,
      onProjectile: (ev, vis) => {
        if (ev.from === "sky" && this.mpField) vis ? this.mpField.sky.launchedA++ : this.mpField.sky.nullA++;
        if (!vis) return;
        this.mpShots.push({ vis, targetNid, origNid: targetNid, sky: ev.from === "sky", life: ev.maxRange / Math.max(0.1, ev.speed) + 0.8 });
      },
    });
    this.avatar.playSkill(def.clip, clip.duration);
    this.mpCast = { c, def, handle, t: 0, dur: clip.duration / Math.max(0.1, rate), targetNid };
    this.mpCastLog.push({ c, skill: def.id, target: targetNid, t: this.now });
    if (this.mpCastLog.length > 50) this.mpCastLog.shift();
    return true;
  }

  /** 伺服器結束（end）或中斷（cancel：施放者倒地／離開地圖）。正常結束讓動作自然播完；中斷才立即停止特效與動作 */
  private mpCastEnd(c: number, cancelled: boolean): void {
    const m = this.mpCast;
    if (!m || (c >= 0 && m.c !== c)) return;
    const rec = this.mpCastLog.find((x) => x.c === m.c);
    if (!cancelled) {
      if (rec) rec.end = "end";
      return;
    }
    if (rec) rec.end = "cancel";
    m.handle?.cancel();
    this.avatar.stopClip();
    this.mpCast = null;
  }

  private updateMpCast(dt: number): void {
    const m = this.mpCast;
    if (m) {
      m.t += dt;
      const tl = m.handle?.timeline;
      if (tl) this.avatar.setSkillTime(tl.t);
      if (!m.handle || m.handle.done || m.t > m.dur + 1) {
        this.avatar.stopClip();
        this.mpCast = null;
      }
    }
    for (let i = this.mpShots.length - 1; i >= 0; i--) {
      const s = this.mpShots[i]!;
      s.life -= dt;
      if (!s.vis.alive) {
        if (s.sky && this.mpField) {
          this.mpField.sky.diedEarly++;
          this.mpField.recordLanding(s.vis.pos.x, s.vis.pos.z, s.origNid, true, "a");
        }
        this.mpShots.splice(i, 1);
        continue;
      }
      const mc = s.targetNid ? this.mpField?.monsterOf(s.targetNid) : undefined;
      if (s.targetNid && (!mc || !mc.instance.isAlive)) s.targetNid = 0;
      if (mc && s.targetNid) {
        const q = mc.instance.currentPosition;
        const gy = this.terrain.surface(q.x, q.z);
        const dest = new Vector3(q.x, s.sky ? gy : gy + 0.6, q.z);
        s.vis.steer(dest, s.sky ? 1 : 0.2);
        if (!s.sky && Vector3.Distance(s.vis.pos, dest) < 0.45) s.life = 0;
      }
      if (s.sky && s.vis.pos.y <= this.terrain.surface(s.vis.pos.x, s.vis.pos.z) + 0.15) s.life = 0;
      if (s.life <= 0) {
        if (s.sky) this.mpField?.recordLanding(s.vis.pos.x, s.vis.pos.z, s.origNid, true, "a");
        s.vis.dispose(true);
        this.mpShots.splice(i, 1);
      }
    }
  }

  /** 腳底鎖定圈（敵方紅、友方綠、自己）。目標死亡、消失、離開地圖、離線 → Target Lock 自動解除 */
  private updateLockRing(dt: number): void {
    this.targetLock.update(this.targetResolver);
    const lk = this.targetLock.current;
    let at: { x: number; z: number; r: number } | null = null;
    if (lk?.kind === "enemy") {
      const m = this.monsters.find((x) => x.instance.instanceId === lk.id);
      if (m) at = { x: m.instance.currentPosition.x, z: m.instance.currentPosition.z, r: m.instance.definition.bodyRadius ?? 0.5 };
    } else if (lk?.kind === "ally") {
      const pose = this.ws?.mp?.remotePose(Number(lk.id)) ?? this.targetResolver.state(lk);
      if (pose) at = { x: pose.x, z: pose.z, r: 0.42 };
    }
    if (at) {
      this.lockRing.position.set(at.x, this.terrain.surface(at.x, at.z) + 0.03, at.z);
      const sc = Math.max(0.8, at.r * 1.9);
      this.lockRing.scaling.set(sc, 1, sc);
      this.lockRing.rotation.y += dt * 1.5;
    } else if (lk?.kind === "self") {
      this.lockRing.position.set(this.pos.x, this.pos.y + 0.03, this.pos.z);
      this.lockRing.scaling.setAll(0.8);
    }
    this.lockRing.setEnabled(!!at || lk?.kind === "self");
  }

  /** 施放技能（技能列、鍵盤 1–6、測試 API 共用） */
  castSkill(id: string): ReturnType<FieldSkills["cast"]> | { ok: false; reason: "attack" | "disabled" | "offline" } {
    if (this.mpField) return this.castSkillMp(id);
    if (!this.skills) return { ok: false, reason: "disabled" };
    if (this.avatar.state === "Attack") return { ok: false, reason: "attack" };
    const r = this.skills.cast(id);
    if (r.ok) this.attackTargetId = r.targetId;
    else if (r.reason in TARGET_ERROR_TEXT) this.rejectCast(id, r.reason as TargetError, true);
    else if (r.reason === "no_mp") this.hud.toast(`魔力不足（需要 ${skillMpCost(id)}）`, 1400);
    this.skillLog.push({ skill: id, ok: r.ok, reason: r.ok ? undefined : r.reason, t: this.now });
    if (this.skillLog.length > 50) this.skillLog.shift();
    return r;
  }

  private buildSkillBar(): void {
    const bar = document.createElement("div");
    bar.className = "sw-skillbar";
    bar.style.cssText = "position:absolute;right:calc(12px + env(safe-area-inset-right));bottom:calc(178px + env(safe-area-inset-bottom));z-index:30;display:grid;grid-template-columns:repeat(3,48px);gap:7px;pointer-events:none";
    FieldSkills.list().forEach((d, k) => {
      const el = document.createElement("button");
      el.dataset.skill = d.id;
      el.title = `${d.label}（展示技能，數值未定案；魔力 ${skillMpCost(d.id)}）`;
      el.style.cssText = `position:relative;width:48px;height:48px;border-radius:50%;border:2px solid rgba(255,246,220,.85);background:radial-gradient(circle at 35% 30%,#fff7 0,#0000 45%),${d.weapon === "staff" ? "#3f5fb8" : "#a8742e"};color:#fffbe9;font:700 11px -apple-system,'PingFang TC',sans-serif;text-shadow:0 1px 2px #0008;pointer-events:auto;touch-action:manipulation;overflow:hidden;padding:0`;
      el.innerHTML = `<span style="position:relative;z-index:2">${d.short}</span><small style="position:absolute;right:6px;bottom:2px;z-index:2;font-size:9px;opacity:.8">${k + 1}</small>`;
      const cd = document.createElement("div");
      cd.style.cssText = "position:absolute;inset:0;background:rgba(10,14,40,.62);z-index:1;transform-origin:bottom;transform:scaleY(0)";
      el.appendChild(cd);
      // UI 研究 H1（2026-12-26）：冷卻剩 1 秒以上時在中間顯示剩餘秒數（同類型遊戲的共同做法）；位置、大小不變
      const cdNum = document.createElement("b");
      cdNum.className = "sk-cd-num";
      cdNum.style.cssText = "position:absolute;inset:0;z-index:3;display:none;align-items:center;justify-content:center;font:800 19px -apple-system,'PingFang TC',sans-serif;color:#fff;text-shadow:0 0 3px #000,0 1px 2px #000;pointer-events:none";
      el.appendChild(cdNum);
      // UI 研究 H6：魔力不足的記號（藍色水滴）——不只靠灰階，和「冷卻中」分得開
      const mpMark = document.createElement("i");
      mpMark.className = "sk-nomp-mark";
      mpMark.style.cssText = "position:absolute;left:-3px;top:-3px;z-index:4;display:none;width:13px;height:13px;border-radius:0 50% 50% 50%;transform:rotate(45deg);background:#4aa8ff;border:1.5px solid #fff;box-shadow:0 1px 2px #0008;pointer-events:none";
      el.appendChild(mpMark);
      const press = (e: Event): void => {
        e.preventDefault();
        e.stopPropagation();
        this.castSkill(d.id);
      };
      el.addEventListener("pointerdown", press);
      bar.appendChild(el);
      this.skillBtns.push({ id: d.id, el, cd, cdNum, mpMark, last: "" });
    });
    this.hudRoot.appendChild(bar);
    window.addEventListener("keydown", (e) => {
      const m = /^Digit([1-6])$/.exec(e.code);
      if (m) this.castSkill(FieldSkills.list()[Number(m[1]) - 1]!.id);
    });
  }

  /** 技能列狀態（測試用）：每格的冷卻遮罩比例與剩餘秒數 */
  skillBarState(): { id: string; noMp: boolean; mask: number; left: number; total: number; cdText: string; mpMark: boolean }[] {
    return this.skillBtns.map((b) => {
      const m = /scaleY\(([\d.]+)\)/.exec(b.cd.style.transform);
      const sc = this.mpField ? this.mpField.cooldown(b.id) : null;
      return { id: b.id, noMp: b.el.dataset.nomp === "1", mask: m ? Number(m[1]) : 0, left: Math.round((this.mpField ? sc?.left ?? 0 : this.skills?.cooldownLeft(b.id) ?? 0) * 100) / 100, total: this.mpField ? sc?.total ?? 0 : FieldSkills.list().find((d) => d.id === b.id)?.cooldown ?? 0, cdText: b.cdNum.style.display === "none" ? "" : (b.cdNum.textContent ?? ""), mpMark: b.mpMark.style.display !== "none" };
    });
  }

  private updateSkillBar(): void {
    this.skillBarT += 1;
    if (this.skillBarT % 4) return;
    // Stage 8.7 RC2：多人的冷卻遮罩、施放中都照伺服器（cast 事件的 cd；沒送 cd 的伺服器就不畫遮罩，不自己假造）
    const mpf = this.mpField;
    const busy = mpf ? !!this.mpCast : this.skills!.busy;
    for (const b of this.skillBtns) {
      const def = FieldSkills.list().find((d) => d.id === b.id)!;
      const sc = mpf ? mpf.cooldown(b.id) : null;
      const left = mpf ? (sc?.left ?? 0) : this.skills!.cooldownLeft(b.id);
      const total = mpf ? (sc?.total ?? 0) : def.cooldown;
      // Stage 9.5：魔力不足 → 技能鍵變灰。單機看存檔的魔力；多人看伺服器送來的魔力（伺服器有 skillMp 功能時；按下去仍然由伺服器決定）
      const srvSelf = mpf && this.ws?.mp?.skillMpSupported ? this.ws.mp.client.self : null;
      const noMp = mpf ? !!srvSelf && !!srvSelf.maxMp && srvSelf.mp < skillMpCost(b.id) : !!this.ws?.manaActive && !this.ws.canPayMana(b.id);
      const v = `${busy ? 1 : 0}|${Math.ceil(left * 10)}|${noMp ? 1 : 0}`;
      if (v === b.last) continue;
      b.last = v;
      // 剩 1 秒以上才顯示秒數（無條件進位）；短冷卻（三連斬 0.2 秒、魔法彈 0.4 秒）不會閃數字
      const secs = left >= 1 ? String(Math.ceil(left)) : "";
      b.cdNum.textContent = secs;
      b.cdNum.style.display = secs ? "flex" : "none";
      b.mpMark.style.display = noMp ? "block" : "none";
      b.cd.style.transform = `scaleY(${total > 0 ? Math.min(1, left / total) : 0})`;
      b.el.style.opacity = noMp ? "0.45" : busy ? "0.7" : "1";
      b.el.style.filter = noMp ? "grayscale(1)" : "";
      b.el.dataset.nomp = noMp ? "1" : "0";
    }
  }

  private buildClipPanel(): void {
    const box = document.createElement("div");
    box.style.cssText = "position:absolute;left:8px;top:56px;max-height:60vh;overflow:auto;z-index:40;display:flex;flex-direction:column;gap:4px;background:rgba(20,26,60,.72);padding:6px;border-radius:10px;font:12px -apple-system,'PingFang TC',sans-serif";
    const title = document.createElement("div");
    title.textContent = "動作預覽（Stage 7.5）";
    title.style.cssText = "color:#fbf6ea;font-weight:700;padding:2px 4px";
    box.appendChild(title);
    for (const name of [...this.avatar.clips.keys()].sort()) {
      const b = document.createElement("button");
      b.textContent = name;
      b.style.cssText = "pointer-events:auto;padding:6px 8px;border:0;border-radius:8px;background:#e8c46e;color:#2a2340;text-align:left";
      b.onclick = () => this.avatar.previewClip(name);
      box.appendChild(b);
    }
    this.hudRoot.appendChild(box);
  }

  // ---------------- 介面 ----------------
  private buildPanel(): void {
    const toggle = document.createElement("button");
    toggle.className = "map-toggle";
    toggle.textContent = "選單";
    toggle.dataset.layout = "btn-map";
    const panel = document.createElement("div");
    panel.className = "map-panel play-panel";
    panel.style.maxHeight = "70vh";
    panel.style.overflow = "auto";
    this.panel = panel;
    const stop = (e: Event): void => e.stopPropagation();
    toggle.addEventListener("pointerdown", stop);
    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      panel.classList.toggle("open");
      if (panel.classList.contains("open")) this.renderPanel();
    });
    panel.addEventListener("pointerdown", stop);
    const tabs = document.createElement("div");
    tabs.className = "map-row";
    const tab = (id: "bag" | "pet" | "perf", label: string): void => {
      const b = document.createElement("button");
      b.className = "map-btn";
      b.textContent = label;
      b.dataset.tab = id;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        this.openPanel(id);
      });
      tabs.appendChild(b);
    };
    tab("bag", "背包");
    tab("pet", "寵物");
    tab("perf", "設定／效能");
    this.panelBody = document.createElement("div");
    this.panelBody.className = "map-info";
    this.panelBody.style.whiteSpace = "normal";
    panel.append(tabs, this.panelBody);
    this.hudRoot.append(toggle, panel);
  }

  private openPanel(tab: "bag" | "pet" | "perf"): void {
    this.panelTab = tab;
    this.panel.classList.add("open");
    this.renderPanel();
  }

  private renderPanel(): void {
    const body = this.panelBody;
    for (const b of this.panel.querySelectorAll<HTMLButtonElement>("[data-tab]")) b.classList.toggle("active", b.dataset.tab === this.panelTab);
    body.innerHTML = "";
    const line = (html: string): HTMLDivElement => {
      const d = document.createElement("div");
      d.style.margin = "4px 0";
      d.innerHTML = html;
      body.appendChild(d);
      return d;
    };
    const row = (): HTMLDivElement => {
      const d = document.createElement("div");
      d.className = "map-row";
      body.appendChild(d);
      return d;
    };
    const btn = (r: HTMLElement, label: string, fn: () => void, enabled = true): HTMLButtonElement => {
      const b = document.createElement("button");
      b.className = "map-btn";
      b.textContent = label;
      b.disabled = !enabled;
      b.style.opacity = enabled ? "1" : "0.45";
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        fn();
      });
      r.appendChild(b);
      return b;
    };
    const p = this.pets;
    if (this.panelMsg) line(`<b>${this.panelMsg}</b>`);
    const st = this.stats;
    const b = baseStatsForLevel(this.ws ? this.ws.progress.level : this.localProgress.level);
    if (this.panelTab === "bag") {
      line(p.enabled ? (p.mode === "preview" ? "<small>寵物與掉落：<b>測試設定</b>（不是正式平衡數值）</small>" : "<small>寵物：正式設定</small>") : `<span style="color:#ffb0b0">${p.disabledReason}</span>`);
      line(ITEM_IDS.map((k) => `<span style="color:${ITEM_COLOR[k]}">●</span> ${ITEM_LABEL[k]} <b>${p.save.items[k]}</b>`).join("　"));
      // 每一顆種子／蛋都是獨立個體：可以先到寵物商人鑑定（詞條跟著這一顆），再孵化
      if (p.enabled) {
        const bag = p.bag();
        if (!bag.length) line("<small>背包沒有種子或蛋：打倒怪物會掉落。</small>");
        for (const it of bag) {
          const d = line(
            `<span style="color:${ITEM_COLOR[it.kind]}">●</span> ${ITEM_LABEL[it.kind]} <small>${it.id.replace("item:", "#")}</small>　詞條：${it.affixes ? (it.affixes.length ? it.affixes.map((a) => affixText(p.cfg, a)).join("、") : "沒有屬性") : "未鑑定"}`,
          );
          const r = document.createElement("div");
          r.className = "map-row";
          d.appendChild(r);
          btn(r, "鑑定（寵物商人・測試）", () => void this.appraiseItemVia(it.id), it.affixes === null);
          btn(r, "孵化", () => this.afterPetChange(p.hatch(it.kind, this.petClock, it.id) ? `開始孵化${ITEM_LABEL[it.kind]}${it.affixes ? "（詞條跟著寵物）" : ""}` : "不能孵化"));
        }
      }
      line(`角色屬性（基礎 → 含寵物）：攻擊 ${b.attack} → <b>${st.attack}</b>｜攻速 ${b.attackSpeed} → <b>${st.attackSpeed}</b>（上限 ${CORE_RULES.maxAttackSpeed}）｜防禦 ${b.defense} → <b>${st.defense}</b>｜生命 ${b.maxHp} → <b>${st.maxHp}</b>`);
      const t = this.combat.tuning;
      line(`<small>戰鬥（測試設定）：每下 ${t.attackDamage} 傷害、${t.attackInterval.toFixed(3)} 秒一下、受到傷害 ×${t.damageTakenMul.toFixed(2)}｜擊倒 ${this.kills}、掉落 ${this.dropCount}、撿到 ${this.picked}</small>`);
      return;
    }
    if (this.panelTab === "pet") {
      if (!p.enabled) {
        line(`<span style="color:#ffb0b0">${p.disabledReason}</span>`);
        return;
      }
      line("<small>測試設定：孵化、成長、進化、掉落數值都是暫定（非正式平衡）</small>");
      if (!p.save.pets.length) line("還沒有寵物：打倒星露啵啵撿到種子或蛋，再到「背包」孵化。");
      for (const x of p.save.pets) {
        const sp = p.cfg.species.find((y) => y.id === x.species);
        const on = x.id === p.save.equippedId;
        const hatchLeft = x.stage === 0 ? Math.max(0, (p.tuning.hatchSeconds ?? 0) - (this.petClock - x.obtainedAt) / 1000) : 0;
        const d = line(
          `<div style="padding:4px;border-radius:8px;background:${on ? "rgba(255,210,110,.35)" : "rgba(255,255,255,.12)"}">#${x.id} ${sp?.label ?? x.species}・${sp?.stages[x.stage]?.label ?? x.stage}　` +
            (x.stage === 0 ? `孵化剩 ${Math.ceil(hatchLeft)} 秒` : `經驗 ${Math.floor(x.exp)}／餵食 ${x.feedCount}｜發揮比例 ${(bonusScale(p.cfg, x, p.tuning) * 100).toFixed(0)}%`) +
            `<br>詞條：${x.affixes ? (x.affixes.length ? x.affixes.map((a) => affixText(p.cfg, a)).join("、") : "沒有屬性") : "未鑑定"}</div>`,
        );
        const r = document.createElement("div");
        r.className = "map-row";
        d.appendChild(r);
        btn(r, on ? "卸下" : "裝備", () => {
          p.equip(on ? null : x.id);
          this.afterPetChange(on ? "已卸下寵物" : "已裝備寵物");
        });
        btn(r, "餵材料", () => this.afterPetChange(p.feed(x.id, "monsterMaterial") ? "餵了怪物材料" : "不能餵（還沒孵化或沒有材料）"), x.stage > 0 && p.save.items.monsterMaterial > 0);
        btn(r, "餵飼料", () => this.afterPetChange(p.feed(x.id, "shopFeed") ? "餵了商店飼料" : "不能餵（還沒孵化或沒有飼料）"), x.stage > 0 && p.save.items.shopFeed > 0);
        btn(r, "鑑定", () => void this.appraiseVia(x.id), x.stage > 0 && x.affixes === null);
        const canEvo = x.stage > 0 && x.stage < stageCount(p.cfg, x) - 1 && canEvolve(p.cfg, x, p.tuning);
        btn(r, "進化", () => this.afterPetChange(p.evolve(x.id) ? "進化成功！詞條不變，發揮比例提升" : "還不能進化"), canEvo);
      }
      const r = row();
      btn(r, "寵物商人：買飼料 ×5（測試價格 0）", () => {
        void this.merchant.buyFeed("shopFeed", 5).then((res) => this.afterPetChange(res.ok ? `買了 ${res.data.bought} 份飼料` : res.message));
      });
      line("<small>鑑定與買飼料透過「寵物商人」介面（與星芽村寵物商人相同的服務），之後在星芽村整合時改由商人 NPC 提供。</small>");
      return;
    }
    // 設定／效能
    line(`角色：${this.gender === "male" ? "男" : "女"}｜模型 ${this.lod === "hq" ? "HQ" : "Lite"}（${this.avatar.file}）｜陰影：${this.charShadow === "blob" ? "腳下柔邊（預設）" : "即時"}｜渲染：${this.p3 ? "P3-2 優化" : "原設定"}`);
    const sw = row();
    const go = (k: string, v: string | null): void => {
      const q = new URLSearchParams(location.search);
      if (v === null) q.delete(k);
      else q.set(k, v);
      location.search = q.toString();
    };
    btn(sw, this.gender === "male" ? "換女生" : "換男生", () => go("g", this.gender === "male" ? "female" : null));
    btn(sw, this.lod === "hq" ? "換 Lite" : "換 HQ", () => go("lod", this.lod === "hq" ? "lite" : null));
    btn(sw, this.charShadow === "blob" ? "角色即時陰影" : "腳下柔邊陰影", () => go("charshadow", this.charShadow === "blob" ? "realtime" : null));
    // 戰鬥畫面（暫定，不是正式 UI）：畫面閃光、鏡頭震動、傷害數字可調整或關閉；預熱開關（比較用，會重新載入）
    if (this.fx) {
      const h = this.fx.hud;
      const cr = row();
      btn(cr, `畫面閃光：${h.flash ? "開" : "關"}`, () => {
        this.fx?.setHud({ flash: !h.flash });
        this.renderPanel();
      });
      btn(cr, `鏡頭震動：${h.shake >= 1 ? "100%" : h.shake > 0 ? "50%" : "關"}`, () => {
        this.fx?.setHud({ shake: h.shake >= 1 ? 0.5 : h.shake > 0 ? 0 : 1 });
        this.renderPanel();
      });
      btn(cr, `傷害數字：${h.numbers ? "開" : "關"}`, () => {
        this.fx?.setHud({ numbers: !h.numbers });
        this.renderPanel();
      });
      btn(cr, `特效預熱：${this.params.get("prewarm") === "0" ? "關" : "開"}${this.prewarmMs !== null ? `（${this.prewarmMs} ms）` : ""}`, () => go("prewarm", this.params.get("prewarm") === "0" ? null : "0"));
    }
    const pr = row();
    btn(pr, "傳送到星露草坪", () => this.toZone01());
    btn(pr, "回營地", () => this.teleport(START.x, START.z));
    const br = row();
    for (const sec of [60, 180])
      btn(br, `實玩效能測試 ${sec} 秒`, () => {
        this.panel.classList.remove("open");
        void this.bench(sec);
      }, !this.benchRun);
    if (this.lastBench) {
      const r = this.lastBench;
      line(
        `<b>上次測試（${r.seconds} 秒，自動打怪）</b><br>平均 ${r.avgFps.toFixed(1)} FPS｜最慢 1% ${r.low1Fps.toFixed(1)}｜最低 ${r.minFps.toFixed(1)}｜前 30 秒 ${r.first30.toFixed(1)}／後 30 秒 ${r.last30.toFixed(1)}<br>Draw ${r.avgDraw.toFixed(0)}｜擊倒 ${r.kills}｜Context Lost ${r.contextLost}｜${r.gender} ${r.lod} ${r.quality} ${r.charShadow}`,
      );
      const ta = document.createElement("textarea");
      ta.readOnly = true;
      ta.style.cssText = "width:100%;height:60px;font-size:11px";
      ta.value = JSON.stringify(r);
      body.appendChild(ta);
    }
  }

  private async appraiseItemVia(itemId: string): Promise<{ ok: boolean; affixes: unknown }> {
    const r = await this.appraisal.appraise(itemId, `play-${Date.now()}-${++this.reqSeq}`);
    this.afterPetChange(r.ok ? `鑑定結果：${r.data.item.affixes?.length ? r.data.item.affixes.map((a) => affixText(this.pets.cfg, a)).join("、") : "沒有屬性"}（永久固定，孵化後跟著寵物）` : r.message);
    return { ok: r.ok, affixes: r.ok ? r.data.item.affixes : null };
  }

  private async appraiseVia(petId: number): Promise<void> {
    const r = await this.merchant.appraise(`pet:${petId}`);
    this.afterPetChange(r.ok ? `鑑定結果：${r.data.lines.map((l) => l.text).join("、")}（永久固定）` : r.message);
  }

  // ---------------- 移動輔助 ----------------
  teleport(x: number, z: number): void {
    this.pos.set(x, this.terrain.surface(x, z), z);
    this.avatar.root.position.copyFrom(this.pos);
    this.camera.snap(this.pos, this.alphaBehind(this.yaw), TUNING.camera.defaultBeta, TUNING.camera.distance);
  }

  /**
   * Stage 8.8：星廢垃圾場 M008～M014（C 的 GLB＋D 的測試參數；單機與多人同一份資料，見 junkyardRigs.ts）。
   * 出生點＝B 的 authority.monsterSpawnPoints（與 D 的伺服器正式垃圾場相同的 60 個固定點，種子固定）。
   * 使用者 11/29 決定：垃圾場怪物預設 HQ（Lite 會減面；HQ 貼圖已是 1024／1024／512，記憶體與原野 Lite 相同）；
   * &monlod=lite 可比較（C 的 monsterLodPolicy family=junkyard 同一規則）。
   */
  private async spawnJunkyard(scene: Scene, quality: "high" | "medium" | "low"): Promise<void> {
    const jy = this.jy!;
    const rigLod = this.params.get("monlod") === "lite" ? "lite" : "hq";
    const reg = createMonsterRegistry({ legacyAggressive: false });
    reg.addDefinitions(JUNKYARD_RIGS.map((r) => r.definition));
    for (const r of JUNKYARD_RIGS) {
      reg.addProfile(riggedProfile(r.spec));
      reg.addVisual(r.spec.modelId, () => new RiggedMonsterVisual({ scene, baseUrl: import.meta.env.BASE_URL, spec: r.spec, lod: rigLod, shadows: this.shadows }));
    }
    void quality;
    const factory = new MonsterFactory(reg);
    const only = this.params.get("jymon");
    const avail = new Map<string, boolean>();
    for (const r of JUNKYARD_RIGS) avail.set(r.code, await riggedAssetAvailable(import.meta.env.BASE_URL, r.spec, rigLod));
    const counts = new Map<string, number>();
    for (const p of jy.authority.monsterSpawnPoints) {
      const rig = JUNKYARD_RIGS.find((r) => r.code === p.monster);
      if (!rig || !avail.get(rig.code) || (only && !only.split(",").includes(rig.code))) continue;
      this.monsters.push(factory.create(rig.definition.monsterId, { x: p.x, y: this.terrain.surface(p.x, p.z), z: p.z }, { brain: { seed: Math.round(p.x * 31 + p.z * 17) }, ...(this.ws?.mp ? { ai: false } : {}) }));
      counts.set(rig.code, (counts.get(rig.code) ?? 0) + 1);
    }
    for (const r of JUNKYARD_RIGS) {
      const n = counts.get(r.code) ?? 0;
      const zone = jy.authority.monsterZones.find((z) => z.monster === r.code);
      this.fieldStatus.push({ zone: zone?.zone ?? "?", zoneName: zone?.zone ?? "?", monster: r.definition.name, delivered: !!avail.get(r.code), count: n, status: avail.get(r.code) ? `${r.spec.label} ${rigLod === "hq" ? "HQ" : "Lite"}` : `${r.definition.name}檔案未交付` });
    }
  }

  toZone01(): void {
    // 草坪西南邊緣，面向草坪中心
    const x = ZONE01.x - 9;
    const z = ZONE01.z - 3;
    this.yaw = Math.atan2(ZONE01.x - x, ZONE01.z - z);
    this.teleport(x, z);
  }

  // ---------------- 實玩效能測試（自動打怪） ----------------
  private autoDrive(): void {
    if (this.combat.isDown) {
      this.input.moveOverride = null;
      return;
    }
    let best: MonsterController | null = null;
    let bd = Infinity;
    for (const m of this.monsters) {
      if (!m.instance.isAlive) continue;
      const d = Math.hypot(m.instance.currentPosition.x - this.pos.x, m.instance.currentPosition.z - this.pos.z);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    // 沒有活著的怪物：在草坪中心附近繞圈（也會撿掉落物）
    const t = best ? best.instance.currentPosition : { x: ZONE01.x + Math.cos(this.now * 0.4) * 5, z: ZONE01.z + Math.sin(this.now * 0.4) * 5 };
    const dx = t.x - this.pos.x;
    const dz = t.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (best && d < 1.6) this.input.moveOverride = null;
    else {
      // 世界方向 → 搖桿輸入（相對鏡頭）
      const f = this.camera.forwardYaw;
      const fx = Math.sin(f), fz = Math.cos(f);
      const rx = fz, rz = -fx;
      this.input.moveOverride = { x: (dx * rx + dz * rz) / Math.max(d, 1e-6), y: (dx * fx + dz * fz) / Math.max(d, 1e-6) };
    }
    // 自動打怪（效能測試）：與玩家相同規則 → 先鎖定最近的怪物再攻擊
    if (best && this.targetLock.current?.id !== best.instance.instanceId) this.targetLock.lock({ kind: "enemy", id: best.instance.instanceId });
    if (best && d <= 2.3) this.tryAttack(false);
  }

  bench(seconds: number): Promise<BenchReport> {
    if (this.benchRun) return Promise.reject(new Error("測試進行中"));
    this.toZone01();
    this.autoFight = true;
    this.hud.toast(`實玩效能測試 ${seconds} 秒（自動打怪），請勿觸碰`, 2500);
    return new Promise((resolve) => {
      this.benchRun = { dts: [], draws: [], t: -2, dur: seconds, kills0: this.kills, resolve };
    });
  }

  private benchFrame(rawDt: number): void {
    const b = this.benchRun!;
    b.t += rawDt;
    if (b.t < 0) return; // 前 2 秒暖機不計
    b.dts.push(rawDt);
    b.draws.push(this.perf.drawCalls);
    if (b.t < b.dur) return;
    const s = summarizeFrames(b.dts, b.draws);
    const fpsOf = (arr: number[]): number => (arr.length ? arr.length / arr.reduce((a, c) => a + c, 0) : 0);
    let acc = 0;
    const first: number[] = [];
    for (const d of b.dts) {
      if (acc >= 30) break;
      first.push(d);
      acc += d;
    }
    acc = 0;
    const last: number[] = [];
    for (let i = b.dts.length - 1; i >= 0 && acc < 30; i--) {
      last.push(b.dts[i]!);
      acc += b.dts[i]!;
    }
    const r: BenchReport = {
      seconds: s.seconds,
      avgFps: s.avgFps,
      low1Fps: s.low1Fps,
      minFps: s.minFps,
      avgDraw: s.avgDrawCalls,
      kills: this.kills - b.kills0,
      contextLost: this.contextLost,
      first30: fpsOf(first),
      last30: fpsOf(last),
      quality: this.quality.level,
      gender: this.gender,
      lod: this.lod,
      charShadow: this.charShadow,
    };
    this.benchRun = null;
    this.autoFight = false;
    this.input.moveOverride = null;
    this.lastBench = r;
    this.hud.toast(`測試完成：平均 ${r.avgFps.toFixed(1)} FPS、最慢 1% ${r.low1Fps.toFixed(1)}（選單 → 設定／效能 可複製結果）`, 5000);
    b.resolve(r);
  }

  // ---------------- 測試介面 ----------------
  private installApi(): void {
    const p = this.pets;
    const self = this;
    const api: PlayApi = {
      ready: true,
      diag: () => {
        const sc = self.scene;
        const sm = self.shadows.getShadowMap();
        const list = (self.sun.shadowEnabled && sm?.renderList) || [];
        let tri = 0;
        let skinned = 0;
        for (const m of list) {
          if (!m.isEnabled() || !m.isVisible) continue;
          const inst = (m as unknown as { thinInstanceCount?: number }).thinInstanceCount || 1;
          tri += (m.getTotalIndices() / 3) * Math.max(1, inst);
          if (m.skeleton) skinned++;
        }
        return {
          map: self.mapId,
          quality: self.quality.level,
          worldQuality: { source: self.wq.source, world: self.wq.world, cull: self.shadowCull?.stats() ?? null },
          maxPixelRatio: self.quality.maxPixelRatio,
          hwScaling: self.engine.getHardwareScalingLevel(),
          renderSize: [self.engine.getRenderWidth(), self.engine.getRenderHeight()],
          shadow: sm ? { enabled: self.sun.shadowEnabled, size: sm.getSize().width, pcss: self.shadows.useContactHardeningShadow, pcf: self.shadows.usePercentageCloserFiltering, filteringQuality: self.shadows.filteringQuality, casters: list.length, skinnedCasters: skinned, casterTrianglesListed: Math.round(tri) } : null,
          main: { activeMeshes: sc.getActiveMeshes().length, activeTriangles: Math.round(sc.getActiveIndices() / 3) },
          drawCalls: self.perf.drawCalls,
          meshes: sc.meshes.length,
          materials: sc.materials.length,
          textures: sc.textures.length,
          monsters: self.monsters.length,
          pos: [Math.round(self.pos.x * 10) / 10, Math.round(self.pos.z * 10) / 10],
          phases: self.perf.phases(),
          resolution: self.perf.resolutionInfo(),
          avgFps5: Math.round(self.perf.avgFps(5) * 10) / 10,
        };
      },
      setShadowEnabled: (on: boolean) => {
        self.sun.shadowEnabled = on;
      },
      info: () => {
        const t = self.avatar.getAttackTiming();
        const eq = p.equipped();
        const head = self.avatar.earAnchor();
        const fp = self.follower.position;
        return {
          gender: self.gender,
          lod: self.lod,
          file: self.avatar.file,
          avatarModel: { modular: self.avatar.parts.length > 0, weapon: self.avatar.weapon, bones: self.avatar.bones, triangles: self.avatar.triangles, parts: self.avatar.parts.map((x) => ({ kind: x.kind, file: x.file, meshes: x.meshes.length, remapped: x.remapped })), clips: [...self.avatar.groups.keys()], attackClips: [...self.avatar.attackClips.keys()], allClips: [...self.avatar.clips.keys()], version: self.avatar.version, sockets: { R: !!self.avatar.sockets.R, L: !!self.avatar.sockets.L }, secondary: self.avatar.secondaryBones, loco: self.avatar.loco, selfSkillStarts: self.mpCastLog.length },
          state: self.avatar.state,
          pos: [self.pos.x, self.pos.y, self.pos.z],
          hp: self.combat.hp,
          maxHp: self.combat.tuning.maxHp,
          down: self.combat.isDown,
          speed: self.curSpeed,
          runRate: self.avatar.runRate,
          slide: runRate(self.curSpeed, self.avatar.groundSpeed).slide,
          attack: { interval: self.combat.tuning.attackInterval, hitAt: t.hitAt, attackSpeed: t.attackSpeed, damage: self.combat.tuning.attackDamage },
          stats: { ...self.stats },
          kills: self.kills,
          hits: self.hits,
          gameTime: self.now,
          drops: self.dropCount,
          picked: self.picked,
          loot: self.loot.drops.length,
          mp: self.ws?.mp ? { state: self.ws.mp.client.state, pid: self.ws.mp.client.pid, room: self.ws.mp.client.room, down: self.ws.mp.client.down, stats: { ...self.ws.mp.client.stats }, server: { ...self.ws.mp.client.server }, remotes: self.ws.mp.remoteInfo(), field: self.mpField?.info() ?? null, bossSync: self.bossSync?.info() ?? null, skillBar: self.skillBarState(), look: self.look ? { weapon: self.look.weapon?.kind ?? null, hairTinted: self.look.hairTinted } : null } : null,
          monsters: self.monsters.map((m) => {
            const v = m.visual instanceof RiggedMonsterVisual ? m.visual : null;
            return {
              id: m.instance.instanceId,
              kind: m.instance.definition.monsterId,
              level: m.instance.definition.level,
              aggressive: isAggressive(m.instance.definition),
              provoked: m.instance.provoked,
              state: m.instance.sm.state,
              mode: m.brain?.mode ?? null,
              hp: m.instance.currentHp,
              maxHp: m.instance.maxHp,
              x: m.instance.currentPosition.x,
              z: m.instance.currentPosition.z,
              speed: Math.round(m.groundSpeed * 100) / 100,
              attacks: { ...m.instance.attackLog },
              ...(v ? { rig: { clip: v.clip, ratio: Math.round(v.ratio * 1000) / 1000, weights: v.weights(), hpBar: v.hpBarVisible, hpBarY: v.hpBarWorldY, lod: v.asset?.lod ?? null, fixture: v.asset?.check.fixture ?? null, visible: v.root.isEnabled(), animMode: v.animMode, shadow: v.shadowCasting, manualSteps: v.manualSteps } } : {}),
              tier: self.tiers.get(m) ?? null,
              stride: m.visualStride,
              visualUpdates: m.visualUpdates,
            };
          }),
          foxStatus: self.foxStatus,
          fieldMonsters: self.fieldStatus.map((x) => ({ ...x })),
          monsterDetail: { on: self.detailOn, ...self.tierCount },
          combatFx: self.fx ? { tier: self.fx.tier, ...self.fx.stats, damageShown: self.fx.fx.damage.shown, audioPlayed: self.fx.audio?.played ?? 0, module: "CombatFx", texts: { ...self.fx.stats.texts }, knockbacks: self.knockbacks, knockSkipped: self.knockSkipped } : null,
          pets: {
            enabled: p.enabled,
            mode: p.mode,
            reason: p.disabledReason,
            items: { ...p.save.items },
            count: p.save.pets.length,
            equipped: eq?.id ?? null,
            followerVisible: self.follower.visible,
            followerDist: Math.hypot(fp.x - head.x, fp.y - head.y, fp.z - head.z),
            // 寵物跟隨規格檢查用（Claude C，只讀）：頭部外緣間距、寵物面向、角色面向、位置
            follower: { gap: self.follower.headGap, facing: self.follower.facingYaw, playerYaw: self.yaw, pos: [fp.x, fp.y, fp.z], head: [head.x, head.y, head.z], player: [self.pos.x, self.pos.y, self.pos.z] },
          },
          render: { p3: self.p3, pipeline: self.quality.postProcess, charShadow: self.charShadow, drawCalls: self.perf.drawCalls, fps: self.engine.getFps(), contextLost: self.contextLost, triangles: Math.round(self.scene.getActiveIndices() / 3), veg: self.veg?.stats() ?? null },
        };
      },
      setMove: (x, y) => (self.input.moveOverride = x === 0 && y === 0 ? null : { x, y }),
      press: (a) => (a === "attack" ? void self.tryAttack(true) : a === "skill" ? void self.castSkill(self.mpWeaponSkill()) : (self.pending.jump = true)),
      lockTarget: (id, kind = "enemy") => {
        if (id === null) {
          self.targetLock.clear("cancel");
          return true;
        }
        if (kind === "self") self.targetLock.lockSelf();
        else {
          if (kind === "enemy" && !self.monsters.some((m) => m.instance.instanceId === id)) return false;
          self.targetLock.lock({ kind, id });
        }
        return true;
      },
      lockNearest: () => self.lockNearestEnemy(),
      lockState: () => {
        const c = (self.lockRing.material as StandardMaterial).emissiveColor;
        return {
          current: self.targetLock.current ? { ...self.targetLock.current } : null,
          ring: self.lockRing.isEnabled(),
          ringColor: [c.r, c.g, c.b],
          cancelButton: self.lockBtn?.style.display === "block",
          stats: { ...self.targetLock.stats },
          rejects: self.castRejects.slice(-20),
          log: self.lockLog.slice(-20),
          lastTap: self.lastTap,
        };
      },
      tapScreen: (x, y) => self.pickAt(x, y),
      screenOf: (id) => {
        const m = self.monsters.find((x) => x.instance.instanceId === id);
        if (!m) return null;
        const eng = self.engine;
        const canvas = eng.getRenderingCanvas()!;
        const p = m.instance.currentPosition;
        const h = m.instance.definition.height ?? 1;
        const vp = self.camera.camera.viewport.toGlobal(eng.getRenderWidth(), eng.getRenderHeight());
        const c = Vector3.Project(new Vector3(p.x, self.terrain.surface(p.x, p.z) + h * 0.5, p.z), Matrix.IdentityReadOnly, self.scene.getTransformMatrix(), vp);
        return { x: (c.x * canvas.clientWidth) / eng.getRenderWidth(), y: (c.y * canvas.clientHeight) / eng.getRenderHeight(), visible: c.z > 0 && c.z < 1 };
      },
      teleport: (x, z) => self.teleport(x, z),
      toZone01: () => self.toZone01(),
      // Stage 7.5 驗收／測試：武器掛載、攻擊動作類型、動作預覽
      weaponTest: (kind: "sword" | "staff" | null, hand: "R" | "L" = "R") => self.equipTestWeapon(kind, hand),
      skill: (id: string) => self.castSkill(id),
      sharedAvatarTest: async (n: number) => {
        const sc = self.scene;
        // 場景貼圖數（含每個骨架各一張的骨骼矩陣小貼圖）；共用與否看 usedTextures（角色材質實際用到的貼圖）
        const imageTex = () => sc.textures.length;
        const texBefore = imageTex();
        const list: NoviceAvatar[] = [];
        let texAfterFirst = texBefore;
        for (let k = 0; k < n; k++) {
          const a = await NoviceAvatar.load(sc, { gender: "male", lod: "lite", baseUrl: `${import.meta.env.BASE_URL}models/`, version: "n75", shared: true });
          a.root.position.set(self.pos.x + 1.5 * (k + 1), self.pos.y, self.pos.z + 1.5);
          list.push(a);
          if (k === 0) texAfterFirst = imageTex();
        }
        const texAfterAll = imageTex();
        const mats = new Set(list.flatMap((a) => a.meshes.map((m) => m.material).filter(Boolean)));
        const used = new Set(list.flatMap((a) => a.meshes.flatMap((m) => m.material?.getActiveTextures() ?? [])));
        const meshes = list.reduce((x, a) => x + a.meshes.filter((m) => m.getTotalVertices() > 0).length, 0);
        await new Promise((r) => setTimeout(r, 300));
        for (const a of list) a.disposeShared();
        return { n, texBefore, texAfterFirst, texAfterAll, materials: mats.size, usedTextures: used.size, meshes, containers: NoviceAvatar.sharedContainers };
      },
      skillState: () => {
        const sk = self.skills;
        const cds: Record<string, number> = {};
        if (sk) for (const d of FieldSkills.list()) cds[d.id] = sk.cooldownLeft(d.id);
        return {
          enabled: !!sk,
          busy: !!sk?.busy,
          active: sk?.active?.def.id ?? null,
          t: sk?.active?.tl.t ?? 0,
          stats: sk ? { ...sk.stats, bySkill: { ...sk.stats.bySkill } } : null,
          cooldowns: cds,
          log: self.skillLog.slice(-20),
          audio: !!self.fx?.audio,
          trail: !!self.testWeapon,
          combatFx: self.fx ? self.fx.diag() : null,
          prewarmMs: self.prewarmMs,
          loop: { started: self.loopStarted, frames: self.frames, now: self.now },
          hitLog: self.skillHitLog.slice(-30),
          fx: self.fx ? { ...self.fx.stats, texts: { ...self.fx.stats.texts } } : null,
        };
      },
      combatHud: (p) => {
        if (!self.fx) return null;
        if (p) self.fx.setHud(p);
        return { ...self.fx.hud, screenEnabled: self.fx.fx.screen.enabled, shakeEnabled: self.fx.fx.shake.enabled, shakeScale: self.fx.fx.shake.scale };
      },
      combatFxQualityCycle: async () => {
        const fx = self.fx;
        if (!fx) return null;
        const sc = self.scene;
        const count = () => ({ textures: sc.textures.length, materials: sc.materials.length, meshes: sc.meshes.length, particleSystems: sc.particleSystems.length });
        const brokenList = () => sc.materials.flatMap((m) => m.getActiveTextures().filter((t) => !t.getInternalTexture()).map((t) => `${m.name}:${t.name}`));
        const broken = () => brokenList().length;
        const brokenBefore = brokenList();
        const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
        const tier0 = fx.fx.tier;
        fx.basicSwing(false, 0.3);
        await wait(400);
        const before = count();
        // 診斷用：材質與貼圖的名稱（判斷多出來的是誰的；怪物自己的暫時材質不是切換畫質造成的）
        const names = () => ({ materials: sc.materials.map((m: { name: string }) => m.name), textures: sc.textures.map((t: { name: string }) => t.name) });
        const n0 = names();
        const rounds: unknown[] = [];
        let prev = n0;
        for (const t of ["high", "low", "medium", tier0] as const) {
          fx.setQuality(t);
          fx.basicSwing(false, 0.3);
          await wait(400);
          const cur = names();
          rounds.push({ tier: t, ...count(), broken: broken(), materialDiff: diffNames(prev.materials, cur.materials), textureDiff: diffNames(prev.textures, cur.textures) });
          prev = cur;
        }
        const after = count();
        const n1 = names();
        const monsterTemp = { before: n0.materials.filter(isMonsterTempMaterial).length, after: n1.materials.filter(isMonsterTempMaterial).length };
        return { tier0, before, after, rounds, materialDiff: diffNames(n0.materials, n1.materials), textureDiff: diffNames(n0.textures, n1.textures), monsterTemp, brokenBefore: brokenBefore.length, brokenBeforeList: brokenBefore.slice(0, 8), brokenAfter: broken(), brokenAfterList: brokenList().slice(0, 8), trail: !!self.testWeapon };
      },
      combatText: (kind, value) => {
        if (!self.fx) return false;
        self.fx.text(kind, new Vector3(self.pos.x, self.pos.y + 1.4, self.pos.z), value);
        return true;
      },
      setAttackStyle: (style: string) => self.avatar.setAttackStyle(style),
      previewClip: (name: string) => self.avatar.previewClip(name),
      secondary: () => self.avatar.secondaryState(),
      heal: () => {
        if (!self.combat.isDown) self.combat.hp = self.combat.tuning.maxHp;
      },
      setMonsterHp: (id, hp) => {
        const m = self.monsters.find((x) => x.instance.instanceId === id);
        if (!m || !m.instance.isAlive) return false;
        m.instance.currentHp = Math.max(1, Math.floor(hp));
        return true;
      },
      pet: {
        give: (item, n = 1) => p.giveItem(item, n),
        hatch: (source) => {
          const pet = p.hatch(source, self.petClock);
          self.afterPetChange("");
          return pet?.id ?? null;
        },
        timeWarp: (seconds) => {
          self.petClock += seconds * 1000;
          self.petSkew += seconds * 1000;
          self.tickPets();
        },
        feed: (food) => {
          const eq = p.equipped() ?? p.save.pets.find((x) => x.stage > 0) ?? null;
          const ok = !!eq && p.feed(eq.id, food);
          self.afterPetChange("");
          return ok;
        },
        appraise: async () => {
          const target = p.save.pets.find((x) => x.stage > 0) ?? null;
          if (!target) return false;
          const r = await self.merchant.appraise(`pet:${target.id}`);
          self.afterPetChange("");
          return r.ok;
        },
        evolve: () => {
          const target = p.save.pets.find((x) => x.stage > 0) ?? null;
          const ok = !!target && p.evolve(target.id);
          self.afterPetChange("");
          return ok;
        },
        equip: (id) => {
          const ok = p.equip(id);
          self.afterPetChange("");
          return ok;
        },
        reset: () => {
          p.save = JSON.parse(new PetManager(p.cfg, self.rng, p.mode).serialize());
          self.afterPetChange("");
        },
        list: () => p.save.pets.map((x) => ({ id: x.id, stage: x.stage, affixes: x.affixes })),
        bag: () => p.bag().map((b) => ({ id: b.id, kind: b.kind, affixes: b.affixes })),
        appraiseItem: (itemId) => self.appraiseItemVia(itemId),
        hatchItem: (itemId) => {
          const it = p.bag().find((b) => b.id === itemId);
          const pet = it ? p.hatch(it.kind, self.petClock, itemId) : null;
          self.afterPetChange("");
          return pet?.id ?? null;
        },
      },
      bench: (s) => self.bench(s),
      // Stage 7.4：與「複製報告」相同的資料（CI 對照用）
      perf: { session: () => self.perf.session(), reset: () => self.perf.resetSession() },
      world: self.ws
        ? {
            info: () => {
              const ws = self.ws!;
              return {
                map: self.mapId,
                name: ws.save.character.name,
                hairTinted: self.hairTinted,
                skyFlip: new URLSearchParams(location.search).get("skyflip") !== "0",
                job: ws.save.character.job,
                mpJunkyardOpen: ws.mp ? ws.mp.junkyardOpen : null,
                portals: self.portals.map((q) => ({ id: q.trig.spec.id, open: q.trig.spec.open, to: q.to.map, x: q.trig.spec.x, z: q.trig.spec.z, dist: q.trig.distance(self.pos.x, self.pos.z), fired: q.trig.hasFired })),
                pos: { x: self.pos.x, z: self.pos.z },
                gold: ws.save.wallet.balance,
                deaths: ws.save.character.deaths,
                level: ws.progress.level,
                exp: ws.progress.exp,
                expGained: self.expGained,
                appearance: { ...ws.save.character.appearance },
                hp: self.combat.hp,
                down: self.combat.isDown,
                deathClip: self.avatar.hasDeathClip,
                state: self.avatar.state,
                portal: { armed: self.portal.isArmed, fired: self.portal.hasFired, dist: self.portal.distance(self.pos.x, self.pos.z), triggerR: self.portal.spec.triggerR, built: !!self.campPortal, meshes: self.campPortal?.meshes.length ?? 0 },
                panel: self.wpanel?.where ?? "closed",
                petGap: self.follower.headGap,
                headHalfWidth: self.avatar.headHalfWidth,
                expLostOnDeath: self.expLostOnDeath,
                goldDropped: self.goldDropped,
                goldPicked: self.goldPicked,
                goldOnGround: self.lootGold.size,
                jumpButton: [...self.hudRoot.querySelectorAll<HTMLButtonElement>("button")].some((x) => x.textContent?.includes("跳躍") && x.offsetParent !== null),
                claimed: ws.save.lootClaimed.length,
                ledger: ws.save.wallet.ledger.slice(-20),
                bag: p.bag().length,
                items: { ...p.save.items },
                pets: p.save.pets.map((x) => ({ id: x.id, stage: x.stage, life: x.life ?? "alive", satiety: x.satiety ?? null })),
                followerSize: self.follower.size,
                loot: self.loot.drops.map((d) => ({ x: d.x, z: d.z, gold: self.lootGold.get(d.id)?.gold ?? 0, equip: self.lootEquip.get(d.id)?.def ?? null })),
                equip: self.equipInfo(),
              };
            },
            toVillage: () => self.toVillage(),
            skyPeek: (on: boolean) => {
              self.skyPeek = !!on;
            },
            setHp: (hp: number) => {
              self.combat.hp = Math.max(0, Math.min(self.combat.tuning.maxHp, hp));
            },
            // Stage 9.5（自動測試）：魔力狀態與設定
            mana: () => ({ active: self.ws!.manaActive, mp: self.ws!.mana, maxMp: self.ws!.maxMana, saved: self.ws!.save.character.mp, ...self.ws!.manaStats, barText: self.hudRoot.querySelector(".bar-mp .bar-text")?.textContent ?? null, resting: self.rest.recovering, gameTime: self.now, skillBar: self.skillBarState().map((b) => ({ id: b.id, noMp: b.noMp, cost: skillMpCost(b.id), mpMark: b.mpMark, cdText: b.cdText, left: b.left })) }),
            setMp: (mp: number) => self.ws!.setMana(mp),
            // Stage 9.3（自動測試）：藥水狀態與使用（和按藥水鍵走同一條路）
            potions: () => ({ bag: { ...self.potionBag() }, cooldownLeft: self.ws!.mp ? self.ws!.mp.potionCooldownLeft() : self.ws!.potionCooldownLeft(), hp: self.combat.hp, maxHp: self.combat.tuning.maxHp, button: !!self.hudRoot.querySelector(".skill-potion"), buttonCount: self.hudRoot.querySelector(".skill-potion .potion-count")?.textContent ?? null }),
            usePotion: (id?: string) => self.usePotionQuick(id),
            // Stage 9.5 第 4 段（自動測試；單機）：直接把某種藥水的數量設成 n（設定裡有的品項、0～持有上限）
            givePotion: (id: string, n: number) => {
              const cfg = self.ws!.economy.consumables;
              if (self.ws!.mp || !cfg.items.some((d) => d.id === id) || !Number.isInteger(n) || n < 0 || n > cfg.rules.maxStack) return false;
              self.ws!.save.consumables[id] = n;
              self.updatePotionButton();
              return true;
            },
            // Stage 9.4b（自動測試）：在腳邊前方放一件裝備掉落物（和怪物掉落走同一條路）；穿、脫（和選單按鈕走同一條路）
            dropEquip: (def: string, dx = 2.2, dz = 0) => {
              if (!self.ws!.localEquip || !self.ws!.equip.cfg.defs.some((x) => x.id === def)) return false;
              self.spawnEquipDrop(def, self.pos.x + dx, self.pos.z + dz, "test");
              return true;
            },
            // 精英／Boss 的專屬招式（單機）：累計、進行中的施放（範圍、還有幾秒命中、自己現在在不在圓內）
            skillCasts: () => ({
              enabled: !!self.ws && !self.ws.mp && !self.jy,
              stats: { ...self.skillStats },
              active: [...self.skillCasts.entries()].map(([id, c]) => ({
                monster: id, skill: c.plan.skill.id, name: c.plan.skill.name, attackId: c.attackId, centre: [c.plan.centre.x, c.plan.centre.z], radius: c.plan.radiusM, rate: c.plan.skill.rate,
                elapsed: Math.round((self.now - c.startedAt) * 1000) / 1000, hitInS: Math.round((c.plan.hitAtS - (self.now - c.startedAt)) * 1000) / 1000,
                inside: skillHits(c.plan, { x: self.pos.x, z: self.pos.z }, PLAYER_RADIUS),
              })),
              fx: self.fx ? { ...self.fx.fx.bossSyncStats } : null,
            }),
            rest: () => ({ sitting: self.ws?.mp ? self.ws.mp.resting : self.rest.sitting, mpButton: self.hudRoot.querySelector(".skill-rest")?.textContent ?? null, healed: self.rest.healed, weight: self.avatar.sitWeight, lower: self.avatar.sitProbe(), gameTime: self.now, headY: self.avatar.headAnchor().y - self.pos.y, hp: self.combat.hp, maxHp: self.combat.tuning.maxHp, state: self.avatar.state, button: self.hudRoot.querySelector(".skill-3")?.textContent ?? null }),
            // Stage 9.4b-2（自動測試）：命中／暴擊／格擋的機率與累計次數；force＝固定下一次起的判定結果（null＝照機率）
            combat: (force?: "hit" | "miss" | "crit" | "block" | null) => {
              if (force !== undefined) self.forcedRoll = force;
              return { rates: self.combatRates ? { ...self.combatRates } : null, text: self.combatRates ? combatRatesText(self.combatRates) : null, forced: self.forcedRoll, crits: self.combat.crits, misses: self.combat.rolledMisses, blocks: self.combat.blocks, skillMisses: self.skills?.stats.misses ?? 0, skillMissLog: self.skillMisses.slice(-10), hits: self.hits, hitsTaken: self.combat.hitsTaken, attackDamage: self.combat.tuning.attackDamage, critDamage: rolledDamage(self.combat.tuning.attackDamage, 1, true), texts: { ...(self.fx?.stats.texts ?? {}) } };
            },
            equipCmd: (cmd: string, arg: string) => {
              const eq = self.ws!.equipUi;
              const r = cmd === "wear" ? eq.wear(arg) : cmd === "takeOff" ? eq.takeOff(arg as never) : null;
              if (!r) return null;
              const fin = (x: { ok: true } | { ok: false; fail: string }): { ok: boolean; fail: string | null } => {
                if (x.ok) self.afterPetChange("");
                return { ok: x.ok, fail: x.ok ? null : x.fail };
              };
              return r instanceof Promise ? r.then(fin) : fin(r);
            },
            // Stage 9.4c（自動測試）：多人模式的裝備（伺服器背包）與目前的角色屬性
            // Stage 9.6（自動測試）：任務狀態（單機＝存檔；多人＝伺服器的狀態，多一個 mp: true；伺服器沒有任務功能時 enabled 是 false）
            quests: () => self.ws!.quests?.debug() ?? null,
            questHud: () => self.questHud?.debug() ?? null,
            mpEquip: () => {
              const q = self.ws!.mpEquip;
              return q ? { active: self.ws!.equipActive, bag: q.bag(), worn: q.worn().map((x) => ({ slot: x.slot, item: x.item })), bonus: q.bonus(), stats: { ...self.stats }, field: self.mpField?.info() ?? null } : null;
            },
          }
        : undefined,
    };
    window.__starwishPlay = api;
  }
}
