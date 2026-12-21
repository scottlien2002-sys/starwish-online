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
