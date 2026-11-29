# Stage 6.7｜Tripo 正式 NPC 資產流程（Claude B）

原始檔：`source/*.glb`（使用者提供的 Tripo 模型，SHA-256 在 `source/SOURCES.json`，不修改）。
輸出：`public/models/village-npc67/`（`npc_<key>67_{hq,lite,far}.glb`、`pet_merchant67_{hq,lite,far}.glb`、`board67_{hq,lite}.glb`、`stats67.json`、`qa67.json`）。

1. `tools/meshopt_py.py`：讀取 Tripo GLB（EXT_meshopt_compression：頂點／索引解碼＋EXPONENTIAL 濾波），以 accessor 範圍與索引驗證。
2. `tools/export_obj.py`：面向 +X → +Z、Y 上；依頭頂（不含帽子、武器）縮放到目標身高；身體範圍最低點＝腳底 0 → `mesh/*.obj`。
3. CI `blender-village-npc67.yml`（`decimate.py`）：只做靜態網格減面（Lite 約 5,000、遠距約 2,000；佈告欄 5,000／2,500）→ `art-village-npc67-dec`。
4. `tools/build67.py`：骨架（18 根，靜止旋轉為單位）＋權重（`rig67.compute_weights`：軀幹分段、手臂鏈、武器剛體綁手、腿鏈＋腳底；鄰接平滑；每頂點 ≤4 骨）＋動作（`anim67.py`：Idle／Talk／Turn／Act；洛恩 Walk 為矢狀面兩骨 IK，支撐期腳底相對身體以 0.6 m/s 後移）→ GLB。HQ／Lite／遠距用同一套骨架、權重規則與動作。
5. 檢查：`glbread.py` 獨立讀回 GLB 做蒙皮；`qa_mm.py`（每個動作的邊長變化、臉部變形、最低點）→ `qa67.json`；`qa_walk.py`（支撐期腳底滑動）；`sheet_npc.py`（綁定姿勢 vs 原始網格、各動作抽格圖）。
各 NPC 的骨架位置與動作在 `tools/cfgs.py`、`tools/cfg_merchant.py`。工具腳本內的路徑以 /home/claude 開發環境為準。

## 2026-11-28：NPC010 星願商會掌櫃・葛蘭特（靜態）

- 原檔 `source/NPC010_Merchant.glb`（Claude C 轉交、使用者 Tripo 交付；未修改）。
- `node art/village-npc67/tools/static010.mjs` → `npc_guild67_{hq,lite,far}.glb`：面向 +X → +Z；頭頂（頭髮）1.36 m；腳底＝身體中央最低點 y 0；HQ 9,673 面＋底色 1024＋法線 512、Lite 5,000 面＋512、遠距 2,000 面＋256；沒有骨架、沒有動作。
- 使用者決定：所有村莊人物 NPC 暫時靜態站姿（`src/maps/village/npcMode.ts`；`&npcanim=1` 恢復 6.7 動作對照）。

## 2026-11-29：NPC010 商會掌櫃 綁骨版（日常動作）

- 原檔 `source/NPC010_Merchant_Rigged.glb`（使用者交付 `male_scholar_3d_model.glb`；Tripo 骨架 78 根＋動作 fold_arms／greet_01／agree／greet_02；未修改）。
- `node art/village-npc67/tools/rig010.mjs` → `npc_guild67_{hq,lite,far}.glb`（取代 11-28 靜態版；`static010.mjs` 保留紀錄）：
  - 原檔已面向 +Z、腳底 y 0 → 只在 Armature 根節點等比縮放 1.385 倍（頭頂 1.36 m）；
  - 動作：fold_arms→Idle、agree→Talk、greet_02→Act；greet_01 是往前走約 2 m 的位移動作，原地會走出去再跳回 → 不放進遊戲檔（原檔保留）；
  - 動作瘦身：移除等於靜止值的位移／縮放通道、多餘關鍵影格（HQ／Lite 誤差 4e-4，遠距 1e-3 並停用手指與臉部骨骼）、旋轉存 16 位元正規化整數；
  - HQ 9,673 面＋底色 1024＋法線 512（929 KB）、Lite 4,995 面＋512（599 KB）、遠距 1,999 面＋256（262 KB）；不帶金屬粗糙度貼圖。
- 檢查（`glbread.py` 獨立讀回蒙皮，已支援交錯頂點、正規化整數、節點縮放）：與原檔動作差 ≤ 7 mm；Idle／Talk 循環接縫 ≤ 2 mm；各動作腳底最低 −13～−4 mm。
