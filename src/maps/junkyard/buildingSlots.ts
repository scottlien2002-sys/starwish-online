/**
 * 星廢垃圾場 V3.2：周圍廠房 Tripo 建築的規格與預定擺放（純資料，尚未接到遊戲）。
 *
 * - 模型到貨前，遊戲完全不讀這個檔案；程序化廠房（layout.ts 的 FACTORIES）維持不變。
 * - 擺放只取代既有的 4 棟程序化廠房，不新增建築；道路、怪物出生區、傳送門、碰撞以外的地形都不變。
 * - 座標慣例與四大地標相同：glTF +Y 向上、模型正面（大門）朝 +Z；yaw 把模型正面轉到世界方向 (sin yaw, cos yaw)。
 * - 尺寸是「遊戲中 scale＝1 時」的公尺數；模型等比縮放（依寬 W），不拉伸。
 * - 單元測試（junkyard-map.test.ts）檢查：每個擺放的佔地不壓到主路線、出生區、橋與階梯、平台邊緣、四大地標。
 * - BD00 齒輪：獨立模型，掛在 BD01 的軸承座（GEAR_MOUNT），遊戲程式旋轉；兩處共用。
 */

export type BuildingKey = "machining" | "sorting" | "power";
/** 使用者確認（2026-11-28）：BD00 大型機械齒輪為獨立模型，掛在 BD01 右側牆的軸承座，由遊戲程式旋轉 */
export type BuildingPartKey = "gear";

export interface BuildingModelSpec {
  /** 資產編號 */
  code: string;
  name: string;
  /** 遊戲檔名主幹（public/models/junkyard/<stem>_hq.glb／_lite.glb） */
  stem: string;
  /** 交付原檔（art/junkyard-lm/raw/） */
  raw: string;
  /**
   * 主體佔地寬（大門那一面）× 深、主體牆高、含煙囪／塔的總高（m，scale＝1）。
   * V3.2 模型到貨後改為實際模型比例（Tripo 輸出，不拉伸）：寬為縮放基準，深與總高由模型比例算出。
   */
  w: number;
  d: number;
  bodyH: number;
  totalH: number;
  hqTris: number;
  liteTris: number;
  /** 底色／法線貼圖邊長 */
  hqTex: [number, number];
  liteTex: [number, number];
  /** 檔案大小上限（KB） */
  hqKB: number;
  liteKB: number;
  /** 減面誤差上限（模型大小的比例；預設 0.012）：細碎零件多的模型可放寬，需截圖確認外形 */
  hqMaxErr?: number;
  liteMaxErr?: number;
}

export const BUILDING_MODELS: Readonly<Record<BuildingKey, BuildingModelSpec>> = {
  machining: {
    code: "BD01",
    name: "廢棄機械加工廠",
    stem: "jy_bd_machining",
    raw: "Starwish_Junkyard_BD01_MachiningWorks_RAW.glb",
    w: 22,
    d: 18.15,
    bodyH: 13,
    totalH: 19.14,
    hqTris: 14000,
    liteTris: 5000,
    hqTex: [1024, 512],
    liteTex: [512, 256],
    hqKB: 1300,
    liteKB: 500,
  },
  sorting: {
    code: "BD02",
    name: "廢料分類回收站",
    stem: "jy_bd_sorting",
    raw: "Starwish_Junkyard_BD02_SortingStation_RAW.glb",
    w: 16,
    d: 9.19,
    bodyH: 8,
    totalH: 10.37,
    hqTris: 11500,
    // 分類塔、溜槽、分類箱等細碎零件多：誤差 1.2% 內只能減到約 1.15 萬面（放寬到 2.5% 也只到 1.04 萬，外形風險不值得）；
    // Lite 與 HQ 面數相同，只差貼圖解析度（與熔爐 Lite 同樣的處理）
    liteTris: 11500,
    hqTex: [1024, 512],
    liteTex: [512, 256],
    hqKB: 1000,
    liteKB: 700,
  },
  power: {
    code: "BD03",
    name: "老舊魔導能源廠房",
    stem: "jy_bd_power",
    raw: "Starwish_Junkyard_BD03_ArcanePowerHouse_RAW.glb",
    w: 14.5,
    d: 15.81,
    bodyH: 9,
    totalH: 12.64,
    hqTris: 12000,
    liteTris: 4500,
    hqTex: [1024, 512],
    liteTex: [512, 256],
    hqKB: 1200,
    liteKB: 450,
  },
};

/** BD00 大型機械齒輪（獨立模型；直徑＝w，厚＝d；兩處共用網格與貼圖） */
export const BUILDING_PARTS: Readonly<Record<BuildingPartKey, BuildingModelSpec>> = {
  gear: {
    code: "BD00",
    name: "大型機械齒輪",
    stem: "jy_bd_gear",
    raw: "Starwish_Junkyard_BD00_MechGear_RAW.glb",
    w: 6,
    d: 0.8,
    bodyH: 6,
    totalH: 6,
    hqTris: 2000,
    liteTris: 800,
    hqTex: [512, 256],
    liteTex: [256, 0],
    hqKB: 300,
    liteKB: 120,
  },
};

/**
 * BD01 右側牆的齒輪軸承座（模型座標，scale＝1，公尺；模型正面朝 +Z、「從正面看的右側」＝ −X）。
 * 暫定值：中心離地 7 m、牆面中央偏前；模型到貨後依實際軸承座位置量測更新。
 * 規則：牆上不畫齒輪；安裝座周圍直徑 6.5 m 牆面平整；其他齒輪裝飾直徑 ≤ 1.5 m，且離安裝座 ≥ 4 m。
 */
export const GEAR_MOUNT = { model: "machining" as BuildingKey, x: -11.2, y: 7, z: 2, normal: [-1, 0, 0] as const, clearR: 3.25 };

/** 兩處齒輪：轉速（rad/s，約 40 秒一圈）與方向不同 */
export const GEAR_PLACEMENTS: readonly { id: string; on: string; speed: number }[] = [
  { id: "gear_fac1", on: "bd_fac1", speed: 0.157 },
  { id: "gear_fac3", on: "bd_fac3", speed: -0.21 },
];

export interface BuildingPlacement {
  id: string;
  model: BuildingKey;
  /** 取代的程序化廠房（layout.ts FACTORIES 的 id） */
  replaces: string;
  x: number;
  z: number;
  /** 地面高度（平台面） */
  y: number;
  /** 大門朝向（π＝朝南 −Z） */
  yaw: number;
  /** 等比縮放 */
  s: number;
  zone: "factory" | "recycle";
}

export const BUILDING_PLACEMENTS: readonly BuildingPlacement[] = [
  // 工廠高台北側主廠房：大門朝南，面向熔爐廣場與「鐮螂機庫」路線點；模型實際深 18.15 m，北移 0.6 m 讓出出生區 S13a
  { id: "bd_fac1", model: "machining", replaces: "fac1", x: -84, z: 90.6, y: 14, yaw: Math.PI, s: 1, zone: "factory" },
  // 工廠高台西南角附屬廠房：同一模型縮 0.62、轉向東（原本大門朝向懸崖），往平台內移 1.5 m，離平台邊緣 1.7 m
  { id: "bd_fac3", model: "machining", replaces: "fac3", x: -90.85, z: 56.5, y: 14, yaw: Math.PI / 2, s: 0.62, zone: "factory" },
  // 回收處理區：大門朝南，面向吊車與南側主路線
  { id: "bd_rec1", model: "sorting", replaces: "rec1", x: -86, z: -30, y: 6, yaw: Math.PI, s: 1, zone: "recycle" },
  // 工廠高台東側：大門朝南略偏東（沿用原本 0.2 rad），左後方接魔導能源管線 p2（起點 −40, 50, Y 15.5）
  { id: "bd_fac2", model: "power", replaces: "fac2", x: -32, z: 60, y: 14, yaw: Math.PI + 0.2, s: 1, zone: "factory" },
];

/** 擺放佔地的四角（世界 x,z），scale 已套用 */
export function buildingFootprint(p: BuildingPlacement): [number, number][] {
  const m = BUILDING_MODELS[p.model];
  const hx = (m.w * p.s) / 2;
  const hz = (m.d * p.s) / 2;
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return [
    [-hx, -hz],
    [hx, -hz],
    [hx, hz],
    [-hx, hz],
  ].map(([u, v]) => [p.x + u! * c + v! * s, p.z - u! * s + v! * c]);
}
