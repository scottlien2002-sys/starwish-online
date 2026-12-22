# QA 報告（每輪附加在最上面）

## 2026-12-23 02:21～（台北）｜第 4 輪：9.3 部署、9.2x-2(a)、9.2x-3、9.4a 裝備規則層

### A. 上一輪的 CI：`integration/stage9-shop3`（`505924d`）——第一次結果，沒有重跑
- 通過 4 個：Chunk retry gate（51028379931）、Multiplayer Stage 8（51028380046）、three-map playthrough（51028380301）、Stage 7.5 CombatFx（51028380250；洛恩巡走 8 組都合格，但都是第一段就量到，上一輪加的「量下一段」沒有被用到）。
- **失敗 1 個**：P3 compat＋login（51028380396）compat 工作，8 組中 `fe-new_srv-new_webkit` 的「多人：村莊 → 原野（走進南門）」——300 秒沒走到，停在 (14.63, 17.76)。和第 2 輪 run 50870968319 是同一組、同一個座標。
  - 根因（記錄檔的前幾步就看得出來）：這一組的出生點在 (6.2, 10.8)，前一步「移動」檢查把角色往北推，走上法師軍團前的石階到高台 (13.6, 23.1)；接著測試用「直線走向南門＋3 秒沒進展往側邊走 0.9 秒」，在斜向的高台邊緣 (14.5～16.0, 16.6～17.8) 來回。遊戲的移動規則在那裡「X、Z 兩個單軸都被擋就不動」，前端與伺服器結果一致——**是測試走法的問題，不是同步錯誤**。純邏輯重現：`tests/unit/village-route.test.ts` 第 1 項（原本的走法 3、4 m/s 會卡在同一區）。
  - 同一次執行另有**第二個問題**：失敗那一組的 Playwright trace 有 293 MB，超過 GitHub 單檔 100 MB → 整個結果分支推不上去（報告、截圖都沒存到），這一步也算失敗。第 2 輪「trace 檔太大沒有存下來」是同一件事。
- 依規則：五個沒有全部通過 → `505924d` **沒有部署**。

### B. 修正（`65b0271`；遊戲程式、碰撞資料、時間上限都沒有改）
- 9.2x-2(a) E2E 走法：`tests/e2e/village-route.ts`——用遊戲自己的 `resolveVillageMove` 在 0.5 m 格點上由目標往外算最短路徑，拉直成繞行點（高台 → 石階 → 廣場 → 南門）；到了繞行點換下一個，3 秒沒進展就從實際位置重新規劃，還是不行才退回原本的側移。P3 compat（`run-public-entry-diag.mjs`）與三地圖多人 E2E（`run-mp-threemap-e2e.mjs`）在星芽村都改用它；其他地圖不變。
  - 單元測試 6 項（本機通過）：原本走法會卡住的對照；CI 兩次停住的座標與起點在 3／4／5 m/s × 三種取樣與畫格時間都走得到（< 120 秒）；高台與石階上每 3 m 一個起點全部走得到、不需要側移；廣場起點不繞遠；規劃不出路線時退回直線。
- P3 compat 工作流程：超過 90 MB 的檔案移到 Actions artifact（`p3-compat-large-<run id>`，保留 14 天），結果分支留說明檔。本機用小檔案試過搬移的指令；**CI 上這一輪沒有失敗的組，所以沒有實際走到這條路**。
- 9.2x-3 三地圖多人 E2E：
  - 技能冷卻還原改成施放後立刻 `dropConnection()`、等伺服器的 welcome，比對冷卻結束時間（容許 80 ms，和伺服器測試相同）與技能列遮罩；不在戰鬥中重新載入頁面。
  - 「施放後立刻重新整理頁面」移到打倒目標、經驗檢查之後。

### C. 本輪 CI：`integration/stage9-route`（`65b0271`）——五個工作流程全部第一次就通過，沒有重跑
| 工作流程 | run | 結果 |
|---|---|---|
| Chunk retry gate | 51139570365 | 通過 |
| P3 compat＋login | 51139570363 | 通過（compat 8/8、login） |
| three-map playthrough（單機＋多人） | 51139570344 | 通過 |
| Multiplayer Stage 8 | 51139570931 | 通過（server、game、兩組穩定性、pages-c-migration） |
| Stage 7.5 CombatFx | 51139570343 | 通過（11 個步驟的 outcome 都是 success；約 137 分鐘） |

- P3 compat「走進南門」8 組都走到（11～31 秒）。報告裡有每組的起點與繞行點：`fe-new_srv-old_webkit` 從石階上 (10.87, 18.83) 出發，沿 (9, 0) → (9, −3.5) → (0, −34.5) → 南門走到。**這次沒有任何一組從高台 (13.6, 23.1) 出發**（出生點不同），所以「高台起點」這個失敗情境在 CI 上沒有重現也沒有直接驗證到——依據是單元測試的模擬。Chromium 有 2 組用了 1 次側移（低幀率下 3 秒沒進展），仍然走到。
- 三地圖多人 E2E（51139570344）：
  - 合作打倒 M008：**兩個瀏覽器都驗證到**（兩人各 +55 經驗）；Chromium 是第一次驗證到（139 秒）。單次通過，繼續追蹤。
  - 冷卻還原（斷線重連）：WebKit **第一次驗證到**——斷線 663 ms 後 welcome（resumed），冷卻結束時間與施放時相同、遮罩剩 0.68 秒。Chromium **沒有驗證**：頁面太慢，重連回來花了 6.2 秒，冷卻已結束（列為略過，不算通過）。
  - **新發現的副作用（我這一輪的修改造成）**：Chromium 那一組在「打倒目標後再施放、重新整理」時，目標已經重生，A 在重新載入期間被打倒回村，測試等了 424 秒才繼續（之後的死亡回村檢查走「戰鬥中被打倒」那條既有的路，全部通過）。冷卻早就結束，這個檢查本來就驗證不到。修正（`2006e72`，**還沒有在 CI 跑過**）：前面量到這台機器重新載入垃圾場超過 3 秒，就不施放、不重新載入，記為沒有驗證。
- Stage 7.5 洛恩巡走：8 組合格；其中第 2 組用到上一輪加的「量下一段步行」（2 段，穩定值 0.968）——這條修正路徑第一次在 CI 上被用到並合格。單次，繼續追蹤。
- 沒有出現：mp-e2e「遠端移動沒有瞬移」、重複登入逾時。

### D. 9.4a 裝備規則層（`e859625`、`9c0b1a7`）——本機
- 單元測試 687 通過／1 失敗（`starwish-toon-class`，本機沒有 Babylon，與本輪無關）；新增 `stage94-equipment.test.ts` 11 項、`village-route.test.ts` 6 項。tsc 錯誤數 446（與修改前相同，皆為本機缺套件）。
- 這一段是純邏輯，還沒有被遊戲或伺服器引用；**沒有跑 CI**（`integration/stage9-route` 是 `65b0271`，不含這些 commit）。
- 我自己寫的測試第一次有 1 項不合格：「一整套讓攻擊提高 9～19%」的上限寫成 0.19，實際 Lv.20 是 19.05%。這是我先寫範圍、後算數字造成的；改成實際數字（9.1～19.0%）並把上限寫成 0.195。裝備數值沒有為了測試而改。
- 模擬（`tools/sim/equipment-sim.ts`）的發現：一整套都鑑定過，打同級一般怪每隻只損失 3～4% 生命（沒穿 11～15%）。主要來自已定案的詞條數值。寫在 GDD §裝備，9.4b 接戰鬥前處理；現在的遊戲數值沒有變。

### E. 部署
- 五個 integration 工作流程都通過 → 依規則部署 `65b0271`（就是 CI 測過的那個 commit；之後的 9.4a 等 commit 不在預覽裡）。
- 備份：`backup/gh-pages-stage9-pre-4` → `5965c7c`（部署前的 gh-pages）。
- `git push origin 65b0271:refs/heads/feature/render-stage9`：`633e8f6..65b0271` fast-forward，沒有 force。
- CI & Deploy run 51168857794：型別檢查、單元測試、建置、Stage 5.6 E2E、村莊 E2E、地圖 E2E 通過 → 「Deploy preview」完成。gh-pages `5965c7c` → `0de3214`：只有 `preview-stage9/` 改變，`shared-assets/` 只有 `index.json` 的 `updatedAt` 時間不同（169 個檔案內容相同）；其他預覽資料夾（含 `preview-stage88-p2r2`、`preview-stage88-p3`）的內容雜湊完全相同。`preview-stage9/preview.json` 的 commit 是 `65b0271`。
- 公開網址閘門（真實公開網址；WebKit 的 iPhone 模擬與 Chromium，**不是 iPhone 實機**）：記錄檔 `PASS 5/5 組`（單機高畫質橫式、多人高畫質橫式／直式、多人中畫質橫式、多人 Chromium）。
- 整個工作（含 HUD 版面與舊版 E2E）結束：**success**（2026-12-23 06:43 台北）；「Fail job if browser tests failed」被略過＝沒有不合格。全部是第一次結果，沒有重跑。→ 9.3 部署結案（實機未驗收）。

### F. 沒有驗證的項目
- iPhone 實機：本輪全部沒有驗收（9.1、9.2、9.3 的項目都在等）。
- 還沒有 CI 結果：`2006e72`（三地圖多人 E2E 略過條件）、`d123e15`（Stage 7.5 工作流程拆成三個工作）、9.4a 的單元測試。本輪結束前推到 `integration/stage9-equip`（`8bdd3ad`），五個工作流程已開始（Stage 7.5 的三個工作都有啟動）；結果下一輪看。
- 冷卻還原在 Chromium、重新整理頁面版本在兩個瀏覽器都沒有驗證到（伺服器測試 `cooldown-sync.test.ts` 有驗證伺服器這一段）。
- 多人模式的藥水沒有瀏覽器 E2E（9.3x）。
- Render 伺服器仍是舊版：公開多人預覽沒有藥水，9.1／9.2 的伺服器規則也不生效。

## 2026-12-22 14:21～（台北）｜第 3 輪：9.2 結案確認、9.3 藥水＋NPC 商店、9.2x-2／9.2x-3

### A. 上一輪留下的確認
- CI & Deploy run 50913703097（`feature/render-stage9`＝`633e8f6`）：**通過**（含最後的舊版 E2E）。`/preview-stage9/` 當時＝`633e8f6`，9.2 結案（實機未驗收）。

### B. 9.3 本機（純邏輯）
- 單元測試 670 通過／1 失敗（`starwish-toon-class`，本機沒有 Babylon，與本輪無關）；新增 `stage93-consumables.test.ts` 17 項全部通過（設定、單機購買與使用、存檔、商會服務、伺服器資料層記憶體版、伺服器指令層）。
- tsc 錯誤數 446（與修改前相同，皆為本機缺套件）。伺服器端的型別檢查本機不能跑，由 CI 驗證。
- 藥水鍵位置：只用靜態樣式模擬（不是遊戲畫面、不是 iPhone）量過 844×390、667×375 不重疊；直向 390、360 寬原本和搖桿區間距不足 4px → 直向把藥水鍵往技1 靠近（間距 6px）後不重疊。寬度 < 360 的直向畫面沒有處理（遊戲以橫式為主）。

### C. 第一次 CI：`integration/stage9-shop`（`e923d54`）——全部是第一次結果，沒有重跑
- 通過：Chunk retry gate（50992760790）、P3 compat＋login（50992760885）、Multiplayer Stage 8 的 server（含新的 `shop.test.ts` 3 項、PostgreSQL 新增的商店測試——都是第一次執行就通過）、jy40x15、field20x30、pages-c-migration、three-map 的 server-resume、mp-threemap chromium 22/22、webkit 22/22。
- **失敗 1**：three-map playthrough（50992760839）chromium／male、webkit／female 各 29/30——「星願商會（Stage 9.3）」這一項。
  - 根因：**測試案例寫錯**。我用「再買 99 瓶」當金幣不足的案例，但那時已經有 3 瓶，3＋99 超過持有上限 99；規格（單元測試定義的檢查順序）是先回「持有上限」。遊戲回的是正確的結果。
  - 修正（`3b2062e`）：拆成兩個案例分別精確比對——買 8 瓶（80 金幣 > 70）→ 金幣不足；買 99 瓶 → 「已經到持有上限。」；中瓶 → 「等級不足，還不能購買。」。不是放寬：原本一個條件變成三個精確條件。
  - 同一次執行裡其他三項藥水檢查都通過（兩個瀏覽器）：村莊買的 3 瓶帶到原野、藥水鍵顯示 3；生命已滿不能用；生命 30 使用 → 90、剩 2 瓶、冷卻 20 秒、冷卻中不能用；藥水鍵 53×53、在畫面內、和其他 HUD 元件不重疊（852×393 視窗，CI，不是 iPhone）。
- **失敗 2**：Multiplayer Stage 8／game（50992760908）：mp-e2e 五組中的 n75 WebKit 55/56——「遠端移動沒有瞬移」：兩次取樣相隔 0.152 秒、A 在 B 畫面上的位移 1.873 m（換算 12.3 m/s，門檻 10）。
  - 這一項在星芽村量 B 畫面上 A 的位置，和 9.3 的修改（商店、藥水、戰鬥地圖的 HUD）沒有共用程式。
  - **根因未定**。推測是 B 的畫面一格跨了 0.3 秒以上（CI 的 WebKit 常只有 2～6 FPS），位置一格跳 1.9 m，但取樣時間是測試端的時間 → 換算速度被放大；**沒有畫格資料可以證實**。
  - 處理：判定不變；取樣時多記錄 B 頁面的畫格計數與頁面時間（`run-mp-e2e.mjs`），下次出現時判定。**未修復**，列入追蹤表 D 區。
  - 第二次 CI（`3b2062e`）同一個工作通過（五組都通過）——單次沒有重現，不算已解決。
- Stage 7.5 CombatFx（50992760783）：**被工作時間上限取消**（180 分鐘；停在最後一步「單機三地圖 E2E」，前面的步驟都通過）。這個工作上一輪跑 159 分鐘，本輪同時有三組 CI 在跑、每一步慢 10～25%。不是測試失敗，但也沒有完整結果。處理：時間上限 180 → 240 分鐘（只改工作的上限，測試內容與判定不變）；拆成兩個工作列入 TASK_QUEUE。（就算沒被取消，最後一步也會因為「失敗 1」的同一個原因不合格。）

### D. 第二次 CI：`integration/stage9-shop2`（`3b2062e`＝`e923d54` 的遊戲程式＋修正後的測試）——第一次結果
- 通過：Chunk retry gate（50998754039）、P3 compat＋login（50998753994）、Multiplayer Stage 8（50998754009：server、game、pages-c-migration、兩組 stability）、three-map playthrough（50998753998：playthrough 兩組 **30/30**、mp-threemap 兩組 22/22、server-resume）。
- **失敗 3**：Stage 7.5 CombatFx（50998754046）的 Village full E2E：8 組中 1 組（chromium 第 5 組）「洛恩巡走：播放速度 0.25～1.25 倍」不合格（0.2）。其餘步驟都通過（world E2E 兩個瀏覽器各 396/396、單機三地圖 30/30 兩組）。
  - 這是追蹤表 D 區既有的偶發項目（之前 3 次），和 9.3 的修改無關。**這一次由資料找到根因**：取樣剛好從一段步行的尾端開始——開始時播放速度 0.865（已在減速），走 0.52 m 後最後一個 Walk 取樣是 0.2（下限），位置 (-9.98, -4.13) 正好是巡邏站點（方位 247.5°、半徑 10.8）；其他組都是從這類站點以 0.2 起步加速到約 1.0。也就是洛恩正在減速進站，播放速度跟著實際速度下降是**正確行為**，這一段沒有穩定步行可以量。
  - 修正（`505924d`，判定條件 0.25～1.25 不變）：一段步行還沒量到穩定步行就進站 → 等下一段步行重新量（最多 3 段）；仍在步行卻 12 秒都沒有到穩定速度 → 不重量、直接判定。**還沒有 CI 驗證**（`integration/stage9-shop3` 執行中）。

### E. 9.2x-3 三地圖多人 E2E「合作打倒 M008」
- 本輪加的診斷（`coopTrace`）找到兩個根因，都是測試流程，不是伺服器錯誤：
  1. run 50992760839 webkit：先到的人在目標旁邊站著等另一位約 20 秒（測試規定兩人都到才開打），期間被 3 隻 M008 圍攻，Lv.11 生命 300 → 0。修正（`063e1a9`）：離目標 9～14 m（M008 仇恨範圍 7 m 之外）先等落後的人。
  2. run 50998753998 chromium：兩人同時到、都在射程內，54 秒只打掉 324 生命（每秒約 6）——攻擊是測試驅動迴圈每一圈按一下，CI 一圈 2.5～5 秒；怪物照伺服器實際時間攻擊。修正（`1e7e91a`）：頁面內每 150 ms 按一次攻擊（等於按住攻擊鍵；攻擊間隔仍由遊戲與伺服器決定），目標倒下就停。
- 第三次執行 `integration/stage9-coop2`（`1e7e91a`，run 51003460904）：
  - **webkit 23/23：合作打倒 M008 第一次驗證到**（兩人各 +55 經驗；77.8 秒；過程中 B 被打倒但已造成傷害）。
  - chromium 22/22 但合作仍是「未驗證」：A 被打倒、連續攻擊沒有啟動。第三個原因：測試在合作戰鬥中途讓 A「施放技能後立刻重新整理頁面」（技能冷卻還原的檢查），CI 上重新載入要 30 秒，A 在怪物旁邊離線期間被打倒。**還沒修**（要把冷卻還原檢查移到打倒目標之後），列入 TASK_QUEUE。
- 結論：9.2x-3 部分解決（webkit 驗證到 1 次；chromium 還沒有）。不標記為已解決。

### D2. `integration/stage9-coop2`（`1e7e91a`）其他工作流程
- Chunk retry gate（51003460682）、P3 compat＋login（51003460743）、three-map playthrough（51003460904）、Multiplayer Stage 8（51003460739，五個工作都通過；「遠端移動沒有瞬移」五組通過）：通過。
- Stage 7.5（51003460756）：我自己取消（同樣的遊戲程式、已被 `integration/stage9-shop3` 取代，讓出執行資源）。另外 `integration/stage9-coopfix`（`063e1a9`）的 4 個執行也是我自己取消的（被 shop2 取代）；Chunk retry gate（50997420509）在取消前已通過。沒有取消任何別人的執行。

### F. 部署：**本輪沒有部署**
- 規則是 integration CI 通過後才推預覽。`3b2062e` 的五個工作流程 4 個通過、Stage 7.5 有 1 項不合格（失敗 3，既有的偶發項目，這次找到根因）→ 不算通過，所以沒有推 `feature/render-stage9`，也沒有建新的 gh-pages 備份。
- `/preview-stage9/` 仍是 `633e8f6`（9.1＋9.2，沒有藥水）。
- 第三次 CI：`integration/stage9-shop3`（`505924d`＝`e923d54` 的遊戲程式＋本輪所有測試修正＋Stage 7.5 時間上限）已推上去，寫這份報告時剛開始跑（約 3 小時）。五個工作流程都通過 → 下一輪備份 gh-pages 後部署 `505924d`。

### G. 沒有驗證的項目
- iPhone 實機：本輪全部沒有驗收（藥水鍵的位置與手感、商會購買流程、9.1／9.2 的項目都還在等）。
- 多人模式的藥水在瀏覽器裡沒有 E2E（伺服器端由 `shop.test.ts` 用真正的伺服器＋NetClient 機器人驗證；商會的多人服務由單元測試驗證）。列入 TASK_QUEUE。
- Render 伺服器仍是舊版：公開多人預覽**沒有藥水**（前端偵測到伺服器沒有 `shop` 功能就不顯示）。
- 9.2x-1 重複登入逾時：本輪三次執行都沒有重現，沒有診斷資料；根因仍未定。

## 2026-12-22 03:40～06:30（台北）｜第 2 輪：9.1 收尾＋9.2a／b／c

### A. 上一輪（`e17df99`）CI 最終結果
- `feature/render-stage9` CI & Deploy（run 50848983518）：**通過**（含公開網址閘門、舊版 E2E）。`/preview-stage9/` ＝ `e17df99`。
- `integration/stage9-growth`：Chunk retry、P3 compat＋login、three-map playthrough 通過；Multiplayer Stage 8 的 game、pages-c-migration 各 1 次失敗（上一輪已記錄）。
- **第一次失敗（保留，未重跑）**：Stage 7.5 CombatFx（run 50848931606）的 Village full E2E：「洛恩巡走播放速度 0.25～1.25 倍」1 組不合格，其餘同項目 4 組合格。與追蹤表 D 區既有的偶發項目相同（擁有者 B），和 9.1 的修改無關。未修復。

### B. 9.1x 重連可見性根因（run 50848931591 的 trace）
- 失敗當下 A 畫面 **約 1 FPS**（`aView.fps: 1`、rtt 1289 ms）；A 已收到伺服器的 `link=1`（最新快照 35 ms 前），但畫面上的連線狀態是「每畫一格」才更新（`MpWorld.update`），600 ms 內 A 一格都還沒畫 → 判定讀到舊值。B 端同一時間每秒快照數也是 0（兩個頁面都在搶 CPU）。
- 結論：伺服器與資料同步正確；是「CI 軟體算繪極低幀率 × 固定 600 ms 取樣」。這和追蹤表 B-3「低幀率重連可見延遲」是同一個機制。
- 處理（`run-mp-e2e.mjs`）：判定拆成兩層，**600 ms 門檻不變**——(1) 資料層：600 ms 當下 A 收到的最新快照必須是 `link=1`（新增，任何幀率都要過）；(2) 畫面層：A 幀率 ≥ 10 時仍是 600 ms 當下；< 10 時改為「A 再畫 3 格以內」（上限 5 秒）。
- 本輪 `6fbebfa` 的 Multiplayer Stage 8／game：mp-e2e 五組都通過這一項（單次結果，不代表偶發已消失；繼續追蹤）。舊前端的 pages-c-migration 用的是舊 commit 的測試，無法套用這個修改；本輪該工作通過。
- 真實 iPhone 低幀率時的重連顯示延遲仍是 B-3（未驗收）。

### C. 9.2a 怪物平衡（`6fbebfa`，`integration/stage9-balance`）
- 本機（純邏輯）：單元測試 653 通過／1 失敗（`starwish-toon-class`，本機沒有 Babylon，與本輪無關）。tsc 錯誤數與修改前相同（446，皆為本機缺套件）。
- 因規格改變而修改的測試（逐項；都不是放寬判定）：
  1. `bobo-v38r-combat.test.ts`：星露啵啵生命 60／攻擊 8 改由怪物定義讀取（`BOBO_HP`、`BOBO_ATK`）；數值斷言改為 240／5。判定順序與內容不變。
  2. `player-attack-fps.test.ts`、`hit-resistance.test.ts`（A）、`normal-hit.test.ts`、`debug-panel.test.ts`：寫死的 60／40 改為 `definition.maxHp`、`maxHp − 20`。
  3. `hit-resistance.test.ts`（D、F）、`normal-hit.test.ts`（擊倒重生）、`preview-combat.test.ts`（3 下擊敗）：測試替身固定 60 生命，保留「3 下打倒／免疫中打死」的原情境。
  4. `preview-combat.test.ts`「數值未被修改」：60／8 → 240／5（經驗 12、重生 10 秒不變）。
  5. `multiplayer/tests/targeting.test.ts`：血量帳目的起始值由寫死 60 改為怪物定義。
  6. 舊測試頁（草原預覽、怪物實驗頁、`?play` 原野預覽）維持舊數值 → `run-e2e.mjs`、`run-play-e2e.mjs` 不需要改。
- CI（run 50870968268／294／308／319／267；全部是第一次結果，沒有重跑）：
  - 通過：Chunk retry gate、P3 login、server（全部伺服器測試）、server-resume、jy40x15、field20x30、pages-c-migration、mp-threemap chromium、Stage 7 world E2E（WebKit＋Chromium）、Multiplayer Stage 8／game 的 mp-e2e。
  - **失敗 1**：playthrough webkit／female 25/26——「原野打倒星露啵啵 3 隻」240 秒內只打倒 2 隻。根因：生命 4 倍＋CI 的 WebKit 遊戲時鐘比真實時間慢約 10 倍；等待上限是以舊生命設計的真實時間。修正（`633e8f6`）：等待上限改用遊戲時間（3 隻上限 90 秒遊戲時間；真實時間 960 秒只防卡死）；`run-world-e2e.mjs` 同類的上限一併修改。待下一次 CI 驗證。
  - **失敗 2**：mp-threemap webkit 16/17——重複登入的新分頁等 420 秒沒有進入可操作狀態。當時沒有診斷資料，**根因未定**（推測與「留在垃圾場的 B 被打倒 → 舊分頁重新載入」的時序有關，未證實）。已加逾時診斷（新舊分頁狀態、伺服器玩家清單，`3a1f771`）。**未修復**。
  - **失敗 3**：P3 compat `fe-new_srv-new_webkit`——村莊走到南門 300 秒沒到，停在 (14.63, 17.76)（高台／石階邊緣）；同一組上一輪 27 秒走到。其他 7 組通過。和 9.2a 修改的程式無關，屬於追蹤表 B-5（星芽村高台邊緣）。trace 檔 292 MB 超過 GitHub 上限沒有存下來。**未修復**。
  - 觀察（不是失敗）：mp-threemap 兩個瀏覽器的「合作打倒 M008」都是「未驗證」（Lv.1 角色被打倒）；上一輪也是 → 這個項目其實一直沒有被驗證到。已加 E2E 掛鉤 `dev_level`，合作前把兩人設成 Lv.11（`3a1f771`）。
  - Multiplayer Stage 8（run 50870968268）整個工作流程**通過**（server、game、pages-c-migration、兩組 stability）。重連項目五組的資料：600 ms 當下 `dataLink=1`、A 幀率 2～6 FPS、畫面也已經更新（沒有用到低幀率路徑）。
  - 進行中（寫這份報告時）：Stage 7.5（run 50870968308）的 Village full E2E 之後的步驟。結果見下一輪。

### D. 9.2b／9.2c／E2E 修正（`6a19e90`、`6804ce6`、`3a1f771`、`633e8f6`）
- 寫這一節時只有本機純邏輯測試結果（上面的 653 項已包含新增的 17 項）；CI 結果見 D2。
- 因規格改變而修改的 E2E 檢查：
  1. `run-playthrough-e2e.mjs`：「垃圾場不掉落」→「垃圾場只掉金幣（M008：18～26）並入帳、背包不變」。
  2. `run-world-e2e.mjs`：金幣範圍由「全部 3～8」改為依來源怪物的範圍（其他原野怪物現在也掉金幣）。
  3. `run-mp-threemap-e2e.mjs`：死亡回村的經驗改為依 9.2c 計算（Lv.11 用掛鉤倒地會扣 5%）。

### D2. 第二次 CI：`integration/stage9-economy`（`633e8f6`）——全部是第一次結果，沒有重跑
- **五個工作流程全部通過**：Chunk retry gate（50882806837）、P3 compat＋login（50882806914，8/8 組＋登入矩陣）、Multiplayer Stage 8（50882806892：server、game、pages-c-migration、jy40x15、field20x30）、three-map playthrough（50882806937：playthrough、mp-threemap chromium 22/22／webkit 20/20、server-resume）、Stage 7.5 CombatFx（50882806887）。
- 新的伺服器測試第一次在 CI 執行就通過：死亡懲罰（`combat.test.ts`）、垃圾場金幣掉落與只入帳一次、`dev_level` 掛鉤（`crossmap.test.ts`）。
- playthrough（單機三地圖）兩組 26/26：「原野打倒 3 隻」——Chromium 遊戲時間 22.3 秒／真實 52 秒；WebKit 遊戲時間 21.4 秒／真實 **194 秒**（約 9 倍慢）→ 上一次失敗的根因（真實時間上限）得到資料佐證。垃圾場 M008 掉 25 金幣並入帳（120 → 145）、背包不變。
- **仍然沒有驗證到**：mp-threemap「合作打倒 M008」兩個瀏覽器還是「未驗證」——角色已是 Lv.11（生命 300），仍有一人在合作中被打倒回村。`dev_level` 掛鉤本身有作用（兩人都是 Lv.11／300），但沒有解決這個項目。原因未定（推測：CI 前端很慢，兩人在怪物群裡站太久；未證實）。伺服器端的合作經驗、金幣由 `crossmap.test.ts` 驗證。列入 TASK_QUEUE 9.2x-3。
- 重複登入新分頁這一次兩個瀏覽器都正常就緒（上一次 WebKit 逾時的問題沒有重現，也沒有得到診斷資料）→ **根因仍未定**，不算已解決。
- P3 compat 這一次 8/8 通過。另外用純邏輯重現了上一次卡住的原因（`tests/diag/village-walker-trap.ts`）：從高台 (13.6, 23.1) 直線走向南門，移動速度 3～4 m/s 時測試的走法會卡在 (14.5～16.0, 16.6～17.8) 的斜向邊緣來回（CI 停在 (14.63, 17.76)）；5 m/s 時 14.8 秒走到。也就是「測試用的直線走法＋斜向高台邊緣兩個方向都被擋（斷崖邊 0 移動帶）」，結果取決於時間點，**不是伺服器同步錯誤**。遊戲裡貼著斜向邊緣推搖桿會不動的手感問題仍在（追蹤項目），還沒有修。
- `integration/stage9-balance`（`6fbebfa`）的 Stage 7.5（50870968308）最後也通過（這一次 WebKit 在舊的時間上限內打完 3 隻，屬於時間邊緣）。

### D3. 部署
- gh-pages 備份：`backup/gh-pages-stage9-pre-3`（`09f2b51`）。
- `633e8f6` → `feature/render-stage9`（CI & Deploy run 50913703097）。
- 2026-12-22 07:30（台北）：型別檢查、單元測試、建置、Stage 5.6／6 的 E2E、**預覽部署、公開網址閘門、HUD 版面測試都通過**；gh-pages `5965c7c`（Pages 發布成功）。`/preview-stage9/` ＝ `633e8f6`。
- 還在跑：同一個工作流程最後的舊版 E2E（約 1 小時）。結果由下一輪記錄；失敗的話預覽已經是新版，要在那一輪註明並處理。

### E. 沒有驗證的項目
- iPhone 實機：本輪全部沒有驗收（包含上一輪的洛恩鑑定視窗修正）。
- Render 伺服器仍是舊版：9.1、9.2 的伺服器端規則在公開多人預覽**不會生效**。

## 2026-12-21｜Stage 9.1（commit `1b70912`）
- 本機（純邏輯）：單元測試 635 通過／1 失敗（`starwish-toon-class`，本機沒有 Babylon 套件，與本輪無關；CI 有套件）。
- 規格變更而更新的斷言：`stage72-world.test.ts` 原本要求 `expToNext(20) > expToNext(10)`；Lv.20 封頂後改為 `expToNext(19) > expToNext(10)` 且 `expToNext(20) === 0`。
- 成長模擬：Lv.1→10 約 19 分鐘、Lv.1→20 約 65 分鐘（只打同級怪）；垃圾場每級 27～37 隻（調整前 69～130 隻）。
- CI：見下一輪更新（這裡不預先填寫結果）。
- iPhone 實機：未驗收。

## 2026-12-22　9.1 CI 第一次結果與使用者回報
- three-map playthrough（run 50832972110）第一次：**失敗 25/26**（chromium、webkit 各 1 項）：「垃圾場 M008 得到經驗 22」實得 55。原因：Stage 9.1 把 M008 經驗由 22 調為 55（規格變更），測試寫死舊值 → 測試改為 55（run-playthrough-e2e.mjs、run-mp-threemap-e2e.mjs）。不是重跑通過。
- 使用者 iPhone 回報（00:37）：「問完話會卡住不能動」。根因：洛恩 → 寵物鑑定 → 關閉鑑定視窗後，商人選單狀態停在 `appraise`，`VillageInteract.busy` 永遠為 true → 移動被鎖、互動按鈕不再出現（Stage 7 起就存在；舊 E2E 只檢查 talking，沒檢查 busy）。
  - 修正：鑑定視窗關閉時一併關閉商人選單；選單服務出錯時改顯示訊息（不會停在關不掉的狀態）。
  - 新增 E2E：鑑定視窗關閉後 busy＝false、panelOpen＝false。
  - 另以 moveVillage 掃描 9 個 NPC 周圍 3 m（2 cm 格、32 方向）：全方向卡死點 0 → 不是碰撞造成。
  - 待 iPhone 實機確認（CI 不代表實機）。

## 2026-12-22 01:35　e17df99 CI（integration/stage9-growth）
- 通過：Chunk retry gate、P3 compat＋login、three-map playthrough（playthrough、mp-threemap chromium／webkit、server-resume）、Multiplayer Stage 8 的 server、jy40x15、field20x30。
- **第一次失敗（保留，未重跑）**：Multiplayer Stage 8／pages-c-migration（run 50848931591，結果分支 `results/mp85-pages-50848931591`）：舊公開前端 preview-mp82 migrated × chromium 35/37：
  1. 「怪物重生同步 < 0.5 m」：A、B 兩端同一隻怪相差約 0.85 m（狀態 move、取樣時間不同步）。
  2. 「B 自動重連、A 看到 B 恢復」：reconnects 1、resyncMs 0（與問題追蹤表既有的「重連可見性」同一項）。
  - 同一輪 mp82 migrated webkit 37/37、original chromium 37/37、mp81 三組 28/28。
  - 判斷：兩項都是時間相關的偶發項，與 9.1（等級數值）及洛恩修正沒有直接程式關聯；**未修復、列為偶發追蹤**，下一次推送再看第二筆資料。
- 進行中：Multiplayer Stage 8／game、Stage 7.5 CombatFx、feature/render-stage9 CI & Deploy。

## 2026-12-22 02:16　e17df99 CI 補充
- **第一次失敗（保留，未重跑）**：Multiplayer Stage 8／game（run 50848931591，`results/mp85-game-50848931591`）：chromium 一組 45/46，失敗項「B 自動重連、同一角色、A 看到 B 恢復」（reconnects 1、resyncMs 0；trace：dropToOnline 3439 ms、seenBack 2226 ms、檢查當下 B 已 online 且 resyncMs 2654）。其餘 44/44、53/53、56/56、45/45 通過。
- 同一輪這個項目共失敗 2 次（game、pages-c-migration mp82）。與追蹤表「重連可見性」同一項；trace 顯示最後有恢復，疑似檢查取樣早於重新同步完成（測試時序）或重連後第一筆狀態延遲。**未修復**；列入 TASK_QUEUE「9.1x 重連可見性根因」，不以重跑結案。
