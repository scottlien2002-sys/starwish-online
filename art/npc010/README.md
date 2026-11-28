# NPC010 星願商會掌櫃・葛蘭特（靜態站姿）— Claude C 交給 Claude B

日期：2026-11-28
使用者決定（23:22）：
- 生活化動畫計畫暫緩：不重做 A-Pose、不重新綁骨、不做新動畫。
- NPC010 使用這次交付的模型，**維持原本的靜態站姿**，由 B 更新到村莊。
- 其他村莊 NPC 保留現有模型與行為。
- 部署由 A 統一安排。

## 檔案

| 檔案 | 說明 |
|---|---|
| `NPC010_Merchant.glb` | 使用者交付的 Tripo 原檔，**未修改**。SHA-256 `847eefe45e8a70a4aec2701dd2d6ed31a919e2b353872b8665ab7b05f184dc1e`，3,740,068 bytes |
| `NPC010_Merchant_views.png` | 四方向檢視（C 用 numpy 讀檔後繪製，只供辨識） |

## 原檔資料（C 讀檔實測）

- 網格：1 網格、1 材質、7,804 頂點、9,673 三角面。
- 頂點與索引使用 `EXT_meshopt_compression`。B 的 `tools/meshopt_py.py` 可以直接讀。
- 貼圖：底色 JPEG、金屬粗糙 JPEG、法線 PNG，與 N001～N009 同類。
- 沒有骨架、沒有動畫。
- 方向：面向 **+X**，Y 向上，與其他 Tripo NPC 原檔相同。B 的 `prep.load_oriented` 會轉成 +Z。
- 原始尺寸：寬 0.42 × 高 0.98 × 深 0.68。y 範圍 −0.490～0.492，頭頂是頭髮，沒有帽子。
- 姿勢：
  - 左手把帳本抱在胸前，手、書、胸連成同一片網格。
  - 右手向外攤掌。
  - 長披風包到膝蓋。
  - 腰間有錢袋與提燈。

## 建議接入（B 的 Stage 6.7 流程，不綁骨）

1. 在 `art/village-npc67/tools/chars.py` 加一筆：
   ```python
   "NPC010_Merchant.glb": dict(key="guild", head_top=0.98, target=1.36),
   ```
   - `key` 用 **`guild`**（`NPC_PROFILES` 的商會掌櫃）。注意 `merchant` 已經是洛恩 N009 在用。
   - `target` 建議 1.36 m，與雷恩、艾德溫等成年男性一致；最後由 B 決定。
   - `head_top`：原檔腳底到頭頂約 0.98。請用 B 的腳底對齊方式（身體中央區域的最低點）再確認一次。
2. 照 6.7 同樣做 HQ／Lite／遠距三種版本：
   - HQ 不減面。
   - 貼圖：HQ 1024 底色＋512 法線；Lite 512；遠距 256。
   - 背光補光規則相同。
3. **靜態站姿**：
   - 不建骨架、不加動作。
   - 對話時只轉動整個 NPC 根節點去面向玩家，結束後轉回原方向；不播 Talk 骨架動作。
   - 6.6 程式模型的眨眼不再適用：Tripo 眼睛畫在貼圖上，6.7 報告已說明。
4. 取代遊戲內目前的 Stage 6.6 程式商會掌櫃（`&npcset=v66` 對照可以保留）。

## 之後的動畫（暫緩）

生活化動畫規格保留在 Project `claude/Starwish_Village_NPC_LifeAnim_Plan_C.md`，日後再安排。
