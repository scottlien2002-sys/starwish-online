# 星芽村 V3 全面美術升級：正式 Tripo 資產放置處（Claude B）

規格文件：Project〈claude/Starwish_Village_V3_Asset_Spec.md〉（本資料夾 `Starwish_Village_V3_Asset_Spec.md` 為同一份）。
資產目錄（唯一資料來源）：`src/maps/village/v3/assetCatalog.ts`。

## 交付與處理

1. 使用者交付的 Tripo 原檔放進 `raw/`，檔名照資產目錄的「Tripo 原檔名」，例如 `raw/Starwish_Village_BD01_SwordHall_RAW.glb`。原檔不修改。
2. 產生 HQ／Lite／遠距 GLB，並更新 `public/models/village-v3/manifest.json`：
   ```
   node --experimental-strip-types tools/village-v3-budgets.ts > /tmp/v3-budgets.json
   node tools/village-v3/process.mjs art/village-v3/raw public/models/village-v3 /tmp/v3-budgets.json [主幹正規式]
   ```
3. 遊戲（`&art=full`）只載入 manifest 列出的資產：
   - 依目錄尺寸自動貼合、底面中心落在擺放點、正面朝目錄方向；
   - 重複的資產用實例；
   - 載入成功後才隱藏或挖除對應的 P3 舊模型。
4. 若模型正面不在 +Z，在 manifest 該資產加上 `"yawFix": 弧度`（例如 1.5708）。不改程式。
5. 網址 `&v3=0` 可關閉正式資產做前後比較。

## 本資料夾

| 路徑 | 內容 |
|---|---|
| `raw/` | Tripo 原檔（交付後放入） |
| `ref/` | 現況參考截圖：俯視、四向鳥瞰、各區域、建築正面／側面／背面／屋頂、地標、街道設施、仰視天空、資產配置圖 |
| `data/trees.json`、`data/placements.json` | 外圍樹林位置（由 P3 種子重現）、全部資產擺放座標 |
| `spec_tables.md` | 規格總表與各資產規格（由資產目錄產生） |
| `tools/` | `world_data.mts`（世界座標與小地圖資料）、`minimap.py`（小地圖底圖與配置圖）、`trees_from_env.py`、`spec_tables.mts` |

小地圖與座標資料（給 A）：
- `public/maps/village-v3/village_world.json`
- `public/maps/village-v3/minimap_village_1024.jpg`（實景）
- `public/maps/village-v3/minimap_village_flat_1024.png`（扁平示意）
