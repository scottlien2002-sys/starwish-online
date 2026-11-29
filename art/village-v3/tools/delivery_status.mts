/**
 * 星芽村 V3 資產交付進度清單（由資產目錄、raw/、manifest、處理報告、匯入驗收報告自動產生）
 * 執行：node --experimental-strip-types art/village-v3/tools/delivery_status.mts [匯入驗收 report.json]
 * 輸出：art/village-v3/Starwish_Village_V3_Delivery_Status.md
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { V3_TRIPO_ASSETS, v3PlacementsFor } from "../../../src/maps/village/v3/assetCatalog.ts";

const ORDER: Record<string, string> = {};
for (const id of ["VL-LM01", "VL-LM02"]) ORDER[id] = "A";
for (const id of ["VL-BD01", "VL-BD02", "VL-BD03", "VL-BD04", "VL-BD05", "VL-BD06", "VL-LM03"]) ORDER[id] = "B";
for (const id of ["VL-BD07", "VL-BD08", "VL-PT01", "VL-PT03", "VL-PR01", "VL-PR02", "VL-PR03"]) ORDER[id] = "C";
for (const id of ["VL-WL01", "VL-WL06", "VL-MK01", "VL-CG05", "VL-PR05", "VL-PT02", "VL-WL02", "VL-WL05", "VL-WL04", "VL-LM06", "VL-LM07", "VL-VG07"]) ORDER[id] = "D";
const man = JSON.parse(readFileSync("public/models/village-v3/manifest.json", "utf8")) as { assets: Record<string, { files: string[]; yawFix?: number }> };
const proc = existsSync("art/village-v3/process-report.json") ? (JSON.parse(readFileSync("art/village-v3/process-report.json", "utf8")) as { files: { id: string; file: string; tris: number; budget: number }[] }) : { files: [] };
const impPath = process.argv[2];
const imp = impPath && existsSync(impPath) ? (JSON.parse(readFileSync(impPath, "utf8")) as { failList: string[]; runs: { assets: Record<string, { placed: number; expected: number }> }[] }) : null;
const rows = [...V3_TRIPO_ASSETS].sort((a, b) => (ORDER[a.id] ?? "E").localeCompare(ORDER[b.id] ?? "E") || a.id.localeCompare(b.id));
const L: string[] = [];
L.push("# 星芽村 V3 資產交付進度（自動產生）");
L.push("");
L.push(`更新：${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC　由 \`art/village-v3/tools/delivery_status.mts\` 產生`);
L.push("");
const recv = rows.filter((a) => existsSync(`art/village-v3/raw/${a.raw}`)).length;
const done = rows.filter((a) => man.assets[a.stem]).length;
L.push(`Tripo 資產 ${rows.length} 項：已收到原檔 **${recv}**、已處理並匯入 **${done}**、未交付 **${rows.length - recv}**。`);
L.push("");
L.push("| 批次 | ID | 名稱 | Tripo 原檔名 | 原檔 | 匯入 | 擺放 HQ／Lite | 面數 HQ／Lite（預算） | 驗收 |");
L.push("|---|---|---|---|---|---|---|---|---|");
for (const a of rows) {
  const has = existsSync(`art/village-v3/raw/${a.raw}`);
  const m = man.assets[a.stem];
  const f = (q: string): string => {
    const r = proc.files.find((x) => x.file === `${a.stem}_${q}.glb`);
    return r ? `${r.tris}` : "-";
  };
  const attach = a.placements.some((p) => p.attach) ? "（隨建築）" : "";
  const run = imp?.runs[0]?.assets[a.id];
  const failed = imp?.failList.some((x) => x.includes(a.id));
  const ok = !m ? "-" : !imp ? "待驗收" : failed ? "**未通過**" : run ? "通過" : "待驗收";
  L.push(`| ${ORDER[a.id] ?? "E"} | ${a.id} | ${a.name} | \`${a.raw}\` | ${has ? "✓" : "—"} | ${m ? `✓${m.yawFix ? `（yawFix ${m.yawFix}）` : ""}` : "—"} | ${v3PlacementsFor(a, false).length}／${v3PlacementsFor(a, true).length}${attach} | ${f("hq")}／${f("lite")}（${a.budget.hq}／${a.budget.lite}） | ${ok} |`);
}
L.push("");
L.push("## 每批交付後的驗收流程（B 收到 GLB 後立即執行）");
L.push("");
L.push("1. 原檔放入 `art/village-v3/raw/`（檔名照上表；檔名不同時 B 改名，原檔內容不修改）。");
L.push("2. 處理成 HQ／Lite／遠距並更新 manifest：");
L.push("   ```");
L.push("   node --experimental-strip-types tools/village-v3-budgets.ts > /tmp/v3-budgets.json");
L.push("   node tools/village-v3/process.mjs art/village-v3/raw public/models/village-v3 /tmp/v3-budgets.json <主幹正規式>");
L.push("   ```");
L.push("3. 匯入驗收（尺寸、底面／轉軸、正面朝向、LOD、面數、舊模型隱藏與挖除、主控台錯誤）：");
L.push("   `npm run build && node --experimental-strip-types tests/e2e/run-village-v3-import.mts dist out/v3real --real`");
L.push("4. 正面不朝 +Z 時，在 manifest 該資產填 `yawFix`（弧度），不改程式；重跑第 3 步。");
L.push("5. 截圖（正面、側面、背面、屋頂、遊玩視角）、單元測試、CI 全村 E2E；更新本清單與 A 的交接清單。");
L.push("6. 門口道具（花盆、壁燈、木桶、木箱、麻袋、藥水箱）要等所依附的建築正式模型也到貨才會擺放，並依實際門面微調位置（`BUILDING_SLOT_TWEAK`）。");
L.push("7. 風車、市集攤位、推車、路標的碰撞（`V3_WINDMILL_ACTIVE`、`V3_MARKET_ACTIVE`）要和 A、D 一起啟用（村莊伺服器也讀 layout.ts）。");
writeFileSync("art/village-v3/Starwish_Village_V3_Delivery_Status.md", L.join("\n") + "\n");
console.log(`收到 ${recv}、匯入 ${done}／${rows.length}`);
