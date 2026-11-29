// 由資產目錄產生「某一批」Tripo 資產的建模規格（Markdown）
// 用法：node --experimental-strip-types art/village-v3/tools/batch_doc.mts <輸出檔> <ID,ID,...>
import { writeFileSync } from "node:fs";
import { V3_ASSETS } from "../../../src/maps/village/v3/assetCatalog.ts";

const [out, ids] = process.argv.slice(2);
const list = ids!.split(",").map((id) => {
  const a = V3_ASSETS.find((x) => x.id === id);
  if (!a) throw new Error(`unknown ${id}`);
  return a;
});
const fitTxt = (f: string): string => (f === "height" ? "依高度等比縮放" : f === "footprint" ? "依佔地等比縮放" : "三軸貼合（模組伸縮）");
const tex = (t: [number, number]): string => `底色 ${t[0]}${t[1] ? `＋法線 ${t[1]}` : "（不帶法線）"}`;
const art = (cat: string, id: string): string =>
  cat === "building" || id === "VL-LM01" || id === "VL-PT01" || id === "VL-PT03" ? "正面、側面、背面三張獨立設定圖（建築另加屋頂俯視更好）" : "單張立體設定圖（3/4 視角）即可";
const L: string[] = [];
L.push("| # | ID | 中文名稱 | Tripo 原檔名 | 遊戲 GLB | 長×寬×高（m） | 數量 | 面數 HQ／Lite／遠距 | 貼圖 HQ／Lite |", "|---|---|---|---|---|---|---|---|---|");
list.forEach((a, i) => {
  const glb = `${a.stem}_{hq,lite${a.budget.far ? ",far" : ""}}.glb`;
  L.push(`| ${i + 1} | ${a.id} | ${a.name} | \`${a.raw}\` | \`${glb}\` | ${a.size.w} × ${a.size.d} × ${a.size.h} | ${a.placements.length} | ${a.budget.hq.toLocaleString("en")}／${a.budget.lite.toLocaleString("en")}${a.budget.far ? `／${a.budget.far.toLocaleString("en")}` : ""} | ${a.tex.hq[0]}${a.tex.hq[1] ? `＋N${a.tex.hq[1]}` : ""}／${a.tex.lite[0]}${a.tex.lite[1] ? `＋N${a.tex.lite[1]}` : ""} |`);
});
L.push("", "（長×寬×高＝模型左右寬 W × 前後深 D × 高 H；N＝法線貼圖）", "");
list.forEach((a, i) => {
  L.push(`### ${i + 1}. ${a.id} ${a.name}`, "");
  L.push(`- **檔名**：Tripo 原檔 \`${a.raw}\` → 遊戲 \`${a.stem}_hq.glb\`、\`${a.stem}_lite.glb\`${a.budget.far ? `、\`${a.stem}_far.glb\`（${a.farDistance} m 外）` : ""}`);
  L.push(`- **長寬高**：寬 ${a.size.w} m × 深 ${a.size.d} m × 高 ${a.size.h} m（${fitTxt(a.fit)}）`);
  L.push(`- **朝向**：${a.facing}`);
  L.push("- **原點**：底面中心（遊戲自動校正；Tripo 原檔的原點與大小不限，但寬：深：高的比例要對）");
  L.push(`- **數量**：${a.placements.length}${a.placements.length > 1 ? "（共用一個模型，遊戲實例化）" : ""}；座標見 \`art/village-v3/data/placements.json\``);
  L.push(`- **碰撞**：${a.collision}`);
  L.push(`- **面數**：HQ ${a.budget.hq.toLocaleString("en")}、Lite ${a.budget.lite.toLocaleString("en")}${a.budget.far ? `、遠距 ${a.budget.far.toLocaleString("en")}` : ""}`);
  L.push(`- **貼圖**：HQ ${tex(a.tex.hq)}；Lite ${tex(a.tex.lite)}${a.tex.far ? `；遠距 底色 ${a.tex.far}` : ""}（JPEG，不使用金屬度／粗糙度貼圖）`);
  L.push(`- **拆件**：${a.split.length ? a.split.join("；") : "不拆，一個 GLB"}`);
  L.push(`- **程式特效**：${a.fx.length ? a.fx.join("；") : "無"}`);
  L.push(`- **設定圖**：${art(a.category, a.id)}`);
  L.push(`- **Tripo 注意**：`);
  for (const t of a.tripo) L.push(`  - ${t}`);
  if (a.note) L.push(`- **備註**：${a.note}`);
  L.push("");
});
writeFileSync(out!, L.join("\n") + "\n");
console.log(list.length);
