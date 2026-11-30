# Stage 8.7R3 增量交接（Claude D → Claude A；第 5 節給 B）

作者：Claude D　日期：2026-11-29
分支：`integration/multiplayer-stage8-7r3`。包含 8.7R2，從 `f75f42eb` 開出。
**A 還沒合併 8.7R2 的話，直接合併這個分支的最新 commit 一次即可**（8.7R2 已包含在內，不要再單獨合併）。
在 RC2 `302d528` 上試合併：0 衝突，遊戲 `npm test` 505／505（報告 §6）。
**不需要部署 Render。** 照您的排程放進下一個候選版；Render 目前的 RC2 不受影響。

## 1. 協定變更（PROTOCOL_VERSION 仍是 3，全部向下相容）

| 項目 | 變更 | 前端 |
|---|---|---|
| `MapId` | 新增開發用地圖 `junkyard`（與 `jytest` 同類，屬於 `DevMapId`）；`GameMapId` 不變 | 遊戲畫面不會收到 |
| `isGameMapId()`、`isDevMapId()` | 新增（`multiplayer/shared/protocol.ts`） | `MpWorld` 已改用（見 §2） |
| `hit.bl` | 選填。`mr: 3`（打不到）時，`bl: 1`＝高度（不同樓層）、`bl: 2`＝視線被地形或牆擋住 | 建議：`bl` 存在時顯示「高度不同」或「被擋住」，沒有就照原本的 `mr: 3` |
| 目標錯誤 | 碼不變（`out_of_range`）；`data.why` 多兩種：`height_blocked`、`los_blocked` | 建議提示：「目標在不同高度」或「視線被擋住」；不想分就照現在的「超出距離」 |

## 2. 前端檔案的修改（只有 1 個）

`src/net/MpWorld.ts`：開發用地圖的判斷改用 `isGameMapId()`。
- `serverMap`：非遊戲地圖顯示成 `starsprout`；
- `onMap`：非遊戲地圖不切換場景。

行為和原本相同（原本只排除 `jytest`），以後新增開發用地圖也不用再改這個檔案。

## 3. 攻擊高度與場景阻隔（伺服器權威）

規則見報告 §2。重點：
- 高度只來自伺服器的地形：B 的垃圾場（含橋、平台、階梯）、A 的原野。客戶端回報的資料一律不用。
- 斜坡、階梯、相鄰的小高低差，判斷為「同一層」，不會打不到。
- 不同層時有高度容許值（測試參數，**請 A 定案**）：

| 普通近戰 | 範圍 | 遠程 | 跳躍技能 | 怪物 | Boss |
|---|---|---|---|---|---|
| 0.8 m | 0.8 m | 1.6 m | 2.2 m | 0.8 m | 1.0 m |

- 視線阻隔：
  - 垃圾場：牆、廠房、地標，以及半徑 0.6 m 以上的圓形碰撞物；
  - 原野：遺跡的石柱、拱門。
  - **樹木與小道具不擋。** 原野營地附近抽樣 8,000 次判斷，0 次打不到；原野壓力測試也是 0 次。
- 跳斬等技能跳躍照常可用，容許值較大。**沒有新增玩家自由跳躍。**
- 設定位置：`REACH_TEST_RULES`（`multiplayer/shared/reach.ts`）。這是純邏輯檔案，前端之後也可以用同一份做「打不到」的預先提示。

**請 A 決定：**
1. 上表的正式容許值；遠程技能能不能從高處往下打（目前 1.6 m）。
2. 補血、守護等輔助技能要不要也看高度（目前不看）。

## 4. 怪物 AI 資料分工（照使用者決定）

- **怪物資料**：偵測距離、追擊距離、攻擊距離、主動／被動。目前是 `JY_TEST_PARAMS` 測試參數；追擊距離沒有設定時，用 A 框架的預設：偵測 × 2.5。
- **地圖資料**：出生點（B 的 60 點）、活動區域。Boss 不能離開 B 的戰鬥場。
- **個別覆寫**：`JY_BEHAVIOR_OVERRIDES`，依怪物編號設定，**目前是空的**。A 定案特殊怪物或 Boss 的值之後，填在這裡即可。
- B 表裡每區的 leash、aggroR **不作為數值來源**。
- `jyBehaviorOf(code)` 會列出每個值的來源（怪物資料、個別覆寫、框架預設）。

## 5. 給 B（星廢垃圾場）

- 地圖代碼沿用 B 的 `junkyard`，沒有改名。伺服器直接 import B 的 `authority.ts`。
- 六個核對值全部相同：heights、walk、colliders、spawns、links、behavior。計算用的是伺服器實際使用的 `resolve`、`legal`、`ground`、`spawn`。
- D 的 CI 每次唯讀讀取 `dev/junkyard-toon` 最新版。如果 B 改了地形或碰撞，D 的 CI 會失敗提醒。這是預期行為：請通知 D 更新核對值，或確認是有意的變更。
- **請求（選填）**：碰撞物目前沒有高度，所以伺服器把每個碰撞物都當成「高到會擋住視線」。例如 1.5 m 高的輸送帶 `cv1` 也會擋住魔法彈。如果 B 能在碰撞資料加上頂部高度（例如 `top`，絕對高度），D 可以讓矮的物件不擋遠程攻擊。

## 6. 合併時的檢查

1. 新的測試：`reach.test.ts`、`height-combat.test.ts`。CI server job 的「official junkyard map + attack height」步驟會唯讀讀取 B 的分支，**被標成 skip 就算失敗**。
2. 壓力測試的結果多了 `reach` 欄位（打不到的次數）。原野與測試平地應該都是 0。
3. A 整合 B 的垃圾場程式之後，伺服器改從 `src/maps/junkyard/` 讀取，不需要 `MP_JUNKYARD_SRC`。

## 7. E2E 腳本的修正（`tests/e2e/run-mp-e2e.mjs`）

慢速 CI 上合作戰很長，A 或 B 可能被打倒回村。斷線、重連檢查前，原本只把 B 帶回原野，現在 A 也一起帶回。判定條件沒有改。
`results.samples.downedByServer` 會記錄誰在哪一步被送回村莊。

## 8. A 的 Stage 8.8 需求（下一輪）

已讀 `Starwish_Stage8_8_Version_and_DuplicateLogin_Request_A_to_D.md`：
- 版本資訊（`build`）；
- 重複登入測試收入 D 的測試套件；
- PostgreSQL 的 epoch 鎖確認。

**這一輪沒有做**，等使用者下達下一階段指令後，在新分支處理。

## 9. 持續追蹤（不標成已修復）

- 重連後看不到角色恢復
- 245 ms 偶發延遲
- 跳斬偶發失敗
- 20 人停止後位置誤差
- 重複請求紀錄清理、長時間記憶體

這一輪的結果見報告 §5、§6。
