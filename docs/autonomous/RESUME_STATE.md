# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-25 17:45（台北）｜第 8 輪結束：9.4c 補測做完（三次 CI，第三次 mp-threemap 兩個瀏覽器全部通過）；強化草案與 9.5 規則層（都還沒接進遊戲）；**這一輪沒有部署**

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`＝**`14df252`**（和上一輪相同：9.1＋9.2＋9.3＋9.4b＋坐下休息＋9.4b-2＋9.4c 前端）；`feature/render-stage9`＝`14df252`；gh-pages `c117914`。**這一輪沒有動**。
- **目前開發線**：分支 `auto/stage9`。`14df252` 之後：文件、設計用的模擬器、`ci-deploy.yml` 的時間上限（200 分鐘，還沒有實際用過）、伺服器的測試掛鉤 `dev_eq`（正式設定無效）、測試、`src/economy/enhance.ts` 與 `src/core/skillRules.ts`（遊戲還沒有引用，不會進打包檔）。**遊戲前端的程式和 `14df252` 相同**，所以沒有重新部署。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`～`-pre-8`。下一次部署前建 `backup/gh-pages-stage9-pre-9`（現在的 gh-pages 是 `c117914`；這一輪沒有建，因為沒有部署）。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。**建議更新到 `14df252`**（沒有變）。`auto/stage9` 上比較新的伺服器程式只多了測試掛鉤，不需要為它再更新。

## CI 狀態（第 8 輪）
- `integration/stage9-eqtest`（`d28f037`）：3 通過、three-map playthrough 不合格（webkit 43/44）、Multiplayer 的 `server` 工作卡在安裝瀏覽器被時間上限取消。
- `integration/stage9-eqtest2`（`e5e0c5c`）：4 通過、three-map playthrough 不合格（webkit 41/43、chromium 41/42；都是新步驟 5b 的測試流程）。
- `integration/stage9-eqtest3`（`3c92eb8`）：**五個工作流程全部通過**（51751820411、51751820404、51751820438、51751820490、51751820573）；mp-threemap webkit 47/47、chromium 40/40。
- 三次的第一次結果、根因、修正都在 QA_REPORT 第 8 輪。

## 本輪做了什麼
- 9.4c 補測：伺服器 E2E 掛鉤 `dev_eq`（`gold`／`drop`／`fill`／`force`）＋`multiplayer/tests/equip-hooks.test.ts`；三地圖多人 E2E 的 4c（遠距離模型坐姿）、5b（地上的裝備、背包滿）、合作目標必掉、6c（鑑定、出售）；6b 的起點改成相對值；第 6 步「已倒地還在垃圾場」的處理。
- 強化 +1～+10：設計草案（GDD §強化）＋規則層＋模擬器＋單元測試。**沒有接進遊戲，等使用者確認「平衡型」的解讀**。
- 9.5 第 1 段：`src/core/skillRules.ts`（消耗表、回復）＋單元測試。

## 下一步
1. 沒有待看的 CI 或部署（`integration/stage9-eqtest3` 五個都通過；這一輪沒有部署）。
2. TASK_QUEUE 由上往下：**9.5 第 2 段**（單機：技能扣魔力、每秒回復、坐下回魔、HUD 的 MP 條、魔力不足時技能鍵變灰與提示、魔力存進角色存檔；規則用 `src/core/skillRules.ts`）。這一段會改遊戲畫面 → 做完跑五個 integration 工作流程 → 部署 `/preview-stage9/`（先建 `backup/gh-pages-stage9-pre-9`）。風險：世界 E2E、裝備 E2E、三地圖 E2E 裡施放技能的步驟要確認魔力夠（Lv.1 只有 40）。
3. 強化：使用者確認之後才接進遊戲。沒有回覆就繼續做 9.5、9.3x（多人藥水的瀏覽器 E2E）、9.2x-3（冷卻還原 Chromium）。
4. 追蹤：第 6 步的修正實際用到 1 次並合格（再觀察）；合作戰鬥這一輪六組只有 3 組打倒目標；Multiplayer `server` 工作的時間上限；pages-c-migration「洛恩巡邏差 0.52 m」。
5. 等使用者：**Render 更新到 `14df252`**、iPhone 實機、**強化的設計確認**、命中詞條三個數值效果相同要不要調整、已鑑定裝備能不能交易、GDD「已定案」區塊的生命詞條文字要不要同步。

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
- 2026-12-25（第 8 輪）：裝備代號的欄位名稱是 `headwear`、`clothes`、`pants`、`shoes`、`earrings`、`back`、`weapon_sword`／`weapon_staff`（例：`t1_headwear`）。寫錯時伺服器回 `bad_def`／`unknown_item`。
- 2026-12-25：多人的掉落物 30 秒後任何人都可以撿，而且站在 1.5 m 內會自動撿。E2E 裡要測「某個人撿」時，掉落物要離其他玩家 2.5 m 以上。
- 2026-12-25：E2E 的提示文字（`.hud-toast`）只顯示 1.4 秒，CI 一圈可能更久 → 用 `watchToasts()` 在頁面裡記下出現過的提示（`window.__e2eToasts`）。
- 2026-12-25：垃圾場入口抵達點（0, −124）附近：最近的怪物出生點在 45 m 外；z＝−124 這一排 x＝−19～17 可以走。
- 2026-12-25：伺服器 E2E 掛鉤（只有 `MP_E2E_HOOKS=1` 且測試資料區）：`dev_down`、`dev_level { lv }`、`dev_eq { op: gold|drop|fill|force, … }`。頁面裡用 `window.__mpWorld.client.request("dev_eq", {...})`（回傳 Promise）。
- 2026-12-25：這一輪三組 integration CI 有部分重疊（等關鍵工作 mp-threemap 與 pages-c-migration 跑完才推下一組）；沒有出現上一輪那種舊測試取樣不合格。mp-threemap 在重疊時要 25～35 分鐘（平常 7～16 分鐘）。
- 2026-12-25：`tsc --noEmit` 本機的基準是 447 個缺套件的錯誤（上一輪記 446）。比對方式：修改前後各跑一次、去掉行號後 `diff`。
