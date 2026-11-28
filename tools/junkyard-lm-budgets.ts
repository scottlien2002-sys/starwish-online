// 輸出地標模型預算（給 tools/junkyard-lm/process.mjs；與遊戲同一份資料 landmarkSlots.ts）
import { MODELS } from "../src/maps/junkyard/landmarkSlots.ts";
import { BUILDING_MODELS, BUILDING_PARTS } from "../src/maps/junkyard/buildingSlots.ts";
const out: Record<string, { hqTris: number; liteTris: number; hqTex: number; liteTex: number; hqNormal?: number; liteNormal?: number; raw: string; liteMaxErr?: number; hqMaxErr?: number; keepFloaters?: boolean }> = {};
for (const m of Object.values(MODELS)) out[m.stem] = { hqTris: m.hqTris, liteTris: m.liteTris, hqTex: m.hqTex, liteTex: m.liteTex, raw: m.raw };
// V3.2 建築：底色與法線解析度分開（法線較小，壓低貼圖記憶體）
for (const m of [...Object.values(BUILDING_MODELS), ...Object.values(BUILDING_PARTS)])
  out[m.stem] = { hqTris: m.hqTris, liteTris: m.liteTris, hqTex: m.hqTex[0], liteTex: m.liteTex[0], hqNormal: m.hqTex[1], liteNormal: m.liteTex[1], raw: m.raw, keepFloaters: true, ...(m.liteMaxErr ? { liteMaxErr: m.liteMaxErr } : {}), ...(m.hqMaxErr ? { hqMaxErr: m.hqMaxErr } : {}) };
process.stdout.write(JSON.stringify(out, null, 2));
