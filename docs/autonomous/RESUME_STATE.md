# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-28 19:25（台北，第 14 輪結束）｜**多人任務（9.6 第 4、5 段）已部署到 `/preview-stage9/`（`41e9c86`）**；之後又部署 **`388afc1`**（任務提示文字、任務補測、**精英與 Boss 的專屬招式——單機的星芽原野**）——預覽 19:15 更新、和備份比對只動 `preview-stage9/`；**部署工作（CI & Deploy 52277531517）第 14 輪結束時還在跑，結果還沒看**；**線上的 Render 多人伺服器仍然連不上（第三次確認）→ 等使用者**

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`；`feature/render-stage9`＝**`388afc1`**（9.1～9.6＋多人任務＋任務提示文字＋精英與 Boss 的專屬招式（單機原野））。gh-pages `342190b`（2026-12-28 19:15 台北）；部署前的 gh-pages 是 `9aa8b4c`（備份 `backup/gh-pages-stage9-pre-16`）。
  - 前一次：`41e9c86`（gh-pages `9aa8b4c`，2026-12-28 15:06 台北；備份 `backup/gh-pages-stage9-pre-15`＝`567c8fd`）。
- **目前開發線**：分支 `auto/stage9`。程式到 `388afc1`，之後只有文件——**沒有還沒部署的程式**。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`～`-pre-16`（`-pre-15`＝`567c8fd`、`-pre-16`＝`9aa8b4c`）。下一次部署前建 `-pre-17`。
- Render：最後已知是 `4895f1ad`（2026-12-05）。**2026-12-28 03:14～05:01 兩次、15:27 起第三次（部署 `41e9c86` 的閘門），`https://starwish-mp-test.onrender.com` 300 秒都沒有任何回應**。這個環境連不到 Render，看不到原因 → 等使用者。
  - 要更新或重新部署的話：用 `feature/render-stage9` 目前的 **`388afc1`**（伺服器程式＝`41e9c86` 的多人任務＋測試用的掛鉤 `dev_quest`；資料庫多一個 `characters.quests` 欄位，伺服器啟動時自動加上）。**精英與 Boss 的招式還沒有伺服器版**——多人模式的精英與 Boss 仍只有普通攻擊。

## CI 狀態（第 14 輪；細節在 QA_REPORT 第 14 輪）
- `integration/stage9-quest7`（`41e9c86`，上一輪推的）：**五個全部通過** → 已部署。
- `integration/stage9-quest8`（`74b9f3e`：提示文字、`dev_quest`、三地圖多人 E2E 第 6f 步）：**五個第一次就全部通過**。
- `integration/stage9-quest9`（`f008571`：裝備 E2E 第 9b 步＋精英與 Boss 的招式）：四個通過；three-map playthrough（52254084166）裝備 E2E webkit 55/56——追蹤區讀得太早（根因有直接證據，只改測試 `388afc1`）。Boss 招式 E2E 第一次就 6/6、6/6。
- `integration/stage9-quest10`（`388afc1`）：**五個全部通過**（P3 compat 52264868846、Multiplayer 52264868802、Chunk gate 52264868992、Stage 7.5 52264868909、three-map playthrough 52264868867）。裝備 E2E 61/61、56/56、61/61（WebKit 那一組等追蹤區更新 853 ms——原本固定的 500 ms 確實不夠）；Boss 招式 E2E 6/6、6/6；三地圖多人 66/66、66/66。

## 本輪做了什麼
- 確認 `quest7` 五個通過 → 部署 `41e9c86`（多人任務；預覽更新、和備份比對）。部署工作的公開網址閘門：單機合格、多人四組因為 Render 沒有回應不合格。
- 任務提示文字「完成」重複 → `questProgressToast`。
- 9.6 補測：多人在原野的任務進度／完成橫幅／點追蹤區領獎（三地圖多人 E2E 第 6f 步；伺服器掛鉤 `dev_quest`）；單機在遊戲裡點完成橫幅領獎、`&hud=classic`（裝備 E2E 第 9b 步）。
- **精英與 Boss 的專屬招式**：第 1 段規則層、第 2 段單機的星芽原野（`PLAN_FIELD_ELITE_BOSS.md`、GDD 新的一節）；新的 E2E `run-boss-skill-e2e.mjs`（playthrough 工作流程多一個步驟）。
- 三組 integration CI（quest8、quest9、quest10）＋兩次部署。

## 下一步
0. **先看第二次部署（`388afc1`）的部署工作結果**（CI & Deploy，2026-12-28 18:38 台北推的；run 編號在最下面）：預覽有沒有更新、和 `backup/gh-pages-stage9-pre-16` 比對只動 `preview-stage9/`。**公開網址閘門在 Render 恢復之前多人四組一定不合格**（工作會是 failure；看單機那一組、HUD 版面測試與舊版 E2E 有沒有別的不合格）。
1. Render：使用者回覆之前不能做什麼；回報裡要再提一次。
2. **精英與 Boss 的招式 第 3 段 伺服器（多人）**（`PLAN_FIELD_ELITE_BOSS.md` 第 3 節）：`multiplayer/server/junkyard/bossDirector.ts` 現在是 M014 專用的技能表（`BOSS_SKILLS`、`JY_BOSS_TEST.rotation`）→ 改成也吃 `MonsterSkillDef`（M014 的兩招不動；`tests/boss-sync-compat/check.mjs` 要求 D 的 `BOSS_SKILLS` 和 C 的 `BOSS_SERVER_SKILLS` 數量相同——所以原野的招式放在另外的表，前端的特效配方已經在 `FIELD_SKILL_FX`）；`FieldCombat.ts` 第 1244 行附近是 Boss 技能的命中結算（`bossContains`、`blockable`）；傷害改用 `skillDamage`；伺服器的怪物也用 `MonsterController`（`attackRateFor` 可以直接用，或照 M014 的做法由 director 管時間）；前端多人模式已經有 `MpBossSync`（`bossCastsActive()` → `CombatFx.bossCast`），技能代號用 `crown_hammer_quake`／`carrot_king_smash` 就會畫出來；功能旗標與舊前端的行為要決定。伺服器測試＋三地圖或 `run-mp-e2e` 的多人 E2E。
3. 第 4 段 垃圾場單機（M014 兩招、M013 一招）＋藥水冷卻重新檢查；補測（胡蘿蔔大王、招式被打斷、穿裝備後走到 25% 下限）。
4. 9.6 其他還沒測的（TASK_QUEUE）：兩人合打各算一次、領獎放不下的提示、任務獎勵升級回滿、第二章、橫向畫面。
5. 之後：9.7 轉職（需要先有職業技能表的設計；等級解鎖技能併到這裡）；經濟設定正式化。
6. UI 研究的版面項目、強化：等使用者回覆。
7. 追蹤：重複登入舊分頁晚離線（`samples.dupLogin`）、洛恩巡邏（`samples.roan`）、合作戰鬥剛結束時有人被打倒（`coopDowns[].when`）、2D 測試頁（`runSeen`）、WebKit 互動鍵（`questTalkClick`）、多人 E2E 血量比對、GitHub Pages 剛發佈完的 503、Multiplayer `server` 工作的時間上限。
8. 等使用者：**Render 連不上／更新**、**精英與 Boss 招式的方向與數值**、iPhone 實機（危險範圍與搖桿閃避、任務的畫面、坐姿、UI 小改動、技能魔力、魔力藥水…）、任務的做法與文字、等級解鎖技能要不要做、強化的設計確認、UI 版面示意圖的回覆、GamRef 付費素材、各項數值、命中詞條、已鑑定裝備的交易、GDD「已定案」區塊的生命詞條文字。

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

- 2026-12-28（第 14 輪）：這一輪的環境**有 `Projects` 工具可以讀寫 Project 文件**；Project 的兩份文件很長（各 3～4 萬字），讀一次很花篇幅——改的時候用 `edits`（SEARCH／REPLACE 小段落），不要整份重寫。
- 2026-12-28：`gh api …/actions/runs/<id>/jobs` 的步驟 `conclusion` 對 continue-on-error 的步驟**永遠顯示 success**——three-map playthrough 的三個 E2E 步驟要看工作的結論或結果分支的 `report.json`（`results/stage88-playthrough-<run>` 的 `playthrough/`、`equip-e2e/`、`boss-skill-e2e/`；三地圖多人在 `results/stage88-mp3-<瀏覽器>-<run>` 的 `mp-threemap/<瀏覽器>.json`）。
- 2026-12-28：HUD 的任務追蹤、技能列這類元件是「畫下一格時才更新」——E2E 在資料變了之後要等元件自己的狀態變了再讀（`questHud().quest`），不要固定等幾百毫秒（WebKit 約 1 FPS）。
- 2026-12-28：完成橫幅只顯示 8 秒、前 1.5 秒不能點；Playwright 的點擊在 CI 的 WebKit 要 0.8～6 秒（這一輪多人的點追蹤區量到 11 秒 1 次）→ 有時間限制的按鈕用頁面內的 MutationObserver 在「可以點的那一刻」確認 `elementFromPoint` 是它自己、再送 `pointerdown`（任務追蹤與橫幅是在 pointerdown 處理的，DOM 的 `click()` 沒有用）。
- 2026-12-28：多人模式點追蹤區／橫幅領獎時，`QuestHud.stats.trackerClaims` **不會加**（多人的 `claim()` 先回「pending」，算在 `claimFails`）；要看 `quests().stats` 的 `claimsSent`、`claimed`。
- 2026-12-28：伺服器 E2E 掛鉤多一個 `dev_quest { q, o, n }`（進行中任務的目標進度設成 0～需要量−1；不能直接完成）。頁面裡 `window.__mpWorld.client.request("dev_quest", {...})`。
- 2026-12-28：單機原野的測試掛鉤 `__starwishPlay.world.skillCasts()`（`enabled`、`stats`、`active[]`：範圍、`hitInS`、`inside`；`fx`＝危險範圍特效的統計）。`api.info().monsters[].rig.ratio` 是攻擊動作的播放倍率、`.attacks.started` 是第幾次攻擊。新角色（Lv.1）對王冠重錘兔：生命 100、普通攻擊 22、震地 44。
- 2026-12-28：`tests/boss-sync-compat/check.mjs` 要求 `BOSS_SERVER_SKILLS`（C 的特效表）和伺服器的 `BOSS_SKILLS`（D）數量相同——新的招式不要加進這兩張表其中一張而已。
- 2026-12-28：這一輪三組 integration 各約 70～100 分鐘（quest9 的 playthrough 工作 63 分鐘——裝備 E2E 多了兩次進村莊，21 分鐘；原本 13 分鐘）；部署工作 117 分鐘、推上去 42 分鐘後預覽更新。整輪約 5 小時（沒有等第二次部署工作跑完）。
- 2026-12-28：本機沒有 WebKit（Playwright 只有 Chromium）；DOM 測試頁只能用 Chromium 試。

## 部署 `41e9c86` 的結果（這一輪第一次部署）
- 2026-12-28 14:24（台北）推到 `feature/render-stage9`；預覽更新 gh-pages `9aa8b4c`（15:06，42 分鐘後）。和 `backup/gh-pages-stage9-pre-15`（`567c8fd`）比對：只多 1 個 commit，`preview-stage9/` 29 個檔案與 `shared-assets/` 1 個檔案不同；`preview-stage88-p2r2`、`preview-stage88-p3` 最後一次變更仍是 2026-12-05。
- CI & Deploy（52239114247）**failure**（117 分鐘）：**公開網址閘門**——多人伺服器喚醒 300 秒沒有回應、多人四組進不去；單機那一組合格。記錄裡沒有其他不合格的測試。Chromium 與 WebKit 的 iPhone 尺寸模擬，不是實機。

## 部署 `388afc1`（這一輪第二次部署）
- 2026-12-28 18:38（台北）推到 `feature/render-stage9`（先建 `backup/gh-pages-stage9-pre-16`＝`9aa8b4c`）。
- 預覽更新 gh-pages `342190b`（19:15，37 分鐘後）。和 `backup/gh-pages-stage9-pre-16` 比對：只多 1 個 commit，`preview-stage9/` 38 個檔案與 `shared-assets/` 1 個檔案不同；`preview-stage88-p2r2`、`preview-stage88-p3` 最後一次變更仍是 2026-12-05。
- **CI & Deploy 52277531517（另有 Before/after screenshots 52277531492）第 14 輪結束時還在跑**——下一輪照「下一步」第 0 點看結果（預計 failure：Render 沒有回應時多人四組不合格；要確認的是單機那一組與其他測試）。
