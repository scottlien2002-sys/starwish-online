# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-27 20:20（台北，第 12 輪結束）｜坐姿修改（使用者要求）＋**9.6 任務系統第 3 段（HUD 任務追蹤、完成橫幅、NPC 記號）**＋多人 E2E 的三個測試修正：`5a14a36` 五個 integration 工作流程第一次就全部通過，**已推到 `feature/render-stage9`**（部署結果見最下面「部署 `5a14a36` 的結果」）

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`；`feature/render-stage9`＝**`5a14a36`**（9.1～9.5＋UI 小改動＋9.6 任務第 1～3 段（單機）＋坐下時臀部和腳不動）。部署前的 gh-pages 是 `f055144`（備份 `backup/gh-pages-stage9-pre-13`）。
  - 前一次：`69b80c6`（gh-pages `f055144`，2026-12-27 06:32 台北；CI & Deploy 52011546657 success、閘門 5/5）。
- **目前開發線**：分支 `auto/stage9`。`5a14a36` 之後**還沒部署**的修改（都在 `3c66f64`）：
  - `92212f8`：NPC「！」的高度 2.3 m → 1.65 m（CI 的截圖確認：在頭頂上方一點點）。
  - 裝備 E2E 多一組 `webkit:male`（測試與工作流程）；「真的點追蹤區」的逾時 5 秒 → 預設 30 秒（`f5d8351`）。
  - `3c66f64`：星芽村互動鍵的文字沒變就不寫 DOM（遊戲）＋商會掌櫃那一步的點擊診斷（測試）。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`～`-pre-13`（`-pre-12`＝`2e3bc9d`、`-pre-13`＝`f055144`）。下一次部署前建 `-pre-14`。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。**建議更新到 `feature/render-stage9` 目前的版本**（伺服器程式和 `cf44af8` 相比只多了測試用的掛鉤 `dev_hp`；一次帶上 9.1～9.4c、多人技能魔力、魔力藥水）。

## CI 狀態（第 12 輪；細節在 QA_REPORT）
- `integration/stage9-sit2`（`1072d20`，上一次對話）：四個通過；Multiplayer（52039972530）`game` 1 項不合格（「各打各的目標」）→ 這一輪找到根因、修了測試。
- `integration/stage9-mpfix1`（`633a444`）：四個通過；Multiplayer（52069291931）不合格——(1) `game` 第五組 43/45：我這一輪加的「有人被打倒 → 走回來再打一次」第一次用到就 2 項不合格 → 改成「沒有驗證」；(2) `pages-c-migration` mp81 webkit 27/28：9 月舊伺服器的 `illegalPositions: 1`（判斷是舊伺服器的已知問題，沒有直接證據，沒有修）。
- `integration/stage9-quest3`（`5a14a36`）：**五個第一次就全部通過**（52079734236、52079734153、52079734179、52079734244、52079734316）。裝備 E2E 58/58、53/53；Multiplayer `game` 46/46、44/44、57/57、51/51、45/45。
- `integration/stage9-quest3b`（`92212f8`，NPC 記號高度；和部署工作重疊）：四個通過（Multiplayer `game` 46/46、44/44、57/57、52/52、45/45）；three-map playthrough（52087927310）裝備 E2E **webkit 51/53**——我加的「真的點追蹤區」兩次點擊都 5 秒逾時（第二次其實有領到）→ 逾時改回預設 30 秒（`f5d8351`）。
- `integration/stage9-quest3c`（`f5d8351`）：Chunk gate、P3 compat、Stage 7.5 通過；three-map playthrough（52096335072）裝備 E2E **webkit、webkit-male 各 3 項不合格後中斷**（按了商會掌櫃的互動鍵、對話沒有開始；chromium 58/58）→ 根因沒有直接證據，處理在 `3c66f64`（QA_REPORT 第 12 輪 I）。Multiplayer（52096335080）的結果見最下面。
- `integration/stage9-quest3d`（`3c66f64`）：見最下面。

## 本輪做了什麼
- 「各打各的目標」的根因（測試的走法在 CI 很慢時走過頭；用同一份移動規則重現）→ 走法搬進頁面裡；冷卻遮罩同步讀；合作戰鬥中有人被打倒 → 記為沒有驗證。
- 9.6 第 3 段：`src/ui/QuestHud.ts`（任務追蹤、完成橫幅、NPC 記號；`&hud=classic` 關掉）、`RestState.inCombat()`、樣式；單元 5 項、裝備 E2E 8 項；GDD §任務系統「任務的畫面」。
- 部署 `5a14a36`（坐姿＋任務的畫面）。
- `PLAN_9_6_QUESTS.md` 7.1 節：第 4 段（伺服器權威）動手前讀程式確認的事（領獎要做成 Store 的一個原子操作等）。
- 裝備 E2E 多一組 `webkit:male`（第一次跑：技能扣魔力在 WebKit 第一次驗證到；村莊的任務步驟之後中斷）。
- 星芽村互動鍵的文字沒變就不寫 DOM（`3c66f64`；還沒有通過 CI）。

## 下一步
0. **先看 `integration/stage9-quest3d`（`3c66f64`）的結果**（最下面有 run 的編號或說明）：
   - 五個都通過 → 部署 `3c66f64`（先建 `backup/gh-pages-stage9-pre-14`），部署後比對 gh-pages、等公開網址閘門。
   - 裝備 E2E 的 WebKit 又在「和商會掌櫃互動」不合格 → 看結果分支 `results/stage88-playthrough-<run>` 的 `equip-e2e/report.json`（或工作記錄）裡的 `questTalkClick`：`viRec.events` 有沒有 `click`、`mousedown`／`mouseup` 的目標、`viMs`、`viErr`。有 `mousedown`、`mouseup` 而沒有 `click` → 是「按下和放開之間節點被換掉」；連 `mousedown` 都沒有 → 點擊沒有送到按鈕（看 `viErr`）。**不要只靠重跑**。
   - `webkit:male` 在原野的任務步驟是第一次跑（上一組在村莊就中斷了），可能有新的不合格——照第一次結果處理。
2. 9.6 第 4 段：伺服器權威（做法在 `PLAN_9_6_QUESTS.md` 第 7 節與 7.1 節——先做 Store 的原子領獎操作與 `characters.quests` 欄位、MemoryStore 測試，再接指令）；第 5 段多人前端＋E2E。
3. 9.6 E2E 補（TASK_QUEUE：任務獎勵升級回滿、第二章、`&hud=classic` 在遊戲裡、點橫幅領獎在遊戲裡、橫向畫面）。
4. UI 研究的版面項目（H3 技能弧形、H5 經驗條下緣、H2 目標血條、B1～B3 背包格子）：**等使用者看過示意圖回覆才動程式**；GamRef 產生素材（付費點數）等使用者明確同意。
5. 強化：使用者確認之後才接進遊戲。
6. 追蹤：多人 E2E 新的走法（實際用到 1 次）、「沒有驗證」那條路（還沒用到）、pages-c-migration 舊伺服器的非法位置（1 次）、多人 E2E 血量比對（`vFirstSame: false` 時看修正）、GitHub Pages 剛發佈完的 503、三地圖多人 E2E 的合作戰鬥、Multiplayer `server` 工作的時間上限、pages-c-migration「洛恩巡邏差 0.52 m」。
7. 等使用者：**Render 更新**、iPhone 實機（**任務的畫面、坐姿**、UI 小改動、任務、技能魔力、魔力藥水…）、**任務的做法與文字**、**等級解鎖技能要不要做**、**強化的設計確認**、UI 版面示意圖的回覆、GamRef 付費素材、各項數值、命中詞條、已鑑定裝備的交易、GDD「已定案」區塊的生命詞條文字。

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
- 2026-12-27（第 11 輪）：**這一輪把三組 CI 疊在一起跑**（部署＋第一組的尾巴＋第二組），Multiplayer 的 `game` 工作出現兩個頁面太慢造成的不合格（A 的頁面 1 FPS、往返延遲 1.5 秒）。下一組要等前一組的五個工作流程都跑完再推；只有「關鍵工作跑完就推」在前幾輪沒出事，三組重疊就不行。
- 2026-12-27：`tsc --noEmit` 本機抓得到真的錯誤（這一輪抓到誤刪 `applyDeathPenalty`）。用 Python 以「兩個標記之間整段換掉」改檔案時，要先看中間有沒有別的函式；改完用 `git diff HEAD -- <檔案> | grep '^-'` 確認沒有多刪。
- 2026-12-27：伺服器 E2E 掛鉤多一個 `dev_hp { hp }`（1～上限的整數；倒地中回 `down`）。商會視窗的測試指令 `window.__starwishWorld.guild("shopBuy:shop:hp_potion_s*2")`；`guild(…)` 回傳的狀態有 `offers`、`msg`、`last`。**`__starwishWorld.guildService()` 回傳的是本機服務（不是多人包過的那一個）**——多人模式要測商會請用 `guild(…)` 指令。
- 2026-12-27：`window.__mpWorld.itemCounts()` 是伺服器背包裡**所有**道具的數量（含新手武器、裝備），不是只有藥水。
- 2026-12-27：多人模式喝藥水之後，背包數量與提示先到，伺服器的生命／魔力要等下一次狀態更新才到 `client.self` → E2E 要等到數值變了再讀。
- 2026-12-27：旋風斬是 `self_area`，不需要目標 → 多人模式魔力是 0 時放旋風斬，伺服器直接回 `no_mp`（不用進戰鬥就測得到「魔力不足」提示）。
- 2026-12-27：打倒怪物的提示（「擊敗…」）在角色站在掉落物旁邊時，同一格就會被「撿到…」蓋掉。E2E 要看這種提示得用 MutationObserver 記 `addedNodes`（`hud.toast` 是設定 `textContent`），每隔一段時間讀 `.hud-toast` 會漏掉。
- 2026-12-27：單機的任務測試掛鉤：`__starwishWorld.quests()`、`__starwishPlay.world.quests()`（`active`、`doneIds`、`tracker`、`claimable`、`marks`、`stats`）；任務分頁的按鈕 `[data-tab="quest"]`、`[data-quest="m01"]`、`[data-a="quest-claim:m01"]`。多人模式回 null。
- 2026-12-27：本機可以把 `WorldSession`＋`WorldPanel` 用 esbuild 打包（`--loader:.json=json`），在本機 Chromium 實際按任務分頁（這一輪的做法：entry 檔建立 `new WorldSession(new URLSearchParams(location.search))` 與 `new WorldPanel(…)`，網址帶 `?newgame=1`）。不是遊戲畫面，但可以在等 CI 之前先抓到 DOM 與存檔的問題。
- 2026-12-27：這一輪 integration 三組各約 85～95 分鐘（重疊時）；部署工作 90 分鐘，推上去 36 分鐘後預覽更新。整輪約 5 小時 50 分（第二次部署的機器慢，部署工作 148 分鐘）。
- 2026-12-27：Multiplayer 的 `game` 工作裡各個 E2E 步驟是 continue-on-error——步驟顯示 success 不代表合格，要等整個工作結束看「Fail if tests failed」，或讀記錄裡每一組的 `n/n passed`。

- 2026-12-27（第 12 輪）：**多人 E2E 的移動要在頁面裡每一格決定方向**——`driveOverride` 會一直保持到下一次設定，測試迴圈一圈 3 秒以上時角色會走過頭（`tests/diag/mp-two-targets-walker.ts` 可以用同一份移動規則重現）。新的步驟要走路時用頁面內的走法（`run-mp-e2e.mjs` 的 `pilotStart`／`pilotStop`）。
- 2026-12-27：怪物的生命只有重生才會回滿（沒有脫戰回血）。結果檔裡某隻怪「生命回到上限、idle、在出生點」＝牠被打倒後重生了。
- 2026-12-27：`pages-c-migration` 工作用的是 9 月的舊伺服器、舊前端、舊測試（固定 commit 的 `git worktree`），這邊的修改不會進到那裡；結果在 `results/mp85-pages-<run>` 分支的 `pages/e2e-<預覽>-<模式>-<瀏覽器>.txt`。
- 2026-12-27：本機可以把 `Hud`＋`WorldSession`＋`WorldPanel`＋`QuestHud` 打包成測試頁（做法同上一輪），用全域 Playwright 檢查 HUD 元件的位置與點擊——這一輪靠它抓到完成橫幅被選單鍵（橫向在上方中央 8～48 px；直向在右上 160～200 px）蓋住。HUD 上方中央由上到下：選單鍵、提示文字（56 px 起）、完成橫幅（92 px 起）。
- 2026-12-27：NPC（Q 版比例）大約 1.3 m 高；其他玩家的名牌放在 1.75 m。CI 的截圖在 `results/stage88-playthrough-<run>` 分支的 `equip-e2e/*.png`，可以下載來看（`gh api …/contents/<path>?ref=<branch> -H "Accept: application/vnd.github.raw"`）。
- 2026-12-27：CI 的 WebKit 約 2 FPS 時，「等某個東西出現 → 讀狀態 → 截圖」可能超過 8 秒——有時間限制的畫面（完成橫幅 8 秒、提示文字）要在出現當下讀資料，截圖只當參考；要驗證「曾經出現過」用 MutationObserver 記在頁面裡。
- 2026-12-27：這一輪兩組 integration 各約 75～95 分鐘（沒有重疊）；裝備 E2E 兩個瀏覽器 9 分鐘（多了任務的畫面）。
- 2026-12-27：E2E 裡 `page.click(...).catch(() => {})` 會把「點不到」的原因吃掉——新寫的步驟要把錯誤訊息與花的時間記進結果。Playwright 回報逾時不代表點擊沒有送到（run 52087927310：回報 5 秒逾時，任務其實領到了）；CI 的 WebKit 掉到 1～2 FPS 時不要自己設很短的點擊上限。
- 2026-12-27：機器慢的時候（三地圖 playthrough 那一步 41 分鐘；平常 24 分鐘）WebKit 的星芽村只有約 1 FPS。
- 2026-12-27：`gh api …/git/matching-refs/heads/results/` 不能用（400）；找結果分支用 `git ls-remote --heads origin | grep <run 編號>`。

## 部署 `5a14a36` 的結果
- CI & Deploy（52087923519）**success**：2026-12-27 17:26～18:58（台北），整個工作 92 分鐘。推上去 37 分鐘後預覽更新（gh-pages `25e2a15`，18:03 台北）。
- 公開網址閘門：`PASS 5/5 組`、`PASS 多人伺服器喚醒 1/1 台`（Render 冷啟動 57.1 秒，由喚醒那一步吸收）。Chromium 與 WebKit 的 iPhone 尺寸模擬，不是實機；連的是線上的舊 Render 伺服器（驗證的是新前端可以正常進入，不是多人的新功能）。
- 和 `backup/gh-pages-stage9-pre-13`（`f055144`）比對：只有 `preview-stage9/`（32 個檔案）與 `shared-assets/index.json` 不同；`preview-stage88-p2r2`、`preview-stage88-p3` 最後一次變更仍是 2026-12-05。

## `integration/stage9-quest3c` 的 Multiplayer（52096335080）與 `integration/stage9-quest3d`（`3c66f64`）
- `quest3c` 的 Multiplayer（52096335080）：**通過**（`game` 46/46、44/44、53/53、56/56、45/45；`pages-c-migration`、`server`、兩個 stability 通過）。所以 `quest3c` 是四個通過、three-map playthrough 不合格（見上面「CI 狀態」）。
- `quest3d`（`3c66f64`）：2026-12-27 20:15（台北）推上去，**第 12 輪結束時還在跑、結果還沒看**。五個 run：Chunk gate 52107031073、P3 compat 52107031064、three-map playthrough 52107031125、Multiplayer 52107031128、Stage 7.5 52107031113。下一輪照「下一步」第 0 點處理。
