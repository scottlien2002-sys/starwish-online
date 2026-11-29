// 星芽村 V3 全面美術升級：正式資產目錄（純資料與純計算，不依賴 Babylon，可在 node 單元測試）
// - 每個資產一筆：ID、中文名、GLB 主幹、目標尺寸、朝向與原點、場景擺放位置（由 layout.ts 計算，與遊戲完全一致）、
//   碰撞（沿用 layout.ts，不新增也不移除）、HQ／Lite／遠距面數與貼圖預算、拆件、程式特效、Tripo 注意事項、取代的 P3 舊模型範圍。
// - 規格文件 claude/Starwish_Village_V3_Asset_Spec.md 的表格由這份資料產生（art/village-v3/tools/spec_tables.mts）。
// - 座標：X 東、Z 北、Y 上；bearing 北＝0° 順時針；yaw＝Babylon rotation.y（0＝模型 +Z 朝北）。
import { BOARD, BUILDINGS, buildingCenter, CIRCLE_COLLIDERS, FORGE, PLATFORM, PORTALS, PORTAL_R, polar, SOUTH_GATE, STAIRS, STAIR_FROM, STAIR_WIDTH, V3_MARKET_BOXES, V3_SIGNPOSTS, V3_WINDMILL, type BuildingId } from "../layout.ts";
import { TREE_SPOTS_HQ, TREE_SPOTS_LITE } from "./treeSpots.gen.ts";
import { isCherrySpot } from "./treeVariants.ts";

export type V3Category = "building" | "landmark" | "portal" | "boundary" | "ground" | "vegetation" | "street" | "cargo" | "market";
export type V3Status =
  /** 需要使用者提供設定圖 → Tripo 生成正式 GLB */
  | "tripo"
  /** 已是 Tripo 正式模型（沿用） */
  | "done"
  /** 不使用 Tripo：地面鋪面、地形、天空、草叢等由程式＋貼圖處理（可提供貼圖設定） */
  | "program"
  /** 目前場景沒有，屬於新增的選配項目（放置位置需要使用者確認後才加入） */
  | "optional";
export type V3Priority = "P1" | "P2" | "P3";
/** 尺寸套用方式：height＝依高度等比縮放；footprint＝依佔地（寬、深取較小比例）等比縮放；box＝三軸分別貼合（只用於可伸縮的模組，例如牆段） */
export type V3Fit = "height" | "footprint" | "box";

export interface V3Placement {
  /** 2026-11-29：依附建築（門口道具）；該建築的正式 V3 模型也已交付時才擺放（P3 舊建築本來就有自己的道具） */
  attach?: BuildingId;
  x: number;
  z: number;
  /** 底面高度（公尺） */
  y: number;
  /** Babylon rotation.y（套用後模型正面 +Z 朝向這個方向） */
  yaw: number;
  /** 個別尺寸（模組長度不同時，例如牆段、花圃）；沒有就用資產尺寸 */
  size?: { w: number; d: number; h: number };
  /** 只用於報告與測試的標記 */
  tag?: string;
}

/** 取代舊模型（P3 Blender 程式模型）的範圍：正式 GLB 載入成功後才隱藏／挖除，失敗時舊模型保留 */
export type V3Region =
  | { type: "circle"; x: number; z: number; r: number; y0: number; y1: number }
  | { type: "box"; x: number; z: number; hw: number; hd: number; rot: number; y0: number; y1: number }
  | { type: "ring"; r0: number; r1: number; /** 方位（度），a0→a1 順時針；省略＝整圈 */ a0?: number; a1?: number; y0: number; y1: number }
  /** 樹：三角形歸屬最近的樹（2.6 m 內），只挖指定種類 */
  | { type: "trees"; kind: "round" | "pine"; /** 圓頂樹再分：plain＝一般圓頂樹、cherry＝改種櫻花樹的位置（treeVariants.ts） */ variant?: "plain" | "cherry" };
export interface V3Replace {
  /** 只在這個 P3 零件檔內找網格（hideMeshes／carve；網格名稱以前綴比對，例如 Env_props 也包含扇區分割後的 Env_props_*） */
  part?: string;
  /** 整個 P3 零件檔隱藏（例如建築 sword → sword_hq.glb 全部網格） */
  hideParts?: string[];
  /** 隱藏 P3 檔內指定名稱的網格 */
  hideMeshes?: string[];
  /** 從指定網格挖除範圍內的三角形（三角形中心點判斷） */
  carve?: { meshes: string[]; regions: V3Region[] };
}

export interface V3Asset {
  id: string;
  name: string;
  category: V3Category;
  status: V3Status;
  priority: V3Priority;
  /** 遊戲用 GLB 主幹：public/models/village-v3/<stem>_{hq,lite[,far]}.glb */
  stem: string;
  /** 使用者交付的 Tripo 原檔名（放 art/village-v3/raw/） */
  raw: string;
  /** 目標尺寸（公尺）：w＝寬（模型左右，X）、d＝深（前後，Z）、h＝高 */
  size: { w: number; d: number; h: number };
  fit: V3Fit;
  /** 朝向說明（正面＝玩家主要看到的那面） */
  facing: string;
  placements: readonly V3Placement[];
  /** 場景使用數量說明（placements 為空時用，例如隨建築配置） */
  countNote?: string;
  collision: string;
  budget: { hq: number; lite: number; far?: number };
  /** 貼圖：[底色, 法線]（0＝不帶）；far 只有底色 */
  tex: { hq: [number, number]; lite: [number, number]; far?: number };
  /** 拆件（需要分開交付的零件） */
  split: string[];
  /** 遊戲端程式特效 */
  fx: string[];
  tripo: string[];
  /** 取代的舊模型 */
  replaces: V3Replace;
  /** 投射陰影 */
  shadow: boolean;
  /** 遊戲端簡單動畫（不凍結世界矩陣）：自轉（弧度／秒）、上下浮動（振幅 m、頻率 rad/s） */
  anim?: { spinY?: number; bob?: [number, number]; spinZ?: number };
  /** 模型原點：預設 bottom（底面中心）；center＝包圍盒中心（風車葉片轉軸） */
  pivot?: "bottom" | "center";
  /** 遠距 LOD 切換距離（公尺；有 far 預算時） */
  farDistance?: number;
  note?: string;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const rad = (d: number): number => (d * Math.PI) / 180;
/** 面向噴泉（廣場中心）的 yaw */
export const faceCenterYaw = (x: number, z: number): number => r3(Math.atan2(-x, -z));
/**
 * 建築門口道具的位置：以建築正面（朝噴泉那一面）的中點為基準。
 * off＝沿正面的橫向偏移（+＝面向建築時的右手邊）；inset＝往建築內縮（在建築碰撞箱內，玩家不會撞到或穿過）；y＝離建築地面的高度。
 * 2026-11-29：先依門寬算出預設位置；建築正式模型到貨後依實際門面微調（BUILDING_SLOT_TWEAK）。
 */
export const DOOR_W: Readonly<Record<BuildingId, number>> = { sword: 2.0, knight: 2.2, mage: 1.8, church: 2.0, circus: 2.4, smith: 1.8, guild: 1.8, warehouse: 2.4 };
/** 門高（使用者 2026-11-29 核准；vision_spec.json doors） */
export const DOOR_H: Readonly<Record<BuildingId, number>> = { sword: 3.0, knight: 3.2, mage: 2.8, church: 3.0, circus: 2.8, smith: 2.6, guild: 2.6, warehouse: 2.8 };
export const BUILDING_SLOT_TWEAK: Partial<Record<BuildingId, { inset?: number; lateral?: number }>> = {};
function bldSlot(id: BuildingId, off: number, inset: number, y = 0, tag = ""): V3Placement {
  const b = BUILDINGS.find((x) => x.id === id)!;
  const tw = BUILDING_SLOT_TWEAK[id];
  const t = rad(b.bearing);
  const r = b.front + inset + (tw?.inset ?? 0);
  // 面向建築（背對噴泉）時的右手邊＝方位角 +90°
  const lx = Math.cos(t), lz = -Math.sin(t);
  const o = off * (1 + (tw?.lateral ?? 0));
  return { attach: id, x: r3(r * Math.sin(t) + lx * o), z: r3(r * Math.cos(t) + lz * o), y: r3(b.floor + y), yaw: r3(t + Math.PI), tag: `${id}${tag}` };
}

/** 背向噴泉（朝外）的 yaw */
const faceOutYaw = (x: number, z: number): number => r3(Math.atan2(x, z));
const at = (bearing: number, r: number, y = 0, yaw?: number, tag?: string, size?: V3Placement["size"]): V3Placement => {
  const p = polar(bearing, r);
  return { x: r3(p.x), z: r3(p.z), y, yaw: yaw ?? faceCenterYaw(p.x, p.z), ...(tag ? { tag } : {}), ...(size ? { size } : {}) };
};
/** 0～1 的固定雜湊（樹的隨機轉向，每次相同） */
const hash01 = (x: number, z: number): number => {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

// ---------------- 建築 ----------------
const BD_INFO: Record<BuildingId, { id: string; prio: V3Priority; en: string; hq: number; lite: number; split: string[]; fx: string[]; tripo: string[] }> = {
  sword: {
    id: "VL-BD01", prio: "P1", en: "SwordHall", hq: 12000, lite: 3500,
    split: ["本體（含門廊四柱、圓拱大門、屋脊望樓、正面兩座巨劍紀念碑、壁燈、花盆）"],
    fx: ["門廊緋紅垂旗輕微擺動（頂點動畫，可選）"],
    tripo: ["日系和洋折衷殿堂：反曲線緋紅屋頂、山牆朝廣場", "山牆團徽：交叉雙劍＋金邊緋紅盾＋金星", "正門前左右巨劍紀念碑（劍尖插入石座）要在模型內，且在 12×12 m 佔地內", "後牆、側牆要有圓拱窗與扶壁，不可是平板"],
  },
  knight: {
    id: "VL-BD02", prio: "P1", en: "KnightCastle", hq: 14000, lite: 4000,
    split: ["本體（中央門樓、兩側圓塔、城牆、後方主樓、門前石階、騎士雕像 ×2、旗桿大旗 ×2）"],
    fx: ["塔頂三角旗、大旗擺動（頂點動畫，可選）"],
    tripo: ["白石城堡＋深藍圓錐塔頂＋金色尖頂", "門上騎士團徽：金邊藍盾、八芒星、交叉雙劍、王冠", "兩側圓塔不可超出 16 m 寬；最高點 19 m", "背面主樓四坡屋頂與窗要完整（自由環繞鏡頭會看到）"],
  },
  mage: {
    id: "VL-BD03", prio: "P1", en: "MageTower", hq: 14000, lite: 4000,
    split: ["本體（八角石台、圓形主塔、紫藍尖頂、尖拱門廳、兩座小塔、星詠台）", "星詠台上的漂浮星晶＋金色雙環、塔身周圍 3 顆小晶石：可做在本體內（靜態懸空）；若要旋轉動畫，改用 VL-LM02 同款星晶由程式擺放"],
    fx: ["（選用）星晶上下浮動與旋轉、雙環旋轉（程式）", "晶石與窗戶發光（自發光貼圖或亮色底色）"],
    tripo: ["魔女帽式內凹紫藍尖頂、金色新月＋星", "主塔正面法師團徽（石圓盤＋金環＋新月＋星）", "漂浮星晶與塔身之間要留空隙（不要黏成一塊）", "最高點 20 m（含尖頂）"],
  },
  church: {
    id: "VL-BD04", prio: "P1", en: "PriestChurch", hq: 12000, lite: 3500,
    split: ["本體（正面鐘樓＋八角尖塔、中殿、側廊、半圓後殿、正門平台）"],
    fx: ["星形玫瑰窗、燭台燈微發光", "鐘樓金鐘（可選擺動）"],
    tripo: ["白石＋藍瓦教堂，鐘樓在正面（朝廣場）", "塔頂金色星願十字星", "佔地 12（寬）× 18（深）m，鐘樓不可超出正面", "後殿（半圓）屋頂要完整"],
  },
  circus: {
    id: "VL-BD05", prio: "P2", en: "ClownCircus", hq: 8000, lite: 2500,
    split: ["帳篷本體（圓形石基座、紅白直條帳篷、圓錐頂、正門拱門＋星星招牌、拉開的布幕）", "門前條紋表演鼓 ×2、星形氣球 ×2（可在本體內）"],
    fx: ["頂部與簷口小旗擺動（頂點動畫，可選）", "招牌燈泡閃爍（程式）"],
    tripo: ["紅白直條圓形大帳篷、黃藍波浪裙邊、頂端金星；正門上方小丑臉徽章（依願景圖）", "直徑 14 m、最高 10 m（含中央旗杆）", "正門朝廣場；背面帳篷布也要有直條與裙邊"],
  },
  smith: {
    id: "VL-BD06", prio: "P1", en: "BlacksmithShop", hq: 10000, lite: 3000,
    split: ["本體（一樓石牆＋二樓半木構挑出、大屋頂＋老虎窗、粗石大煙囪、鑑定櫃台窗口、店門、鐵砧掛牌、武器陳列架）", "戶外鍛造台另見 VL-LM03（不要做在建築內）"],
    fx: ["煙囪餘燼與煙（程式粒子）", "櫃台放大鏡鏡片微發光"],
    tripo: ["石＋半木構雙層小店，暖白灰泥", "掛牌：鐵臂＋木牌＋金色鐵砧與錘", "鑑定櫃台窗口朝廣場（鐵匠 NPC 站在鍛造台旁）", "背面有後門、二樓斜撐與窗"],
  },
  guild: {
    id: "VL-BD07", prio: "P1", en: "StarwishGuild", hq: 9000, lite: 2800,
    split: ["本體（兩層主屋、正面交叉山牆＋星徽圓窗、左後圓塔、藥水展示櫥窗、藍白條紋遮陽篷、金色天秤吊牌）", "門前貨物用共用道具 VL-CG01～CG04"],
    fx: ["櫥窗藥水瓶微發光"],
    tripo: ["星願商會＝道具店＋玩家交易所：藍屋頂、金色天秤徽章", "佔地 10 × 8 m；圓塔在主屋左後方，不可穿出屋頂", "門前保留 2 m 淨空（商會掌櫃站在門前右側）"],
  },
  warehouse: {
    id: "VL-BD08", prio: "P2", en: "Warehouse", hq: 7000, lite: 2000,
    split: ["本體（石基座＋木板牆、深色木框、雙開穀倉門＋金色鑰匙徽章、二樓裝卸小門＋吊貨橫樑滑輪、側窗）", "門前貨物用共用道具 VL-CG01～CG03"],
    fx: [],
    tripo: ["依願景圖：木造倉庫、橘紅瓦屋頂、米白牆＋木樑、屋脊兩端金色鑰匙形尖飾", "佔地 10 × 8 m、最高 7 m", "背面小窗要做"],
  },
};

const buildingAssets: V3Asset[] = BUILDINGS.map((b): V3Asset => {
  const info = BD_INFO[b.id];
  const c = buildingCenter(b);
  const yaw = r3(Math.atan2(-Math.sin(rad(b.bearing)), -Math.cos(rad(b.bearing))));
  const base = info.id.replace("VL-", "");
  return {
    id: info.id,
    name: `${b.name}（${b.role}）`,
    category: "building",
    status: "tripo",
    priority: info.prio,
    stem: `vl_${base.toLowerCase()}_${b.id}`,
    raw: `Starwish_Village_${base}_${info.en}_RAW.glb`,
    size: { w: b.w, d: b.d, h: b.top },
    fit: b.shape === "tent" ? "footprint" : "height",
    facing: "正門＝模型正面 +Z，朝向星願之泉（噴泉）",
    placements: [{ x: r3(c.x), z: r3(c.z), y: b.floor, yaw, tag: b.id }],
    collision: `沿用 layout.ts 建築碰撞箱 ${b.w} × ${b.d} m（不可進入）；鏡頭避障同一個箱子`,
    budget: { hq: info.hq, lite: info.lite, far: Math.round(info.lite * 0.6) },
    tex: { hq: [1024, 512], lite: [512, 256], far: 256 },
    split: info.split,
    fx: info.fx,
    tripo: info.tripo,
    replaces: { hideParts: [b.id] },
    shadow: true,
    farDistance: 55,
  };
}).sort((a, b) => a.id.localeCompare(b.id));

// ---------------- 地標 ----------------
const forgeYaw = faceCenterYaw(FORGE.x, FORGE.z);
const landmarkAssets: V3Asset[] = [
  {
    id: "VL-LM01", name: "星願之泉（本體）", category: "landmark", status: "tripo", priority: "P1",
    stem: "vl_lm01_fountain", raw: "Starwish_Village_LM01_WishFountain_RAW.glb",
    size: { w: 14, d: 14, h: 4.6 }, fit: "footprint",
    facing: "圓形對稱；模型 +Z 對齊北方（南側羅盤方向）",
    placements: [{ x: 0, z: 0, y: 0, yaw: 0, tag: "fountain" }],
    collision: "沿用 layout.ts 圓形碰撞 r 7（水池外緣）；鏡頭避障中央柱 r 1.6",
    budget: { hq: 14000, lite: 5000 }, tex: { hq: [1024, 512], lite: [512, 256] },
    split: ["本體：米白石池緣＋藍瓷磚池底＋第二層水盤＋8 個出水口＋中央金色燈台式柱身與頂端托盤（到 4.6 m）（2026-11-29 依願景圖）", "漂浮星晶另見 VL-LM02", "水面、落水、泡沫、魔法陣、金色雙環：沿用遊戲程式網格（不要做在 GLB 內）"],
    fx: ["水面流動、8 道落水、泡沫環、星光粒子（沿用 P3 水體網格與材質）", "金色雙環旋轉、魔法陣（程式）"],
    tripo: ["外徑 14 m 兩層水池：外池深約 0.86 m、第二層水盤直徑 6 m、高 2.34 m", "水池內要是中空的（遊戲會放水面），不要做實心水", "出水口 8 個、方向朝外略下（落水由程式接上）", "柱頂金色托盤（4.6 m）上方留空，放漂浮星晶（VL-LM02）", "依願景圖：中央是金色華麗柱身，不是石柱；池緣圓潤厚邊＋金色圓釘"],
    replaces: { part: "fountain", hideMeshes: ["WishFountain_stone"], carve: { meshes: ["WishFountain_gold"], regions: [{ type: "circle", x: 0, z: 0, r: 7.3, y0: -0.2, y1: 4.7 }] } }, shadow: true,
    note: "互動範圍 r 10.5 不變；洛恩繞噴泉巡走路線不變",
  },
  {
    id: "VL-LM02", name: "星願之泉・漂浮星晶", category: "landmark", status: "tripo", priority: "P1",
    stem: "vl_lm02_wishcrystal", raw: "Starwish_Village_LM02_WishCrystal_RAW.glb",
    size: { w: 1.8, d: 1.8, h: 2.2 }, fit: "height",
    facing: "對稱；原點在底部中心",
    placements: [{ x: 0, z: 0, y: 4.95, yaw: 0, tag: "crystal" }],
    collision: "無（在噴泉碰撞內、高處）",
    budget: { hq: 1500, lite: 700 }, tex: { hq: [512, 0], lite: [256, 0] },
    split: ["立體八芒星水晶本體（無底座、無金環；金環由程式包覆旋轉）"],
    fx: ["上下浮動 ±0.06 m、緩慢自轉、自發光與光暈（程式）"],
    tripo: ["依願景圖放大：寬深 1.8 m、高 2.2 m 的立體八芒星（中心 6.05 m、最高點約 7.2 m 含浮動）", "藍白漸層、中心最亮；需要亮色底色（遊戲以自發光顯示）", "金色天球儀雙環由程式製作（直徑約 3.0／3.4 m，旋轉包住星晶）"],
    replaces: { part: "fountain", hideMeshes: ["WishFountain_crystal"] }, shadow: false, anim: { spinY: 0.35, bob: [0.06, 1.1] },
  },
  {
    id: "VL-LM03", name: "戶外鍛造台", category: "landmark", status: "tripo", priority: "P1",
    stem: "vl_lm03_forge", raw: "Starwish_Village_LM03_Forge_RAW.glb",
    size: { w: 2.4, d: 2.0, h: 2.2 }, fit: "footprint",
    facing: "爐口＝正面 +Z，朝向廣場（鐵匠 NPC 站在旁邊）",
    placements: [{ x: r3(FORGE.x), z: r3(FORGE.z), y: 0, yaw: forgeYaw, tag: "forge" }],
    collision: "沿用 layout.ts 鍛造台碰撞箱 2.4 × 2.0 m、高 2.2",
    budget: { hq: 2500, lite: 1000 }, tex: { hq: [1024, 512], lite: [512, 0] },
    split: ["爐床＋金屬爐罩＋短煙道、鐵砧樹墩、淬火水桶、風箱（同一個 GLB）"],
    fx: ["爐火與火星（程式粒子）、水桶水面"],
    tripo: ["高度 2.2 m 以內（含煙道）", "與 VL-BD06 鐵匠鋪同一批交付（鐵匠鋪舊模型隱藏時，舊鍛造台會一起消失）"],
    replaces: { part: "smith", carve: { meshes: ["Smith_stone", "Smith_roof", "Smith_gold", "Smith_props", "Smith_glow"], regions: [{ type: "box", x: FORGE.x, z: FORGE.z, hw: FORGE.w / 2 + 0.15, hd: FORGE.d / 2 + 0.15, rot: FORGE.rot, y0: -0.2, y1: 2.6 }] } },
    shadow: true,
  },
  {
    id: "VL-LM06", name: "童話風車（本體）", category: "landmark", status: "tripo", priority: "P2",
    stem: "vl_lm06_windmill", raw: "Starwish_Village_LM06_Windmill_RAW.glb",
    size: { w: 4.6, d: 4.6, h: 9.5 }, fit: "height",
    facing: "葉片軸心面＝模型正面 +Z，朝向廣場（噴泉）",
    placements: [{ x: V3_WINDMILL.x, z: V3_WINDMILL.z, y: 0, yaw: V3_WINDMILL.yaw, tag: "windmill" }],
    collision: `新增圓形碰撞 r ${V3_WINDMILL.r}（layout.ts V3_WINDMILL；正式模型整合時啟用）`,
    budget: { hq: 2400, lite: 900, far: 500 }, tex: { hq: [1024, 512], lite: [512, 0], far: 256 },
    split: ["本體：米白圓石基座＋米白灰泥收窄塔身（木框架）＋褐紅圓錐頂＋正面金色葉片軸座（同一個 GLB；不含葉片）", "葉片另見 VL-LM07"],
    fx: ["葉片由程式繞軸慢轉（VL-LM07）"],
    tripo: [`底部直徑 4.6 m、總高 9.5 m（含屋頂尖飾）；正面軸座中心在高 ${V3_WINDMILL.hubY} m、往前 ${V3_WINDMILL.hubFwd} m`, "童話奇幻（依願景圖）：米白灰泥收窄塔身＋暖木框架與木帶、米白圓石基座、褐紅木瓦圓錐頂＋金色風向星", "正面小木門（門高 2.4 m、關著）、小圓窗；背面也要有窗與木紋"],
    replaces: {}, shadow: true, farDistance: 55,
    note: "2026-11-29 使用者核准新增；位置在倉庫外側（西南，方位 216°、r 42），不擋道路、建築入口與傳送門（單元測試檢查）",
  },
  {
    id: "VL-LM07", name: "童話風車（旋轉葉片）", category: "landmark", status: "tripo", priority: "P2",
    stem: "vl_lm07_windmillblades", raw: "Starwish_Village_LM07_WindmillBlades_RAW.glb",
    size: { w: 9.2, d: 0.6, h: 9.2 }, fit: "height", pivot: "center",
    facing: "葉片正面＝ +Z（與風車本體同向）；原點＝轉軸中心（包圍盒中心）",
    placements: [{ x: V3_WINDMILL.hubX, z: V3_WINDMILL.hubZ, y: V3_WINDMILL.hubY, yaw: V3_WINDMILL.yaw, tag: "windmillBlades" }],
    collision: `無（葉片最低點離地 ${(V3_WINDMILL.hubY - 4.6).toFixed(1)} m，高於角色）`,
    budget: { hq: 600, lite: 250 }, tex: { hq: [512, 0], lite: [256, 0] },
    split: ["四片葉片＋中央軸帽（同一個 GLB，十字對稱）"],
    fx: ["程式繞前後軸慢轉（約 0.35 rad/s，每 18 秒一圈）"],
    tripo: ["直徑 9.2 m 的十字四葉片（依願景圖）：金棕木框格子＋米白帆布（帶淡粉紅格線，不透明）、中央金色軸帽", "四片完全相同且對稱（轉動時不會看出偏心）", "厚度 ≤ 0.6 m；背面也要有木框"],
    replaces: {}, shadow: true, anim: { spinZ: 0.35 },
  },
  {
    id: "VL-LM04", name: "每日委託佈告欄（N008）", category: "landmark", status: "done", priority: "P3",
    stem: "board67", raw: "N008_QuestBoard.glb（Stage 6.7 已交付）",
    size: { w: 3.2, d: 1.25, h: 3.4 }, fit: "footprint",
    facing: "正面朝廣場中心",
    placements: [{ x: r3(BOARD.x), z: r3(BOARD.z), y: 0, yaw: r3(BOARD.rot + Math.PI), tag: "board" }],
    collision: "沿用碰撞箱 3.4 × 1.3 m",
    budget: { hq: 5000, lite: 2500 }, tex: { hq: [1024, 512], lite: [512, 0] },
    split: [], fx: [], tripo: ["已是 Tripo 正式模型，V3 不重做（如需統一風格可另行提出）"],
    replaces: {}, shadow: true, note: "public/models/village-npc67/board67_{hq,lite}.glb",
  },
  {
    id: "VL-LM05", name: "出生點羅盤星（地面嵌飾）", category: "ground", status: "program", priority: "P3",
    stem: "-", raw: "-",
    size: { w: 4.4, d: 4.4, h: 0.03 }, fit: "footprint",
    facing: "北尖朝北（新角色出生點站在北尖）",
    placements: [{ x: 0, z: -14.55, y: 0, yaw: 0, tag: "compass" }],
    collision: "無",
    budget: { hq: 0, lite: 0 }, tex: { hq: [0, 0], lite: [0, 0] },
    split: [], fx: [], tripo: ["屬於廣場鋪面的一部分（程式＋貼圖），不用 Tripo；若要更換花紋，請提供 1024 貼圖設定"],
    replaces: {}, shadow: false,
  },
];

// ---------------- 傳送門與南門 ----------------
const portalAssets: V3Asset[] = [
  {
    id: "VL-PT01", name: "傳送門（圓台＋四柱＋後拱，共用）", category: "portal", status: "tripo", priority: "P1",
    stem: "vl_pt01_portal", raw: "Starwish_Village_PT01_Portal_RAW.glb",
    size: { w: 10.1, d: 10.1, h: 5.7 }, fit: "footprint",
    facing: "入口（兩根前柱之間，寬 7 m）＝模型正面 +Z，朝向村莊中心；後拱在 −Z",
    placements: PORTALS.map((p) => ({ x: r3(p.x), z: r3(p.z), y: p.floor, yaw: faceCenterYaw(p.x, p.z), tag: p.id })),
    collision: `沿用四根石柱圓形碰撞 r 0.45（離中心 ${PORTAL_R + 0.6} m，方位 ±50°、±130°）；圓台可走上（不可加高台階）`,
    budget: { hq: 3700, lite: 1400, far: 900 }, tex: { hq: [1024, 512], lite: [512, 0], far: 256 },
    split: ["圓台＋外環石＋金環＋八芒星刻紋＋四根短石柱（柱頂藍水晶星）＋後方米白石尖頂拱門（拱內留空，光面由程式做；拱頂金框藍星、兩側藍旗）（同一個 GLB；2026-11-29 依願景圖）", "未開放門的封印環另見 VL-PT02"],
    fx: ["開放：符文發光、旋轉光環、光柱（沿用 P3 Portal_fx／Portal_rune 程式網格）", "未開放：符文改暗紫、無光柱"],
    tripo: ["圓台半徑 4 m、頂面高 0.06 m（可直接走上，不能做台階）", "石柱 2.2 m 以下半徑 ≤ 0.4 m（碰撞 0.45）", "入口寬 7 m 不可有任何擋路物；後拱頂高約 5.7 m", "四座共用同一個模型（南開放、北東西封印），開放與否由程式改顏色"],
    replaces: { part: "portals", carve: { meshes: ["Portal_stone", "Portal_paving", "Portal_gold", "Portal_props", "Portal_glow"], regions: PORTALS.map((p) => ({ type: "circle" as const, x: p.x, z: p.z, r: PORTAL_R + 1.3, y0: p.floor - 0.2, y1: p.floor + 7 })) } },
    shadow: true, farDistance: 50,
  },
  {
    id: "VL-PT02", name: "傳送門封印環（未開放門）", category: "portal", status: "tripo", priority: "P2",
    stem: "vl_pt02_seal", raw: "Starwish_Village_PT02_SealRing_RAW.glb",
    size: { w: 1.0, d: 0.12, h: 1.0 }, fit: "height",
    facing: "環面＝正面 +Z，朝向村莊",
    placements: PORTALS.filter((p) => !p.open).map((p) => {
      const out = polar(p.bearing, (PORTAL_R + 0.6) * Math.cos(rad(50)));
      return { x: r3(p.x + out.x), z: r3(p.z + out.z), y: p.floor + 3.4, yaw: faceCenterYaw(p.x, p.z), tag: p.id };
    }),
    collision: "無（掛在後拱下 3.4 m 以上）",
    budget: { hq: 600, lite: 300 }, tex: { hq: [512, 0], lite: [256, 0] },
    split: ["金色封印環＋兩條斜拉金鍊"], fx: ["暗紫微光呼吸（程式）"],
    tripo: ["直徑 1 m 的金色圓環＋中央暗紫符印", "開放後由程式隱藏（不要和 PT01 黏在一起）"],
    replaces: {}, shadow: false, note: "舊封印環隨 VL-PT01 一起挖除",
  },
  {
    id: "VL-PT03", name: "南門拱門", category: "portal", status: "tripo", priority: "P1",
    stem: "vl_pt03_southgate", raw: "Starwish_Village_PT03_SouthGate_RAW.glb",
    size: { w: 10.4, d: 1.4, h: 7.0 }, fit: "box",
    facing: "正面 +Z 朝南（從南方傳送門走進村莊時看到的那面）；背面朝村莊也要完整",
    placements: [{ x: 0, z: SOUTH_GATE.z, y: 0, yaw: Math.PI, tag: "southGate" }],
    collision: `沿用兩根門柱圓形碰撞 r 0.6（x ±${SOUTH_GATE.halfW}）；門下淨空寬 ≥ 8 m、高 ≥ 5.85 m`,
    budget: { hq: 4000, lite: 1500 }, tex: { hq: [1024, 512], lite: [512, 0] },
    split: ["兩根門柱＋橫樑＋中央拱形冠＋金星（同一個 GLB）"], fx: ["拱冠金星微光（可選）"],
    tripo: ["門柱中心距 9.2 m、柱半徑 ≤ 0.55 m", "橫樑底 ≥ 5.85 m（不擋鏡頭與角色）", "兩面都要有雕飾（自由環繞鏡頭）"],
    replaces: { part: "portals", carve: { meshes: ["Portal_stone", "Portal_gold", "Portal_props", "Portal_glow"], regions: [{ type: "box", x: 0, z: SOUTH_GATE.z, hw: SOUTH_GATE.halfW + 1.2, hd: 1.0, rot: 0, y0: -0.2, y1: 8 }] } },
    shadow: true,
  },
];

// ---------------- 村莊邊界：樹籬、高台擋土牆、石階 ----------------
const HEDGE_N = 80;
const HEDGE_R = 51.2;
const hedgeLen = Math.round((2 * Math.PI * HEDGE_R / HEDGE_N + 0.08) * 10) / 10;
const GAP_DEG = (Math.asin(STAIR_WIDTH / 2 / PLATFORM.r0) * 180) / Math.PI;
/** 高台正面擋土牆：281°→44°，石階兩側各留 GAP */
export function platformWallSpans(): [number, number][] {
  const cuts = [...STAIRS].map((s) => (s < PLATFORM.from ? s + 360 : s)).sort((a, b) => a - b);
  const spans: [number, number][] = [];
  let a = PLATFORM.from;
  for (const s of cuts) {
    spans.push([a, s - GAP_DEG]);
    a = s + GAP_DEG;
  }
  spans.push([a, PLATFORM.to + 360]);
  return spans.filter(([x, y]) => y - x > 0.5);
}
const frontWall: V3Placement[] = [];
for (const [a0, a1] of platformWallSpans()) {
  const len = rad(a1 - a0) * PLATFORM.r0;
  // 段數：讓每段長度最接近 3.6 m（比例誤差最小）
  let n = 1;
  for (let k = 2; k <= 8; k++) if (Math.abs(Math.log(len / k / 3.6)) < Math.abs(Math.log(len / n / 3.6))) n = k;
  for (let k = 0; k < n; k++) {
    const b = a0 + ((a1 - a0) * (k + 0.5)) / n;
    frontWall.push(at(b % 360, PLATFORM.r0 + 0.2, 0, undefined, `wall@${Math.round(b % 360)}`, { w: r3(len / n), d: 0.6, h: 2.05 }));
  }
}
const outerWall: V3Placement[] = [];
{
  const a0 = PLATFORM.from;
  const a1 = PLATFORM.to + 360;
  const len = rad(a1 - a0) * PLATFORM.r1;
  const n = Math.round(len / 6);
  for (let k = 0; k < n; k++) {
    const b = (a0 + ((a1 - a0) * (k + 0.5)) / n) % 360;
    const p = polar(b, PLATFORM.r1 + 0.25);
    outerWall.push({ x: r3(p.x), z: r3(p.z), y: 0, yaw: faceOutYaw(p.x, p.z), tag: `outer@${Math.round(b)}`, size: { w: r3(len / n), d: 0.5, h: 2.05 } });
  }
  for (const [b, side] of [[PLATFORM.from, -1], [PLATFORM.to, 1]] as const) {
    const L = PLATFORM.r1 - PLATFORM.r0;
    const m = Math.round(L / 6);
    for (let k = 0; k < m; k++) {
      const r = PLATFORM.r0 + (L * (k + 0.5)) / m;
      const p = polar(b, r);
      const out = polar(b + side * 90, 1);
      outerWall.push({ x: r3(p.x + out.x * 0.25), z: r3(p.z + out.z * 0.25), y: 0, yaw: r3(Math.atan2(out.x, out.z)), tag: `end${side > 0 ? "E" : "W"}@${Math.round(r)}`, size: { w: r3(L / m), d: 0.5, h: 2.05 } });
    }
  }
}
const WALL_BEDS: [number, number][] = [[281.5, 287.5], [307.0, 322.5], [341.5, 350.5], [9.5, 16.5], [35.5, 43.5]];
const LAMP_BEDS: [number, number][] = [[71.5, 78.5], [108.5, 115.5], [136.5, 143.5], [221.5, 228.5], [253.0, 259.0]];
const wallPlanters: V3Placement[] = [];
for (const [a0, a1] of WALL_BEDS) {
  const len = rad(a1 - a0) * 22.7;
  const n = Math.max(1, Math.round(len / 1.2));
  for (let k = 0; k < n; k++) wallPlanters.push(at((a0 + ((a1 - a0) * (k + 0.5)) / n) % 360, 22.67, 0, undefined, `planter@${a0}`, { w: r3(len / n), d: 0.6, h: 0.4 }));
}
const stairLamps: V3Placement[] = [];
for (const s of STAIRS) for (const sg of [-1, 1]) stairLamps.push(at((s + sg * (GAP_DEG + 2.4) + 360) % 360, PLATFORM.r0 - 0.12, 1.05, undefined, `stair${s}${sg > 0 ? "R" : "L"}`));

const boundaryAssets: V3Asset[] = [
  {
    id: "VL-WL01", name: "村莊邊界牆段（米白矮石牆＋樹籬＋藤蔓花草）", category: "boundary", status: "tripo", priority: "P2",
    stem: "vl_wl01_boundary", raw: "Starwish_Village_WL01_BoundaryWall_RAW.glb",
    size: { w: hedgeLen, d: 1.4, h: 1.35 }, fit: "box",
    facing: "長邊沿 X；正面 +Z 朝村莊內側（矮石牆在前、樹籬在後）",
    placements: Array.from({ length: HEDGE_N }, (_, k) => at(((k + 0.5) * 360) / HEDGE_N, HEDGE_R, 0, undefined, `wall${k}`)),
    collision: "沒有實體碰撞：可行走範圍 r 50 由 layout.ts 限制（牆段在 r 50.5～51.9，原樹籬位置）",
    budget: { hq: 190, lite: 80 }, tex: { hq: [512, 0], lite: [256, 0] },
    split: ["一段牆：前方米白矮石牆（高約 0.7 m、圓潤壓頂石）＋後方樹籬（高約 1.3 m）＋石牆上垂掛的藤蔓與小花（同一個 GLB）"], fx: [],
    tripo: [`長約 ${hedgeLen} m、厚 1.4 m、總高 1.35 m；兩端切平可無縫相接（80 段排成半徑 51.2 m 的圓）`, "矮石牆是開放、溫馨的新手村感覺：米白圓石、不做城牆垛口", "面數很低（190 面）：80 段實例化，只有 1 次繪製", "外側（背面）也要有樹籬葉子（鏡頭會從外圍緩坡看到）"],
    replaces: { part: "env", carve: { meshes: ["Env_props"], regions: [{ type: "ring", r0: 50.45, r1: 51.95, y0: -0.3, y1: 1.6 }] } },
    shadow: false,
  },
  {
    id: "VL-WL06", name: "村莊邊界石柱（柱頂星形石雕）", category: "boundary", status: "tripo", priority: "P2",
    stem: "vl_wl06_wallpillar", raw: "Starwish_Village_WL06_BoundaryPillar_RAW.glb",
    size: { w: 0.6, d: 0.6, h: 1.5 }, fit: "height",
    facing: "正面 +Z 朝村莊內側",
    placements: Array.from({ length: HEDGE_N / 4 }, (_, k) => at((k * 4 * 360) / HEDGE_N, HEDGE_R - 0.25, 0, undefined, `pillar${k}`)),
    collision: "無（在可行走範圍外）",
    budget: { hq: 200, lite: 80 }, tex: { hq: [256, 0], lite: [128, 0] },
    split: ["米白石柱＋柱頂金色或石雕八芒星"], fx: [],
    tripo: ["每 4 段牆一根（共 20 根），蓋住牆段接縫；柱頂藍色水晶八芒星＋淺金托座（依願景圖）", "與 VL-WL01 同一套石材"],
    replaces: {}, shadow: false,
  },
  {
    id: "VL-WL02", name: "高台正面擋土牆模組", category: "boundary", status: "tripo", priority: "P2",
    stem: "vl_wl02_platwall", raw: "Starwish_Village_WL02_PlatformWall_RAW.glb",
    size: { w: 3.6, d: 0.6, h: 2.05 }, fit: "box",
    facing: "牆面＝正面 +Z，朝向廣場（噴泉）；頂面與高台地面同高 2.0 m",
    placements: frontWall,
    collision: "沿用 layout.ts 高度差（高台邊緣 2 m 落差擋人；只能走石階）",
    budget: { hq: 700, lite: 280 }, tex: { hq: [512, 256], lite: [256, 0] },
    split: ["一跨牆段：基腳、牆身、壓頂石、兩側壁柱、中央星形圓章（隔跨出現由程式決定，可做在模組上）"], fx: [],
    tripo: ["寬 3.6 m 為基準（遊戲依每段長度 2.6～4.5 m 伸縮；壁柱放在兩端、中央圖案不要太寬，伸縮後才不會變形）", "壓頂石頂面 2.03 m、外推 0.45 m", "背面不會被看到（貼著高台），可簡化"],
    replaces: { part: "platform", carve: { meshes: ["Platform_stone", "Platform_gold"], regions: platformWallSpans().map(([a0, a1]) => ({ type: "ring" as const, r0: 22.8, r1: 23.55, a0: a0 % 360, a1: a1 % 360, y0: -0.2, y1: 2.2 })) } },
    shadow: true, note: "VL-WL05 石階壁燈請與本模組同批交付（壁燈底座在牆面上）",
  },
  {
    id: "VL-WL03", name: "高台外緣與兩端擋土牆模組", category: "boundary", status: "tripo", priority: "P3",
    stem: "vl_wl03_outerwall", raw: "Starwish_Village_WL03_OuterWall_RAW.glb",
    size: { w: 6.0, d: 0.5, h: 2.05 }, fit: "box",
    facing: "牆面＝正面 +Z，朝外（高台下方的草地）",
    placements: outerWall,
    collision: "沿用 layout.ts 高度差",
    budget: { hq: 200, lite: 80 }, tex: { hq: [512, 0], lite: [256, 0] },
    split: ["素面石牆段（壓頂石＋基腳）"], fx: [],
    tripo: ["比 WL02 樸素（主要從遠處、外側看到）", "寬 6 m 基準，遊戲伸縮 ±12%"],
    replaces: { part: "platform", carve: { meshes: ["Platform_stone"], regions: [{ type: "ring", r0: 48.6, r1: 49.6, a0: PLATFORM.from, a1: PLATFORM.to, y0: -0.2, y1: 2.2 }] } },
    shadow: false,
  },
  {
    id: "VL-WL04", name: "高台石階（10 階）", category: "boundary", status: "tripo", priority: "P2",
    stem: "vl_wl04_stairs", raw: "Starwish_Village_WL04_Stairs_RAW.glb",
    size: { w: STAIR_WIDTH + 0.6, d: PLATFORM.r0 - STAIR_FROM, h: 2.0 }, fit: "box",
    facing: "最低一階＝正面 +Z，朝向廣場；往 −Z 上升到高台",
    placements: STAIRS.map((s) => at(s, (STAIR_FROM + PLATFORM.r0) / 2, 0, undefined, `stairs${s}`)),
    collision: "沿用 layout.ts 斜坡高度（10 階、每階 0.5 m 深、0.2 m 高）；兩側斜向側石 0.3 m 寬",
    budget: { hq: 1800, lite: 700 }, tex: { hq: [512, 256], lite: [256, 0] },
    split: ["10 階石階＋兩側斜向側石（同一個 GLB）"], fx: [],
    tripo: ["可走寬度 6 m（側石在 6 m 外），長 5 m、總高 2 m", "每階踏面要平（角色腳步沿用遊戲斜坡），誤差 ≤ 0.05 m", "踢面朝廣場，前緣淺色收邊"],
    replaces: { part: "platform", carve: { meshes: ["Platform_stone", "Platform_gold", "Platform_paving"], regions: STAIRS.map((s) => { const c = polar(s, (STAIR_FROM + PLATFORM.r0) / 2); return { type: "box" as const, x: c.x, z: c.z, hw: STAIR_WIDTH / 2 + 0.45, hd: (PLATFORM.r0 - STAIR_FROM) / 2 + 0.02, rot: rad(s), y0: -0.3, y1: 2.4 }; }) } },
    shadow: true,
  },
  {
    id: "VL-WL05", name: "石階水晶壁燈", category: "boundary", status: "tripo", priority: "P2",
    stem: "vl_wl05_walllamp", raw: "Starwish_Village_WL05_StairWallLamp_RAW.glb",
    size: { w: 0.34, d: 0.34, h: 0.85 }, fit: "height",
    facing: "燈頭朝 +Z（廣場）；背面貼牆",
    placements: stairLamps,
    collision: "無（掛在牆面 1.05 m 以上）",
    budget: { hq: 250, lite: 120 }, tex: { hq: [256, 0], lite: [128, 0] },
    split: ["牆面石托＋金色燈座＋藍色水晶"], fx: ["水晶自發光、夜間光暈（程式）"],
    tripo: ["水晶不要做成透明材質（遊戲用自發光）"],
    replaces: { part: "platform", carve: { meshes: ["Platform_glow", "Platform_gold"], regions: stairLamps.map((p) => ({ type: "circle" as const, x: p.x, z: p.z, r: 0.45, y0: 0.9, y1: 2.0 })) } },
    shadow: false,
  },
];

// ---------------- 植物 ----------------
const treeSel = (kind: "round" | "pine" | "cherry") => (t: (typeof TREE_SPOTS_HQ)[number]): boolean =>
  kind === "cherry" ? isCherrySpot(t) : t.kind === kind && !isCherrySpot(t);
const treePl = (kind: "round" | "pine" | "cherry"): V3Placement[] =>
  TREE_SPOTS_HQ.filter(treeSel(kind)).map((t, i) => ({ x: t.x, z: t.z, y: t.y, yaw: r3(hash01(t.x, t.z) * Math.PI * 2), tag: `${kind}${i}`, size: kind !== "pine" ? { w: r3(3.2 * t.scale), d: r3(3.2 * t.scale), h: r3(4.75 * t.scale) } : { w: r3(2.4 * t.scale), d: r3(2.4 * t.scale), h: r3(4.3 * t.scale) } }));
const lampBeds: V3Placement[] = LAMP_BEDS.map(([a0, a1]) => at((a0 + a1) / 2, 19.7, 0, undefined, `bed@${a0}`, { w: r3(2 * 19.7 * Math.sin(rad((a1 - a0) / 2))), d: 1.4, h: 0.35 }));

const vegetationAssets: V3Asset[] = [
  {
    id: "VL-VG01", name: "圓頂闊葉樹", category: "vegetation", status: "tripo", priority: "P2",
    stem: "vl_vg01_roundtree", raw: "Starwish_Village_VG01_RoundTree_RAW.glb",
    size: { w: 3.2, d: 3.2, h: 4.75 }, fit: "height",
    facing: "無方向（遊戲隨機轉向）；原點在樹幹底部中心",
    placements: treePl("round"),
    collision: "無（全部在可行走範圍 r 50 外）",
    budget: { hq: 540, lite: 175, far: 100 }, tex: { hq: [512, 0], lite: [256, 0], far: 128 },
    split: ["樹幹＋多層圓潤葉團（同一個 GLB）"], fx: ["樹冠微風擺動（頂點動畫，可選）"],
    tripo: ["日系圓潤葉團、偏暖綠，葉團底部略暗", "面數極低（540 面）：實例化", "高度以 4.75 m 為基準，遊戲依位置縮放 0.85～1.7 倍", "2026-11-29：約 1/5 位置改種櫻花樹 VL-VG07（同一輪廓與尺寸）"],
    replaces: { part: "env", carve: { meshes: ["Env_props"], regions: [{ type: "trees", kind: "round", variant: "plain" }] } },
    shadow: true, farDistance: 40,
    note: `Lite 畫質只放 ${TREE_SPOTS_LITE.filter((t) => t.kind === "round").length} 棵（同 P3 Lite 的數量）`,
  },
  {
    id: "VL-VG07", name: "粉紅櫻花樹", category: "vegetation", status: "tripo", priority: "P2",
    stem: "vl_vg07_cherrytree", raw: "Starwish_Village_VG07_CherryTree_RAW.glb",
    size: { w: 3.2, d: 3.2, h: 4.75 }, fit: "height",
    facing: "無方向（遊戲隨機轉向）；原點在樹幹底部中心",
    placements: treePl("cherry"),
    collision: "無（全部在可行走範圍 r 50 外；使用原圓頂樹位置，不新增位置）",
    budget: { hq: 540, lite: 175, far: 100 }, tex: { hq: [512, 0], lite: [256, 0], far: 128 },
    split: ["樹幹＋多層圓潤粉紅花團（同一個 GLB；可重複使用的單一模型）"],
    fx: ["不加即時花瓣粒子（使用者要求不大量增加粒子）；樹冠微風擺動（頂點動畫，可選）"],
    tripo: ["日系精緻奇幻櫻花樹：深褐彎曲樹幹、圓潤蓬鬆的粉紅花團（淺粉到桃粉漸層），花團間少量嫩綠葉", "輪廓與圓頂闊葉樹相同大小（寬 3.2、高 4.75 m），面數 540", "花瓣不做成散落薄片或透明貼圖，用實心花團表現"],
    replaces: { part: "env", carve: { meshes: ["Env_props"], regions: [{ type: "trees", kind: "round", variant: "cherry" }] } },
    shadow: true, farDistance: 40,
    note: "2026-11-29 使用者核准新增；位置＝外圍圓頂樹中約 1/5（避開四座傳送門方位 ±15°），HQ 與 Lite 規則相同",
  },
  {
    id: "VL-VG02", name: "針葉樹", category: "vegetation", status: "tripo", priority: "P2",
    stem: "vl_vg02_pinetree", raw: "Starwish_Village_VG02_PineTree_RAW.glb",
    size: { w: 2.4, d: 2.4, h: 4.3 }, fit: "height",
    facing: "無方向（遊戲隨機轉向）；原點在樹幹底部中心",
    placements: treePl("pine"),
    collision: "無（全部在可行走範圍外）",
    budget: { hq: 440, lite: 150, far: 90 }, tex: { hq: [512, 0], lite: [256, 0], far: 128 },
    split: ["樹幹＋三層針葉"], fx: [],
    tripo: ["三層圓錐針葉，邊緣略圓（不要寫實尖刺）", "高度以 4.3 m 為基準"],
    replaces: { part: "env", carve: { meshes: ["Env_props"], regions: [{ type: "trees", kind: "pine" }] } },
    shadow: true, farDistance: 40,
  },
  {
    id: "VL-VG03", name: "燈後弧形花圃", category: "vegetation", status: "tripo", priority: "P2",
    stem: "vl_vg03_flowerbed", raw: "Starwish_Village_VG03_FlowerBed_RAW.glb",
    size: { w: 2.4, d: 1.4, h: 0.35 }, fit: "box",
    facing: "長邊沿 X；正面 +Z 朝廣場",
    placements: lampBeds,
    collision: "無（在環形廣場外緣 r 19～20.4，不在主要動線上）",
    budget: { hq: 500, lite: 200 }, tex: { hq: [512, 0], lite: [256, 0] },
    split: ["石緣花槽＋土＋葉團＋小花（同一個 GLB）"], fx: [],
    tripo: ["石緣高 0.18 m、花高 ≤ 0.35 m", "遊戲依每座長度（2.1～2.4 m）伸縮"],
    replaces: { part: "plaza", carve: { meshes: ["Plaza_props"], regions: LAMP_BEDS.map(([a0, a1]) => ({ type: "ring" as const, r0: 18.9, r1: 20.5, a0: a0 - 0.3, a1: a1 + 0.3, y0: -0.1, y1: 0.7 })) } },
    shadow: false,
  },
  {
    id: "VL-VG04", name: "高台牆腳花槽", category: "vegetation", status: "tripo", priority: "P3",
    stem: "vl_vg04_planter", raw: "Starwish_Village_VG04_WallPlanter_RAW.glb",
    size: { w: 1.2, d: 0.6, h: 0.4 }, fit: "box",
    facing: "長邊沿 X；正面 +Z 朝廣場、背面貼高台牆",
    placements: wallPlanters,
    collision: "無",
    budget: { hq: 250, lite: 100 }, tex: { hq: [256, 0], lite: [128, 0] },
    split: ["石緣花槽＋花"], fx: [],
    tripo: ["1.2 m 一段可接續，遊戲依每段長度伸縮"],
    replaces: { part: "plaza", carve: { meshes: ["Plaza_props"], regions: WALL_BEDS.map(([a0, a1]) => ({ type: "ring" as const, r0: 22.3, r1: 22.99, a0: a0 % 360, a1: a1 % 360, y0: -0.1, y1: 0.6 })) } },
    shadow: false,
  },
  {
    id: "VL-VG05", name: "門口花盆（共用）", category: "vegetation", status: "tripo", priority: "P3",
    stem: "vl_vg05_flowerpot", raw: "Starwish_Village_VG05_FlowerPot_RAW.glb",
    size: { w: 0.5, d: 0.5, h: 0.6 }, fit: "height",
    facing: "無方向",
    placements: (["sword", "knight", "church"] as const).flatMap((id) => [-1, 1].map((sd) => bldSlot(id, sd * (DOOR_W[id] / 2 + 0.55), 0.35, 0, `_pot${sd}`))),
    countNote: "6 個（劍士、騎士、教堂門口兩側）；該建築正式模型到貨後才擺放，若模型已含花盆則刪除該處",
    collision: "無（在建築碰撞箱內）",
    budget: { hq: 220, lite: 90 }, tex: { hq: [256, 0], lite: [128, 0] },
    split: ["陶盆＋葉＋花"], fx: [], tripo: ["赤陶花盆、粉紅／黃小花"],
    replaces: {}, shadow: false,
  },
  {
    id: "VL-VG06", name: "草叢與小花（地面點綴）", category: "vegetation", status: "program", priority: "P3",
    stem: "-", raw: "-",
    size: { w: 0.4, d: 0.4, h: 0.32 }, fit: "height", facing: "無方向",
    placements: [], countNote: "依畫質：高 ≥ 1,200 叢、中 ≥ 700、低 ≥ 300（villageArt66.ts 實例化，各 1 次繪製）",
    collision: "無", budget: { hq: 0, lite: 0 }, tex: { hq: [0, 0], lite: [0, 0] },
    split: [], fx: ["隨風擺動（程式）"], tripo: ["不用 Tripo（數量太多）；如需新花種，請提供 256 貼圖設定"],
    replaces: {}, shadow: false,
  },
];

// ---------------- 街道設施 ----------------
const lamps = CIRCLE_COLLIDERS.filter((c) => c.kind === "lamp");
const benches = CIRCLE_COLLIDERS.filter((c) => c.kind === "bench");
const clamps = CIRCLE_COLLIDERS.filter((c) => c.kind === "crystalLamp");
const plazaMeshes = ["Plaza_props", "Plaza_gold", "Plaza_glass", "Plaza_banner", "Plaza_contact"];
const streetAssets: V3Asset[] = [
  {
    id: "VL-PR01", name: "路燈（星願旗＋吊籃花）", category: "street", status: "tripo", priority: "P1",
    stem: "vl_pr01_streetlamp", raw: "Starwish_Village_PR01_StreetLamp_RAW.glb",
    size: { w: 0.8, d: 1.0, h: 3.8 }, fit: "height",
    facing: "吊籃花＝正面 +Z，朝廣場；旗幟在背面（朝外）",
    placements: lamps.map((c) => ({ x: r3(c.x), z: r3(c.z), y: 0, yaw: faceCenterYaw(c.x, c.z), tag: "lamp" })),
    collision: "沿用圓形碰撞 r 0.3（燈柱）",
    budget: { hq: 900, lite: 350 }, tex: { hq: [512, 256], lite: [256, 0] },
    split: ["石座＋鐵燈柱＋方形燈籠＋旗臂與星願旗＋吊籃花（同一個 GLB）"], fx: ["燈籠玻璃自發光、夜間光暈（程式）", "旗幟擺動（頂點動畫，可選）"],
    tripo: ["高 3.8 m；燈柱 1.6 m 以下半徑 ≤ 0.28 m", "旗幟：深藍底金星（星願物語圖騰）"],
    replaces: { part: "plaza", carve: { meshes: plazaMeshes, regions: lamps.map((c) => ({ type: "circle" as const, x: c.x, z: c.z, r: 0.72, y0: -0.1, y1: 4.2 })) } },
    shadow: true,
  },
  {
    id: "VL-PR02", name: "水晶燈座（噴泉步道）", category: "street", status: "tripo", priority: "P1",
    stem: "vl_pr02_crystallamp", raw: "Starwish_Village_PR02_CrystalLamp_RAW.glb",
    size: { w: 0.84, d: 0.84, h: 1.66 }, fit: "height",
    facing: "對稱", placements: clamps.map((c) => ({ x: r3(c.x), z: r3(c.z), y: 0, yaw: faceCenterYaw(c.x, c.z), tag: "crystalLamp" })),
    collision: "沿用圓形碰撞 r 0.45",
    budget: { hq: 700, lite: 300 }, tex: { hq: [512, 0], lite: [256, 0] },
    split: ["石座＋金環＋四支金爪＋藍色水晶"], fx: ["水晶自發光與光暈（程式）"],
    tripo: ["底座直徑 0.84 m；水晶與噴泉星晶同色系"],
    replaces: { part: "plaza", carve: { meshes: plazaMeshes, regions: clamps.map((c) => ({ type: "circle" as const, x: c.x, z: c.z, r: 0.55, y0: -0.1, y1: 1.9 })) } },
    shadow: true,
  },
  {
    id: "VL-PR03", name: "長椅", category: "street", status: "tripo", priority: "P1",
    stem: "vl_pr03_bench", raw: "Starwish_Village_PR03_Bench_RAW.glb",
    size: { w: 1.6, d: 0.55, h: 0.98 }, fit: "footprint",
    facing: "座面朝前＝正面 +Z，朝噴泉；椅背在 −Z",
    placements: benches.map((c) => ({ x: r3(c.x), z: r3(c.z), y: 0, yaw: faceCenterYaw(c.x, c.z), tag: "bench" })),
    collision: "沿用圓形碰撞 r 0.55",
    budget: { hq: 450, lite: 180 }, tex: { hq: [512, 0], lite: [256, 0] },
    split: ["石腳＋木座板＋木椅背＋鐵扶手＋椅背金星"], fx: [],
    tripo: ["長 1.6 m、座高 0.45 m"],
    replaces: { part: "plaza", carve: { meshes: plazaMeshes, regions: benches.map((c) => ({ type: "box" as const, x: c.x, z: c.z, hw: 0.9, hd: 0.35, rot: Math.atan2(c.x, c.z), y0: -0.1, y1: 1.1 })) } },
    shadow: true,
  },
  {
    id: "VL-PR04", name: "建築壁掛提燈（共用）", category: "street", status: "tripo", priority: "P3",
    stem: "vl_pr04_walllantern", raw: "Starwish_Village_PR04_WallLantern_RAW.glb",
    size: { w: 0.3, d: 0.4, h: 0.6 }, fit: "height", facing: "燈罩朝 +Z（背面貼牆）",
    placements: ([["sword", 2], ["knight", 2], ["mage", 2], ["church", 1], ["smith", 1], ["warehouse", 2], ["guild", 2]] as const).flatMap(([id, n]) => (n === 1 ? [1] : [-1, 1]).map((sd) => bldSlot(id, sd * (DOOR_W[id] / 2 + 0.4), 0.18, DOOR_H[id] - 0.45, `_lantern${sd}`))),
    countNote: "12 個（劍士 2、騎士 2、法師 2、教堂 1、鐵匠 1、倉庫 2、商會 2；門兩側、離建築地面約 2.2～2.5 m）；該建築正式模型到貨後才擺放，若模型已含壁燈則刪除該處",
    collision: "無", budget: { hq: 160, lite: 70 }, tex: { hq: [256, 0], lite: [128, 0] },
    split: ["鐵板＋支臂＋燈帽＋發光燈罩"], fx: ["燈罩自發光（程式）"], tripo: ["燈罩不要透明"],
    replaces: {}, shadow: false,
  },
  {
    id: "VL-PR05", name: "路標", category: "street", status: "tripo", priority: "P2",
    stem: "vl_pr05_signpost", raw: "Starwish_Village_PR05_Signpost_RAW.glb",
    size: { w: 0.9, d: 0.4, h: 2.4 }, fit: "height", facing: "主木牌正面 +Z（朝來往的玩家）",
    placements: V3_SIGNPOSTS.map((g) => ({ x: g.x, z: g.z, y: 0, yaw: r3(g.yaw), tag: g.id })),
    collision: "新增圓形碰撞 r 0.25（layout.ts V3_SIGNPOSTS；正式模型整合時啟用）", budget: { hq: 400, lite: 150 }, tex: { hq: [256, 0], lite: [128, 0] },
    split: ["木柱＋2～4 片箭頭木牌（可換文字貼圖）"], fx: [], tripo: ["木牌留白（文字用遊戲貼圖），不要在模型上寫字"],
    replaces: {}, shadow: true,
  },
];

// ---------------- 貨物與市集 ----------------
const cargoAssets: V3Asset[] = [
  {
    id: "VL-CG01", name: "木桶", en: "Barrel", size: { w: 0.7, d: 0.7, h: 0.8 }, budget: { hq: 160, lite: 70 }, count: "5 個（倉庫門前 2、鐵匠門右 2、商會 1）",
    slots: [bldSlot("warehouse", -2.3, 0.5, 0, "_b1"), bldSlot("warehouse", -3.1, 0.55, 0, "_b2"), bldSlot("smith", 2.0, 0.5, 0, "_b1"), bldSlot("smith", 2.8, 0.55, 0, "_b2"), bldSlot("guild", -2.0, 0.5, 0, "_b1")],
  },
  {
    id: "VL-CG02", name: "木箱", en: "Crate", size: { w: 0.6, d: 0.6, h: 0.6 }, budget: { hq: 100, lite: 50 }, count: "8 個（倉庫 4、商會 4；含疊放）",
    slots: [bldSlot("warehouse", 2.3, 0.45, 0, "_c1"), bldSlot("warehouse", 3.0, 0.45, 0, "_c2"), bldSlot("warehouse", 2.65, 0.45, 0.6, "_c3"), bldSlot("warehouse", 3.7, 0.5, 0, "_c4"), bldSlot("guild", 2.0, 0.45, 0, "_c1"), bldSlot("guild", 2.7, 0.45, 0, "_c2"), bldSlot("guild", 2.35, 0.45, 0.6, "_c3"), bldSlot("guild", -2.8, 0.45, 0, "_c4")],
  },
  {
    id: "VL-CG03", name: "麻袋", en: "Sack", size: { w: 0.6, d: 0.55, h: 0.55 }, budget: { hq: 120, lite: 60 }, count: "5 個（倉庫 3、商會 2）",
    slots: [bldSlot("warehouse", -2.2, 0.45, 0.8, "_s1"), bldSlot("warehouse", -3.9, 0.5, 0, "_s2"), bldSlot("warehouse", 4.4, 0.5, 0, "_s3"), bldSlot("guild", 3.4, 0.5, 0, "_s1"), bldSlot("guild", -3.4, 0.5, 0, "_s2")],
  },
  {
    id: "VL-CG04", name: "藥水箱（開口木箱＋三瓶藥水）", en: "PotionCrate", size: { w: 0.8, d: 0.6, h: 0.6 }, budget: { hq: 220, lite: 100 }, count: "1 個（商會門前左側）",
    slots: [bldSlot("guild", -1.6, 0.45, 0, "_potion")],
  },
].map(
  (c): V3Asset => ({
    id: c.id, name: c.name, category: "cargo", status: "tripo", priority: "P3",
    stem: `vl_${c.id.replace("VL-", "").toLowerCase()}_${c.en.toLowerCase()}`, raw: `Starwish_Village_${c.id.replace("VL-", "")}_${c.en}_RAW.glb`,
    size: c.size, fit: "height", facing: "正面 +Z（有標誌的一面），朝廣場", placements: c.slots, countNote: `${c.count}；在建築碰撞箱內的門口位置，該建築正式模型到貨後才擺放（依實際門面微調）`,
    collision: "無（在建築碰撞箱內）", budget: c.budget, tex: { hq: [256, 0], lite: [128, 0] },
    split: [], fx: c.id === "VL-CG04" ? ["藥水瓶微發光"] : [], tripo: ["小道具面數要低；共用模型、遊戲端實例化"], replaces: {}, shadow: false,
  }),
);
const marketAssets: V3Asset[] = [
  {
    id: "VL-MK01", name: "市集攤位", category: "market", status: "tripo", priority: "P2",
    stem: "vl_mk01_stall", raw: "Starwish_Village_MK01_MarketStall_RAW.glb",
    size: { w: 2.6, d: 1.8, h: 2.6 }, fit: "footprint", facing: "攤面（顧客那一側）＝正面 +Z",
    placements: V3_MARKET_BOXES.filter((m) => m.id.startsWith("stall")).map((m) => ({ x: m.x, z: m.z, y: 0, yaw: r3(m.yaw), tag: m.id })),
    collision: "新增旋轉矩形碰撞 2.7 × 1.9 m（layout.ts V3_MARKET_BOXES；正式模型整合時啟用）", budget: { hq: 1400, lite: 550 }, tex: { hq: [512, 256], lite: [256, 0] },
    split: ["木攤架＋條紋布篷＋檯面貨品（水果籃、布匹、小飾品；同一個 GLB）"], fx: ["布篷擺動（可選）"],
    tripo: ["三座共用同一個模型（遊戲以不同朝向擺放）；若想要不同貨品，可再交 1～2 個變化版", "布篷用星願物語配色（藍白或紅白條紋＋金邊）", "攤位後方也要有木架與布篷背面"],
    replaces: {}, shadow: true,
  },
  {
    id: "VL-CG05", name: "木製推車", category: "market", status: "tripo", priority: "P2",
    stem: "vl_cg05_cart", raw: "Starwish_Village_CG05_Cart_RAW.glb",
    size: { w: 1.4, d: 2.4, h: 1.3 }, fit: "footprint", facing: "車把朝 +Z",
    placements: V3_MARKET_BOXES.filter((m) => m.id.startsWith("cart")).map((m) => ({ x: m.x, z: m.z, y: 0, yaw: r3(m.yaw), tag: m.id })),
    collision: "新增旋轉矩形碰撞 1.5 × 2.5 m（layout.ts V3_MARKET_BOXES；正式模型整合時啟用）", budget: { hq: 1000, lite: 400 }, tex: { hq: [512, 0], lite: [256, 0] },
    split: ["木製兩輪推車＋車上貨物"], fx: [], tripo: ["輪子是靜態（不轉動）"], replaces: {}, shadow: true,
  },
];

// ---------------- 地面、地形、天空（程式＋貼圖） ----------------
const groundAssets: V3Asset[] = [
  ["VL-GR01", "中央廣場鋪面（r 18 環形＋金色嵌線）", "Plaza_paving：石板＋灰縫＋金線；貼圖 ashlar（可提供新石板貼圖設定 1024）", "1 片"],
  ["VL-GR02", "四條放射主路（寬 6 m、r 18～40）", "與廣場同材質；可提供道路石板貼圖設定", "4 條"],
  ["VL-GR03", "高台鋪面（r 23～49）", "Platform_paving；石階頂星形嵌飾", "1 片"],
  ["VL-GR04", "草地地面", "GrassPlugin 草地貼圖（3 m 重複）＋大範圍色塊；可提供草地貼圖設定 1024", "1 片"],
  ["VL-GR05", "外圍緩坡與遠景山丘（r 50～130）", "Env_terrain＋Env_far 低面數（山丘 22 座）；從高處與仰視檢查無破洞", "1 圈"],
  ["VL-GR06", "天空球（漸層＋雲朵）", "PH_skyDome 直徑 600 m、貼圖 1024×256；2026-11-29 已修正上下顛倒（見第五節）", "1 個"],
].map(
  ([id, name, how, cnt]): V3Asset => ({
    id: id!, name: name!, category: "ground", status: "program", priority: "P3", stem: "-", raw: "-",
    size: { w: 0, d: 0, h: 0 }, fit: "footprint", facing: "-", placements: [], countNote: cnt!,
    collision: "沿用 layout.ts（地面高度、可行走範圍）", budget: { hq: 0, lite: 0 }, tex: { hq: [0, 0], lite: [0, 0] },
    split: [], fx: [], tripo: [`不用 Tripo：${how!}`], replaces: {}, shadow: false,
  }),
);

export const V3_ASSETS: readonly V3Asset[] = [...buildingAssets, ...landmarkAssets, ...portalAssets, ...boundaryAssets, ...vegetationAssets, ...streetAssets, ...cargoAssets, ...marketAssets, ...groundAssets];

/** 需要 Tripo 製作的資產（不含已完成、程式、選配） */
export const V3_TRIPO_ASSETS: readonly V3Asset[] = V3_ASSETS.filter((a) => a.status === "tripo");

/** 某資產在某畫質的總面數（實例全部計入） */
export function v3AssetTris(a: V3Asset, q: "hq" | "lite"): number {
  const n = a.placements.length;
  return (q === "hq" ? a.budget.hq : a.budget.lite) * n;
}

/** 遊戲用檔名 */
export function v3File(a: V3Asset, q: "hq" | "lite" | "far"): string {
  return `${a.stem}_${q}.glb`;
}

/** 依畫質取擺放位置：樹在 Lite 畫質用 P3 Lite 的 64 棵位置（Lite 環境模型本來就只有 64 棵） */
export function v3PlacementsFor(a: V3Asset, lite: boolean): readonly V3Placement[] {
  if (!lite || (a.id !== "VL-VG01" && a.id !== "VL-VG02" && a.id !== "VL-VG07")) return a.placements;
  const kind = a.id === "VL-VG01" ? "round" : a.id === "VL-VG07" ? "cherry" : "pine";
  return TREE_SPOTS_LITE.filter(treeSel(kind)).map((t, i) => ({
    x: t.x, z: t.z, y: t.y, yaw: r3(hash01(t.x, t.z) * Math.PI * 2), tag: `${kind}${i}`,
    size: kind !== "pine" ? { w: r3(3.2 * t.scale), d: r3(3.2 * t.scale), h: r3(4.75 * t.scale) } : { w: r3(2.4 * t.scale), d: r3(2.4 * t.scale), h: r3(4.3 * t.scale) },
  }));
}
