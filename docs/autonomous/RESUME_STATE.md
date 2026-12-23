# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-23 下午（台北）｜第 5 輪（9.4b 裝備接單機：CI 通過、已推預覽分支，**部署結果待確認**）

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`；`feature/render-stage9`＝**`e446d7e`**（9.1＋9.2＋9.3＋**9.4b 裝備（單機）**）。部署前的預覽是 `65b0271`、gh-pages `0de3214`。
- **目前開發線**：分支 `auto/stage9`。遊戲程式＝`e446d7e`；之後的 commit 只有文件。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`、`-pre-3`、`-pre-4`、**`-pre-5`（`0de3214`，9.4b 部署前）**。下一次部署前建 `backup/gh-pages-stage9-pre-6`（指向當時的 gh-pages）。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。建議更新到 `e446d7e`（伺服器程式和 `65b0271` 完全相同，9.4b 沒有改伺服器）。

## 部署狀態（9.4b）
- **已推、結果待確認**：2026-12-23 15:47（台北）`feature/render-stage9` `65b0271` → `e446d7e`（快轉）。CI & Deploy run **51279501045**（工作 158403410352）這一輪結束時還在跑。
- 下一輪要確認的三件事（都確認了才算部署完成；任何一項不對 → 記錄第一次結果、找原因，不要直接重推）：
  1. 整個工作的結論是 success：`gh api repos/scottlien2002-sys/starwish-online/actions/runs/51279501045 --jq .conclusion`。
  2. 公開網址閘門：工作結束後讀記錄 `gh api repos/scottlien2002-sys/starwish-online/actions/jobs/158403410352/logs | grep -n "PASS\|FAIL"`，要看到 `PASS 5/5 組`（那一步是 continue-on-error，步驟成功不代表合格）。
  3. 其他預覽資料夾沒有變：`git fetch --depth 1 origin gh-pages && git ls-tree FETCH_HEAD`，和 `backup/gh-pages-stage9-pre-5` 比——只有 `preview-stage9`（和 `ci-report`、根目錄的報告檔）可以不同；`preview-stage88-p2r2`＝`094344c2`、`preview-stage88-p3`＝`89d8e6bb` 必須相同。`preview-stage9/preview.json` 的 commit 要是 `e446d7e`。
- 實機未驗收。

## 本輪做了什麼
- 上一輪的 `integration/stage9-equip`（`8bdd3ad`）：4 個通過；Stage 7.5 的 test 工作 1 項不合格（世界 E2E webkit male「切換畫質後材質數沒有累積」143 → 146）。機制：星露啵啵的暫時星星材質（每隻最多 1 個，和畫質無關）。修正：前後各自扣掉這種材質再比（門檻不變）＋報告記名稱。這一輪 chromium 直接觀察到同一個機制 1 次；那一次的 +3 沒有重現 → 繼續追蹤。
- 9.4b 裝備接單機（`e446d7e`）：存檔、操作層、能力順序（等級 → 裝備 → 寵物）、鐵匠鋪視窗、背包選單的裝備區、原野與垃圾場掉落、裝備 E2E。平衡決定寫在 GDD §裝備（這一階段不改怪物與防具數值）。命中／暴擊／格擋詞條還沒有效果（9.4b-2）。
- `integration/stage9-equipb`（`e446d7e`）五個工作流程全部第一次就通過 → 備份 gh-pages → 推 `feature/render-stage9`。

## 下一步
1. 確認上面的部署（三件事）。
2. 9.4b-2 命中／暴擊／格擋接戰鬥：先在 GDD 寫規則（基礎命中、閃避、暴擊倍率、格擋、上限），用模擬器重算，再做單機；伺服器那一半和 9.4c 一起。或先做 9.4c（裝備伺服器權威）——看哪一個比較不卡使用者：9.4c 做完也要等 Render 才看得到，9.4b-2 單機馬上看得到 → 建議先 9.4b-2。
3. TASK_QUEUE「9.4b 補測」：背包滿了留在地上、垃圾場掉裝備的瀏覽器檢查。
4. 等使用者：Render 更新（建議 `e446d7e`）、iPhone 實機。

## 環境注意
- 本機沒有 node_modules、不能安裝：只跑 `node --test tests/unit/*.test.ts`（整包約 110 秒，指令逾時上限 120 秒——分批跑或只跑相關檔案比較保險；starwish-toon-class 一項本機必失敗，需要 Babylon）與 `tsc --noEmit`（本機固定 446 個缺套件的錯誤；比對數量有沒有增加）。`multiplayer/tests` 需要 `ws`，本機不能跑。
- `git fetch origin` 整包會逾時（分支太多）：只抓需要的分支，例如 `git fetch origin auto/stage9:refs/remotes/origin/auto/stage9`。
- 各工作流程 `cancel-in-progress: true`（同一分支）：CI 還在跑的時候不要再推同一個 integration 分支，會取消掉第一次結果；改推新的分支名。
- 看 CI 記錄：`gh api repos/scottlien2002-sys/starwish-online/actions/jobs/<id>/logs`；結果分支 `results/*`（JSON 用 `gh api .../contents/<path>?ref=<branch> -H "Accept: application/vnd.github.raw"`）。
- CI 的 WebKit 遊戲時鐘比真實時間慢約 10 倍、Chromium 約 2～6 FPS：E2E 的等待上限要用遊戲時間，不要用真實時間。
- 舊測試頁（草原預覽、怪物實驗頁、`?play`）用 `LEGACY_PREVIEW_MONSTER_STATS`（平衡前的數值）；正式遊戲與伺服器用 `MONSTER_DEFINITIONS`／`JY_TEST_PARAMS`。
- git 作者資訊與 commit 結尾格式照 repo 既有慣例。
- 本機可以用靜態樣式模擬看 HUD 位置（把 `src/style.css` 和 HUD 的 HTML 放進一個檔案，用全域 Playwright 開）；這不是遊戲畫面，只能檢查位置。
- 五個 integration 工作流程全部跑完約 70 分鐘（2026-12-23 實測兩次）：Chunk gate 4 分、P3 compat 約 35 分、three-map playthrough 約 35～50 分（含裝備 E2E 5 分）、Stage 7.5 三個工作 test 39～68 分／village 33～36 分／maps 67 分、Multiplayer 約 72～82 分。部署前五個都要等。同一時間盡量只跑一組 integration CI。
- CI & Deploy（推 `feature/render-stage9` 之後）：約 45 分鐘後預覽更新、約 1 小時後公開網址閘門跑完、整個工作約 2 小時 15 分。公開網址閘門那一步是 continue-on-error，**步驟顯示成功不代表合格**；工作還在跑的時候讀不到記錄，要等工作結束。
- 這個環境的 GitHub API 不能直接建立分支（403）：備份分支用 `git fetch --depth 1 origin gh-pages && git push origin FETCH_HEAD:refs/heads/backup/…`。
- `.mjs` 的 E2E 可以直接 import `.ts`（CI 用 Node 22；`tests/e2e/village-route.ts`）。
- 自己推的、已經被新 commit 取代的 integration 執行可以取消（本輪取消了 `integration/stage9-coopfix` 的 4 個）；不要動別人的。
- 排程續跑：「星願物語 自主開發續跑」每日 02:17、14:17（台北）。
- 本機有 esbuild（`/opt/npm-tools/node_modules/esbuild/bin/esbuild`）：不需要 Babylon 的模組（`WorldSession`、`WorldPanel`、`SmithWindow`、經濟／裝備規則）可以打包成一個檔案，用全域 Playwright 在本機 Chromium 開起來按（要用本機 http 伺服器＋`<meta charset="utf-8">`）。這不是遊戲畫面，只能檢查 DOM 視窗的操作與版面；有 3D 的部分還是只能靠 CI。
- 這個環境沒有 `add_repo` 工具；repo 已經掛在 `/home/claude/starwish-online`（一開始在 main），`git fetch origin auto/stage9` 後 checkout 即可。
- 等 CI 的時候可以用 `sleep`（一次最多約 10 分鐘）分段等；一輪之內等得到 integration 的結果，部署的整個工作（約 1 小時 40 分）不一定等得到。
