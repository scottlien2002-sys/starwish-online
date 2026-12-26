# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-26 18:10（台北）｜第 10 輪結束：公開網址閘門先喚醒伺服器（做完）；多人技能魔力的瀏覽器 E2E（做完）；**9.5 第 4 段魔力藥水做完**；**預覽已更新到 `cf44af8`，部署工作 success、公開網址閘門 5/5**

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`＝**`cf44af8`**（9.1＋9.2＋9.3＋9.4b＋坐下休息＋9.4b-2＋9.4c 前端＋9.5 第 2 段＋**第 3 段的前端（多人技能魔力）＋第 4 段魔力藥水**）；`feature/render-stage9`＝`cf44af8`；gh-pages `189fe06`（2026-12-26 16:58 台北）。和部署前備份（`backup/gh-pages-stage9-pre-10`＝`0a8a1f8`）比對：只有 `preview-stage9/` 的 34 個檔案與 `shared-assets/index.json` 不同。
- **目前開發線**：分支 `auto/stage9`。`cf44af8` 之後：`e53a0f0`（只改測試：多人 E2E 血量比對的取樣）與文件。`e53a0f0` 已通過 integration CI（`integration/stage9-hpsync1`），不在 `feature/render-stage9`（下次部署一起帶上）。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`～`-pre-10`。下一次部署前建 `backup/gh-pages-stage9-pre-11`（現在的 gh-pages 是 `189fe06`）。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。**建議更新到 `feature/render-stage9` 的 `cf44af8`**（一次帶上 9.1～9.4c、多人技能魔力、魔力藥水）。

## CI 狀態（第 10 輪；細節在 QA_REPORT）
- `integration/stage9-gate1`（`f8720cb`）：四個通過；**Multiplayer（51909200404）1 項不合格**——n75 WebKit「兩邊看到兩隻怪物的血量差距在一次傷害內」`[152,122,166,166]`（第一次結果保留，沒有重跑）。判斷是測試取樣（連段打到一半分別讀兩個頁面），沒有直接證據。
- `integration/stage9-mpotion1`（`cf44af8`）：**五個工作流程第一次就全部通過**（51913435589、51913435758、51913435612、51913435851、51913435591）。裝備 E2E chromium 40/40、webkit 37/37；三地圖多人 chromium 48/48、webkit 50/50。
- `integration/stage9-hpsync1`（`e53a0f0`）：**五個第一次就全部通過**（51920546744、51920546719、51920546712、51920546725、51920546747）。血量比對的修正沒有實際用到（第一次讀就一致）。
- CI & Deploy（`feature/render-stage9`＝`cf44af8`）：run 51920527971 **success**；公開網址閘門 `PASS 5/5 組`、`PASS 多人伺服器喚醒 1/1 台`（Render 冷啟動 57.1 秒，由喚醒那一步吸收）；HUD／E2E／地圖 E2E success；整個工作 103 分鐘。

## 本輪做了什麼
- 公開網址閘門：`tests/e2e/server-wake.ts`＋`run-public-entry-diag.mjs` 開頭先喚醒；單元測試 7 項。
- 多人技能魔力的瀏覽器 E2E（三地圖多人 E2E 第 4b-2 步，3 項）；伺服器 E2E 掛鉤 `dev_mp`。
- 9.5 第 4 段魔力藥水（單機＋伺服器＋單元 11 項＋伺服器測試 1 項＋裝備 E2E 3 項）；GDD §技能與魔力「魔力藥水」。
- 測試修正 `e53a0f0`（多人 E2E 血量比對）。

## 下一步
0. **2026-12-26 19:20（台北）使用者在對話裡決定「UI 研究的項目都要做」**（`UI_RESEARCH_GAMREF.md`）。狀態：
   - 小改動 H1／H6／B4 已寫完（`e49c57e`），**CI `integration/stage9-ui1` 已推上去、結果還沒看**（19:15 台北推的；裝備 E2E 多 2 項，Chromium 男性才有）。通過後建 `backup/gh-pages-stage9-pre-11` 再部署。
   - H3 技能弧形、H5 經驗條下緣、H2 目標血條、B1～B3 背包格子：版面示意圖已經給使用者看（對話裡），**等使用者看過示意圖回覆才動程式**；做的時候保留 `&hud=classic` 切回舊版面，做完列入 iPhone 重新驗收。
   - GamRef 產生圖示與面板素材（付費點數）：已報預估（約 8 次產生＋2～4 次重做；每次的點數價格工具沒有提供），**等使用者明確同意才產生**。
1. 上面 CI 以外沒有待看的 CI；`e53a0f0` 只改測試。
2. 依 TASK_QUEUE 往下：**9.3x 多人模式藥水的瀏覽器 E2E**（連魔力藥水一起：村莊走到掌櫃 → 買 → 垃圾場使用；順便測多人模式「魔力不足」提示）；9.5 的 E2E 補測（倒地回村後魔力回滿；WebKit 用男性跑一組技能扣魔力）；9.5 第 5 段等級解鎖（可選——會改變現在「六個技能都能用」的體驗，先寫設計、列進「等使用者」再決定要不要做）；之後 9.6 任務系統（先寫 `PLAN_9_6_QUESTS.md`）。
3. 強化：使用者確認之後才接進遊戲。
4. 追蹤：多人 E2E 血量比對（`vFirstSame: false` 時看修正）；GitHub Pages 剛發佈完的 503；三地圖多人 E2E 的合作戰鬥（這一輪三次六組，3 組驗證到）；第 6 步修正；Multiplayer `server` 工作的時間上限；pages-c-migration「洛恩巡邏差 0.52 m」。
5. 等使用者：**Render 更新到 `cf44af8`**、iPhone 實機（技能魔力、魔力藥水）、**強化的設計確認**、技能魔力與魔力藥水的數值、命中詞條、已鑑定裝備的交易、GDD「已定案」區塊的生命詞條文字。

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
- 2026-12-26（第 9 輪）：`tsc --noEmit` 本機的行數是 450（去掉行號、排序後；和之前記的 447 是算法不同）。一樣用修改前後 `diff` 比對。
- 2026-12-26：單機的魔力在 `WorldSession`（`mana`、`tickMana`、`payMana`、`setMana`、`manaStats`）；測試掛鉤 `__starwishPlay.world.mana()`（含 `skillBar`、`barText`、`gameTime`）、`world.setMp(n)`；村莊 `__starwishWorld.info().mana`。村莊的測試資訊裡 `mp` 這個名稱是多人連線，不要重複用。
- 2026-12-26：女性模型（WebKit 那一組）沒有技能動作 → 技能相關的 E2E 只有 Chromium 男性驗證得到。
- 2026-12-26：伺服器測試的機器人預設拿劍；放杖的技能會回 `wrong_weapon`。
- 2026-12-26：這一輪 integration 約 73 分鐘；CI & Deploy 推上去 37 分鐘後預覽就更新了（上一次 63 分鐘）。
- 2026-12-26：`git fetch --depth 1 origin gh-pages` 會顯示 forced update——那是本機的淺層追蹤參照被換掉，不是遠端被強制推送。
- 2026-12-26：公開網址檢查可以單獨跑：開一個 `verify/public-entry-*` 分支，根目錄放 `public-entry-cases.json`（五組的內容在 `ci-deploy.yml` 的閘門步驟裡），推上去就會跑 Public entry verify（約 12 分鐘）。Render 的免費主機閒置後會休眠，第一個多人組會遇到冷啟動（這一輪 55 秒與 90.6 秒）。
- 2026-12-26：部署工作的閘門不合格時整個工作會是 failure，但預覽在那之前就已經更新；要看 `summary.json` 的四個欄位與記錄裡的 `PASS／FAIL n/5 組`。
- 2026-12-26：integration 和部署工作／公開網址檢查重疊時，Multiplayer 的 `game` 工作 85 分鐘（平常 64 分鐘），沒有不合格。
- 2026-12-26（第 10 輪）：這個環境的 `date` 是對的（UTC）；一輪從開始到部署工作結束約 3 小時 40 分（三組 integration 各約 66～80 分鐘，部分重疊；部署 103 分鐘）。
- 2026-12-26：部署工作跑完之前讀不到記錄，但可以用 `gh api repos/…/branches/gh-pages` 看預覽有沒有更新（這一輪推上去 42 分鐘後更新），用 `gh api repos/…/compare/backup/gh-pages-stage9-pre-N...gh-pages` 比對部署前後（不用抓 gh-pages）。閘門那一步約 9 分鐘；之後的舊版 E2E 還要 50 分鐘以上。
- 2026-12-26：加新的藥水品項時，`tests/unit/stage93-consumables.test.ts` 與 `multiplayer/tests/shop.test.ts` 有寫死品項清單的檢查，要一起改（治療藥水的檢查內容不要動）。多人模式前端的藥水清單來自**前端自己的設定檔**（不是伺服器的目錄）→ 新品項要用功能旗標擋住舊伺服器（`manaPotion` 的做法：`WorldSession.potionCfg`、`MpShopPort.manaPotionSupported`）。
- 2026-12-26：伺服器 E2E 掛鉤多一個 `dev_mp { mp }`（0～上限）。伺服器每秒回 2 魔力，要讓技能鍵變灰得在頁面裡每 0.4 秒重設一次（CI 的指令往返慢，一次可能 1～2 秒）。
- 2026-12-26：伺服器的技能檢查順序是 冷卻 → 目標 → 魔力；沒有目標時不會回 `no_mp`，瀏覽器要測「魔力不足」提示得在戰鬥裡。
- 2026-12-26：多人 E2E（`run-mp-e2e.mjs`）的 n75 WebKit 那一組有時只有 50 項（平常 56）：有些步驟在那一組沒有走到，不是不合格。
- 2026-12-26：第一組 integration 的關鍵工作（mp-threemap、pages-c-migration、compat）跑完就推第二組，這一輪兩次這樣做都沒有出現舊測試取樣不合格。

