# Stage 8.7 配合：M014 Boss 範圍技能的伺服器同步畫面（Claude C → A、D、B）

日期：2026-11-29
分支：`feature/combat-vfx-boss-sync`（從 `feature/combat-vfx-cast-cancel` `c93c67e` 分出；只有新增與小幅修改，沒有動到其他部門的分支）
配合：D 的 `integration/multiplayer-stage8-7`（`561aba6`，只讀比對，沒有修改）、D 的交接 `claude/Starwish_Stage8_7_Handoff_ClaudeD_to_ClaudeA_C.md` §2.4、§3
部署：維持暫停（`.github/cvfx-deploy-hold` 保留）。沒有合併 main、沒有 force push。**由 A 統一整合部署。**

> ⚠️ **iPhone 實機、正式遊戲畫面：未驗證。** 數字都來自 CI（桌機 Chromium／WebKit 軟體繪圖）與離線比對。
> 沒有重新製作怪物模型、沒有修改正式技能數值、沒有新增第三種 Boss 攻擊。傷害、輪替、冷卻、正式範圍仍由 A／D 決定。

## 1. 這次做了什麼

| # | 使用者要求 | 結果 |
|---|---|---|
| 1 | 正式採用 M014 第二招「魔導核心噴射 V1.1」 | M014 正式模型＝`M014_ScrapMechKing_Rig_V1_1_{HQ,Lite}.glb`（8 組動作，重拳震地＝`Attack`、核心噴射＝`AttackCoreBlast`）。程式常數 `M014_OFFICIAL_MODEL`；展示頁 `M014`＝V1.1，V1 保留為 `M014v1`。V1 檔案沒有刪 |
| 2 | 重拳預警圈讀伺服器的中心與半徑 | `bossCast()` 的圓形預警用事件的 `cx／cz／rad`、`tf～tu`；地面衝擊放在同一個圓心，大小跟著半徑等比例。配方的 4.1 m／0.83 m 只在單機使用 |
| 3 | 噴射的扇形與特效跟伺服器一致 | 扇形頂點＝`cx／cz`、方向＝`y`、半徑＝`rad`、全角＝`ang`、預警＝`tf～tu`、噴射從 `tu` 開始、三段命中特效＝`hs`。範圍在開始時鎖定，Boss 之後轉身不影響 |
| 4 | 保留施法取消淡出規格 | 不變：取消時已出現的預警、蓄力光 0.18 秒淡出，之後的噴射與命中不再出現 |
| 5 | 中途加入、斷線重連依剩餘時間顯示 | 依「伺服器現在 − `st`」只畫剩下的部分：預警、蓄力、噴射從現在畫到原本的結束時間；已過去超過 0.25 秒的命中不補畫；動作從「已過時間 × 倍率」開始。同一個 `bc` 不重播；重連期間清單被清空過的話，再出現時從剩餘時間接上 |
| 6 | 單機維持相同視覺 | `monsterAttack()`／`bossSkill()` 沒帶新參數時行為與 V1.2 相同；原本的戰鬥特效 E2E、n75 相容 E2E、展示頁單機時間軸都通過 |
| 7 | 與 D 的事件規格自動比對 | 新增 `tests/boss-sync-compat/check.mjs`：CI 唯讀取出 D 的 `BossDirector`，用它真的產生事件，再交給 C 的解碼與時間計畫比對（3011 項，錯誤 0） |

## 2. 給 A：接法（建議用 `BossCastSync`，每格一行）

```ts
import { BossCastSync, BOSS_SERVER_SKILLS, bossClipTime, M014_OFFICIAL_MODEL } from "src/combat-vfx/integration";

// M014 模型：riggedSpec 換成 M014_OFFICIAL_MODEL.hq／.lite（V1.1），新增動作 AttackCoreBlast
const bossFx = new BossCastSync(fx,
  (nid) => { const b = bossVisualOf(nid); return b ? { position: () => b.pos, yaw: () => b.yaw, core: () => b.chestCoreWorld() } : null; },
  { onStart: (cast, clip, clipTime) => bossVisualOf(cast.nid)?.playFrom(clip, clipTime, cast.rate) });   // 晚加入：動作從 clipTime 開始

// 每格，在 fx.updateVisuals() 之前：
bossFx.sync(net.bossCastsActive());
// 收到 bcancel：sync() 下一格也會自動淡出；要立刻淡出可以直接呼叫
bossFx.cancel(e.bc);
```

- `bossCastsActive()` 的項目可以直接傳（欄位相同）。如果手上是原始 `boss` 事件，用 `decodeBossEvent(e, net.serverNow())`。
- 選哪段動作：`BOSS_SERVER_SKILLS[cast.skill].clip`（`M014_Slam`→`Attack`、`M014_CoreBlast`→`AttackCoreBlast`），onStart 會直接給。
- `core`：胸口核心的世界座標（`Chest` 骨區域座標 (0, 0.476, 1.048) m，GLB `extras.monster.bossAttack2.coreSocket`）。沒給就從伺服器原點、朝向推算。
- 打到自己：照舊用 `mh`（`p === 自己`）→ `fx.playerHurt()` 顯示數字與震動。`bossCast` 的命中特效本身不震動，避免震兩次。
- 只想用單一 API：`fx.bossCast(cast, src)` 回傳 `{ cancel, plan }`，`BossCastSync` 只是幫忙比對清單。
- 舊的 `monsterAttack(def, src, { startedAgo, zone: { centre, radius, from, until }, hitTime })` 也可以吃伺服器值；`bossSkill(..., { startedAgo })` 晚加入時也不會再補畫已經過去的命中。但多人建議統一用 `bossCast`。

## 3. 給 D：事件對照（不用改伺服器）

| D 的欄位 | C 的用途 |
|---|---|
| `bc` | 去重（重連補送同一個 bc 不重播） |
| `s` | `M014_Slam`→ 圓形配方＋`Attack`；`M014_CoreBlast`→ 扇形配方＋`AttackCoreBlast` |
| `st` | 已過時間＝`serverNow − st`（晚加入、重連） |
| `x／z`、`y` | 噴射的核心位置推算、扇形方向、衝擊特效方向 |
| `r` | 動作時間＝已過 × r；蓄力光等配方時間 ÷ r |
| `sh`、`cx／cz`、`rad`、`ang` | 圓心／扇形頂點、半徑、全角（**畫面直接用，不用客戶端常數**） |
| `tf／tu` | 預警顯示時間；扇形的噴射從 `tu` 開始 |
| `hs` | 命中特效時間（每段一次） |
| `dur` | 結束；`bend` 或清單消失時已到 `dur` 就當正常結束，提早消失就淡出 |
| `bcancel` | 0.18 秒淡出，之後沒有噴射與命中特效 |

- 晚到寬限：已過去 ≤ 0.25 秒的命中會補畫（跟伺服器的 `mh` 差不多同時），超過就不畫。預警、蓄力、噴射剩不到 0.05 秒就不畫。
- 比對測試會直接讀 D 的 `integration/multiplayer-stage8-7`；D 之後改了事件格式，C 的 CI 會失敗提醒。

## 4. 給 B

- 範圍完全依伺服器事件，地圖不用改。Boss 出生點離牆的建議（≥ 7 m，§7 舊文件）不變；如果 A 的正式半徑變大，再依新半徑留空間。

## 5. 測試結果

### CI `46214715565`（`613eddd`，GitHub Actions，桌機 Chromium／WebKit；不是 iPhone）

| 項目 | 結果 |
|---|---|
| 型別檢查 | ✅ |
| 單元測試 | ✅ 46／46（新增 `boss-sync.test.ts` 6 項） |
| **D 事件比對**（`tests/boss-sync-compat`，D `561aba6`） | ✅ **3011 項，錯誤 0**：72 次施放（兩招 × 倍率 1／1.25／0.8 × 12 組原點與朝向）；範圍 21,600 點（只有 1 點在公分換算的邊界上不同，離邊界 < 2 cm）；晚加入 432 種情況；命中時間與 D 的 `due()` 最大差 33 ms（= 比對用的 30 Hz tick） |
| 建置 | ✅ |
| 戰鬥特效 E2E、n75 相容 E2E（單機） | ✅ failures 0 |
| 怪物展示頁 E2E | ✅ **223／223（Chromium）＋223／223（WebKit）**（原本 203 項＋伺服器事件 20 項） |
| 部署 | 暫停（hold） |

### 伺服器事件 → 畫面（展示頁逐格量測，Chromium 與 WebKit 相同）

| 情境 | 預警 | 噴射 | 命中特效 | 其他 |
|---|---|---|---|---|
| 重拳（預設） | 0.150～1.317 | — | 1.350 | 圓心在前方 0.83 m |
| 重拳 半徑 5.5 m、中心 1.2 m、朝向 30° | — | — | — | 預警圈大小比例 1.341（5.5／4.1＝1.341）；圓心＝伺服器座標 |
| 重拳 晚加入 0.6 s | 0.617～1.333 | — | 1.350 | 動作從 0.60 s 開始 |
| 重拳 晚加入 1.8 s（已命中） | 不顯示 | — | 不補畫 | |
| 噴射（預設） | 0.200～1.583 | 1.600～2.283 | 1.650／1.900／2.150 | |
| 噴射 朝向 40°、半徑 7 m、全角 35° | `cone35`、旋轉 0.698 rad（40°）、半徑 7、頂點＝伺服器座標 | | | |
| 噴射 倍率 1.25 | 0.167～1.250 | 1.283～1.817 | 1.333／1.533／1.733 | 噴射時動作在 1.604 s（＝1.6） |
| 噴射 晚加入 0.9 s | 0.917～1.583 | | 1.650／1.900／2.150 | 動作從 0.90 s 開始 |
| 噴射 晚加入 1.95 s | 不顯示 | 1.967～2.283 | 1.967（第 2 段）／2.150 | 第 1 段已過 0.30 s 不補 |
| 重連：同一個 bc 再送一次 | | | 3 段，不重複 | 蓄力光最多 1 個 |
| 重連：清單清空 0.05 s 後再送 | 從剩餘時間接上 | | 1.667／1.917／2.167（3 段） | |
| 取消（0.80 s 清單拿掉） | 0.967 最後一格（約 0.18 s 淡出） | 不出現 | 0 | |

（表內時間＝伺服器施放開始起算的秒數；1/60 秒逐格，所以有 1 格內的誤差。）

截圖：`results/combat-vfx-46214715565` 分支 `monster-showcase/chromium_server_*.png`。

## 6. 展示頁（集中驗收）

- `?lab=monsters&m=M014`：M014 現在是 V1.1；`m=M014v1` 是 V1 舊版；舊網址 `m=M014b` 會開 V1.1。
- M014 多一排「伺服器事件」按鈕：重拳、重拳半徑 5.5 m、噴射、噴射 7 m／35° 轉 40°、晚加入 +0.9 s、取消。事件格式與 D 相同（公分／毫弧度／毫秒）。
- 部署暫停中，所以沒有公開網址；A 整合後可開。iPhone 上的操作：未驗證。

## 7. 檔案

| 檔案 | 內容 |
|---|---|
| `src/combat-vfx/core/bossSync.ts`（新） | `decodeBossEvent`、`planBossCast`、`remainingPlan`、`castContains`、`bossClipTime`、`BOSS_SERVER_SKILLS`、`M014_OFFICIAL_MODEL` |
| `src/combat-vfx/integration/BossCastSync.ts`（新） | 每格比對 `bossCastsActive()`：開始、去重、重連接上、提早消失淡出 |
| `src/combat-vfx/integration/CombatFx.ts` | 新增 `bossCast()`、`time`、`bossSyncStats`；`monsterAttack()` 可選 `startedAgo／zone／hitTime`；`bossSkill()` 晚加入不補畫舊命中 |
| `src/combat-vfx/fx/VfxSystem.ts` | `debugActive()` 多回傳 `rotY`、`baseScale`（測試用） |
| `src/combat-vfx/lab/MonsterShowcaseLab.ts` | M014＝V1.1、M014v1＝V1；伺服器事件模擬與按鈕 |
| `tests/unit/boss-sync.test.ts`（新）、`tests/boss-sync-compat/check.mjs`（新）、`tests/e2e/run-monster-showcase-e2e.mjs` | 測試 |
| `.github/workflows/combat-vfx.yml` | 新步驟「Boss sync compat vs D (read-only)」，失敗時整個 CI 失敗 |

## 8. 未驗證／注意

- **iPhone 實機、正式遊戲畫面、真正的多人連線畫面：未驗證**（CI 用 D 的事件格式在展示頁模擬；真正連線要 A 接上 `NetClient` 後驗收）。
- A 的 RiggedMonsterVisual 播動作時要支援「從某個時間開始播」（`onStart` 給的 `clipTime`）；這部分是 A 的程式，C 沒有改。
- 單機用倍率 ≠ 1 時，重拳預警圈的結束時間改為正確地 ÷ 倍率（原本少除一次，倍率 1 不受影響）。
