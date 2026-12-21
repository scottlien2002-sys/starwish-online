# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-22 07:35（台北）｜第 2 輪結束

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/` ＝ `633e8f6`（9.1＋9.2a／b／c；gh-pages `5965c7c`，公開網址閘門通過）。CI & Deploy run 50913703097 最後的舊版 E2E 步驟在本輪結束時還在跑。
- **目前開發線**：分支 `auto/stage9`（程式 `633e8f6`＋文件與診斷工具 commit）。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`、`backup/gh-pages-stage9-pre-3`（`09f2b51`，9.2 部署前）。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。**建議給使用者的 Render 更新版本：`633e8f6`**（伺服器測試、多人、相容矩陣都在這個 commit 通過）。

## 本輪做了什麼
- 9.1x 重連可見性根因（CI 約 1～6 FPS × 固定取樣）＋測試拆成資料層／畫面層。
- 9.2a 怪物平衡、9.2b 金幣表＋垃圾場掉金幣、9.2c 死亡懲罰、E2E 掛鉤 `dev_level`、等待上限改用遊戲時間。
- 第一次 CI（`6fbebfa`）3 個 E2E 失敗 → 1 個找到根因並修正（已由第二次 CI 的資料佐證）、1 個用純邏輯重現原因（測試走法＋斜向邊緣）、1 個根因未定（重複登入逾時）。
- 第二次 CI（`integration/stage9-economy`，`633e8f6`）五個工作流程全部通過 → 備份 gh-pages → 推 `feature/render-stage9`。

## 下一步
1. 確認 CI & Deploy run 50913703097 的最後結果（`gh api repos/scottlien2002-sys/starwish-online/actions/runs/50913703097`；只剩舊版 E2E）。失敗就照規則處理，並在 QA_REPORT 註明預覽已經是 `633e8f6`。
2. TASK_QUEUE：9.2x-1～3，然後 9.3（藥水＋NPC 商店）。
3. 等使用者：Render 更新（`633e8f6`）、iPhone 實機。

## 環境注意
- 本機沒有 node_modules、不能安裝：只跑 `node --test tests/unit/*.test.ts`（starwish-toon-class 一項本機必失敗，需要 Babylon）與 `tsc --noEmit`（本機固定 446 個缺套件的錯誤；比對數量有沒有增加）。`multiplayer/tests` 需要 `ws`，本機不能跑。
- `git fetch origin` 整包會逾時（分支太多）：只抓需要的分支，例如 `git fetch origin auto/stage9:refs/remotes/origin/auto/stage9`。
- 各工作流程 `cancel-in-progress: true`（同一分支）：CI 還在跑的時候不要再推同一個 integration 分支，會取消掉第一次結果；改推新的分支名。
- 看 CI 記錄：`gh api repos/scottlien2002-sys/starwish-online/actions/jobs/<id>/logs`；結果分支 `results/*`（JSON 用 `gh api .../contents/<path>?ref=<branch> -H "Accept: application/vnd.github.raw"`）。
- CI 的 WebKit 遊戲時鐘比真實時間慢約 10 倍、Chromium 約 2～6 FPS：E2E 的等待上限要用遊戲時間，不要用真實時間。
- 舊測試頁（草原預覽、怪物實驗頁、`?play`）用 `LEGACY_PREVIEW_MONSTER_STATS`（平衡前的數值）；正式遊戲與伺服器用 `MONSTER_DEFINITIONS`／`JY_TEST_PARAMS`。
- git 作者資訊與 commit 結尾格式照 repo 既有慣例。
- 排程續跑：「星願物語 自主開發續跑」每日 02:17、14:17（台北）。
