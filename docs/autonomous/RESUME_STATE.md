# 續跑狀態（每輪結束更新；新工作階段先讀這份）

更新：2026-12-22 03:45（台北）｜第 2 輪結束

## 基準
- 實機驗收基準：`a634e5df`（`/preview-stage88-p2r2/`），不可覆蓋。
- 多人穩定性候選：`77c008a2`（`/preview-stage88-p3/`）。
- **Stage 9 預覽**：`/preview-stage9/` ＝ `e17df99`（9.1＋洛恩修正；CI & Deploy run 50848983518 通過）。**9.2 還沒部署**。
- **目前開發線**：分支 `auto/stage9`（最新程式 `633e8f6`＋本輪文件 commit）。
- 備份：`backup/auto-stage9-base-77c008a2`、`backup/gh-pages-stage9-pre-2`。下一次部署前要先建 `backup/gh-pages-stage9-pre-3`。
- Render：最後已知是 `4895f1ad`（2026-12-05）。這個環境連不到 Render。

## 本輪做了什麼
- 9.1x 重連可見性：根因＝CI 約 1 FPS × 固定 600 ms 取樣；測試改為資料層＋畫面層（QA_REPORT B 節）。
- 9.2a 怪物平衡（`6fbebfa`）：`integration/stage9-balance` 跑過一次 CI——伺服器、多人全過；3 個 E2E 失敗（QA_REPORT C 節）。
- 9.2b 金幣表＋垃圾場掉金幣（`6a19e90`）、9.2c 死亡懲罰（`6804ce6`）、E2E 掛鉤 `dev_level` 與逾時診斷（`3a1f771`）、等待上限改用遊戲時間（`633e8f6`）。
- 以上全部推到 `integration/stage9-economy`（`633e8f6`）跑第二次 CI。

## 下一步
1. 看 `integration/stage9-economy` 的 CI（`gh api repos/scottlien2002-sys/starwish-online/actions/runs?branch=integration/stage9-economy`）。重點：
   - server：新的伺服器測試第一次跑（`combat.test.ts` 死亡懲罰、`crossmap.test.ts` 垃圾場金幣與 `dev_level`）。這幾項沒辦法在本機跑，失敗時先看是測試寫法還是程式。
   - playthrough webkit：「原野打倒 3 隻」是否通過（結果裡有 `gameSec`、`wallSec`）。
   - mp-threemap：Lv.11 合作是否真的驗證到（不再是「未驗證」）；重複登入若再逾時，看 `samples.dupLoginTimeout`。
   - P3 compat：`fe-new_srv-new_webkit` 村莊走到南門是否再卡住（TASK_QUEUE 9.2x-2）。
2. 也看 `integration/stage9-balance`（`6fbebfa`）的 Stage 7.5（run 50870968308）最後結果，記到 QA_REPORT。
3. 全部通過 → 備份 gh-pages（`backup/gh-pages-stage9-pre-3`）→ `git push origin <通過的 commit>:feature/render-stage9` → 等公開網址閘門。有失敗就照規則處理（保留第一次結果、找根因、修正），不部署。
4. 接 TASK_QUEUE 的 9.2x-1、9.2x-2，然後 9.3。

## 環境注意
- 本機沒有 node_modules、不能安裝：只跑 `node --test tests/unit/*.test.ts`（starwish-toon-class 一項本機必失敗，需要 Babylon）與 `tsc --noEmit`（本機固定 446 個缺套件的錯誤；比對數量有沒有增加）。`multiplayer/tests` 需要 `ws`，本機不能跑。
- `git fetch origin` 整包會逾時（分支太多）：只抓需要的分支，例如 `git fetch origin auto/stage9:refs/remotes/origin/auto/stage9`。
- 各工作流程 `cancel-in-progress: true`（同一分支）：CI 還在跑的時候不要再推同一個 integration 分支，會取消掉第一次結果；改推新的分支名。
- 看 CI 記錄：`gh api repos/scottlien2002-sys/starwish-online/actions/jobs/<id>/logs`；結果分支 `results/*`（JSON 用 `gh api .../contents/<path>?ref=<branch> -H "Accept: application/vnd.github.raw"`）。
- CI 的 WebKit 遊戲時鐘比真實時間慢約 10 倍、Chromium 約 2～6 FPS：E2E 的等待上限要用遊戲時間，不要用真實時間。
- 舊測試頁（草原預覽、怪物實驗頁、`?play`）用 `LEGACY_PREVIEW_MONSTER_STATS`（平衡前的數值）；正式遊戲與伺服器用 `MONSTER_DEFINITIONS`／`JY_TEST_PARAMS`。
- git 作者資訊與 commit 結尾格式照 repo 既有慣例。
- 排程續跑：「星願物語 自主開發續跑」每日 02:17、14:17（台北）。
