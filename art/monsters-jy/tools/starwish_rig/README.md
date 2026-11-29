# starwish_rig 1.1 — 怪物原生骨架動畫工具（numpy，不需要 Blender）

從 M004 風羽狐 V1 已驗收的流程模組化而來。

## 模組
| 模組 | 內容 |
|---|---|
| `mathx` | 四元數、骨骼座標系、smoothstep |
| `skeleton` | `Skeleton`（骨骼清單 → 綁定資料）、`Pose`（FK、世界軸旋轉／平移、兩骨 IK＋剛性末端骨以前緣著地點為支點；`pivot_in_root_frame` 供倒地動作使用，M005 新增） |
| `mesh`、`meshopt` | 讀取來源 GLB（含 EXT_meshopt_compression）、焊接接縫、零件、轉到標準座標 |
| `skinning` | 骨鏈參數權重、遮罩平滑、取 4 骨＋8 位元量化、線性混合蒙皮；`pieces`（零件分離）、`rigidify`（飾件剛體化，M005 新增） |
| `bake` | 動畫函式 → 每個關節的旋轉／位移關鍵格（含四元數連續性處理） |
| `gltf_write` | HQ（浮點）／Lite（KHR_mesh_quantization，解量化併入 IBM）輸出 |
| `gltf_read` | 獨立讀檔器：結構檢查、自行播放動畫並蒙皮；與寫檔程式不共用程式碼 |
| `qa` | 拉伸量測、地面、腳掌滑動（讀 GLB）、多實例結構條件、HQ／Lite 差異 |
| `render` | 從 GLB 軟體繪製檢查圖與影片（非 Babylon 光影） |

**archetypes／各物種做法**

| 檔案 | 狀態 | 內容 |
|---|---|---|
| `quadruped` | 正式（M004） | 步態產生器（trot、walk、transverse gallop、half bound），速度推出步幅，腳掌支撐期與世界靜止 |
| `biped` | 範本，已做冒煙測試 | 腿 IK、腳跟到腳尖滾動、骨盆起伏、手臂 FK 反向擺 |
| `bird` | 範本，已做冒煙測試 | 翅膀 FK 拍動：下拍快、上拍慢，翅尖相位落後 |
| `jelly` | 設計說明 | 等體積縮放＋彈簧晃動；需要先補 scale 通道 |

## 測試
`python3 starwish_rig/tests/test_archetypes.py`

## 怪物資料夾
- `monsters/m004_windfeather_fox/`：`config` / `weights` / `clips` / `build` / `previews`
- `monsters/m005_nebula_sheep/`：同上結構（羊專屬骨架、羊毛保護權重、碎步小跑與彈跳步）
- 執行：`python3 -m monsters.m005_nebula_sheep.build <out>`
- 執行：`python3 -m monsters.m004_windfeather_fox.build <out>`
- 新怪物：複製 `monsters/_new_monster_template/` 並依其 README 進行
