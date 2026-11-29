// 輸出星芽村 V3 正式資產的處理預算（給 tools/village-v3/process.mjs；與遊戲同一份資料 assetCatalog.ts）
// 用法：node --experimental-strip-types tools/village-v3-budgets.ts > /tmp/v3-budgets.json
import { V3_TRIPO_ASSETS } from "../src/maps/village/v3/assetCatalog.ts";
const out: Record<string, { raw: string; id: string; hqTris: number; liteTris: number; farTris?: number; hqTex: number; liteTex: number; farTex?: number; hqNormal: number; liteNormal: number }> = {};
for (const a of V3_TRIPO_ASSETS)
  out[a.stem] = {
    raw: a.raw, id: a.id, hqTris: a.budget.hq, liteTris: a.budget.lite, hqTex: a.tex.hq[0], liteTex: a.tex.lite[0], hqNormal: a.tex.hq[1], liteNormal: a.tex.lite[1],
    ...(a.budget.far ? { farTris: a.budget.far, farTex: a.tex.far ?? 256 } : {}),
  };
process.stdout.write(JSON.stringify(out, null, 2));
