# Stage 8.8-P3-B 星芽村轉角碰撞專項診斷工具（Claude B）

診斷分支 `diag/village-corner-collision`，基準為已驗收的 a634e5df。

這些工具全部唯讀、離線、確定性：
- **沒有修改** `src/maps/village/layout.ts`，也沒有修改伺服器、協定、模型、場景
- 修正候選（`candidate.ts`、`forge-fix.ts`）只在診斷程序中使用

需要 Node 22.18+（直接執行 .ts／.mts）與 Python 3＋numpy＋matplotlib（只有可視化用到）。

## 可重現步驟

```bash
# 0) 匯出碰撞資料（遊戲與伺服器共用的 layout.ts）
node tools/diag/village-corner/export-colliders.mts /tmp/vc/vc-colliders.json

# 1) 碰撞物掃描：10 個矩形＋40 個圓的邊與轉角，外圍 0.2／3／12 mm、每 1 cm／5 mm 取樣、64 個搖桿方向（約 2 分鐘）
node tools/diag/village-corner/scan.mts /tmp/vc/vc-scan1.json
VC_FORGE_FIX=1 node tools/diag/village-corner/scan.mts /tmp/vc/vc-scan-forgefix.json        # 鍛造台補縫候選

# 2) 高台／石階斷崖邊掃描：邊線兩側 ±30 mm、每 1 mm、每 5 cm 一段、64 個方向（約 2 分鐘）
node tools/diag/village-corner/scan-edges.mts /tmp/vc/vc-edges1.json
VC_SOLVER=cand VC_CAND=proj node tools/diag/village-corner/scan-edges.mts /tmp/vc/vc-edges-cand.json   # 斷崖邊投影候選

# 3) D 回報的 x≈−28.80 點（高台西端邊 281°）：卡死帶寬度、公分量化跨斷崖
node tools/diag/village-corner/repro-d-point.mts

# 4) 拉回重現（客戶端 18 步預測 vs 伺服器 6 tick×3 步＋公分量化；D 86e742c0 的 stepMove／quantizeLegal 逐字複製）
node tools/diag/village-corner/divergence.mts 3000 base 777 /tmp/vc/vc-div-base.json                 # A 現況
VC_FORGE_FIX=1 node tools/diag/village-corner/divergence.mts 3000 base 777                           # B 鍛造台補縫
VC_CAND=proj node tools/diag/village-corner/divergence.mts 3000 cand 777                             # C 斷崖邊投影
VC_QH=1 node tools/diag/village-corner/divergence.mts 3000 base 777 /tmp/vc/vc-div-base-qh.json      # D 量化同高度層（給 D 的建議）
VC_QH=1 VC_CAND=proj VC_FORGE_FIX=1 node tools/diag/village-corner/divergence.mts 3000 cand 777      # E 全部

# 5) 模型 vs 碰撞資料（GLB 世界座標頂點，身體高度）
python3 tools/diag/village-corner/model_vs_collider.py /tmp/vc/vc-colliders.json public/models/village-p3 /tmp/vc/out

# 6) 可視化：把上面的 JSON 放同一個資料夾
python3 tools/diag/village-corner/plot.py /tmp/vc /tmp/vc/out

# 7) D 的實際伺服器重現（在 D 的分支 integration/multiplayer-stage8-8-diag 執行，本診斷只讀）
#    只需要 ws：沒有設定 DATABASE_URL 時伺服器不載入 postgres
#    cd multiplayer && node tests/diag-village-walk.ts 500 > walk.log
node tools/diag/village-corner/attribute-trace.mts walk.log                                          # 歸因
```

## 檔案

| 檔案 | 用途 |
|---|---|
| `scan.mts` | 碰撞物（建築、鍛造台、告示板、圓形碰撞）的卡死掃描 |
| `scan-edges.mts` | 高台與石階斷崖邊的卡死掃描 |
| `repro-d-point.mts` | 重現 D 回報的 x≈−28.80 點 |
| `divergence.mts` | 拉回重現與歸因（A～E 五種設定） |
| `attribute-trace.mts` | D 實際伺服器軌跡的歸因 |
| `model_vs_collider.py` | GLB 模型與碰撞矩形的比較 |
| `plot.py` | 俯視可視化 |
| `candidate.ts` | 解算候選：`legal`／`rot`／`proj` 三種，只在診斷工具中使用 |
| `forge-fix.ts` | 鍛造台補縫候選，只在診斷程序的記憶體中套用 |
| `export-colliders.mts` | 匯出碰撞資料 |

結果與截圖：`docs/diag/stage88-p3b-village-collision/`。

---
**Stage 8.8-P3-D2（D）**：本目錄的 `divergence.mts`、`candidate.ts`、`forge-fix.ts`、`repro-d-point.mts` 是從 B 的診斷分支 `diag/village-corner-collision` @ `bd48b0d` 複製的回歸工具。
D 只在 `divergence.mts` 加了一個開關 `VC_SHARED=1`：改用正式伺服器的 `multiplayer/shared/sim.ts` `quantizeLegal`（同高度層＋合法移動），其餘方法與 B 相同。
例：`VC_SHARED=1 node tools/diag/village-corner/divergence.mts 3000 base 777`
