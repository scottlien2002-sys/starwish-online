# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-28 06:55（台北，第 13 輪結束）｜上一輪的小修正 `3c66f64` **已部署到 `/preview-stage9/`**；**9.6 任務系統第 4 段（伺服器權威）＋第 5 段（多人前端）的程式做完，還沒部署**（任務自己的檢查在三組 CI 都通過；Multiplayer 工作流程每一組都有別的舊測試不合格 → 第四組 `integration/stage9-quest7` 在跑）；**線上的 Render 多人伺服器連不上（兩次檢查都沒有回應）→ 等使用者**

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`；`feature/render-stage9`＝**`3c66f64`**（9.1～9.5＋UI 小改動＋9.6 任務第 1～3 段（單機）＋坐姿＋NPC「！」調低＋互動鍵的文字沒變就不重寫）。gh-pages `567c8fd`（2026-12-28 03:13 台北）；部署前的 gh-pages 是 `25e2a15`（備份 `backup/gh-pages-stage9-pre-14`）。
  - 前一次：`5a14a36`（gh-pages `25e2a15`，2026-12-27 18:03 台北；CI & Deploy 52087923519 success、閘門 5/5）。
- **目前開發線**：分支 `auto/stage9`。`3c66f64` 之後**還沒部署**的修改（程式到 `41e9c86`，之後只有文件）：
  - `614845c`：9.6 第 4 段 伺服器權威（`multiplayer/server/quest.ts`、Store／PgStore、`characters.quests`、指令 `quest`／`qtalk`／`qclaim`、功能旗標 `quest`）。
  - `b45a8da`：9.6 第 5 段 多人前端（`src/quests/mpQuests.ts`、前端登入帶 `quest`、追蹤區排在多人連線狀態列下面、三地圖多人 E2E 第 6e 步）。
  - `a4bd0ec`、`89cba29`、`1f32a83`、`41e9c86`：四個測試修正（2D 測試頁、多人 E2E 的合作戰鬥剛結束時有人被打倒／洛恩巡邏／重複登入、舊預覽相容測試的洛恩巡邏）。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`～`-pre-14`（`-pre-13`＝`f055144`、`-pre-14`＝`25e2a15`）。下一次部署前建 `-pre-15`。
- Render：最後已知是 `4895f1ad`（2026-12-05）。**2026-12-28 03:14～05:01（台北）兩次檢查，`https://starwish-mp-test.onrender.com` 300 秒沒有任何回應**（不是一般的冷啟動）。這個環境連不到 Render，看不到原因 → 等使用者。
  - 要更新或重新部署的話：`feature/render-stage9` 目前的 `3c66f64` 可以用（伺服器程式和 `cf44af8` 相比只多了測試用的掛鉤）；**要有多人任務就要等 `41e9c86` 通過 CI 並部署之後用那一版**（資料庫多一個 `characters.quests` 欄位，伺服器啟動時自動加上）。

## CI 狀態（第 13 輪；細節在 QA_REPORT 第 13 輪）
- `integration/stage9-quest3d`（`3c66f64`，上一輪推的）：**五個全部通過** → 已部署。
- `integration/stage9-quest4`（`614845c`，只有第 4 段）：四個通過；Multiplayer（52153895386）`server` 的 2D 測試頁 WebKit 14/16、`game` 第一組 19/20 後中斷、第三組 55/56（洛恩巡邏）→ 三個都找了原因、改了測試。第 4 段自己的測試（伺服器＋機器人、PostgreSQL）通過。
- `integration/stage9-quest5`（`89cba29`，第 4＋5 段＋三個測試修正）：四個通過（多人任務的瀏覽器檢查兩個瀏覽器第一次就合格）；Multiplayer（52164602325）`game` 第三組 56/57（重複登入：舊分頁 0.8 秒後還顯示 online；根因沒有直接證據）。
- `integration/stage9-quest6`（`1f32a83`）：四個通過；Multiplayer（52173567232）`server`、`game`（五組全過）通過，**`pages-c-migration` mp82 migrated chromium 36/37**（舊測試的洛恩巡邏 0.554 m）。
- `integration/stage9-quest7`（`41e9c86`）：見最下面。

## 本輪做了什麼
- 確認 `quest3d` 五個通過 → 部署 `3c66f64`（預覽更新、和備份比對）；部署工作的公開網址閘門因為 Render 沒有回應不合格（單機一組合格），另外開一次公開網址檢查確認（結果相同）。
- 9.6 第 4 段：資料層（原子＋冪等的領獎、任務狀態存檔）、`QuestService`、`GameServer` 接上、協定與功能旗標、測試（共用檢查、服務單元測試、伺服器＋機器人、PostgreSQL）。
- 9.6 第 5 段：`MpQuests`、`WorldSession.quests` 單機／多人共用、追蹤區的位置、三地圖多人 E2E 第 6e 步、單元測試。
- 四組 integration CI；五個第一次不合格的舊測試項目都保留結果、找原因、改測試（哪些有直接證據、哪些沒有，寫在 QA_REPORT 第 13 輪 D、F、I、K）。
- GDD §任務系統「多人模式的任務」；`PLAN_9_6_QUESTS.md` 7.2 節。

## 下一步
0. **先看 `integration/stage9-quest7`（`41e9c86`）的結果**（最下面有 run 的編號）：
   - 五個都通過 → 部署 `41e9c86`（先建 `backup/gh-pages-stage9-pre-15`；`git push origin 41e9c86:refs/heads/feature/render-stage9`），部署後比對 gh-pages。**公開網址閘門在 Render 恢復之前多人四組一定不合格**（部署工作會是 failure；看單機那一組與「多人伺服器喚醒」那一行）。
   - `pages-c-migration` 的洛恩巡邏又不合格 → 看 `results/mp85-pages-<run>` 的 `pages/e2e-preview-mp82-migrated-chromium.json`（`samples.roan` 的 `first`、`more`、`dtS`）：舊前端有沒有巡邏時間（`dtS` 是不是 null）、時間差多少。`dtS` 很小還差 0.5 m 以上才是真的不同步。**不要只靠重跑**。
   - 修補工具套不上舊測試（「Prepare Stage 8.1 / 8.2 worktrees」那一步失敗）→ 看錯誤訊息；本機用 `git show <commit>:tests/e2e/run-mp-e2e.mjs` 可以重現（做法在「環境注意」）。
   - 別的舊測試又有新的不合格 → 照第一次結果處理。這一輪每一組都有一個不同的時間相關項目不合格（CI 的頁面 1～3 FPS）；任務自己的檢查都通過。
1. Render：使用者回覆之前不能做什麼；回報裡要再提一次。
2. 9.6 補測（TASK_QUEUE「第 4、5 段還沒測的」）：多人模式在瀏覽器裡打怪的任務進度、多人的完成橫幅與點追蹤區領獎、領獎放不下的提示。
3. 9.6 E2E 補（單機）：任務獎勵升級回滿、第二章、`&hud=classic` 在遊戲裡、點橫幅領獎在遊戲裡、橫向畫面。
4. 之後：9.7 轉職（需要先有職業技能表的設計；等級解鎖技能併到這裡）；精英與 Boss 的專屬機制；經濟設定正式化。
5. UI 研究的版面項目、強化：等使用者回覆。
6. 追蹤：重複登入舊分頁晚離線（`samples.dupLogin`）、洛恩巡邏（`samples.roan`）、合作戰鬥剛結束時有人被打倒（`coopDowns[].when`）、2D 測試頁（`runSeen`）、WebKit 互動鍵（`questTalkClick`）、多人 E2E 血量比對、GitHub Pages 剛發佈完的 503、Multiplayer `server` 工作的時間上限。
7. 等使用者：**Render 連不上／更新**、iPhone 實機（任務的畫面、坐姿、UI 小改動、任務、技能魔力、魔力藥水…）、任務的做法與文字、等級解鎖技能要不要做、強化的設計確認、UI 版面示意圖的回覆、GamRef 付費素材、各項數值、命中詞條、已鑑定裝備的交易、GDD「已定案」區塊的生命詞條文字。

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

- 2026-12-28（第 13 輪）：**本機可以檢查 `multiplayer/` 的型別**——`ln -sfn /opt/npm-tools/node_modules/@types multiplayer/node_modules/@types`（連同原本的 `ws`），然後 `cd multiplayer && tsc -p tsconfig.json --noEmit`：只剩 `PgStore.ts` 缺 `postgres` 套件的錯誤（第 13 輪開始時 31 行；用修改前後 `diff` 比對），其他檔案的錯誤都是真的。
- 2026-12-28：本機可以跑 2D 雙人測試頁——`ln -sfn /opt/npm-tools/node_modules/esbuild multiplayer/node_modules/esbuild`，`cd multiplayer && node build-proto.mjs && PLAYWRIGHT_MODULE=/home/claude/.npm-global/lib/node_modules/playwright node tests/browser-two-players.mjs`（Chromium）。跑完 `git checkout -- multiplayer/reports`（測試會改到有進版控的報告檔）。
- 2026-12-28：PostgreSQL 的 jsonb 不保留欄位順序（存 `{active, done}` 讀回 `{done, active}`）→ 測試比對 JSON 用物件，不用字串。
- 2026-12-28：伺服器測試的機器人要收任務訊息：`new Bot(srv, { clientFeatures: ["junkyard", "quest"] })`（預設的前端現在就會帶 `quest`；要模擬舊前端傳 `["junkyard"]`）；`b.c.quests` 是最後一次收到的狀態，`quest` 事件在 `b.events`。伺服器的任務服務是 `srv.quests`（`stats`、`loaded(cid)`）。
- 2026-12-28：多人模式的任務測試掛鉤：`__starwishWorld.quests()`／`__starwishPlay.world.quests()` 在多人模式回伺服器的狀態（多一個 `mp: true`、`pending`）；伺服器送來的原始狀態是 `__mpWorld.client.quests`；和 NPC 互動用 `__starwishWorld.activate()`（和互動鍵同一個函式；要先等 `info().interact.target` 是那個 NPC）。
- 2026-12-28：舊預覽相容測試（`pages-c-migration`）的舊測試在本機可以拿出來看與試修補：`git show 172ab048154b715abc11542717b712ae2cf5b535:tests/e2e/run-mp-e2e.mjs`（Stage 8.1）、`git show 235e93cc562b917cf55dc4b95b954597152a5d87:tests/e2e/run-mp-e2e.mjs`（Stage 8.2）；放進暫存資料夾的 `tests/e2e/` 之後依序跑 `tools/mp-old-e2e-*.mjs`、`node --check`。
- 2026-12-28：公開網址單獨檢查這一輪的做法——從已部署的 commit 開 `verify/public-entry-stage9-r13`、根目錄放 `public-entry-cases.json`（五組）；Render 沒有回應時整個要 22 分鐘（喚醒 300 秒＋多人四組各 240 秒）。
- 2026-12-28：這一輪四組 integration 各約 75～85 分鐘（沒有互相重疊；第一組和部署工作重疊）；部署工作 132 分鐘、推上去 49 分鐘後預覽更新。整輪約 4 小時 40 分（沒有等第四組）。這個環境的 `date -u` 是對的；工具訊息裡「幾分鐘前」的提示只是等待的時間。
- 2026-12-28：等 CI 的時候把下一段的程式寫完、本機測完並 commit（不要推到 integration），等前一組跑完再推——這一輪第 5 段就是這樣做的，沒有重疊。

## 部署 `3c66f64` 的結果
- 2026-12-28 02:24（台北）推到 `feature/render-stage9`；預覽更新 gh-pages `567c8fd`（03:13，49 分鐘後）。和 `backup/gh-pages-stage9-pre-14`（`25e2a15`）比對：只多 1 個 commit，`preview-stage9/` 27 個檔案與 `shared-assets/` 1 個檔案不同；`preview-stage88-p2r2`、`preview-stage88-p3` 最後一次變更仍是 2026-12-05。
- CI & Deploy（52152034991）**failure**（132 分鐘）：HUD 版面測試、舊版 E2E 沒有不合格；**公開網址閘門不合格**——多人伺服器喚醒 300 秒沒有回應、多人四組進不去（「無法連線多人伺服器（逾時 120 秒）」）；單機那一組合格。
- 再確認一次（Public entry verify 52168130935，04:39～05:01 台北）：結果相同。Chromium 與 WebKit 的 iPhone 尺寸模擬，不是實機。

## `integration/stage9-quest7`（`41e9c86`）
- 2026-12-28 06:46（台北）推上去，**第 13 輪結束時還在跑、結果還沒看**。五個 run：P3 compat 52183351451、Multiplayer 52183351429、Chunk gate 52183351501、Stage 7.5 52183351418、three-map playthrough 52183351428。下一輪照「下一步」第 0 點處理。
- 和上一組（`1f32a83`）相比只多了 `tools/mp-old-e2e-roan-sample.mjs` 與工作流程裡呼叫它的那一行（遊戲、伺服器、其他測試都相同）。
