# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-23（台北）｜第 4 輪結束（9.3 預覽已更新；9.4a 裝備規則層完成、還沒進遊戲）

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`＝**`65b0271`**（9.1＋9.2＋9.3 藥水與 NPC 商店）；`feature/render-stage9`＝`65b0271`；gh-pages `0de3214`。
- **目前開發線**：分支 `auto/stage9`。遊戲裡實際在跑的程式仍是 `e923d54`（9.3）；`65b0271` 之後的 commit 是 9.4a 規則層（沒有被遊戲引用）、測試、CI 與文件。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`、`-pre-3`（`09f2b51`）、`-pre-4`（`5965c7c`，9.3 部署前）。下一次部署前建 `backup/gh-pages-stage9-pre-5`（指向當時的 gh-pages，現在是 `0de3214`）。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。建議更新到 `65b0271`。

## 部署狀態（9.3）
- **已部署**：`/preview-stage9/`＝`65b0271`（gh-pages 上 `preview-stage9/preview.json` 的 commit 已確認；其他預覽資料夾沒有變）。
- **待確認**：CI & Deploy run 51168857794 的「公開網址閘門」實際結果與後面的舊版 E2E（寫這份文件時還在跑）。下一輪先看：
  `gh api repos/scottlien2002-sys/starwish-online/actions/runs/51168857794 --jq '[.status,.conclusion]'`；閘門的結果要看工作記錄（`gh api repos/scottlien2002-sys/starwish-online/actions/jobs/<job id>/logs | grep -n "FAIL\|PASS "`）。
  - 通過 → 9.3 部署結案，更新 Project 總進度。
  - 不合格 → 保留第一次結果、找根因。預覽已經是 `65b0271`；需要退回時不要 force，改推修正後的 commit（gh-pages 的上一版在 `backup/gh-pages-stage9-pre-4`）。

## 本輪做了什麼
- 上一輪的 `integration/stage9-shop3`（`505924d`）：4 個通過、P3 compat 1 組不合格（星芽村高台 → 南門的測試走法卡住，第 2 次出現、同一個座標）＋結果分支因 293 MB 的 trace 推不上去 → 沒有部署 `505924d`。
- 修正（`65b0271`）：E2E 村莊走法改成沿繞行點走（9.2x-2(a)）；三地圖多人 E2E 的冷卻還原改用斷線重連（9.2x-3）；P3 compat 的大檔案改存 artifact。
- `integration/stage9-route`（`65b0271`）五個工作流程全部第一次就通過 → 備份 gh-pages → 部署 `/preview-stage9/`。
- 9.4a 裝備規則與資料層（`e859625`）＋模擬（`9c0b1a7`）；GDD §裝備。
- 還沒有在 CI 跑過的 commit：`2006e72`（三地圖多人 E2E 的略過條件）、`d123e15`（Stage 7.5 工作流程拆成三個工作）、9.4a。

## 下一步
1. 先看「部署狀態」裡待確認的項目。
2. 把 `auto/stage9` 目前的 HEAD 推到新的 integration 分支（例如 `integration/stage9-equip`）驗證 `2006e72`、`d123e15`、9.4a 的單元測試。Stage 7.5 拆開後有三個工作，結果在 `results/stage75-combatfx-<run>`、`…-village`（洛恩巡走的 `village-full/report.json` 改在這裡）、`…-maps`；`outcomes.json` 各自只有自己那幾步。工作流程檔有錯的話這個工作流程會直接失敗（看 run 頁面的錯誤），修正後再推新的分支。
3. 9.4b 裝備接單機（TASK_QUEUE 有清單）。**先用 `node tools/sim/equipment-sim.ts` 決定平衡**（GDD §裝備「發現」）。
4. 等使用者：Render 更新（建議 `65b0271`）、iPhone 實機。

## 環境注意
- 本機沒有 node_modules、不能安裝：只跑 `node --test tests/unit/*.test.ts`（starwish-toon-class 一項本機必失敗，需要 Babylon）與 `tsc --noEmit`（本機固定 446 個缺套件的錯誤；比對數量有沒有增加）。`multiplayer/tests` 需要 `ws`，本機不能跑。
- `git fetch origin` 整包會逾時（分支太多）：只抓需要的分支，例如 `git fetch origin auto/stage9:refs/remotes/origin/auto/stage9`。
- 各工作流程 `cancel-in-progress: true`（同一分支）：CI 還在跑的時候不要再推同一個 integration 分支，會取消掉第一次結果；改推新的分支名。
- 看 CI 記錄：`gh api repos/scottlien2002-sys/starwish-online/actions/jobs/<id>/logs`；結果分支 `results/*`（JSON 用 `gh api .../contents/<path>?ref=<branch> -H "Accept: application/vnd.github.raw"`）。
- CI 的 WebKit 遊戲時鐘比真實時間慢約 10 倍、Chromium 約 2～6 FPS：E2E 的等待上限要用遊戲時間，不要用真實時間。
- 舊測試頁（草原預覽、怪物實驗頁、`?play`）用 `LEGACY_PREVIEW_MONSTER_STATS`（平衡前的數值）；正式遊戲與伺服器用 `MONSTER_DEFINITIONS`／`JY_TEST_PARAMS`。
- git 作者資訊與 commit 結尾格式照 repo 既有慣例。
- 本機可以用靜態樣式模擬看 HUD 位置（把 `src/style.css` 和 HUD 的 HTML 放進一個檔案，用全域 Playwright 開）；這不是遊戲畫面，只能檢查位置。
- Stage 7.5 CombatFx 工作流程最慢（拆開前單一工作約 2 小時 17 分～3 小時；`d123e15` 拆成三個平行工作後預估最長的一個約 1 小時多，還沒實測）：部署前要等它。同一時間盡量只跑一組 integration CI。
- CI & Deploy（推 `feature/render-stage9` 之後）：約 45 分鐘後預覽更新、約 1 小時後公開網址閘門跑完、整個工作約 2 小時 15 分。公開網址閘門那一步是 continue-on-error，**步驟顯示成功不代表合格**；工作還在跑的時候讀不到記錄，要等工作結束。
- 這個環境的 GitHub API 不能直接建立分支（403）：備份分支用 `git fetch --depth 1 origin gh-pages && git push origin FETCH_HEAD:refs/heads/backup/…`。
- `.mjs` 的 E2E 可以直接 import `.ts`（CI 用 Node 22；`tests/e2e/village-route.ts`）。
- 自己推的、已經被新 commit 取代的 integration 執行可以取消（本輪取消了 `integration/stage9-coopfix` 的 4 個）；不要動別人的。
- 排程續跑：「星願物語 自主開發續跑」每日 02:17、14:17（台北）。
