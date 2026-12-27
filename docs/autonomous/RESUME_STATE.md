# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-27 08:10（台北）｜第 11 輪結束：UI 小改動已部署（`e49c57e`）；9.3x 多人藥水的瀏覽器 E2E 做完；**9.6 任務系統第 1、2 段做完（規則層＋單機）**；**預覽已更新到 `69b80c6`，部署工作 success、公開網址閘門 5/5**；沒有待看的 CI

## ⚠ 2026-12-27 10:50（台北）之後的狀態（使用者在同一個對話裡要求改坐姿）
- 使用者要求：坐下時臀部和腳不要動，保留呼吸。做完：`0a6d2c8`＋`1072d20`（`src/characters/sitPose.ts`；細節在 QA_REPORT 最上面）。
- `integration/stage9-sit2`（`1072d20`）：playthrough、Chunk gate、P3 compat 通過；裝備 E2E 50/50、45/45（臀部與腳 0 mm、頭 3.4／1.9 mm）。**Multiplayer（52039972530）`game` 1 項不合格**（既有偶發「A、B 同時各打各的鎖定目標」，A 走不到目標；沒有修、沒有重跑）。Stage 7.5（52039972536）當時還在跑。
- **`1072d20` 還沒有部署**：`feature/render-stage9` 與預覽仍是 `69b80c6`。已經問使用者要先部署還是等測試修好；沒有回覆的話，下一輪先修「各打各的目標」的走法（或確認根因），跑一組 CI，五個都通過再部署（先建 `backup/gh-pages-stage9-pre-13`）。

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`＝**`69b80c6`**（9.1～9.5＋UI 小改動 H1／H6／B4＋**9.6 任務（單機）**）；`feature/render-stage9`＝`69b80c6`；gh-pages `f055144`（2026-12-27 06:32 台北）。和部署前備份（`backup/gh-pages-stage9-pre-12`＝`2e3bc9d`）比對：只有 `preview-stage9/` 41 個檔案與 `shared-assets/index.json` 不同。CI & Deploy 52011546657 **success**、公開網址閘門 `PASS 5/5 組`。
  - 前一次：`e49c57e`（gh-pages `2e3bc9d`，2026-12-27 03:00 台北；CI & Deploy 51989483962 success、閘門 5/5）。
- **目前開發線**：分支 `auto/stage9`；`69b80c6` 之後只有文件。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`～`-pre-12`（`-pre-11`＝`189fe06`、`-pre-12`＝`2e3bc9d`）。下一次部署前建 `-pre-13`。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。**建議更新到 `feature/render-stage9` 目前的版本**（伺服器程式和 `cf44af8` 相比只多了測試用的掛鉤 `dev_hp`；一次帶上 9.1～9.4c、多人技能魔力、魔力藥水）。

## CI 狀態（第 11 輪；細節在 QA_REPORT）
- `integration/stage9-ui1`（`e49c57e`）：五個第一次就通過。
- `integration/stage9-mppot1`（`c12cd9f`）：四個通過；three-map playthrough（51990381770）不合格——新的第 6d 步 2 項，都是測試自己的問題（藥水總數把別的道具也加進去；WebKit 讀魔力讀得太早）→ 已修。
- `integration/stage9-quest1`（`b452be7`）：三個通過；three-map playthrough（51994717561）裝備 E2E 的新任務步驟 1 項不合格（測試迴圈沒有停、怪物重生後又被打倒）→ 已修（測試＋遊戲的提示）；**Multiplayer（51994717519）`game` 2 項不合格**（合作時 B 被打倒回村；冷卻遮罩取樣只跑 3 次）——CI 重疊三組時頁面太慢，**沒有修**，列在 TASK_QUEUE「下一批」第一項。
- `integration/stage9-quest2`（`69b80c6`）：**五個第一次就全部通過**（52000154975、52000155020、52000155014、52000154968、52000155001）。裝備 E2E 48/48、43/43；三地圖多人 57/57、59/59；Multiplayer `game` 五組全部合格。

## 本輪做了什麼
- 部署 UI 小改動 `e49c57e`。
- 9.3x：三地圖多人 E2E 第 6d 步（商會買藥水 → 原野使用、多人「魔力不足」提示）；伺服器 E2E 掛鉤 `dev_hp`；商會視窗測試指令 `shopBuy`；playthrough E2E「倒地復活後魔力回滿」。
- 9.6 第 1 段：`src/quests/questRules.ts`、`src/config/quests.json`（17 個主線）、`PLAN_9_6_QUESTS.md`。
- 9.6 第 2 段：`src/quests/localQuests.ts`、存檔 `quests`、選單「任務」分頁、進度事件、獎勵、提示；裝備 E2E 6 項；單元測試 17 項。
- GDD：§任務系統、「等級解鎖技能」提案。

## 下一步
0. 沒有待看的 CI（`69b80c6` 的部署已經看完，結果在最下面）。
1. **TASK_QUEUE「下一批」第一項**：多人 E2E（`run-mp-e2e.mjs`）合作步驟改成頁面內連續按攻擊＋處理有人被打倒；冷卻遮罩取樣不靠計時器。只改測試；跑一組 CI（不要和別組重疊）。
2. 9.6 第 3 段：HUD 任務追蹤（左上血條下方 2 行，`&hud=classic` 可以關掉）、完成橫幅、NPC 頭上「！」；E2E 補（任務獎勵升級時生命回滿、m03 之後在瀏覽器裡走一遍、第二章）。
3. 9.6 第 4 段：伺服器權威（做法在 `PLAN_9_6_QUESTS.md` 第 7 節）；第 5 段多人前端＋E2E。
4. 9.5 E2E 補：WebKit 用男性跑一組技能扣魔力（裝備 E2E 加 `webkit:male`）。
5. UI 研究的版面項目（H3 技能弧形、H5 經驗條下緣、H2 目標血條、B1～B3 背包格子）：**等使用者看過示意圖回覆才動程式**；GamRef 產生素材（付費點數）等使用者明確同意。
6. 強化：使用者確認之後才接進遊戲。
7. 追蹤：多人 E2E 血量比對（`vFirstSame: false` 時看修正）；GitHub Pages 剛發佈完的 503；三地圖多人 E2E 的合作戰鬥（這一輪三次六組，chromium 只有第三次驗證到）；Multiplayer `server` 工作的時間上限；pages-c-migration「洛恩巡邏差 0.52 m」。
8. 等使用者：**Render 更新**、iPhone 實機（UI 小改動、任務、技能魔力、魔力藥水…）、**任務的做法與文字**、**等級解鎖技能要不要做**、**強化的設計確認**、UI 版面示意圖的回覆、GamRef 付費素材、各項數值、命中詞條、已鑑定裝備的交易、GDD「已定案」區塊的生命詞條文字。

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

## 部署 `69b80c6` 的結果
- CI & Deploy（52011546657）**success**：2026-12-27 05:31～07:59（台北），整個工作 148 分鐘（上限 200；這一次的機器比較慢——地圖 E2E 46 分、舊版 E2E 75 分）。推上去 61 分鐘後預覽更新。
- 公開網址閘門：`PASS 5/5 組`、`PASS 多人伺服器喚醒 1/1 台`（Render 冷啟動 56.4 秒，由喚醒那一步吸收）。Chromium 與 WebKit 的 iPhone 尺寸模擬，不是實機；連的是線上的舊 Render 伺服器（驗證的是新前端可以正常進入，不是多人的新功能）。
- gh-pages `f055144`；和 `backup/gh-pages-stage9-pre-12` 比對只有 `preview-stage9/`（41 個檔案）與 `shared-assets/index.json` 不同；`preview-stage88-p2r2`、`preview-stage88-p3` 最後一次變更仍是 2026-12-05。

