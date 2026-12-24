# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-25 08:00（台北）｜第 7 輪結束：9.4c 前端做完、五個 integration 工作流程通過、預覽已更新並確認（公開網址閘門 5/5）

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`＝**`14df252`**（9.1＋9.2＋9.3＋9.4b＋坐下休息＋9.4b-2＋**9.4c 多人裝備與坐下多人版的前端**）；`feature/render-stage9`＝`14df252`；gh-pages `c117914`。
- **目前開發線**：分支 `auto/stage9`。`14df252` 之後只有文件、設計用的模擬器（`tools/sim/skill-sim.ts`）、部署工作流程的時間上限。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`～`-pre-8`（`-pre-8`＝`a08eeff`，9.4c 部署前）。下一次部署前建 `backup/gh-pages-stage9-pre-9`（現在的 gh-pages 是 `c117914`）。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。**現在建議更新到 `14df252`**（伺服器含 9.1／9.2／9.3／9.4c；五個 integration 工作流程全部通過）。更新之前，多人模式沒有裝備、坐下、藥水、等級成長等伺服器功能。

## 部署狀態（9.4c 前端）
- **預覽已更新**：`14df252`。CI & Deploy run 51669079246；gh-pages `a08eeff` → `c117914`（2026-12-25 06:23 台北），和 `backup/gh-pages-stage9-pre-8` 比對只有 `preview-stage9` 與 `shared-assets/index.json` 的更新時間不同。型別檢查（CI，有完整套件）、整包單元測試、建置、Stage 5.6／Stage 6 的 E2E 通過。
- 公開網址閘門 `PASS 5/5 組`；整個工作 success（07:50 台北）。**已結案**。這個工作跑了 149 分 23 秒（上限 150）→ 上限已改成 200 分鐘（`ci-deploy.yml`，下一次部署生效）。
- 實機未驗收。公開的多人網址連的是舊的 Render 伺服器 → 9.4c 的多人功能在線上看不到（鐵匠不營業、沒有坐下鍵，和原本一樣）；單機沒有變。
- CI：`integration/stage9-equipfe`（`3c35b37`）3 通過、2 不合格；`-equipfe2`（`dea27f6`）4 通過、1 不合格；`-equipfe3`（`14df252`）五個全部通過。三次的第一次結果都在 QA_REPORT。上一輪留下的 `-equipsrv`：4 通過、1 個工作卡在下載程式碼被取消（只重跑那個工作，通過）。

## 本輪做了什麼
- 9.4c 前端：`src/economy/equipUi.ts`（畫面用的介面）、`src/economy/mpEquipment.ts`（多人那一層）；鐵匠鋪視窗與背包選單單機／多人共用；`WorldSession.equipActive`（多人看伺服器的 `equip` 旗標）、`localEquip`（只有單機才做的事）、`mpEquip`、`equipUi`；多人的裝備掉落物與撿取提示。
- 坐下多人版：村莊沿用「坐下」鍵、戰鬥地圖新的「坐下」鍵（`Hud.addRestButton`、`.skill-rest`）；`MpWorld.setRest／resting`；其他玩家 `ANIM.Sit`（6）→ 名牌「（休息中）」＋坐姿（`mpRemoteAvatar.ts` 用同一個 `SitPose`）。
- 伺服器：功能旗標 `equip`、`rest`；掉落預設開啟（`MP_EQUIP_DROPS=0` 關）；`Room` 的玩家狀態在坐下時送 `ANIM.Sit`。
- 測試：`stage94c-mp-equipment`（單元 6）、`multiplayer/tests/equip-client.test.ts`（2）、三地圖多人 E2E 的 4b、6b。
- 測試流程修正：三地圖 E2E 等鐵匠鋪視窗建立；pages-c-migration 舊測試的路線記錄與怪物重生等待條件（`tools/mp-old-e2e-knockdown-recover.mjs`）。
- 9.5 設計草案（`PLAN_9_5_SKILLS_MP.md`）：用動作長度算過，打單一目標只有三連斬比普通攻擊強。

## 下一步
1. 沒有待看的 CI 或部署（這一輪的 integration 與部署都已結案）。`auto/stage9` 在 `14df252` 之後只有文件、`tools/sim/skill-sim.ts`、`ci-deploy.yml` 的時間上限——下一次推 integration 時一起驗證。
2. TASK_QUEUE 由上往下：9.4c 補測（多人的鑑定／出售、實際掉落與撿取、背包滿、遠距離模型的坐姿）；9.2x-3 冷卻還原 Chromium（把斷線的時機提前到送出施放的當下）；9.3x 多人藥水的瀏覽器 E2E；9.5 技能與 MP（先寫模擬器定消耗表）。強化 +1～+10 要先設計。
3. 追蹤：pages-c-migration「洛恩巡邏差 0.52 m」（原因未定）；`server-resume` 工作下載程式碼卡住（1 次）；合作打倒 M008 再觀察（這一輪三次執行六組，5 組驗證到、1 組有人被打倒沒有驗證）。
4. 等使用者：**Render 更新到 `14df252`**、iPhone 實機（單機各段＋Render 更新後的多人裝備與坐下）、命中詞條三個數值效果相同要不要調整、已鑑定裝備能不能交易、GDD「已定案」區塊的生命詞條文字要不要同步成新數值。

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
- 2026-12-25：同一時間只跑一組 integration CI。這一輪第一組還沒跑完就推第二組，pages-c-migration 的舊測試在慢的機器上多出兩個取樣時機的不合格。要修測試又不想等的時候，先等正在跑的那一組的關鍵工作（mp-threemap 約 7～16 分鐘就有結果）再推。
- 2026-12-25：`multiplayer/tests/crossmap.test.ts` 本機約 63 秒；`junkyard`、`reconnect-visibility` 加起來超過 280 秒，本機要用長一點的指令時間上限（最多 10 分鐘）分開跑。
- 2026-12-25：鐵匠鋪視窗（`SmithWindow`）是村莊的 NPC 美術載入完才建立的；E2E 在重新整理村莊之後要先等 `__starwishWorld.equip().smith` 出現。多人模式的測試掛鉤 `smith("buy"…)`、`equipCmd(…)` 回傳 Promise（單機是立刻回傳）。
- 2026-12-25：這一輪 CI & Deploy 比上次慢（推分支後 63 分鐘預覽才更新；上次 54 分鐘）。
- 這個環境沒有 `add_repo` 工具；repo 已經掛在 `/home/claude/starwish-online`（一開始在 main），`git fetch origin auto/stage9` 後 checkout 即可。
- 等 CI 的時候可以用 `sleep`（一次最多約 10 分鐘，要一個一個依序下，不要同時送出好幾個）分段等；這一輪 integration（約 70 分）＋部署（約 1 小時 50 分）都等到了，整輪約 5 小時 20 分。
