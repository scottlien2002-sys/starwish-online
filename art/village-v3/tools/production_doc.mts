/**
 * 星芽村 V3 正式製作規格（依美術願景圖）— 由資產目錄＋vision_spec.json 自動產生
 * 執行：node --experimental-strip-types art/village-v3/tools/production_doc.mts
 * 輸出：art/village-v3/Starwish_Village_V3_Production_Specs.md
 */
import { readFileSync, writeFileSync } from "node:fs";
import { V3_ASSETS, type V3Asset } from "../../../src/maps/village/v3/assetCatalog.ts";
import { BUILDINGS } from "../../../src/maps/village/layout.ts";

type Vision = { crop: string; views: string; shape: string[]; palette: string };
type Door = { h: number; w: number; type: string; base: number; range: [number, number] };
const V = JSON.parse(readFileSync("art/village-v3/data/vision_spec.json", "utf8")) as { character: { height: number }; doors: Record<string, Door>; assets: Record<string, Vision> };
const CH = V.character.height;
const f1 = (v: number): string => (Math.round(v * 100) / 100).toString();
const tripo = V3_ASSETS.filter((a) => a.status === "tripo");
const bldId: Record<string, string> = { "VL-BD01": "sword", "VL-BD02": "knight", "VL-BD03": "mage", "VL-BD04": "church", "VL-BD05": "circus", "VL-BD06": "smith", "VL-BD07": "guild", "VL-BD08": "warehouse" };

const L: string[] = [];
L.push("# 星芽村 V3 正式製作規格（依美術願景圖）");
L.push("");
L.push("由 `art/village-v3/tools/production_doc.mts` 自動產生；尺寸、朝向、碰撞、LOD、檔名來自 `src/maps/village/v3/assetCatalog.ts`，造型要求來自 `art/village-v3/data/vision_spec.json`。");
L.push("願景圖：`art/village-v3/ref/vision/village_vision_v3_full.png`（使用者 2026-11-29 提供）；每項資產的願景圖剪裁在同一資料夾。");
L.push("");
L.push("## 1. 門高與門寬（正式角色 1.25 m 比例對照）");
L.push("");
L.push("| 建築 | 占地 m | 平台高 m | 簷高 m | 總高 m | 門型 | 門高 m（容許） | 門寬 m | 門高／角色 | 門寬／角色肩寬 0.5 m | 門高／簷高 |");
L.push("|---|---|---|---|---|---|---|---|---|---|---|");
for (const [id, d] of Object.entries(V.doors)) {
  const b = BUILDINGS.find((x) => x.id === bldId[id])!;
  const fp = b.shape === "tent" ? `Ø${b.w}` : `${b.w}×${b.d}`;
  L.push(`| ${id} ${b.name} | ${fp} | ${b.floor} | ${b.eave} | ${b.top} | ${d.type} | ${d.h}（${d.range[0]}～${d.range[1]}） | ${d.w} | ${f1(d.h / CH)}× | ${f1(d.w / 0.5)}× | ${Math.round((d.h / b.eave) * 100)}% |`);
}
L.push("");
L.push("- 門底＝建築地面（劍士、騎士、法師在 2 m 高台上，門底就是高台面）。門都是關著的裝飾門，不可進入；碰撞沿用 layout.ts 建築矩形。");
L.push("- 比例原則：門高約角色 2.1～2.6 倍（Q 版角色頭大，門太矮會像玩具屋、太高會讓角色顯得太小）；窗台約 1 m、欄杆約 0.9 m。");
L.push("- 建模圖請在其中一張比例圖畫一個 1.25 m 的人形剪影站在門旁（只用於比例，不要出現在其他視角圖）。");
L.push("");
L.push("## 2. 六大職業據點辨識（依願景圖）");
L.push("");
L.push("| 職業 | 建築 | 屋頂主色 | 輪廓 | 團徽 | 招牌物件 |");
L.push("|---|---|---|---|---|---|");
L.push("| 劍士 | VL-BD01 劍士軍團 | 亮紅瓦 | 半木構殿堂＋門廊 | 紅圓章＋白色交叉雙劍 | 門前兩座巨劍紀念碑 |");
L.push("| 騎士 | VL-BD02 騎士軍團 | 亮藍瓦 | 白石城館＋雙圓塔＋城垛 | 藍盾＋白八芒星＋金邊 | 騎士雕像、藍底金星長旗 |");
L.push("| 法師 | VL-BD03 法師軍團 | 深紫藍（帶金星） | 高圓塔＋魔女帽尖頂 | 新月＋星石圓盤 | 側面金色天球儀 |");
L.push("| 祭司 | VL-BD04 教堂 | 藍瓦 | 白石教堂＋兩側小尖塔 | 金色十字 | 大型彩色玫瑰窗 |");
L.push("| 小丑 | VL-BD05 馬戲團 | 紅白直條 | 圓形大帳篷 | 小丑臉徽章 | 三角旗串、表演鼓 |");
L.push("| 鐵匠 | VL-BD06 鐵匠鋪 | 紅褐瓦 | 石木小店＋粗石大煙囪 | 盾形牌＋銀色鐵砧 | 發光爐口、戶外鍛造台（LM03） |");
L.push("");
L.push("劍士與鐵匠都是紅系屋頂：劍士用亮紅＋白灰泥、鐵匠用紅褐＋石材與煙囪，遠看靠輪廓（門廊 vs 煙囪）區分。");
L.push("");
L.push("## 3. 資產卡（每項一個 GLB；建模圖每張只畫這一件，不與其他資產合成）");
L.push("");
const order = ["VL-LM01", "VL-LM02", "VL-BD01", "VL-BD02", "VL-BD03", "VL-BD04", "VL-BD05", "VL-BD06", "VL-LM03", "VL-BD07", "VL-BD08", "VL-PT01", "VL-PT03", "VL-PR01", "VL-PR02", "VL-PR03", "VL-WL01", "VL-WL06", "VL-MK01", "VL-CG05", "VL-PR05", "VL-PT02", "VL-WL02", "VL-WL05", "VL-WL04", "VL-WL03", "VL-LM06", "VL-LM07", "VL-VG07", "VL-VG01", "VL-VG02", "VL-VG03", "VL-VG04", "VL-VG05", "VL-PR04", "VL-CG01", "VL-CG02", "VL-CG03", "VL-CG04"];
const byId = new Map(V3_ASSETS.map((a) => [a.id, a]));
const missing = tripo.filter((a) => !order.includes(a.id)).map((a) => a.id);
if (missing.length) throw new Error(`order 缺少 ${missing.join(",")}`);
const batch = (id: string): string => (["VL-LM01", "VL-LM02"].includes(id) ? "A（最優先）" : id.startsWith("VL-BD0") && Number(id.slice(-1)) <= 6 ? "B（六大職業）" : id === "VL-LM03" ? "B（與鐵匠鋪同批）" : ["VL-BD07", "VL-BD08", "VL-PT01", "VL-PT03", "VL-PR01", "VL-PR02", "VL-PR03"].includes(id) ? "C" : ["VL-WL01", "VL-WL06", "VL-MK01", "VL-CG05", "VL-PR05", "VL-PT02", "VL-WL02", "VL-WL05", "VL-WL04", "VL-LM06", "VL-LM07", "VL-VG07"].includes(id) ? "D" : "E");
let n = 0;
for (const id of order) {
  const a = byId.get(id) as V3Asset;
  const v = V.assets[id];
  if (!v) throw new Error(`vision_spec 缺 ${id}`);
  n++;
  const cnt = a.placements.length || a.countNote || "-";
  const lod = `HQ ${a.budget.hq.toLocaleString()}／Lite ${a.budget.lite.toLocaleString()}${a.budget.far ? `／遠距 ${a.budget.far.toLocaleString()}（${a.farDistance ?? 55} m 外切換；中低畫質 0.7 倍距離）` : "（無遠距版）"}`;
  const tex = `HQ ${a.tex.hq[0]}${a.tex.hq[1] ? `＋法線 ${a.tex.hq[1]}` : ""}／Lite ${a.tex.lite[0]}${a.tex.lite[1] ? `＋法線 ${a.tex.lite[1]}` : ""}${a.tex.far ? `／遠距 ${a.tex.far}` : ""}`;
  const door = V.doors[id];
  const imgName = `${id}_${a.stem.split("_").slice(2).join("_")}_設定圖`;
  L.push(`### ${n}. ${id} ${a.name}　〔批次 ${batch(id)}・${a.priority}〕`);
  L.push("");
  L.push(`- **Tripo 原檔名**：\`${a.raw}\` → 遊戲檔 \`${a.stem}_{hq,lite${a.budget.far ? ",far" : ""}}.glb\``);
  L.push(`- **尺寸**：寬 ${a.size.w} × 深 ${a.size.d} × 高 ${a.size.h} m（貼合方式：${a.fit === "height" ? "依高度等比" : a.fit === "footprint" ? "依佔地等比" : "三軸貼合，可伸縮"}）${door ? `；門 ${door.w} × ${door.h} m（${door.type}）` : ""}`);
  L.push(`- **朝向**：${a.facing}`);
  L.push(`- **原點**：${a.pivot === "center" ? "轉軸中心（包圍盒中心）" : "底面中心（Y＝0 是地面）"}；遊戲會自動校正，但請不要附地面、草地或多餘底座`);
  L.push(`- **碰撞**：${a.collision}`);
  L.push(`- **LOD（三角面）**：${lod}；貼圖 ${tex}`);
  L.push(`- **場景數量**：${cnt}`);
  L.push(`- **願景圖參考**：\`ref/vision/${v.crop}\``);
  L.push(`- **造型要求**：`);
  for (const s of v.shape) L.push(`  - ${s}`);
  for (const s of a.tripo.filter((t) => !v.shape.includes(t))) L.push(`  - （尺寸與技術）${s}`);
  L.push(`- **主色**：${v.palette}`);
  L.push(`- **建模圖需要的視角**：${v.views}`);
  L.push(`- **程式負責（不要做進模型）**：${a.fx.length ? a.fx.join("；") : "無"}`);
  L.push("");
  L.push(`  建模圖提示詞——【圖名】${imgName}　【依據】village_vision_v3_full.png（剪裁 ${v.crop}）`);
  L.push("");
  L.push("  ```");
  L.push(`  星願物語 Starwish Online 星芽村，日系輕量卡通 MMORPG 3D 美術設定圖。只畫「${a.name}」一件，純白背景，不要地面、草地、文字、標籤或其他物件。`);
  L.push(`  視角：${v.views}，同一張圖內排列，每個視角都是同一個物件。`);
  L.push(`  造型：${v.shape.join("；")}。主色：${v.palette}。`);
  L.push(`  比例：寬 ${a.size.w} m、深 ${a.size.d} m、高 ${a.size.h} m${door ? `，門高 ${door.h} m、門寬 ${door.w} m，並在一張比例圖畫 1.25 m 人形剪影站在門旁` : ""}。`);
  L.push("  風格：柔和卡通、圓潤邊角、適度材質細節（石縫、木紋、金屬邊），均勻光照、不要強烈陰影、不要透明玻璃（窗戶與水晶用亮色）。");
  L.push("  ```");
  L.push("");
}
L.push("## 4. 程式＋貼圖項目（不用 Tripo）");
L.push("");
for (const a of V3_ASSETS.filter((x) => x.status === "program")) L.push(`- ${a.id} ${a.name}`);
L.push("");
writeFileSync("art/village-v3/Starwish_Village_V3_Production_Specs.md", L.join("\n"));
console.log(`寫出 ${n} 項 Tripo 資產卡`);
