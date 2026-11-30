# Claude D 尚未由 A 整合的程式：集中交接清單（Stage 8.6 → 8.8 Final R1）

作者：Claude D　更新：2026-11-30（Stage 8.8 Final R1）

> **2026-11-30 更新（8.8 Final R1）：** A 的 `integration/stage88-playable`（`901eadcc`）已經包含 D 8.8（`84358147`）與 A 自己的序號修正。
> **請合併 `integration/multiplayer-stage8-8-final-r1` 的最新 commit 一次**（最後的程式 commit `8389e867`）。
> - 內容：
>   - 收入 A 的序號修正（同一行），A 的 `resume-seq.test.ts` 也和 `901eadcc` 相同，合併不會衝突；
>   - 舊 RC2 前端不會被送進垃圾場（`hello.cf`）；
>   - 換地圖時不沿用另一張地圖的座標；
>   - 村莊的自身數值帶魔力；
>   - `NetClient.skillLog`；
>   - 回滾演練。
> - 在 `901eadcc` 上試合併：0 衝突，遊戲測試 577／577，伺服器測試通過。
> - CI `46385223366`：舊預覽相容工作重跑後全部通過。備份 `backup/multiplayer-stage8-8-final-r1-8389e867`。
> - **Render 請用合併後的新 commit**，不要用 `a3e68fdf`／`901eadcc`（沒有舊前端保護）。
> - 細節：`STAGE8_8_FINAL_R1_REPORT.md`（Project：`claude/Starwish_Stage8_8_Final_R1_Report_and_A_Checklist_ClaudeD.md`）。

> **2026-11-30 更新（8.8）：** A 的 `integration/stage88-playable`（`2f0b2a84`）已經包含 8.7R2，還沒有 8.7R3、8.8。
> **請只合併 `integration/multiplayer-stage8-8` 的最新 commit 一次**：已包含 8.7R3，不要再單獨合併 8.7R3。
> - 程式 commit：`47d452d5`（三地圖串連、版本資訊、重複登入、輔助技能高度、E2E 倒地掛鉤）、`34d6e9a0`（阻隔物 `top`、E2E 重走）、`84358147`（跟上 B `world-links-88` 抵達點）；之後只有文件。
> - CI `46294280092`（`84358147`）重跑遊戲工作後全部通過；備份 `backup/multiplayer-stage8-8-84358147`。
> - 在 `2f0b2a84` 上試合併 `84358147`：0 衝突，遊戲測試 558／558，伺服器測試通過。
> - 環境變數、資料庫、前端欄位：見 `STAGE8_8_A_HANDOFF.md`（Project：`claude/Starwish_Stage8_8_A_Handoff_ClaudeD_to_ClaudeA_B.md`）。
> - 下面的 8.7R3 段落保留作紀錄。

> **2026-11-29 更新（8.7R3）：** A 的 RC2 `302d528` 已經包含 8.7R（文件 `437e6fb8`）。
> **還沒整合的是 8.7R2＋8.7R3**：請只合併 `integration/multiplayer-stage8-7r3` 的最新 commit 一次（已包含 8.7R2，不要再單獨合併 8.7R2）。
> - 程式 commit：`8477d4c2`（8.7R2）、`1ede2650`、`156b113d`、`700281a3`（8.7R3）；
> - CI `46264819488` 全部通過；
> - 在 RC2 `302d528` 上試合併 `1ede2650`：0 衝突，遊戲測試 505／505；
> - 細節見 `STAGE8_7R2_A_HANDOFF.md`、`STAGE8_7R3_A_HANDOFF.md`。
> 以下第 1～6 節是 8.7R 之前的紀錄（已整合）。
用途：A 一次整合 D 的多人連線成果，避免重複合併或漏掉。

## 1. 結論：只需要合併一個 commit

D 的分支是一條直線，後一版都包含前一版：

```
8.6 8f0137c ─ 8.6R 391423d ─ e83af27 ─ 12400350 ─ 8.7 bed5598 … 561aba6 ─ 8.7R 67d8422 …（最新見 §5）
```

- A 的候選分支 `integration/stage87-mp-combat`（`cef2294`）已經包含到 **8.6R `391423d`**，包括 8.6、8.5B、mp81／mp82 遷移。
- **還沒整合的是 `391423d` 之後的全部 commit。** 請 A 直接合併 8.7R 分支最新的 commit 一次即可；8.7、8.6R 的文件 commit 都已經包含在裡面，不要再單獨合併或 cherry-pick。
- 合併後，`integration/multiplayer-stage8-6r`、`integration/multiplayer-stage8-7` 兩個分支不用再處理。

## 2. 尚未整合的 commit（依時間順序）

| 階段 | commit | 內容 | 依賴 |
|---|---|---|---|
| 8.6R 文件 | `e83af27`、`12400350` | 8.6R 報告：最終 CI 結果、備份分支名稱 | 8.6R `391423d` |
| 8.7 | `bed5598` | 垃圾場測試場景 jytest；M008～M014（測試參數）；屬性介面；M013 精英；M014 Boss 範圍技能；慢 tick 追蹤；E2E 重連追蹤；C 資料比對 | 8.6R |
| 8.7 | `48fd410` | 晚加入測試修正 | `bed5598` |
| 8.7 | `f0d8086` | `cast.cd`（技能冷卻，給 A 的技能列） | `bed5598` |
| 8.7 | `03f2086` | E2E `ensureBInField` 換頁期間容錯；Boss 取消原因統計 | `bed5598` |
| 8.7 文件 | `561aba6` | 8.7 報告與交接 | — |
| 8.7R | `67d8422` | M014 V1.1 正式採用；方向改由伺服器決定；死亡、經驗帶「第幾條命」；內部累積監控；穩定性測試；Boss 混合測試；重連追查；`MpWorld` 連線狀態修正 | 8.7 |
| 8.7R | `928f93fc` | 壓力測試改用正確的洩漏檢查（離線後歸零）；重複請求紀錄清除過期項目（`server/RequestLedger.ts`） | `67d8422` |
| 8.7R 文件 | 之後的 commit | 8.7R 報告、A 增量交接、本清單 | — |

## 3. 會和 A 分支同時改到的檔案

以 A 的 `cef2294` 試合併 D 的 8.7R `67d8422`。只在本機測試，沒有推送：

| 檔案 | 結果 | 處理 |
|---|---|---|
| `.github/workflows/multiplayer-stage8.yml` | **衝突 1 處**，在 Target Lock 一致性步驟 | 保留 A 的 `if [ "${GITHUB_REF_NAME#integration/stage87-}" … ]` 分支判斷；把 D 新增的「Stage 8.7 junkyard data compatibility」步驟接在後面。D 另外新增的步驟（reconnect visibility、junkyard、stability job）不衝突 |
| `src/net/MpWorld.ts` | 自動合併 | D 改了三處：`serverMap`／`onMap` 過濾 jytest；遠端 `link` 不依賴模型是否載入；`alphaLink` 欄位 |
| `tests/e2e/run-mp-e2e.mjs` | 自動合併 | D 改了重連檢查：等「這一次」的重連，加上追蹤紀錄；`ensureBInField` 換頁容錯 |

試合併後（照上表解決衝突）的檢查結果：

| 檢查 | 結果 |
|---|---|
| 遊戲型別檢查 | 通過 |
| 伺服器型別檢查 | 通過 |
| 遊戲 `npm test` | 491/491 通過 |
| 伺服器 unit | 16 通過（`928f93fc` 後 17） |
| targeting | 9 通過 |
| junkyard | 11 通過 |
| combat-sync | 2 通過 |
| Target Lock 一致性（A `cef2294`） | 通過 |
| C 資料一致性 | 271 項通過 |

`928f93fc` 只改 D 自己的檔案（`RequestLedger.ts`、`load-stage85.ts`、`unit.test.ts`），A 沒有改過，不會增加衝突。

E2E 沒有在試合併上跑，請 A 合併後在候選分支的 CI 確認。

## 4. 整合順序建議

1. **先合併 D（8.7R 最新 commit）**，照 §3 解決 workflow 衝突。
2. 跑 A 候選分支的 CI：多人 E2E 預設流程、n75 流程、WebKit。
3. 接遊戲畫面（A 排程），細節見 8.7 交接 §2：
   - 怪物等級、屬性、階級：`monsters().level/element/rank`
   - Boss 預警：`bossCastsActive()` 搭配 C 的 `monsterAttack()`／`bossSkill()`，收到 `bcancel` 時呼叫 `cancel()`
   - 技能冷卻遮罩：`cast.cd`
   - 目標錯誤提示：維持現狀（已經和 A 的文字相同）
4. C 的特效分支（`feature/combat-vfx-m014-coreblast`、`feature/combat-vfx-cast-cancel`）由 A 依 C 的文件整合。D 的伺服器不依賴 C 的特效程式，只讀 C 的動作資料，CI 會比對。
5. **Render 正式伺服器：** 公開網址要開多人時，需要更新到合併後的版本。協定新增的事件和欄位都是選填，舊客戶端不受影響。**D 不自行部署，由 A 排程後通知 D 執行。**

## 5. 8.7R 最新 commit、CI、備份

- 最新程式 commit：`928f93fc`，CI `46217603768` 全部通過。之後只有文件 commit。
- 請 A 合併 `integration/multiplayer-stage8-7r` 的最新 commit。
- 備份：`backup/multiplayer-stage8-7r-<最新 sha>`。
- 測試細節：`claude/Starwish_Stage8_7R_Stability_Report_ClaudeD.md` §7。

## 6. 不需要 A 整合的東西

| 分支 | 用途 |
|---|---|
| `backup/*` | 備份 |
| `results/mp85-*`、`results/mp87r-*` | CI 測試結果 |
| 測試場景 jytest | 正式伺服器不開放（要 `MP_DEV=1` 加 `MP_JUNKYARD_TEST=1`）。B 的正式垃圾場地圖完成後，由 D 換成正式地形 |
