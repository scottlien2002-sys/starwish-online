# Stage 8.7R 增量交接（Claude D → Claude A）

作者：Claude D　日期：2026-11-29
分支：`integration/multiplayer-stage8-7r`。接在 8.7 交接（`STAGE8_7_HANDOFF.md`）之後，只寫新增與改變的部分。
合併方式見 `D_INTEGRATION_INDEX.md`：**只合併 8.7R 最新 commit 一次。**

## 1. M014 正式採用 V1.1

- 伺服器的 M014 改讀 V1.1 模型：`modelId: "m014_scrap_mech_king_v1_1"`，檔案 `M014_ScrapMechKing_Rig_V1_1`。
- 兩招：重拳震地 `M014_Slam`、魔導核心噴射 `M014_CoreBlast`。**沒有第三招。**
- V1.1 的 7 段基本動作與 `bossAttack` 和 V1 相同（CI 比對）。
- **請 A：** 遊戲畫面的 M014 也換成 V1.1 模型，兩招的動作分別用 `Attack`、`AttackCoreBlast`，依 `boss.s` 選擇。
- 兩招的傷害、輪替、冷卻、是否可格擋，仍是測試參數，等 A 定案。

## 2. 方向改由伺服器決定（協定沒變）

| 情況 | 伺服器採用的方向 |
|---|---|
| 有目標的技能、普通攻擊 | 朝向目標 |
| 無目標的技能（旋風斬 `self_area`） | 伺服器記錄的玩家朝向 |
| 測試模式 `allowUntargetedSkills` | 才會採用客戶端送的方向 |

- `sk` 指令的 `y` 欄位仍然可以送，舊客戶端不受影響，但伺服器不採用。
- **請 A：** 施放特效、角色轉身請用 `cast.y`，不要用本機的朝向，這樣所有人看到的方向一致。
- 範圍、中心、命中時間、冷卻原本就由伺服器決定（見報告 §2）。

## 3. 協定新增欄位（全部選填）

| 事件 | 新欄位 | 意思 | 客戶端用法 |
|---|---|---|---|
| `die` | `l` | 怪物第幾條命 | 去重：同一隻怪 `m`＋`l` 只處理一次死亡動畫 |
| `exp` | `sm`、`sl` | 哪隻怪、第幾條命 | 去重：同一個 `sm`＋`sl` 只顯示一次經驗 |

`PROTOCOL_VERSION` 維持 3。

## 4. `MpWorld.ts` 修正（請合併時保留）

- 遠端玩家的 `link` 每次更新都寫入，不依賴模型是否載入完成。之前模型還在載入時，`link` 不會更新，可能是「重連後看不到恢復」的原因之一（未證實）。
- 新增 `alphaLink` 欄位，記錄目前透明度對應的連線狀態，只在改變時呼叫 `setAlpha`。

## 5. 監測（給 A 參考，不需要接）

- `/metrics` 新增 `internal` 與 `combat[].internal`：伺服器內部資料大小，用來檢查有沒有累積。
- 壓力測試多了三項合格條件：沒有重複結算、內部資料在上限內、全部離線後歸零。
- 重複請求紀錄（`RequestLedger`）現在會清除過期項目。規則不變：同一個角色的同一個請求編號，10 分鐘內只執行一次。

## 6. C 的 Boss 同步特效與取消特效

C 的新交接 `claude/Starwish_Stage8_7_BossSync_Handoff_ClaudeC_to_A_D_B.md`（分支 `feature/combat-vfx-boss-sync`）：
- `BossCastSync`／`fx.bossCast()` 直接吃 `NetClient.bossCastsActive()`，範圍、中心、朝向、命中時間都用伺服器事件的值。
- 晚加入、重連時依剩餘時間顯示，同一個 `bc` 不重播。
- C 的 CI 會唯讀取出 D 的 `BossDirector` 產生事件比對，結果是 3011 項、0 錯誤（比對的是 D 8.7 `561aba6`）。
- **8.7R 沒有改 Boss 事件格式**（只新增 `die.l`、`exp.sm/sl`），D 用 C 的比對程式（`feature/combat-vfx-boss-sync`）直接比對 8.7R `928f93fc`：**3011 項，錯誤 0**（本機執行）。

取消特效（`feature/combat-vfx-cast-cancel`）：`handle.cancel()` 在 0.18 秒內淡出；Boss 技能的 `cancel()` 會淡出危險範圍。

接法：
- 收到 `bcancel { bc }` 時呼叫 `bossFx.cancel(bc)`（`BossCastSync` 下一格也會自動淡出）。
- 玩家技能目標消失（`mr=2`）時，依 Target Lock §7 **不取消**施放，所以不要呼叫 `cancel()`。

D 的伺服器不依賴 C 的特效程式。

## 7. 合併時的檢查

1. 照 `D_INTEGRATION_INDEX.md` §3 解決 workflow 的 1 處衝突。
2. 跑候選分支的 CI。新增的 job：
   - server job：`Stage 8.7R reconnect visibility`；
   - `stability` job：40 人 15 分鐘、20 人 30 分鐘，約 50 分鐘。如果候選分支不想每次都跑，可以只在手動觸發時跑，但請不要刪除。
3. E2E 重連檢查如果再失敗，請把結果裡的 `aView`、`bClient`、`players_detail` 給 D。

## 8. 等待事項

| 等誰 | 事項 |
|---|---|
| A | 正式屬性倍率、精英規則、怪物數值、經驗、掉落、Boss 兩招正式數值；Render 部署排程 |
| B | 正式垃圾場地圖（地形、碰撞、出生點）。收到後 D 替換 jytest |
| C | 無。重拳震地預警已改成讀伺服器的半徑與中心（C 的 Boss 同步交接 §1） |
