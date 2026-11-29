/**
 * 把垃圾場伺服器地圖權威資料打包成單一 ESM 檔（不依賴 Babylon、不需要 src/maps/junkyard 原始碼）
 * 用途：D 在垃圾場正式地圖合併進整合分支之前，就能在伺服器端核對前後端一致性。
 * 執行：node tools/junkyard-authority-bundle.mjs → docs/maps/junkyard_authority.bundle.mjs
 * 正式整合後請 import src/maps/junkyard/authority.ts（同一份程式），不要長期使用打包檔。
 */
import { rolldown } from "rolldown";
const b = await rolldown({ input: "src/maps/junkyard/authority.ts", platform: "node", logLevel: "warn" });
await b.write({ file: "docs/maps/junkyard_authority.bundle.mjs", format: "esm", banner: "// 由 tools/junkyard-authority-bundle.mjs 產生（星廢垃圾場伺服器地圖權威資料，Claude B）。請勿手動修改。" });
await b.close();
const m = await import(new URL("../docs/maps/junkyard_authority.bundle.mjs", import.meta.url).href);
const { WalkGrid } = m;
const grid = new WalkGrid();
const a = m.createJunkyardAuthority("junkyard", grid);
console.log(JSON.stringify(m.junkyardParity(a, grid)));
