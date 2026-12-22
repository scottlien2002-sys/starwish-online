# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-22 18:30（台北）｜第 3 輪結束（9.3 程式完成、**預覽還沒更新**）

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`（部署狀態見下）。
- **目前開發線**：分支 `auto/stage9`。遊戲程式 `e923d54`（9.3）；之後的 commit 都是測試與文件（`063e1a9`、`3b2062e`、`1e7e91a`、診斷 commit）。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`、`-pre-3`（`09f2b51`）；9.3 部署前要先建 `backup/gh-pages-stage9-pre-4`（指向當時的 gh-pages，上一次是 `5965c7c`）。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。

## 部署狀態（9.3）
- **還沒部署**。`/preview-stage9/` 仍是 `633e8f6`（9.1＋9.2，沒有藥水）；`feature/render-stage9`、gh-pages（`5965c7c`）本輪都沒有動。
- 原因：`integration/stage9-shop2`（`3b2062e`）4 個工作流程通過，Stage 7.5（run 50998754046）的「洛恩巡走播放速度」1 組不合格（既有偶發；這次找到根因並修正測試，見 QA_REPORT 失敗 3）。
- **部署候選：`505924d`**（`integration/stage9-shop3`；遊戲程式和 `e923d54` 相同，只多測試修正與 Stage 7.5 時間上限 240 分鐘）。CI 在 2026-12-22 18:20（台北）左右開始，約 3 小時。
- 下一輪：`gh api 'repos/scottlien2002-sys/starwish-online/actions/runs?per_page=30' --jq '.workflow_runs[]|select(.head_branch=="integration/stage9-shop3")|[.id,.name,.status,.conclusion]|@tsv'`
  - 五個都 success → 建 `backup/gh-pages-stage9-pre-4`（`gh api -X POST repos/scottlien2002-sys/starwish-online/git/refs -f ref=refs/heads/backup/gh-pages-stage9-pre-4 -f sha=<gh-pages 目前的 sha>`）→ `git push origin 505924d:refs/heads/feature/render-stage9`（fast-forward；不可 force）→ 看 CI & Deploy 與公開網址閘門 → 更新文件與 Project 總進度（預覽版本、Render 建議版本改成 `505924d`）。
  - 有失敗 → 保留第一次結果、找根因、修正後推新的 integration 分支；不部署。洛恩巡走那一項看 `village-full/report.json` 的 `merchantWalk.segments`。

## 本輪做了什麼
- 確認上一輪 CI & Deploy run 50913703097 通過 → 9.2 結案。
- 9.3 藥水＋NPC 商店（單機＋伺服器權威＋單元／伺服器／PostgreSQL 測試＋單機 E2E）。設計在 GDD §藥水與 NPC 商店。
- 三次 integration CI（`stage9-shop` `e923d54`、`stage9-shop2` `3b2062e`、`stage9-coop2` `1e7e91a`），細節在 QA_REPORT 第 3 輪：
  - 失敗 1（已修正並由第二次 CI 驗證）：單機 E2E 的商會檢查案例寫錯（買 99 瓶先碰到持有上限）。
  - 失敗 2（未修復、根因未定）：mp-e2e n75 WebKit「遠端移動沒有瞬移」1 次；已加畫格診斷。之後兩次執行都通過。
  - 失敗 3（根因找到、修正待 CI 驗證）：Stage 7.5 的洛恩巡走播放速度——取樣落在減速進站的尾端。
  - Stage 7.5 第一次執行被 180 分鐘上限取消 → 上限改 240 分鐘。
- 9.2x-3：找到兩個根因並修正測試流程；webkit 第一次驗證到合作打倒 M008；chromium 還有第三個原因沒修。
- 9.2x-2：方案文件。

## 下一步
1. 依「部署狀態」處理 9.3 的部署（先看 `integration/stage9-shop3` 的結果）。
2. TASK_QUEUE：9.2x-3 剩下的部分（把冷卻還原檢查移到打倒目標之後）→ 9.2x-2(a) → 9.3x 多人藥水瀏覽器 E2E → 9.4 裝備。
3. 等使用者：Render 更新、iPhone 實機。

## 環境注意
- 本機沒有 node_modules、不能安裝：只跑 `node --test tests/unit/*.test.ts`（starwish-toon-class 一項本機必失敗，需要 Babylon）與 `tsc --noEmit`（本機固定 446 個缺套件的錯誤；比對數量有沒有增加）。`multiplayer/tests` 需要 `ws`，本機不能跑。
- `git fetch origin` 整包會逾時（分支太多）：只抓需要的分支，例如 `git fetch origin auto/stage9:refs/remotes/origin/auto/stage9`。
- 各工作流程 `cancel-in-progress: true`（同一分支）：CI 還在跑的時候不要再推同一個 integration 分支，會取消掉第一次結果；改推新的分支名。
- 看 CI 記錄：`gh api repos/scottlien2002-sys/starwish-online/actions/jobs/<id>/logs`；結果分支 `results/*`（JSON 用 `gh api .../contents/<path>?ref=<branch> -H "Accept: application/vnd.github.raw"`）。
- CI 的 WebKit 遊戲時鐘比真實時間慢約 10 倍、Chromium 約 2～6 FPS：E2E 的等待上限要用遊戲時間，不要用真實時間。
- 舊測試頁（草原預覽、怪物實驗頁、`?play`）用 `LEGACY_PREVIEW_MONSTER_STATS`（平衡前的數值）；正式遊戲與伺服器用 `MONSTER_DEFINITIONS`／`JY_TEST_PARAMS`。
- git 作者資訊與 commit 結尾格式照 repo 既有慣例。
- 本機可以用靜態樣式模擬看 HUD 位置（把 `src/style.css` 和 HUD 的 HTML 放進一個檔案，用全域 Playwright 開）；這不是遊戲畫面，只能檢查位置。
- Stage 7.5 CombatFx 工作流程最慢（整個約 2 小時 40 分～3 小時多；同時跑多組 CI 會更慢）：部署前要等它，時間不夠就留給下一輪。同一時間盡量只跑一組 integration CI。
- 自己推的、已經被新 commit 取代的 integration 執行可以取消（本輪取消了 `integration/stage9-coopfix` 的 4 個）；不要動別人的。
- 排程續跑：「星願物語 自主開發續跑」每日 02:17、14:17（台北）。
