# Claude C 第 11 輪：怪物貼圖畫質與記憶體、星靈寵物第一批（6 個模型卡＋架構）、角色效能分析（報告＋A 集中交接清單）

日期：2026-11-29
分支：`feature/combat-vfx-r11-pets`（從第 10 輪 `4c9bee1` 分出）
部署：維持暫停（`.github/cvfx-deploy-hold`）。
- 沒有部署、沒有合併 main、沒有 force push。
- 沒有修改 A／B／D 的分支，也沒有取消其他部門的 CI。

沒有修改的東西：
- A 的角色、六職業服裝、武器。
- A 的 `PetFollower`、`StarsproutGame`、`riggedSpec`、`RiggedMonsterVisual`（只讀，用在測試頁）。
- D 的伺服器。
- 寵物的鑑定、成長、進化、永久詞條規則與所有數值。

> ⚠️ **iPhone 實機：全部待驗收。** 以下數字來自 CI（桌機 Chromium／WebKit 軟體繪圖）和離線檢查，FPS 一律不填。

---

## 1. 怪物貼圖畫質（iPhone 暫用 Lite）

### 1.1 規則：`resolveMonsterLod()`

檔案：`src/combat-vfx/core/monsterLodPolicy.ts`，純邏輯，給 A 接到載入流程。

| 情況 | 結果 | 原因 |
|---|---|---|
| 網址 `monlod=hq` 或 `monlod=lite` | 照參數 | 對照測試永遠優先 |
| iPhone／iPad，原野 M002～M007 | **Lite** | Lite 只換小貼圖，**網格與動作完全相同** |
| iPhone／iPad，垃圾場 M008～M014 | **HQ** | 垃圾場的 Lite 會減面；HQ 貼圖本來就只有 1024，和原野 Lite 一樣輕 |
| 桌機高畫質 | HQ | |
| 桌機中／低畫質 | Lite | |

- 垃圾場那一列是這輪新發現：如果「iPhone 一律 Lite」照字面套到垃圾場，網格會從 10k～18k 面降到 4.5k～8k 面。這違反「不降低現有網格」，所以分開處理。
- HQ 原始檔和切換功能都保留，沒有刪任何檔案。
- iPad 桌面模式也會被認成 iPhone 類裝置，判斷方式是 Mac UA 加上觸控點。

### 1.2 HQ／Lite 對照（CI 實測，13 種 GLB＋M011 V1.1）

| 怪物 | HQ 貼圖 | HQ GPU | HQ 面數 | Lite 貼圖 | Lite GPU | Lite 面數 |
|---|---|---|---|---|---|---|
| M002～M007（6 種） | 3 × 2048 | 67.1 MB／種 | 9.4k～9.8k | 1024／1024／512 | 12.6 MB／種 | **相同** |
| M008～M012 | 1024／1024／512 | 12.6 MB | 10k～12k | 512／512／256 | 3.1 MB | 4.5k～5k |
| M013 | 同上 | 12.6 MB | 14.0k | 同上 | 3.1 MB | 6.0k |
| M014（Boss） | 同上 | 12.6 MB | 18.0k | 同上 | 3.1 MB | 8.0k |

- 星芽原野 6 種同時在場的貼圖：HQ 約 403 MB，Lite 約 76 MB（未壓縮估算）。
- 按上表規則，iPhone 上原野和垃圾場每種怪物都是 12.6 MB。

### 1.3 怎麼對照 HQ／Lite

1. `?lab=monstermem`：13 種＋M011 V1.1 的 HQ／Lite 貼圖記憶體、面數、載入時間，加上共用、釋放和換地圖的測試。
2. `?lab=monsters`：每隻都有 HQ／Lite 按鈕，看外觀。
3. 遊戲網址加 `monlod=hq` 或 `monlod=lite`，在同一台 iPhone 上切換比較。

iPhone 上要看兩件事：
- 畫質差異看不看得出來（**待驗收**）。
- 換地圖 10 次會不會被 Safari 重新載入（**待驗收**）。

### 1.4 貼圖共用、重複載入、釋放、換地圖（CI 實測）

| 檢查 | 結果 |
|---|---|
| 同一種怪物 6 隻 | 只抓一次 GLB（第 2～6 隻重複抓 0 次）。Base Color／Metallic Roughness／Normal 三張 GPU 貼圖 6 隻共用 |
| A 現在移除 6 隻後 | 留下 18 個貼圖物件（每隻 clone 出的 3 個沒有釋放）。GPU 數量沒變多，是因為還共用同一份 |
| 釋放整份資產後 | A 現在的做法：GPU 貼圖比載入前多 3 張（WebKit 4 張）。建議做法：回到載入前 |
| 換地圖 4／8 次 | A 現在的做法：舊場景模型留 4／8 份，會一直累積（快取以 `scene.uid` 當 key，舊場景的快取從不清）。建議做法：1／1，不累積 |

給 A 的兩個修正見 §6 第 12、13 項，都是小改動。

---

## 2. 14 隻怪物資產狀態（以及為什麼第 10 輪只複查 13 隻）

| 編號 | 名稱 | 模型 | 動作 | 狀態 |
|---|---|---|---|---|
| M001 | 星露啵啵 | **程式模型 V3.8R**（A 的程式碼，沒有 GLB） | 5 個，使用者已驗收鎖定 | 遊戲中 |
| M002 | 苔角獸 | Rig V1 HQ／Lite | 7 | 遊戲中 |
| M003 | 雲絨鳥 | Rig V1 | 7（建議回待機從 0.77／0.76 s） | 遊戲中 |
| M004 | 風羽狐 | Rig V1.1 | 7 | 遊戲中 |
| M005 | 星雲咩咩 | Rig V1 | 7 | 遊戲中 |
| M006 | 胡蘿蔔大王（精英） | Rig V1 | 7 | 遊戲中 |
| M007 | 王冠重錘兔（Boss） | Rig V1 | 7 | 遊戲中 |
| M008～M010、M012 | 星廢垃圾場 | Rig V1 | 7 | 資產完成，等 B 的正式地圖 |
| M011 | 回收無人機 | **Rig V1.1**（只修 Death） | 7 | 修正版，等 A 採用 |
| M013 | — | Rig V1 | 7（建議 Idle⇄Move 淡入 0.3 s） | 資產完成 |
| M014 | 廢棄機甲王（Boss） | Rig V1.1 | 8 | RC2 已接（測試頁）＋伺服器同步 |

**為什麼是 13 隻：** 第 10 輪的動作複查工具 `anim_audit.py` 是離線讀 GLB 骨架和蒙皮的。M001 是 A 用程式碼即時組出來的模型，沒有 GLB 可讀，而且它的 5 個動作已經由使用者驗收鎖定，所以沒有列入。其他 13 種都複查了，M014 V1 和 V1.1 都有查。

**缺什麼：** 14 隻都不缺模型，不需要重新生成。

---

## 3. 星靈寵物第一批：6 個資產卡

- 完整卡片：`docs/pets/PET_ASSET_CARDS_BATCH1.md`。
- 程式資料：`src/pets-c/petAssets.ts`。
- 每張卡都有：
  - 資產編號、建議正式中文名、物種、成長階段
  - 原畫參考、外觀與配色
  - 寬高深、原點與朝向
  - HQ／Lite 面數、貼圖規格
  - PNG 檔名、Tripo RAW GLB 檔名
  - ChatGPT 單獨建模圖的完整提示詞，每段都標了圖片名稱和依據哪張圖
  - Tripo 建議設定
  - 骨架與動作需求

| 資產編號 | 建議名稱 | 物種 | 階段 | 高度 | HQ／Lite 面數 |
|---|---|---|---|---|---|
| PET01_StarSprout_Initial | 芽芽 | 星芽靈 | 初始 | 0.075 m | 2500／1200 |
| PET01_StarSprout_Complete | 星花靈 | 星芽靈 | 完成體 | 0.22 m | 4000／2000 |
| PET02_StarWisp_Initial | 光點點 | 星光精靈 | 初始 | 0.075 m | 2500／1200 |
| PET02_StarWisp_Complete | 星冠精靈 | 星光精靈 | 完成體 | 0.22 m | 4000／2000 |
| PET03_StarFeather_Initial | 啾啾 | 星羽鳥 | 初始 | 0.075 m | 2500／1200 |
| PET03_StarFeather_Complete | 星翎鳥 | 星羽鳥 | 完成體 | 0.22 m | 4000／2000 |

- 高度直接用 `pets.json` 的 `visual.stageSize`，沒有改任何數值。
- 一張圖只畫一個模型，不合併不同寵物或階段。
- 動作：
  - 共通：Idle、Follow、Happy、Eat、Evolve。
  - 初始型多一個 Hatch。
- **名稱和設計都是建議，要等使用者確認後才生成。**

---

## 4. 寵物模型到貨前先完成的架構（`src/pets-c/`）

| 模組 | 內容 |
|---|---|
| `petAssets.ts` | 6 個資產的檔名、大小、動作對照、面數預算；LOD 距離（10 m 完整、24 m 每 3 格更新一次、更遠隱藏） |
| `petAnim.ts` | 動作狀態：Idle⇄Follow 依速度切換，有遲滯避免抖動。單次動作的優先順序是 Evolve > Hatch > Eat > Happy，Eat 結束後接 Happy |
| `petMotion.ts` | 跟隨規則：一次跳超過 4 m 或換地圖就直接出現在主人旁邊，並播放「重新出現」特效；落後 1.5 m 以上加速追上；超過 8 m 也直接出現 |
| `petFx.ts` | 孵化、進化、餵食、開心、重新出現的特效配方；孵化在 0.95 s、進化在 1.55 s 換成新模型 |
| `PetRigVisual.ts` | 載入 GLB 並用 LOD 驅動動作。每個場景一份快取，場景釋放時自動清掉。檔案還沒到時回傳 null，**繼續用 A 現有的程式寵物** |
| `PetLab.ts`（`?lab=pets`） | 跟隨、事件、多寵物、換地圖四種測試，用 A 的 `PetFollower`（只讀） |

**測試結果（CI，Chromium＋WebKit 都通過）：**
- 跟隨：與主人距離永遠 ≥ 0.15 m；停下後 1 秒內站定；轉彎、停止、瞬移、換地圖都正確切換動作，並播放重新出現特效（3 次）。
- 事件：孵化 → 餵食 → 開心 → 進化依序正確；優先順序低的動作會被忽略；結束後特效全部回收。
- 40 隻寵物同場：
  - 用測試替身 GLB：每格更新平均 0.31～0.34 ms。
  - LOD 分層：完整 15、降頻 15、隱藏 10。
- A 現有的程式寵物 40 隻：多 255 個網格、204 個材質（每隻約 6 個網格）。多人場景的繪製次數偏高，正式模型每隻 1 個網格、1 個材質會好很多。
- 換地圖 4／8 次：寵物快取不累積，舊模型只留 1 份。
- iPhone 跟隨手感與多人效能：**待驗收**。

**給 A 和 D 的接口：** `docs/pets/PET_INTERFACE_SPEC_A_D.md`，只是規格，沒有改他們的分支。
- A：
  - 建議 `PetFollower` 加 `place()`（瞬移或換地圖時直接定位）和 `setVisible()`。
  - 用 `PetRigVisual.create()`，檔案不在時退回程式寵物。
- D：
  - 建議同步欄位 `pet.sp`（物種）、`pet.st`（階段）、`pet.soul`。
  - 建議事件 `petfx`（孵化、進化、餵食），讓其他玩家也看得到。
  - 不改任何規則或數值。

---

## 5. 角色效能分析（只分析，沒有修改 A 的角色）

完整分析：`docs/assets/CHARACTER_PERF_ANALYSIS_FOR_A.md`

- 約 20 萬面的是舊版 **C1.0-B5b HQ**：26 個網格、26 個材質。
  - 男：頭髮 46,837、頭 24,888。
  - 女：頭髮 38,973＋馬尾 11,962，裙子 4 層共 68,092。
- A 正在整合的 Tripo n75 男性初心者只有 9,609 面、1 個材質、82 個骨頭，已經在建議範圍內。
- A 另外寄了〈角色效能盤點＋LOD 建議〉，原則是頭髮和臉不減面。C 同意，也照它調整了建議順序（分析文件 §3.0）：
  1. **材質合併**：本機角色 26 個網格只有 1 張貼圖，依材質合成 2～4 個網格，draw call 約 26 → 2～4。面數和外觀不變，骨架不變。
  2. **陰影代理**：只讓 body_far 投影，陰影 draw call 約 26 → 1。
  3. **女裝內層**：只刪被外層完全遮住的內側面，刪除前後附對照圖。
  4. **頭髮、臉減面**：只當作選項保留，使用者看過對照圖才考慮，預設不做。
- 多人：近模型最多同時顯示最近的 8～12 人，遠處的人降低動作更新頻率，超過顯示上限只顯示名牌。
- 六職業與女性 Tripo 版：
  - 建議預算 LOD0 ≤ 25k 面、≤ 3 次繪製；LOD1 ≤ 12k；LOD2 ≤ 4k。
  - 共用 n75 骨架。
- 對 iPhone 的實際影響：**待驗收**。

---

## 6. A 的集中交接清單（第 10＋11 輪合併版）

| # | 項目 | 檔案／API | A 要做的事 | 必要？ |
|---|---|---|---|---|
| 1 | **M011 V1.1 死亡動畫** | `M011_RecycleDrone_Rig_V1_1_{HQ,Lite}.glb`（`assets/monster-rigs-m008-m014` @ `39c43e7`） | 垃圾場整合時用 V1.1：死亡改成從懸停位置掉落，其他動作和 V1 相同 | 建議 |
| 2 | **M013 動畫切換淡入** | `monsterAnimHint("M013")` → 淡入 0.3 s | Idle⇄Move 兩個姿勢差很多，RiggedMonsterVisual 切換時用 0.3 s 淡入 | 建議 |
| 3 | **M003 回待機起始時間** | `monsterAnimHint("M003").idleResumeAt`：Attack 後 0.77 s、Hurt 後 0.76 s | 回到 Idle 時從這個時間開始播，接得比較順 | 建議 |
| 4 | **六職業特效** | `classKits.ts`：鐵匠 forge、法師 star、祭司 holy、小丑 jester，另外兩職業沿用原本配色；`?lab=classfx` | 職業技能正式定案時沿用主色 | 參考 |
| 5 | 職業展示技能 | `CLASS_SHOWCASE`：18 個 | **尚未定案，不是正式技能名稱或數值**，只供展示與測試 | 參考 |
| 6 | **怪物貼圖畫質方案** | `resolveMonsterLod({ quality, isIOS, override, family })`、`detectIOS()` | iPhone 原野用 Lite、垃圾場用 HQ（都不減面）；保留 `monlod` 參數和 HQ 檔案 | 建議；**待 iPhone 驗收** |
| 7 | 原野怪物攻擊特效 | `monsterAttackFxFor(id)`＋`fx.monsterAttack(...)` | 怪物開始攻擊那一格呼叫 | 可選 |
| 8 | 多人去重 | `playSkill(..., { castKey })`、`monsterAttack(..., { castKey })` | 傳伺服器的施放序號 | 建議 |
| 9 | Boss 同步 | `BossCastSync.sync(net.bossCastsActive())` | RC2 已接，不用再改 | 已完成 |
| 10 | 其他玩家特效透明度 | `fx.vfx.remoteAlpha`（預設 1） | 實機覺得畫面太花再調低 | 可選 |
| 11 | 寵物正式模型 | `PetRigVisual.create()`、`petAssetAvailable()`；接口見 `PET_INTERFACE_SPEC_A_D.md` | 模型到貨後接上；沒有檔案時照舊用程式寵物 | 等模型 |
| 12 | **換地圖記憶體修正 ①** | A 的 `loadRiggedAsset` 快取 | 場景釋放時（`scene.onDisposeObservable`）刪掉該場景的快取，並呼叫 `asset.dispose()` | 建議 |
| 13 | **換地圖記憶體修正 ②** | A 的 `RiggedMonsterVisual.dispose()` | 釋放 clone 出來、但不屬於 container 的材質貼圖（做法見 `MonsterMemLab.ts` 的 `disposeProper`） | 建議 |
| 14 | 角色效能 | `CHARACTER_PERF_ANALYSIS_FOR_A.md` | 做六職業與女性角色時參考預算 | 參考 |
| 15 | 測試頁 | `?lab=monstermem`、`?lab=pets`、`?lab=classfx`、`?lab=monsters` | 部署後集中驗收 | — |

所有變更都是新增或可選參數：
- A 現在的呼叫方式不受影響。
- `attackFxFor()` 的行為不變。
- 調色盤只新增，沒有刪改。

---

## 7. 測試

| 項目 | 結果 |
|---|---|
| 型別檢查、單元測試（含 `round11-pets.test.ts` 6 項） | 通過 |
| D 同步相容（3011 項） | 通過 |
| 第 11 輪 E2E（`?lab=pets`＋`?lab=monstermem`） | Chromium 38/38、WebKit 36/36。WebKit 沒有 `gc()`，所以少了 2 項需要強制回收記憶體的檢查 |
| classfx | 每個瀏覽器 25/25 |
| 怪物展示 | 每個瀏覽器 396/396 |
| 戰鬥特效 E2E、n75 相容 E2E | 通過 |
| **整體 CI** | **`46265380891` 全部通過**（commit `fe6799d`，所有測試步驟都有跑；只有部署步驟照暫停規則跳過） |
| iPhone 實機 | **全部待驗收**；FPS 不填 |

## 8. 分支、commit、備份

| 項目 | 值 |
|---|---|
| 第 11 輪 | `feature/combat-vfx-r11-pets` @ **`fe6799d`**（CI `46265380891` 全部通過） |
| 備份 | `backup/combat-vfx-r11-fe6799d` |
| 測試結果 | `results/combat-vfx-46265380891` 分支：`r11/report.json`、`classfx/`、`monster-showcase/` |
| 第 10 輪（沒有變動） | `feature/combat-vfx-r10-audit` @ `4c9bee1`；備份 `backup/combat-vfx-r10-final-4c9bee1` |
| M011 V1.1 資產（沒有變動） | `assets/monster-rigs-m008-m014` @ `39c43e7`；備份 `backup/monster-rigs-m011-v11-39c43e7` |
| A 在 RC2 採用的版本（沒有變動） | `feature/combat-vfx-boss-sync` @ `3bf69bc` |

這份報告之後只加了一個文件 commit（標 `[skip ci]`），程式和 `fe6799d` 相同。
