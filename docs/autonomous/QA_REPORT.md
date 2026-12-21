# QA 報告（每輪附加在最上面）

## 2026-12-22 03:40（台北）｜第 2 輪：9.1 收尾＋9.2a／b／c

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
- 只跑過本機純邏輯測試（上面的 653 項已包含新增的 17 項）。**伺服器測試與 E2E 還沒有 CI 結果**：已推到 `integration/stage9-economy`（`633e8f6`，2026-12-22 03:40 台北）跑 CI，結果見本報告後面的補充或下一輪。
- 因規格改變而修改的 E2E 檢查：
  1. `run-playthrough-e2e.mjs`：「垃圾場不掉落」→「垃圾場只掉金幣（M008：18～26）並入帳、背包不變」。
  2. `run-world-e2e.mjs`：金幣範圍由「全部 3～8」改為依來源怪物的範圍（其他原野怪物現在也掉金幣）。
  3. `run-mp-threemap-e2e.mjs`：死亡回村的經驗改為依 9.2c 計算（Lv.11 用掛鉤倒地會扣 5%）。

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
