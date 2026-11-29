/**
 * 通用「原生骨骼動畫怪物」資產接入規格（Stage 7.2）— 不依賴 Babylon，可在 Node 單元測試。
 *
 * 一隻新怪物（M005、M006、M007…）只需要：
 *   1. 在 RIGGED_MONSTERS 加一筆 RiggedMonsterSpec（檔名、動畫名稱、移動與命中參數、碰撞與血條）
 *   2. 在 config/monsters.ts 加一筆 MonsterDefinition（modelId = spec.modelId）
 * 戰鬥、AI、狀態機、動畫切換、淡入淡出、Move／Run 選擇、命中同步、死亡停住、重生都共用，不必重寫。
 *
 * 參數優先順序：GLB 根節點 extras.monster（美術端的實際數值）＞ 這裡的預設值。不一致會列在檢查報告。
 */

export type RigClipKey = "idle" | "move" | "run" | "attack" | "hurt" | "death" | "respawn";
export const RIG_CLIP_KEYS: readonly RigClipKey[] = ["idle", "move", "run", "attack", "hurt", "death", "respawn"];
export const RIG_LOOPING: ReadonlySet<RigClipKey> = new Set(["idle", "move", "run"]);

export type RigLod = "hq" | "lite";

export interface RiggedLocomotion {
  /** Move 動畫原生地面速度（m/s，播放倍率 1 時不滑步） */
  moveNativeMps: number;
  /** Run 動畫原生地面速度（m/s） */
  runNativeMps: number;
  /** 地面速度 ≥ 這個值改播 Run（m/s） */
  runThresholdMps: number;
  /** 切換門檻的遲滯（m/s），避免在門檻附近來回切換 */
  hysteresisMps: number;
  /** 低於這個速度視為停下（m/s） */
  stopMps: number;
  /** 播放倍率限制（不足或超過時接受少量滑步，不無限加速） */
  ratioMin: number;
  ratioMax: number;
}

export interface RiggedFades {
  /** 一般切換（Idle／Move／Run／Attack／Respawn）淡入淡出秒數 */
  normal: number;
  /** Move ↔ Run */
  locomotion: number;
  /** Hurt、Death（要立刻看到） */
  urgent: number;
}

export interface RiggedMonsterSpec {
  /** 對應 MonsterDefinition.modelId */
  modelId: string;
  /** 對應 MonsterDefinition.monsterId */
  monsterId: string;
  label: string;
  /** models/ 之下的路徑 */
  files: Readonly<Record<RigLod, string>>;
  /** GLB 內的動畫名稱 */
  clips: Readonly<Record<RigClipKey, string>>;
  /** 預期的關節數、各動畫時長（秒）：用來檢查交付檔是否符合規格 */
  expect: { joints: number; durations: Readonly<Record<RigClipKey, number>> };
  locomotion: RiggedLocomotion;
  /** Attack 命中時間（動畫第幾秒，播放倍率 1 時） */
  attackHitTime: number;
  fades: RiggedFades;
  /** 死亡動畫播完後停在倒地姿勢多久再開始淡出（秒）與淡出時間 */
  deathHold: number;
  deathFade: number;
  /** 碰撞半徑（公尺；玩家近戰距離從身體外緣算） */
  bodyRadius: number;
  /** 血條高度（腳底往上，公尺） */
  hpBarHeight: number;
  /** 含耳總高（公尺，只做紀錄與檢查） */
  heightM: number;
  /** true = 接口測試替身（灰色方塊），不能放進正式地圖 */
  fixture?: boolean;
}

/** GLB extras.monster 的格式（Claude C 的交付規格） */
export interface RigExtras {
  clips?: Record<string, { duration?: number; loop?: boolean; hitTime?: number; nativeSpeedMps?: number; holdLastFrame?: boolean }>;
  shoulderHeightM?: number;
  fixture?: boolean;
}

/** 把 extras 的實際數值套到規格上（回傳新規格與不一致清單） */
export function applyExtras(spec: RiggedMonsterSpec, extras: RigExtras | null | undefined): { spec: RiggedMonsterSpec; notes: string[] } {
  const notes: string[] = [];
  if (!extras?.clips) return { spec, notes: ["GLB 沒有 extras.monster.clips，使用規格預設值"] };
  const c = extras.clips;
  const byName = (k: RigClipKey) => c[spec.clips[k]];
  const loc = { ...spec.locomotion };
  const mv = byName("move")?.nativeSpeedMps;
  const rn = byName("run")?.nativeSpeedMps;
  if (typeof mv === "number" && mv > 0) {
    if (Math.abs(mv - loc.moveNativeMps) > 1e-6) notes.push(`Move 原生速度：GLB ${mv}，規格 ${loc.moveNativeMps} → 用 GLB`);
    loc.moveNativeMps = mv;
  }
  if (typeof rn === "number" && rn > 0) {
    if (Math.abs(rn - loc.runNativeMps) > 1e-6) notes.push(`Run 原生速度：GLB ${rn}，規格 ${loc.runNativeMps} → 用 GLB`);
    loc.runNativeMps = rn;
  }
  let hit = spec.attackHitTime;
  const ht = byName("attack")?.hitTime;
  if (typeof ht === "number" && ht > 0) {
    if (Math.abs(ht - hit) > 1e-6) notes.push(`Attack 命中：GLB ${ht} 秒，規格 ${hit} 秒 → 用 GLB`);
    hit = ht;
  }
  for (const k of RIG_CLIP_KEYS) {
    const e = byName(k);
    if (!e) notes.push(`extras 沒有 ${spec.clips[k]}`);
    else if (typeof e.duration === "number" && Math.abs(e.duration - spec.expect.durations[k]) > 0.011) notes.push(`${spec.clips[k]} 時長：GLB ${e.duration}，規格 ${spec.expect.durations[k]}`);
  }
  return { spec: { ...spec, locomotion: loc, attackHitTime: hit }, notes };
}

export interface LocomotionChoice {
  clip: "idle" | "move" | "run";
  /** 播放倍率 */
  ratio: number;
  /** 倍率被限制時的滑步速度（m/s，正 = 腳比地面慢） */
  slipMps: number;
}

const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);

/**
 * 依地面速度選擇 Idle／Move／Run 與播放倍率。
 * Run 是獨立的跑步動畫（不是 Move 加速）；超過門檻才換，含遲滯。
 */
export function chooseLocomotion(speedMps: number, loc: RiggedLocomotion, current: "idle" | "move" | "run" = "idle"): LocomotionChoice {
  const v = Math.max(0, speedMps);
  if (v < loc.stopMps) return { clip: "idle", ratio: 1, slipMps: 0 };
  const up = loc.runThresholdMps + (current === "run" ? -loc.hysteresisMps : loc.hysteresisMps);
  const run = v >= up;
  const native = run ? loc.runNativeMps : loc.moveNativeMps;
  const raw = v / native;
  const ratio = clamp(raw, loc.ratioMin, loc.ratioMax);
  return { clip: run ? "run" : "move", ratio, slipMps: v - native * ratio };
}

/** 依播放倍率換算實際命中時間（秒，從攻擊開始算） */
export function attackImpactTime(spec: Pick<RiggedMonsterSpec, "attackHitTime">, attackRatio: number): number {
  return spec.attackHitTime / Math.max(1e-6, attackRatio);
}

/**
 * 淡入淡出權重（純邏輯）：play(name, fade) 讓 name 在 fade 秒內升到 1，其餘降到 0。
 * 權重總和保持 1；fade = 0 立即切換。
 */
export class CrossFader {
  private readonly w = new Map<string, number>();
  private target: string | null = null;
  private rate = Infinity;

  get current(): string | null {
    return this.target;
  }

  play(name: string, fade: number): void {
    this.target = name;
    this.rate = fade > 0 ? 1 / fade : Infinity;
    if (!this.w.has(name)) this.w.set(name, 0);
    if (!Number.isFinite(this.rate)) for (const k of this.w.keys()) this.w.set(k, k === name ? 1 : 0);
  }

  /** 回傳每個片段目前的權重（0 的會被移除） */
  update(dt: number): Map<string, number> {
    if (this.target === null) return this.w;
    const t = this.target;
    const tw = this.w.get(t) ?? 0;
    const nt = Number.isFinite(this.rate) ? Math.min(1, tw + dt * this.rate) : 1;
    this.w.set(t, nt);
    let others = 0;
    for (const [k, v] of this.w) if (k !== t) others += v;
    const remain = 1 - nt;
    // Stage 7.4：不複製 Map（每隻每幀少一個陣列配置）；迭代中刪除目前項目是安全的
    for (const [k, v] of this.w) {
      if (k === t) continue;
      const nv = others > 0 ? (v / others) * remain : 0;
      if (nv <= 1e-4) this.w.delete(k);
      else this.w.set(k, nv);
    }
    return this.w;
  }

  weight(name: string): number {
    return this.w.get(name) ?? 0;
  }
}

// ------------------------------------------------------------------
// 已登記的骨骼動畫怪物
// ------------------------------------------------------------------

const FOX_DURATIONS: Record<RigClipKey, number> = { idle: 2.0, move: 0.8, run: 0.38, attack: 1.2, hurt: 0.45, death: 0.7, respawn: 0.5 };
const STD_CLIPS: Record<RigClipKey, string> = { idle: "Idle", move: "Move", run: "Run", attack: "Attack", hurt: "Hurt", death: "Death", respawn: "Respawn" };

/** M004 風羽狐 Rig V1.1（Claude C 交付；檔名依交付文件） */
export const M004_WINDFEATHER_FOX: RiggedMonsterSpec = Object.freeze({
  modelId: "m004_windfeather_fox_v11",
  monsterId: "windfeather_fox",
  label: "M004 風羽狐 Rig V1.1",
  files: { hq: "monsters/m004/M004_WindfeatherFox_Rig_V1_1_HQ.glb", lite: "monsters/m004/M004_WindfeatherFox_Rig_V1_1_Lite.glb" },
  clips: STD_CLIPS,
  expect: { joints: 32, durations: FOX_DURATIONS },
  locomotion: { moveNativeMps: 0.6, runNativeMps: 2.4, runThresholdMps: 1.2, hysteresisMps: 0.1, stopMps: 0.05, ratioMin: 0.6, ratioMax: 1.5 },
  attackHitTime: 0.5,
  fades: { normal: 0.15, locomotion: 0.12, urgent: 0.05 },
  deathHold: 1.2,
  deathFade: 0.6,
  bodyRadius: 0.55, // Stage 7.3 統一：地圖文件值（模型鼻尖到臀部半長約 0.56 m；舊值 0.45）
  hpBarHeight: 1.2,
  heightM: 1.07,
});

// M005～M007：數值全部取自 Claude C 的交付報告與整合說明（2026-11-27）。GLB 根節點 extras 有值時以 GLB 為準。
const RIG_COMMON = { fades: { normal: 0.15, locomotion: 0.12, urgent: 0.05 }, deathHold: 1.2, deathFade: 0.6 } as const;

/** M002 苔角獸 Rig V1.0（Lv.3～4，四足被動；26 關節；碰撞半徑依地圖文件 0.6 m；Claude C 2026-11-27 Stage 2 交付） */
export const M002_MOSS_HORN_BEAST: RiggedMonsterSpec = Object.freeze({
  modelId: "m002_moss_horn_beast_v10",
  monsterId: "moss_horn_beast",
  label: "M002 苔角獸 Rig V1.0",
  files: { hq: "monsters/m002/M002_MossHornBeast_Rig_V1_HQ.glb", lite: "monsters/m002/M002_MossHornBeast_Rig_V1_Lite.glb" },
  clips: STD_CLIPS,
  expect: { joints: 26, durations: { idle: 2.8, move: 0.64, run: 0.44, attack: 1.3, hurt: 0.45, death: 0.8, respawn: 0.7 } },
  locomotion: { moveNativeMps: 0.3, runNativeMps: 0.95, runThresholdMps: 0.62, hysteresisMps: 0.06, stopMps: 0.05, ratioMin: 0.6, ratioMax: 1.5 },
  attackHitTime: 0.55,
  ...RIG_COMMON,
  bodyRadius: 0.6,
  hpBarHeight: 1.4,
  heightM: 1.2,
});

/** M003 雲絨鳥 Rig V1.0（Lv.5～6，鳥類主動；19 關節；懸浮 0.30 m，碰撞與 AI 位置在地面；碰撞半徑 0.5 m） */
export const M003_CLOUD_FLUFF_BIRD: RiggedMonsterSpec = Object.freeze({
  modelId: "m003_cloud_fluff_bird_v10",
  monsterId: "cloud_fluff_bird",
  label: "M003 雲絨鳥 Rig V1.0",
  files: { hq: "monsters/m003/M003_CloudFluffBird_Rig_V1_HQ.glb", lite: "monsters/m003/M003_CloudFluffBird_Rig_V1_Lite.glb" },
  clips: STD_CLIPS,
  expect: { joints: 19, durations: { idle: 1.25, move: 0.8, run: 0.5, attack: 1.1, hurt: 0.45, death: 1.0, respawn: 0.9 } },
  locomotion: { moveNativeMps: 0.8, runNativeMps: 2.0, runThresholdMps: 1.4, hysteresisMps: 0.1, stopMps: 0.05, ratioMin: 0.6, ratioMax: 1.5 },
  attackHitTime: 0.52,
  ...RIG_COMMON,
  bodyRadius: 0.5,
  hpBarHeight: 1.55,
  heightM: 1.0,
});

/** M005 星雲咩咩 Rig V1.0（Lv.8，四足主動；26 關節） */
export const M005_NEBULA_SHEEP: RiggedMonsterSpec = Object.freeze({
  modelId: "m005_nebula_sheep_v10",
  monsterId: "nebula_sheep",
  label: "M005 星雲咩咩 Rig V1.0",
  files: { hq: "monsters/m005/M005_NebulaSheep_Rig_V1_HQ.glb", lite: "monsters/m005/M005_NebulaSheep_Rig_V1_Lite.glb" },
  clips: STD_CLIPS,
  expect: { joints: 26, durations: { idle: 2.4, move: 0.6, run: 0.42, attack: 1.2, hurt: 0.45, death: 0.75, respawn: 0.6 } },
  locomotion: { moveNativeMps: 0.45, runNativeMps: 1.5, runThresholdMps: 0.85, hysteresisMps: 0.08, stopMps: 0.05, ratioMin: 0.6, ratioMax: 1.5 },
  attackHitTime: 0.5,
  ...RIG_COMMON,
  bodyRadius: 0.6, // Stage 7.3 統一：地圖文件值（模型半寬 0.52、半長 0.77 m 之間；舊值 0.5）
  hpBarHeight: 1.3,
  heightM: 1.15,
});

/** M006 胡蘿蔔大王 Rig V1.0（Lv.9 精英，雙足；26 關節；碰撞半徑依地圖文件 0.75 m） */
export const M006_CARROT_KING: RiggedMonsterSpec = Object.freeze({
  modelId: "m006_carrot_king_v10",
  monsterId: "carrot_king",
  label: "M006 胡蘿蔔大王 Rig V1.0",
  files: { hq: "monsters/m006/M006_CarrotKing_Rig_V1_HQ.glb", lite: "monsters/m006/M006_CarrotKing_Rig_V1_Lite.glb" },
  clips: STD_CLIPS,
  expect: { joints: 26, durations: { idle: 2.4, move: 0.9, run: 0.5, attack: 1.3, hurt: 0.5, death: 0.9, respawn: 0.7 } },
  locomotion: { moveNativeMps: 0.35, runNativeMps: 1.0, runThresholdMps: 0.68, hysteresisMps: 0.06, stopMps: 0.05, ratioMin: 0.6, ratioMax: 1.5 },
  attackHitTime: 0.55,
  ...RIG_COMMON,
  bodyRadius: 0.75,
  hpBarHeight: 1.85,
  heightM: 1.65,
});

/** M007 王冠重錘兔 Rig V1.0（Lv.10 BOSS，雙足；29 關節；碰撞半徑依地圖文件 1.3 m） */
export const M007_CROWN_HAMMER_RABBIT: RiggedMonsterSpec = Object.freeze({
  modelId: "m007_crown_hammer_rabbit_v10",
  monsterId: "crown_hammer_rabbit",
  label: "M007 王冠重錘兔 Rig V1.0",
  files: { hq: "monsters/m007/M007_CrownHammerRabbit_Rig_V1_HQ.glb", lite: "monsters/m007/M007_CrownHammerRabbit_Rig_V1_Lite.glb" },
  clips: STD_CLIPS,
  expect: { joints: 29, durations: { idle: 2.8, move: 1.1, run: 0.62, attack: 2.0, hurt: 0.6, death: 1.6, respawn: 1.1 } },
  locomotion: { moveNativeMps: 0.55, runNativeMps: 1.5, runThresholdMps: 1.02, hysteresisMps: 0.08, stopMps: 0.05, ratioMin: 0.6, ratioMax: 1.5 },
  attackHitTime: 1.05,
  ...RIG_COMMON,
  deathHold: 2.0,
  bodyRadius: 1.3,
  hpBarHeight: 2.95,
  heightM: 2.7,
});

/**
 * M014 廢棄機甲王 Rig V1.1（Lv.20 BOSS，火；16 關節；C 的 M008～M014 交付 §2、§10、§15）。2026-11-29 使用者指定正式採用 V1.1。
 * 標準 7 段＋第 8 段 AttackCoreBlast（魔導核心噴射；由伺服器 boss 事件驅動，用 RiggedMonsterVisual.playFrom）。
 * 尺寸、碰撞半徑是 C 的建議值；正式能力值、兩招的傷害／冷卻／範圍由 A／D 另外決定（這裡不設定）。
 * 星廢垃圾場正式地圖（B）交接前不放進任何地圖的出生表（FIELD_RIGGED_SPAWNS 不含它）。
 */
export const M014_SCRAP_MECH_KING_V11: RiggedMonsterSpec = Object.freeze({
  modelId: "m014_scrap_mech_king_v1_1",
  monsterId: "scrap_mech_king",
  label: "M014 廢棄機甲王 Rig V1.1",
  files: { hq: "monsters/m014/M014_ScrapMechKing_Rig_V1_1_HQ.glb", lite: "monsters/m014/M014_ScrapMechKing_Rig_V1_1_Lite.glb" },
  clips: STD_CLIPS,
  expect: { joints: 16, durations: { idle: 3.6, move: 1.4, run: 0.96, attack: 2.6, hurt: 0.7, death: 2.6, respawn: 2.0 } },
  locomotion: { moveNativeMps: 1.2, runNativeMps: 2.6, runThresholdMps: 1.9, hysteresisMps: 0.1, stopMps: 0.05, ratioMin: 0.6, ratioMax: 1.5 },
  attackHitTime: 1.35,
  ...RIG_COMMON,
  deathHold: 2.0,
  bodyRadius: 2.0,
  hpBarHeight: 4.85,
  heightM: 4.5,
});

/** M014 V1.1 的額外動作與胸口核心掛點（GLB extras.monster.bossAttack2.coreSocket） */
export const M014_EXTRA = Object.freeze({ coreBlastClip: "AttackCoreBlast", coreBone: "Chest", coreOffset: [0, 0.476, 1.048] as const });

/** 接口測試替身（灰色方塊；只用在 ?lab=rigged 與自動測試） */
export const RIG_CONTRACT_FIXTURE: RiggedMonsterSpec = Object.freeze({
  ...M004_WINDFEATHER_FOX,
  modelId: "rig_contract_fixture",
  monsterId: "rig_contract_fixture",
  label: "骨骼動畫接口測試替身（不是怪物美術）",
  files: { hq: "monsters/_fixture/rig_contract_fixture.glb", lite: "monsters/_fixture/rig_contract_fixture.glb" },
  fixture: true,
});

export const RIGGED_MONSTERS: readonly RiggedMonsterSpec[] = [M002_MOSS_HORN_BEAST, M003_CLOUD_FLUFF_BIRD, M004_WINDFEATHER_FOX, M005_NEBULA_SHEEP, M006_CARROT_KING, M007_CROWN_HAMMER_RABBIT, M014_SCRAP_MECH_KING_V11, RIG_CONTRACT_FIXTURE];

/**
 * 星芽原野的骨骼動畫怪物出生區（區域編號對應 maps/starsprout/layout.ts 的 ZONES）。
 * 只有 GLB 已交付（列在 models/monsters/manifest.json）的怪物會出現；沒交付的區域保持空的，不放替代模型。
 */
export const FIELD_RIGGED_SPAWNS: readonly { zoneId: string; spec: RiggedMonsterSpec }[] = [
  { zoneId: "02", spec: M002_MOSS_HORN_BEAST },
  { zoneId: "03", spec: M003_CLOUD_FLUFF_BIRD },
  { zoneId: "04", spec: M004_WINDFEATHER_FOX },
  { zoneId: "05", spec: M005_NEBULA_SHEEP },
  { zoneId: "06", spec: M006_CARROT_KING },
  { zoneId: "07", spec: M007_CROWN_HAMMER_RABBIT },
];

export function riggedSpec(modelId: string): RiggedMonsterSpec | undefined {
  return RIGGED_MONSTERS.find((s) => s.modelId === modelId);
}

/** 狀態機時長（秒）：死亡＝動畫＋停住＋淡出（重生等待從淡出完成後才開始） */
export function riggedTimings(spec: RiggedMonsterSpec, durations: Record<RigClipKey, number> = spec.expect.durations) {
  return {
    attack: durations.attack,
    hit: durations.hurt,
    death: durations.death + spec.deathHold + spec.deathFade,
    respawn: durations.respawn,
    idlePeriod: durations.idle,
    hopPeriod: durations.move,
  };
}
