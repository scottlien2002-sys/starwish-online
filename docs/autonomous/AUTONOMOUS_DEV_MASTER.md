# 星願物語｜自主開發總則（AUTONOMOUS_DEV_MASTER）

建立：2026-12-21（使用者下達 Autonomous Game Development Master Protocol V1.0）
負責：Claude A（總開發負責人）。目標：推進到 V1.0 正式版本交付標準。

## 1. 每一輪開發的固定流程
1. 讀 `RESUME_STATE.md` → `TASK_QUEUE.md` → 問題追蹤表。
2. 確認基準 commit 與 CI 狀態；建立備份分支（`backup/...`，不 force push）。
3. 從 `TASK_QUEUE.md` 取最高優先的一項，寫下本輪可驗收目標。
4. 修改程式／資產 → 型別檢查 → 單元測試 → 推到 `integration/stage9-*` 跑 CI（E2E、多人、503 閘門）。
5. 失敗：保留第一次結果 → 定位根因 → 修正 → 重跑原案例＋回歸。不刪測試、不放寬門檻、不靠重跑過關。
6. 通過：部署獨立預覽（`feature/render-stage9*` → `/preview-stage9*/`），公開網址閘門要通過。
7. 更新 `CHANGELOG.md`、`QA_REPORT.md`、`TASK_QUEUE.md`、`RESUME_STATE.md`、Project 的總進度與問題追蹤。
8. 取下一項，繼續。

## 2. 需要使用者的情況（只暫停受影響的工作）
付費／點數、登入外部帳號、**Render 更新與正式公開**、不可逆的資料操作、真實 iPhone 驗收、變更已定案的核心方向。

## 3. 不可違反
- 不合併 main、不 force push、不刪或改其他人的分支、不取消別人的 CI、不覆蓋已驗收預覽。
- 已定案規則（`docs/CORE_RULES.md`、Project 記錄）優先；未定案的由製作端設計並在 GDD 記錄理由。
- CI、WebKit 模擬、iPhone 實機的結果分開記錄；模擬不得當成實機。
- 畫質基準（High＋HQ、PCF 1024、1.25x）不降級；見 Project `Starwish_Stage8_8_P2R2_Perf_Baseline.md`。

## 4. 文件對照（避免重複）
| 協定要求 | 實際位置 |
|---|---|
| AUTONOMOUS_DEV_MASTER、GAME_DESIGN_DOCUMENT、DEVELOPMENT_ROADMAP、TASK_QUEUE、ACCEPTANCE_CRITERIA、QA_REPORT、ART_DIRECTION、ASSET_REGISTRY、CHANGELOG、RELEASE_CHECKLIST、RESUME_STATE | repo `docs/autonomous/`（RESUME_STATE、TASK_QUEUE 另存一份到 Project `claude/`） |
| CURRENT_STATUS | Project `claude/Starwish_Project_Progress.md` |
| ISSUE_TRACKER | Project `claude/Starwish_Issue_Tracker.md` |
| PERFORMANCE_BASELINE | Project `claude/Starwish_Stage8_8_P2R2_Perf_Baseline.md` |

## 5. 環境的實際能力（不誇大）
- 這個工作環境：有 git、Node、tsc、Playwright（全域）；**不能安裝套件**，所以本機只能跑純邏輯單元測試；建置、E2E、多人測試都靠 GitHub Actions。
- 不能連 Render 伺服器（網路白名單），所以無法直接讀 `/health`；Render 版本以使用者回報為準。
- 沒有背景常駐程序。續跑方式：排程工作每次開新工作階段，讀 `RESUME_STATE.md` 接續。
- 其他 Claude（B、C、D）的對話無法由這裡控制；需要時由 A 以不同角色自行完成，或用子代理。
- 沒有接上 Tripo、Kling、GPT、Gemini；新的 3D 模型需要使用者提供或另外授權。
