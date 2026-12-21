# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-21

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **目前開發線**：分支 `auto/stage9`（＝`integration/stage9-growth`），以 `77c008a2` 為底＋D2（`d661524`、`8746657` cherry-pick）＋Stage 9.1。
- 備份：`backup/auto-stage9-base-77c008a2`。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render，之後是否更新過要問使用者。

## 本輪做到哪
- 9.1 等級成長已提交並推上 CI。CI 結果與預覽部署：見 `QA_REPORT.md` 最新一節。

## 下一步
1. 看 `integration/stage9-growth` 的 CI：Multiplayer Stage 8、Stage 7.5、三地圖遊玩、503 閘門、P3 compat。
   - 伺服器測試若有寫死「生命 100／經驗值」的斷言而失敗：逐一判斷是規格改變（更新斷言並記錄）還是真的錯。
2. 全部通過後：`git push origin HEAD:feature/render-stage9`（先備份 gh-pages 到 `backup/gh-pages-stage9-pre-*`）→ 等公開網址閘門。
3. 接 `TASK_QUEUE.md` 的 9.2a。

## 環境注意
- 本機沒有 node_modules、不能安裝：只跑 `node --test tests/unit/*.test.ts`（starwish-toon-class 一項本機必失敗，需要 Babylon）與 `tsc --noEmit`（忽略找不到模組的錯）。
- 看 CI 記錄：`gh api repos/scottlien2002-sys/starwish-online/actions/jobs/<id>/logs`；結果分支 `results/*`。
- git 作者資訊與 commit 結尾格式照 repo 既有慣例。

## 更新 2026-12-22 01:00（台北）
- `e17df99`：洛恩鑑定視窗關閉後卡住的修正＋9.1 經驗值測試更新，已推 `auto/stage9`、`integration/stage9-growth`（CI 重跑中）、`feature/render-stage9`（CI & Deploy run 50848983518；gh-pages 備份 `backup/gh-pages-stage9-pre-2`）。
- 下一步：確認上述 CI 與 `/preview-stage9/` 公開網址閘門 → 請使用者 iPhone 實測「洛恩 → 寵物鑑定 → 關閉 → 可以移動」→ 接 TASK_QUEUE 9.2a。
- 排程續跑：「星願物語 自主開發續跑」每日 02:17、14:17（台北）。
