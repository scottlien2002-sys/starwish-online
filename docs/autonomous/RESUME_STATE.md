# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-26 06:20（台北）｜第 9 輪結束：9.5 第 2 段（單機技能扣魔力）做完、**預覽已更新到 `03e9028`**；9.5 第 3 段（伺服器）也通過 integration CI、**還沒部署**；部署工作的公開網址閘門 4/5（主機端的原因，功能都通過）

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/`＝**`03e9028`**（9.1＋9.2＋9.3＋9.4b＋坐下休息＋9.4b-2＋9.4c 前端＋**9.5 第 2 段 單機技能魔力**）；`feature/render-stage9`＝`03e9028`；gh-pages `0a8a1f8`（2026-12-26 04:27 台北）。和部署前備份（`backup/gh-pages-stage9-pre-9`＝`c117914`）比對：只有 `preview-stage9/` 的 34 個檔案與 `shared-assets/index.json` 不同。
- **目前開發線**：分支 `auto/stage9`。`03e9028` 之後：`70eeb8b`（9.5 第 3 段：伺服器的技能魔力＋前端「有 `skillMp` 旗標時技能鍵變灰」＋工作流程多兩個測試步驟）與文件。**`70eeb8b` 已通過 integration CI（`integration/stage9-mp2`＝`0079fff`），不在預覽裡**。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`～`-pre-9`。下一次部署前建 `backup/gh-pages-stage9-pre-10`（現在的 gh-pages 是 `0a8a1f8`）。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。**建議更新到 `feature/render-stage9` 的 `03e9028`**（伺服器規則和 `14df252` 相同，只多了正式設定無效的測試掛鉤；`14df252` 也可以）。多人的技能魔力（第 3 段）通過 CI 之後會再建議一次。

## CI 狀態（第 9 輪）
- `integration/stage9-mp1`（`03e9028`）：**五個工作流程第一次就全部通過**（51830251052、51830250975、51830251015、51830251029、51830250998）；裝備 E2E chromium 37/37、webkit 34/34；mp-threemap webkit 47/47、chromium 42/42。細節在 QA_REPORT 第 9 輪。
- `integration/stage9-mp2`（`0079fff`＝第 3 段＋文件）：**五個工作流程第一次就全部通過**（51845345971、51845345912、51845345953、51845345908、51845346011）。
- CI & Deploy（`feature/render-stage9`＝`03e9028`）：run 51839085573，**工作結果不合格**——預覽有更新、HUD／E2E／地圖 E2E 通過，**公開網址閘門 4/5**（`mp-high-iphone-land`：GitHub Pages 對一個沒有變的分塊回了一次 503，發佈完 46 秒；遊戲自動重新載入後進入）。
- 第二次公開網址檢查：`verify/public-entry-stage9-r9`（run 51851061133）也是 4/5，同一組、原因不同（Render 冷啟動 90.6 秒 → 前端放棄 `/auth/config` 那一次請求被算成失敗的請求）。兩次的功能檢查五組都通過。沒有再重跑、沒有改判定。

## 本輪做了什麼
- 9.5 第 2 段（單機）：技能扣魔力、每秒回 2、坐下 +3%、MP 條、技能鍵變灰、「魔力不足」提示、存檔 `character.mp`、升級與倒地復活回滿。單元測試 8 項、裝備 E2E 8 項。
- 9.5 第 3 段（伺服器；`70eeb8b`）：消耗改用同一份表、回復移到 `Room.step`（村莊也回）、坐下加成、功能旗標 `skillMp`、前端變灰與 `no_mp` 提示；`multiplayer/tests/skill-mp.test.ts` 3 項。本機伺服器測試 17 個檔案通過（清單在 QA_REPORT）。
- 文件：GDD §技能與魔力、計畫（第 4 段魔力藥水的設計）。

## 下一步
1. 沒有待看的 CI。**公開網址閘門先處理**（TASK_QUEUE「公開網址閘門」）：`tests/e2e/run-public-entry-diag.mjs` 開始前先喚醒 Render、冷啟動另外列一項；這支程式 P3 compat 也用到 → 改完推 `integration/stage9-*` 跑五個工作流程。
2. **部署第 3 段**：上一步通過後把那個 commit 推 `feature/render-stage9`（先建 `backup/gh-pages-stage9-pre-10`；現在的 gh-pages 是 `0a8a1f8`）。順便加多人模式「技能鍵依伺服器的魔力變灰、`no_mp` 提示」的瀏覽器 E2E（三地圖多人 E2E 裡用 `dev_level` 之外，直接等伺服器的魔力變化）。部署後 Render 的建議版本改成那個 commit（一次帶上多人的技能魔力）。
3. 第 4 段魔力藥水（設計在 `PLAN_9_5_SKILLS_MP.md`）；之後 9.3x（多人藥水的瀏覽器 E2E）、9.2x-3、9.6 任務。
4. 強化：使用者確認之後才接進遊戲。
5. 追蹤：三地圖多人 E2E 的合作戰鬥（這一輪 webkit 驗證到、chromium 有人被打倒）；第 6 步修正；Multiplayer `server` 工作的時間上限；pages-c-migration「洛恩巡邏差 0.52 m」。
6. 等使用者：**Render 更新**、iPhone 實機（含這一輪的技能魔力）、**強化的設計確認**、技能魔力的數值、命中詞條、已鑑定裝備的交易、GDD「已定案」區塊的生命詞條文字。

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
