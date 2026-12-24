# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-24 20:55（台北）｜第 6 輪結束：9.4b-2 已部署並確認；9.4c 伺服器端已寫（CI 待看）

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`＝**`66bce1c`**（9.1＋9.2＋9.3＋9.4b＋生命詞條調整、坐下休息＋**9.4b-2 命中／暴擊／格擋（單機）**）；`feature/render-stage9`＝`66bce1c`；gh-pages `a08eeff`。
- **目前開發線**：分支 `auto/stage9`。`66bce1c` 之後是 9.4c 的伺服器程式（`64969f4` 指令、`a80e348` 戰鬥、`32510b2` 掉落、`000d87a` 坐下）與文件；**這些還沒進預覽**。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`～`-pre-7`（`-pre-7`＝`b03e81a`，9.4b-2 部署前）。下一次部署前建 `backup/gh-pages-stage9-pre-8`（現在的 gh-pages 是 `a08eeff`）。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。可以更新到 `051f142` 或 `66bce1c`（伺服器行為相同）。**不要建議更新到 `66bce1c` 之後的 commit**——9.4c 還沒跑 CI、前端還沒做。

## 部署狀態（9.4b-2）
- **已部署、已結案**：`66bce1c`。CI & Deploy run 51566669083 success；公開網址閘門 `PASS 5/5 組`；gh-pages `b03e81a` → `a08eeff`，和 `backup/gh-pages-stage9-pre-7` 比對只有 `preview-stage9` 與 `shared-assets/index.json` 的更新時間不同。實機未驗收。
- CI：`integration/stage9-combat`（`0991b0e`）4 通過、1 不合格；`-combat2`（`646e30a`）4 通過、1 不合格；`-combat3`（`66bce1c`）五個全部通過。三次的第一次結果都在 QA_REPORT。

## 本輪做了什麼
- 9.4b-2：`src/core/combatRules.ts`（命中 95%、暴擊 10% ×1.5、格擋 0%；詞條相加；上限 100／50／50%）接進單機普通攻擊、怪物攻擊、技能；畫面文字、背包選單顯示機率；模擬器與 GDD 更新。怪物數值沒有改。
- 測試流程修正 3 件（都不是遊戲錯誤）：裝備 E2E 新步驟留下會反擊的怪物；合作打倒 M008 的經驗被死亡懲罰扣回；pages-c-migration 舊測試 B 被打倒。
- 9.4c 伺服器端（計畫與進度：`PLAN_9_4c_EQUIP_SERVER.md`）：資料層、規則層（這兩段在 `66bce1c`，CI 通過）；指令分派、戰鬥套用裝備與詞條、掉落（預設關閉）、坐下的伺服器那一半（本機伺服器測試全部通過，**CI 待看**）。沒有功能旗標；前端還沒做。

## 下一步
1. **先看 `integration/stage9-equipsrv` 的 CI**（這一輪結束時推的；內容＝`auto/stage9` 當時的 HEAD）。重點：Multiplayer 工作流程的 `equip.test.ts`、`rest.test.ts`、`pg.test.ts`（裝備交易在 PostgreSQL 版的擋法只有 CI 能驗證）、`trade.test.ts`；其他四個工作流程應該不受影響（前端只多了 `NetClient.self.rest`、`MpFieldCombat` 的經驗統計）。不合格的保留第一次結果、找根因。**這個分支不要部署到預覽**（對單機沒有新東西；等前端做完一起）。
2. 9.4c 前端：`MpWorld` 的裝備服務；鐵匠鋪與背包改成單機／多人共用介面；掉落物畫面與撿取；多人的坐下鍵（讀 `self.rest`）；其他玩家看到坐姿（要動玩家快照或固定資料——先看 `PlayerTuple` 的動畫代碼能不能加一個值而不影響舊前端）；功能旗標 `equip`、`rest`；掉落改預設開啟；三地圖多人 E2E 加一段。
3. 追蹤：pages-c-migration 補上的那條路還沒有實際用到；合作打倒 M008 再觀察。
4. TASK_QUEUE「9.4b 補測」。
5. 等使用者：Render 更新、iPhone 實機、命中詞條三個數值效果相同要不要調整、已鑑定裝備能不能交易。

## 環境注意
- **2026-12-24 發現：本機可以跑多人伺服器測試**。`/opt/npm-tools/node_modules/ws` 已經裝在機器上（不是新安裝）：`mkdir -p multiplayer/node_modules && ln -sfn /opt/npm-tools/node_modules/ws multiplayer/node_modules/ws`（`node_modules` 不進版控），然後 `cd multiplayer && node --test --test-concurrency=1 tests/equip.test.ts`。需要 `postgres` 套件的（`pg.test.ts`、`replaced-session.test.ts`）本機仍然不能跑。每個檔案 10～100 秒，一次跑太多會超過指令時間上限 → 分批。
- 本機沒有 node_modules、不能安裝（多人伺服器測試見上一點）：`node --test tests/unit/*.test.ts`（整包約 110 秒，指令逾時上限 120 秒——分批跑或只跑相關檔案比較保險；starwish-toon-class 一項本機必失敗，需要 Babylon）與 `tsc --noEmit`（本機固定 446 個缺套件的錯誤；比對數量有沒有增加）。
- `git fetch origin` 整包會逾時（分支太多）：只抓需要的分支，例如 `git fetch origin auto/stage9:refs/remotes/origin/auto/stage9`。
- 各工作流程 `cancel-in-progress: true`（同一分支）：CI 還在跑的時候不要再推同一個 integration 分支，會取消掉第一次結果；改推新的分支名。
- 看 CI 記錄：`gh api repos/scottlien2002-sys/starwish-online/actions/jobs/<id>/logs`；結果分支 `results/*`（JSON 用 `gh api .../contents/<path>?ref=<branch> -H "Accept: application/vnd.github.raw"`）。
- CI 的 WebKit 遊戲時鐘比真實時間慢約 10 倍、Chromium 約 2～6 FPS：E2E 的等待上限要用遊戲時間，不要用真實時間。
- 舊測試頁（草原預覽、怪物實驗頁、`?play`）用 `LEGACY_PREVIEW_MONSTER_STATS`（平衡前的數值）；正式遊戲與伺服器用 `MONSTER_DEFINITIONS`／`JY_TEST_PARAMS`。
- git 作者資訊與 commit 結尾格式照 repo 既有慣例。
- 本機可以用靜態樣式模擬看 HUD 位置（把 `src/style.css` 和 HUD 的 HTML 放進一個檔案，用全域 Playwright 開）；這不是遊戲畫面，只能檢查位置。
- 2026-12-24：CI 的「安裝瀏覽器」那一步偶爾很慢（village 工作一次花了 38 分鐘，整個工作 97 分鐘）；工作還在跑不代表測試卡住，看步驟的開始時間。
- 新加的 E2E 步驟如果會打怪，結束前要把怪物打倒並等戰鬥狀態結束（後面的檢查可能假設沒有戰鬥）；單機世界模式現在有 5% 未命中，「只打一下就要看到結果」的檢查要用 `__starwishPlay.world.combat("hit")` 固定，結束後 `combat(null)`。
- 五個 integration 工作流程全部跑完約 70 分鐘（2026-12-23 實測兩次）：Chunk gate 4 分、P3 compat 約 35 分、three-map playthrough 約 35～50 分（含裝備 E2E 5 分）、Stage 7.5 三個工作 test 39～68 分／village 33～36 分／maps 67 分、Multiplayer 約 72～82 分。部署前五個都要等。同一時間盡量只跑一組 integration CI。
- CI & Deploy（推 `feature/render-stage9` 之後）：約 45 分鐘後預覽更新、約 1 小時後公開網址閘門跑完、整個工作約 2 小時 15 分。公開網址閘門那一步是 continue-on-error，**步驟顯示成功不代表合格**；工作還在跑的時候讀不到記錄，要等工作結束。
- 這個環境的 GitHub API 不能直接建立分支（403）：備份分支用 `git fetch --depth 1 origin gh-pages && git push origin FETCH_HEAD:refs/heads/backup/…`。
- `.mjs` 的 E2E 可以直接 import `.ts`（CI 用 Node 22；`tests/e2e/village-route.ts`）。
- 自己推的、已經被新 commit 取代的 integration 執行可以取消（本輪取消了 `integration/stage9-coopfix` 的 4 個）；不要動別人的。
- 排程續跑：「星願物語 自主開發續跑」每日 02:17、14:17（台北）。
- 本機有 esbuild（`/opt/npm-tools/node_modules/esbuild/bin/esbuild`）：不需要 Babylon 的模組（`WorldSession`、`WorldPanel`、`SmithWindow`、經濟／裝備規則）可以打包成一個檔案，用全域 Playwright 在本機 Chromium 開起來按（要用本機 http 伺服器＋`<meta charset="utf-8">`）。這不是遊戲畫面，只能檢查 DOM 視窗的操作與版面；有 3D 的部分還是只能靠 CI。
- 這個環境沒有 `add_repo` 工具；repo 已經掛在 `/home/claude/starwish-online`（一開始在 main），`git fetch origin auto/stage9` 後 checkout 即可。
- 等 CI 的時候可以用 `sleep`（一次最多約 10 分鐘，要一個一個依序下，不要同時送出好幾個）分段等；這一輪 integration（約 70 分）＋部署（約 1 小時 50 分）都等到了，整輪約 5 小時 20 分。
