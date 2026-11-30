# 星願物語 怪物／角色／寵物 資產統一規格 V1（Claude C，第 10 輪）

日期：2026-11-29
適用：新怪物、寵物，以及之後要交給 C 綁骨／做動作的模型。
已經驗收的資產（M001～M014、初心者）不會因為這份規格重做；這份規格是把目前實際在用的做法整理成一套共同標準。
玩家角色（初心者、六職業服裝、武器）由 A 負責，這裡只列出 C 這邊需要對齊的接口（骨架名稱、武器掛點、動作命名），不改 A 的檔案。

> 所有數字都是 C 的離線檢查與 CI（桌機瀏覽器）結果，**iPhone 實機：未驗證**。

## 1. 座標、尺寸、原點、朝向

| 項目 | 規格 | 說明 |
|---|---|---|
| 單位 | 公尺 | glTF 1 單位＝1 m |
| 上方 | +Y | |
| 前方 | glTF **+Z** | Babylon 載入 glTF 時前方仍是 +Z，**左右會鏡像**：glTF 的 −X＝遊戲裡的右方（M007 錘子落點就是這樣換算） |
| 原點 | 身體正下方的地面中心 | 懸浮怪物（M003、M011）原點仍在地面；懸浮高度寫在 extras，碰撞與 AI 位置都在地面 |
| 高度 `heightM` | 站姿最高點（不含特效、不含懸浮距離） | 懸浮怪物另寫 `hoverHeightM` |
| 碰撞半徑 `collisionRadiusM` | 由地圖文件／A 的 riggedSpec 決定 | C 只給建議值 |
| 轉正 | 兩腳（或兩拳）前後差 < 2 cm | 原檔歪的要先轉正（M012 原檔轉了 19°） |

### 尺寸範圍（目前的怪物）

| 類型 | 身高 | 碰撞半徑 | 例子 |
|---|---|---|---|
| 小型 | 0.8～1.2 m | 0.45～0.6 m | M001 啵啵 1.10、M002 1.20、M003 1.00、M004 1.07、M005 1.15、M008 0.90、M009 1.20、M010 1.00、M011 0.80 |
| 中型／精英 | 1.6～2.4 m | 0.75～1.0 m | M006 1.65、M012 2.40、M013 1.90 |
| Boss | 2.7～4.5 m | 1.3～2.0 m | M007 2.70、M014 4.50 |
| 寵物（新） | 0.075～0.22 m（pets.json stageSize；完成體約臉部大小） | 不參與碰撞 | 見 §6 |

## 2. 骨架

| 項目 | 規格 |
|---|---|
| 根骨 | `Root`（地面原點，不動或只做整體位移）；身體主骨 `Pelvis`／`Body`（依物種） |
| 命名 | PascalCase，左右用 `_L`／`_R`（例：`Thigh_L`、`Claw_R`）；鏈狀用編號（`Tail_1`～`Tail_4`） |
| 關節數 | 一般 ≤ 32（目前 10～32）；Boss 可以到 40 |
| 每個頂點的骨頭 | ≤ 4 根，權重總和 1 |
| 剛性部位 | 金屬、殼、武器、臉部：100% 綁單一骨頭（必要時拆成分離網格，避免拉伸） |
| 物種方法 | 四足／鳥／雙足／果凍／機械各用自己的骨架，**不套用別的物種的骨架或數值** |
| 骨頭滾轉參考 | 腿往外張的昆蟲類用前方（+Z）當滾轉參考，避免 IK 翻轉（M013） |

## 3. 動作

### 必要動作（名稱固定）

| 名稱 | 循環 | 規則 |
|---|---|---|
| `Idle` | 是 | 第一格＝最後一格（接縫 0 mm）；30 fps 取樣即可 |
| `Move` | 是 | 原地播放（in-place）；extras 寫 `nativeSpeedMps`；觸地點往後的速度＝原生速度（滑步誤差 ≤ 0.02 m/s；目前最大 0.012） |
| `Run` | 是 | 獨立的奔跑步態（**不是 Move 加速**）；同樣寫 `nativeSpeedMps` |
| `Attack` | 否 | extras 寫 `hitTime`（武器／身體真的打到的那一格，用蒙皮量）；最後一格＝Idle 第 0 格 |
| `Hurt` | 否 | 0.45～0.7 s；最後一格＝Idle 第 0 格（或在 extras 寫回到 Idle 的時間點） |
| `Death` | 否 | `holdLastFrame: true`；倒地允許壓進地面 ≤ 12 mm；**第一格要和 Idle 接得上**（懸浮怪物要從懸浮高度掉下來） |
| `Respawn` | 否 | 最後一格＝Idle 第 0 格（誤差 < 1e-6） |

- Boss 的額外攻擊：`Attack<名稱>`（例：`AttackCoreBlast`），一樣寫命中時間，最後一格＝Idle 第 0 格。
- 每個動作對**全部關節**打 key、只動骨骼（不動網格節點）→ 同一個 GLB 可以多隻獨立播放。
- 取樣 60 fps（快速甩動的 Hurt 可以 90 fps）。
- 穿地：存活動作最低點 ≥ −2 cm（肉眼看不出的毫米級不追）。
- 切換：和 Idle 姿勢差很大（> 身高 35%）的動作，在 extras 或 `monsterAnimHints.ts` 寫建議淡入時間（M013 是 0.3 s）。

### GLB `extras.monster`（根節點）

```json
{ "assetId": "m011_recycle_drone", "version": "1.1", "units": "metre", "up": "+Y", "forward": "+Z (glTF)",
  "origin": "ground point under the body", "heightM": 0.8, "collisionRadiusM": 0.45, "level": "16", "element": "light",
  "class": "normal | elite | boss", "hoverHeightM": 0.6,
  "clips": { "Idle": { "duration": 2.0, "loop": true }, "Move": { "duration": 1.0, "loop": true, "nativeSpeedMps": 1.0 },
             "Attack": { "duration": 1.3, "loop": false, "hitTime": 0.55 }, "Death": { "duration": 1.6, "loop": false, "holdLastFrame": true } },
  "quality": "HQ | Lite" }
```
Boss 另外寫 `bossAttack`／`bossAttack2`（預警範圍建議值、核心掛點）。

### 玩家角色（A 負責；C 對齊用）

- 骨架、手部骨頭名稱：照 A 的 n75 規格（武器掛在 `hand.R`／`hand.L`）。
- 職業動作命名：`<職業>_<分類>_<編號>`，例 `Swordsman_BasicCombo_01`、`Mage_Projectile_01`（`classKits.ts`）。
- 每個動作檔要有時間標記（marks）：連擊 `hit1..N`＋`trail1..N`、蓄力 `charge[開始,結束]`／`release`／`hit`、投射 `cast`／`release`、範圍 `cast`／`impact`、增益 `cast`／`apply`、突進 `start`／`hit`／`end`。特效、音效、傷害都從標記取時間。

## 4. 效能預算（每隻；iPhone 實機未驗證）

| 項目 | HQ | Lite | 說明 |
|---|---|---|---|
| 三角面（一般） | ≤ 14,000 | ≤ 6,000 | 星芽原野 M002～M007 目前 HQ／Lite 同面數（約 9.5k～9.8k），Lite 只縮貼圖 |
| 三角面（Boss） | ≤ 18,000 | ≤ 8,000 | M014 |
| 網格／材質 | 1／1 | 1／1 | → 1 次 draw call（開陰影 +1） |
| 貼圖 | 1024 底色／512 ORM／1024 法線 | 512／256／512 | 星芽原野 HQ 目前是 3 × 2048（約 67 MB GPU／種），**iPhone 暫定用 Lite**（同網格，1024／1024／512，約 12.6 MB）；垃圾場 M008～M014 的 Lite 會減面，所以 iPhone 用 HQ（貼圖本來就是 1024，約 12.6 MB）。規則見 `monsterLodPolicy.ts`（第 11 輪） |
| 檔案大小 | ≤ 2 MB（2048 貼圖的舊檔除外） | ≤ 1 MB | |
| 骨頭 | ≤ 32 | 同 HQ（同名同序） | HQ／Lite 關節差 ≤ 0.2 mm |
| 同畫面 | 同種怪物共用一份貼圖與動作 | | 遠處降低動畫更新頻率（A 的 LOD） |

GPU 記憶體估算（未壓縮 RGBA＋mipmap）：2048² ≈ 22.3 MB、1024² ≈ 5.6 MB、512² ≈ 1.4 MB。

### 特效預算（CombatFx，已實作）

| 畫質 | 同時特效 | 粒子總量 | 單一發射器 | 其他玩家 |
|---|---|---|---|---|
| 高 | 48 | 2400 | 220 | 粒子 ×0.5（隊友 ×0.75），最多佔總量 45%，28 m 外不生成 |
| 中 | 32 | 1200 | 120 | 同上 |
| 低 | 18 | 500 | 60 | 同上；次要層（餘燼、碎石）關閉、沒有發光後製 |

Boss 預警、打到自己的特效（essential）不受距離與份額限制；重複收到的施放用 `castKey` 去重（第 10 輪新增）。

## 5. 檔名與版本

| 種類 | 檔名 | 例 |
|---|---|---|
| 怪物 | `M0XX_<英文名>_Rig_V<主>[_<次>]_{HQ,Lite}.glb` | `M011_RecycleDrone_Rig_V1_1_HQ.glb` |
| 寵物 | `PET0X_<英文名>_<階段>_Rig_V1_{HQ,Lite}.glb` | `PET01_StarSprout_Initial_Rig_V1_Lite.glb` |
| 原始檔（Tripo） | `M0XX_<英文名>_{hq,lite}.glb` 或使用者原檔名 | 放在 `art/.../source/`，不修改、附 SHA-256 |

- **修正一律出新版本、新檔名**，舊檔保留（M011 V1 → V1.1、M014 V1 → V1.1）。
- `public/models/monsters/manifest.json` 加入新檔，舊檔不刪。
- 每個版本：檢查報告 `verify_*.json`、預覽圖、建置腳本都放在資產分支。

## 6. 寵物（新類型，第 10 輪定義；等使用者提供模型）

| 項目 | 規格 |
|---|---|
| 位置 | 漂浮在角色頭旁（A 的 `PetFollower` 控制位置）；原點＝寵物身體中心 |
| 大小 | 高度照 pets.json `visual.stageSize`：初始 0.075、幼年 0.115、成長 0.16、完成體 0.22 m（第 11 輪更正：第 10 輪寫的 0.22～0.42 m 作廢） |
| 面數 | 初始 HQ ≤ 2,500／Lite ≤ 1,200；完成體 HQ ≤ 4,000／Lite ≤ 2,000；1 網格 1 材質；貼圖 HQ 512 底色＋512 ORM、Lite 256 |
| 骨架 | ≤ 16 關節；漂浮型不需要腳 IK |
| 動作 | `Idle`、`Follow`、`Happy`、`Eat`、`Evolve`，初始型態另加 `Hatch`；全部原地播放、最後一格＝Idle 第 0 格（第 11 輪：`Move` 改名 `Follow`） |
| 同畫面 | 多人時其他玩家的寵物用 Lite，遠處停止動作更新 |

## 7. 驗收工具

| 工具 | 用途 |
|---|---|
| `tools/monster-audit/anim_audit.py` | 離線蒙皮：每個動作的最低點、循環接縫、滑步、切換差距、命中時機 |
| `?lab=monsters` | 瀏覽器實際載入：HQ／Lite、每個動作逐格、碰撞圈、攻擊特效、Boss 伺服器事件 |
| `?lab=classfx` | 六職業特效辨識度、多人同時施放（預算、遮擋、去重、資源釋放） |
| CI `combat-vfx.yml` | 型別、單元、建置、戰鬥特效、n75 相容、怪物展示頁、職業特效、D 事件比對 |
