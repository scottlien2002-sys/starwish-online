// 由資產目錄產生規格文件的表格（Markdown）與擺放資料（JSON）
// 用法（repo 根目錄）：node --experimental-strip-types art/village-v3/tools/spec_tables.mts
// 輸出：art/village-v3/spec_tables.md、art/village-v3/data/placements.json
import { writeFileSync } from "node:fs";
import { V3_ASSETS, type V3Asset, v3AssetTris } from "../../../src/maps/village/v3/assetCatalog.ts";

const CAT: Record<string, string> = { building: "建築", landmark: "地標", portal: "傳送門與南門", boundary: "邊界、高台與石階", ground: "地面、地形與天空", vegetation: "植物", street: "街道設施", cargo: "貨物道具", market: "市集" };
const ST: Record<string, string> = { tripo: "Tripo 製作", done: "已完成（沿用）", program: "程式＋貼圖", optional: "選配（目前不存在）" };
const n = (a: V3Asset): string => (a.placements.length ? String(a.placements.length) : (a.countNote ?? "-").split("（")[0]!.split("；")[0]!);
const dim = (a: V3Asset): string => (a.size.w ? `${a.size.w} × ${a.size.d} × ${a.size.h}` : "-");
const tri = (a: V3Asset): string => (a.budget.hq ? `${a.budget.hq.toLocaleString("en")}／${a.budget.lite.toLocaleString("en")}${a.budget.far ? `／${a.budget.far}` : ""}` : "-");
const tex = (a: V3Asset): string => (a.tex.hq[0] ? `${a.tex.hq[0]}${a.tex.hq[1] ? `＋N${a.tex.hq[1]}` : ""}／${a.tex.lite[0]}${a.tex.lite[1] ? `＋N${a.tex.lite[1]}` : ""}${a.tex.far ? `／${a.tex.far}` : ""}` : "-");
const glb = (a: V3Asset): string => (a.stem === "-" ? "-" : a.status === "done" ? `\`${a.stem}_{hq,lite}.glb\`` : `\`${a.stem}_{hq,lite${a.budget.far ? ",far" : ""}}.glb\``);

const out: string[] = [];
out.push("| ID | 中文名稱 | 狀態 | 優先 | 數量 | 長×寬×高（m，W×D×H） | 建議 GLB 檔名 | 面數 HQ／Lite／遠距 | 貼圖 HQ／Lite（底色＋法線） |", "|---|---|---|---|---|---|---|---|---|");
for (const c of Object.keys(CAT)) {
  const list = V3_ASSETS.filter((a) => a.category === c);
  if (!list.length) continue;
  out.push(`| **${CAT[c]}** | | | | | | | | |`);
  for (const a of list) out.push(`| ${a.id} | ${a.name} | ${ST[a.status]} | ${a.priority} | ${n(a)} | ${dim(a)} | ${glb(a)} | ${tri(a)} | ${tex(a)} |`);
}
const summary = out.join("\n");

const det: string[] = [];
for (const c of Object.keys(CAT)) {
  const list = V3_ASSETS.filter((a) => a.category === c && a.status !== "program");
  if (!list.length) continue;
  det.push(`### ${CAT[c]}`, "");
  for (const a of list) {
    det.push(`#### ${a.id} ${a.name}（${ST[a.status]}・${a.priority}）`, "");
    if (a.status !== "done") det.push(`- **Tripo 原檔名**：\`${a.raw}\` → 遊戲檔 ${glb(a)}`);
    det.push(`- **尺寸**：寬 ${a.size.w} × 深 ${a.size.d} × 高 ${a.size.h} m（${a.fit === "height" ? "依高度等比縮放" : a.fit === "footprint" ? "依佔地等比縮放" : "三軸貼合，模組可伸縮"}）`);
    det.push(`- **朝向與原點**：${a.facing}；原點＝底面中心（遊戲自動校正）`);
    det.push(`- **場景數量**：${a.placements.length ? `${a.placements.length}（座標見 art/village-v3/data/placements.json）` : (a.countNote ?? "-")}`);
    det.push(`- **碰撞**：${a.collision}`);
    det.push(`- **面數**：HQ ${a.budget.hq.toLocaleString("en")}、Lite ${a.budget.lite.toLocaleString("en")}${a.budget.far ? `、遠距 ${a.budget.far}（${a.farDistance} m 外切換）` : ""}；全部實例合計 HQ ${v3AssetTris(a, "hq").toLocaleString("en")}`);
    det.push(`- **貼圖**：${tex(a)}（JPEG；不使用金屬度／粗糙度貼圖）`);
    if (a.split.length) det.push(`- **拆分**：${a.split.join("；")}`);
    det.push(`- **程式特效**：${a.fx.length ? a.fx.join("；") : "無"}`);
    det.push(`- **Tripo 注意**：${a.tripo.join("；")}`);
    const r = a.replaces;
    const rs = [r.hideParts?.length ? `整個隱藏 P3 ${r.hideParts.join("、")}` : "", r.hideMeshes?.length ? `隱藏 ${r.hideMeshes.join("、")}` : "", r.carve ? `從 ${r.carve.meshes.join("、")} 挖除 ${r.carve.regions.length} 個範圍` : ""].filter(Boolean).join("；");
    if (rs) det.push(`- **取代舊模型**：${rs}（正式檔載入成功後才執行）`);
    if (a.note) det.push(`- **備註**：${a.note}`);
    det.push("");
  }
}
const totals: string[] = ["| 類別 | Tripo 資產數 | 實例總數 | HQ 合計面數 | Lite 合計面數 |", "|---|---|---|---|---|"];
let th = 0;
let tl = 0;
let ti = 0;
for (const c of Object.keys(CAT)) {
  const list = V3_ASSETS.filter((a) => a.category === c && a.status === "tripo");
  if (!list.length) continue;
  const h = list.reduce((s, a) => s + v3AssetTris(a, "hq"), 0);
  const l = list.reduce((s, a) => s + v3AssetTris(a, "lite"), 0);
  const inst = list.reduce((s, a) => s + a.placements.length, 0);
  th += h;
  tl += l;
  ti += inst;
  totals.push(`| ${CAT[c]} | ${list.length} | ${inst} | ${h.toLocaleString("en")} | ${l.toLocaleString("en")} |`);
}
totals.push(`| **合計** | **${V3_ASSETS.filter((a) => a.status === "tripo").length}** | **${ti}** | **${th.toLocaleString("en")}** | **${tl.toLocaleString("en")}** |`);
writeFileSync("art/village-v3/spec_tables.md", `<!-- 由 art/village-v3/tools/spec_tables.mts 產生 -->\n\n## 總表\n\n${summary}\n\n## 面數合計\n\n${totals.join("\n")}\n\n## 各資產規格\n\n${det.join("\n")}`);
writeFileSync("art/village-v3/data/placements.json", JSON.stringify(Object.fromEntries(V3_ASSETS.filter((a) => a.placements.length).map((a) => [a.id, { stem: a.stem, size: a.size, placements: a.placements }])), null, 1) + "\n");
console.log(`assets ${V3_ASSETS.length}, tripo ${V3_ASSETS.filter((a) => a.status === "tripo").length}, HQ ${th}, Lite ${tl}, instances ${ti}`);
