# QA 報告（每輪附加在最上面）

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
