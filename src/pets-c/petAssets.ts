/**
 * 第 11 輪（Claude C）：星靈寵物正式模型的資產規格（第一批 6 個：三種寵物 × 初始／完成體）。
 *
 * ⚠️ 名稱、造型都還在等使用者確認：這裡的中文名是「建議名稱」，pets.json 的暫定名稱沒有改。
 * ⚠️ 不含任何能力數值、成長、進化條件、鑑定規則：那些照 pets.json 與 A 的寵物系統，C 不碰。
 * 大小沿用 pets.json visual.stageSize（初始 0.075 m、完成體 0.22 m＝約角色臉部大小），跟隨位置照 A 的 PetFollower（耳朵旁、間距 15～25 cm）。
 */
export type PetSpecies = "sprout" | "wisp" | "bird";
export type PetStageKey = "initial" | "juvenile" | "growing" | "complete";
/** 與 pets.json 的 stage 編號對應（0＝孵化中，是道具不是寵物模型） */
export const STAGE_INDEX: Readonly<Record<PetStageKey, number>> = { initial: 1, juvenile: 2, growing: 3, complete: 4 };

/** 寵物動作（全部原地播放；最後一格＝Idle 第 0 格）。Hatch 只有初始型態有 */
export type PetClip = "Idle" | "Follow" | "Happy" | "Eat" | "Evolve" | "Hatch";
export const PET_CLIPS_ALL: readonly PetClip[] = ["Idle", "Follow", "Happy", "Eat", "Evolve", "Hatch"];

export interface PetAssetSpec {
  /** 資產 ID（檔名前綴） */
  id: string;
  species: PetSpecies;
  stage: PetStageKey;
  /** pets.json 的暫定物種名稱（不改） */
  speciesLabel: string;
  /** C 的建議正式名稱（待使用者確認） */
  suggestedName: string;
  /** 模型高度（公尺；= pets.json visual.stageSize） */
  heightM: number;
  /** 長寬高（公尺）：寬 X、高 Y、深 Z（建議值，Tripo 產出後依實際比例） */
  sizeM: readonly [number, number, number];
  motion: "float" | "fly";
  files: { hq: string; lite: string };
  raw: { png: string; glb: string };
  clips: readonly PetClip[];
  budget: { hqTris: number; liteTris: number; joints: number; texHq: number; texLite: number };
  /** 特效顏色（孵化、進化、餵食反應；只是顏色） */
  palette: "meadow" | "holy" | "azure" | "star" | "gold" | "steel";
  accent: "meadow" | "holy" | "azure" | "star" | "gold" | "steel";
}

const STAGE_SIZE = [0, 0.075, 0.115, 0.16, 0.22] as const;
const mk = (id: string, species: PetSpecies, stage: PetStageKey, speciesLabel: string, suggestedName: string, size: readonly [number, number, number],
  motion: "float" | "fly", palette: PetAssetSpec["palette"], accent: PetAssetSpec["accent"]): PetAssetSpec => ({
  id, species, stage, speciesLabel, suggestedName, motion, palette, accent,
  heightM: STAGE_SIZE[STAGE_INDEX[stage]] ?? 0.22,
  sizeM: size,
  files: { hq: `pets/${id.slice(0, 5).toLowerCase()}/${id}_Rig_V1_HQ.glb`, lite: `pets/${id.slice(0, 5).toLowerCase()}/${id}_Rig_V1_Lite.glb` },
  raw: { png: `${id}_TripoRef.png`, glb: `${id}_Tripo_RAW.glb` },
  clips: stage === "initial" ? PET_CLIPS_ALL : PET_CLIPS_ALL.filter((c) => c !== "Hatch"),
  // 小型寵物：畫面上只有臉的大小，面數與貼圖都很小
  budget: stage === "initial" ? { hqTris: 2500, liteTris: 1200, joints: 12, texHq: 512, texLite: 256 } : { hqTris: 4000, liteTris: 2000, joints: 16, texHq: 512, texLite: 256 },
});

/** 第一批 6 個正式模型（名稱待確認） */
export const PET_ASSETS: readonly PetAssetSpec[] = Object.freeze([
  mk("PET01_StarSprout_Initial", "sprout", "initial", "星芽靈", "芽芽", [0.075, 0.075, 0.07], "float", "meadow", "holy"),
  mk("PET01_StarSprout_Complete", "sprout", "complete", "星芽靈", "星花靈", [0.21, 0.22, 0.18], "float", "meadow", "holy"),
  mk("PET02_StarWisp_Initial", "wisp", "initial", "星光精靈", "光點點", [0.08, 0.075, 0.07], "float", "azure", "star"),
  mk("PET02_StarWisp_Complete", "wisp", "complete", "星光精靈", "星冠精靈", [0.26, 0.22, 0.16], "float", "azure", "star"),
  mk("PET03_StarFeather_Initial", "bird", "initial", "星羽鳥", "啾啾", [0.07, 0.075, 0.08], "fly", "gold", "steel"),
  mk("PET03_StarFeather_Complete", "bird", "complete", "星羽鳥", "星翎鳥", [0.3, 0.22, 0.24], "fly", "gold", "steel"),
]);

export function petAsset(species: PetSpecies, stage: PetStageKey): PetAssetSpec | null {
  return PET_ASSETS.find((a) => a.species === species && a.stage === stage) ?? null;
}

/**
 * 管線測試替身（不是寵物美術）：用現有的骨骼動畫測試檔 monsters/_fixture/rig_contract_fixture.glb，
 * 縮到寵物大小，動作名稱對應到寵物動作，用來在正式模型到貨前測試載入、動作、LOD、釋放。
 */
export const PET_TEST_STANDIN = Object.freeze({
  id: "PET_TEST_STANDIN",
  file: "monsters/_fixture/rig_contract_fixture.glb",
  clipMap: { Idle: "Idle", Follow: "Move", Happy: "Attack", Eat: "Hurt", Evolve: "Respawn", Hatch: "Respawn" } as Record<PetClip, string>,
  label: "管線測試替身（不是寵物美術）",
});

/**
 * LOD（多人場景）：
 *  - 自己的寵物：一律 full。
 *  - 其他玩家的寵物：一律 Lite；距離 ≤ 10 m full、≤ 24 m 每 3 格更新一次動作、> 24 m 隱藏（只是畫面，資料不受影響）。
 */
export const PET_LOD = Object.freeze({ fullM: 10, reducedM: 24, reducedEvery: 3 });
export type PetLodTier = "full" | "reduced" | "hidden";
export function petLodTier(owner: "self" | "other", distanceM: number): PetLodTier {
  if (owner === "self") return "full";
  if (distanceM <= PET_LOD.fullM) return "full";
  if (distanceM <= PET_LOD.reducedM) return "reduced";
  return "hidden";
}
