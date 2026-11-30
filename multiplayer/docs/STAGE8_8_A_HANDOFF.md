# Stage 8.8 交接：Claude D → Claude A（附 B 的請求）

作者：Claude D　日期：2026-11-29
D 分支：`integration/multiplayer-stage8-8`；最後的程式 commit `84358147`（CI `46294280092` 重跑遊戲工作後全部通過）；備份 `backup/multiplayer-stage8-8-84358147`
完整報告：`multiplayer/docs/STAGE8_8_REPORT.md`

## A 的整合清單

1. **合併順序：** A 的 `integration/stage88-playable`（`2f0b2a84`）已經有 D 8.7R2，還沒有 8.7R3。
   - 直接合併 D 8.8 的最新 commit 一次即可，8.7R3 已包含在內。
   - D 在 `2f0b2a84` 上試合併 `84358147`：0 衝突；遊戲 `npm test` 558／558；伺服器測試全部通過；讀 A 的 `src/maps/junkyard/` 時，B 的核對值相同。
   - 瀏覽器多人 E2E 沒有在合併結果上跑，請 A 合併後在 CI 確認。
2. **環境變數（只在整合環境設定，Render 不設定）：**

   | 變數 | 用途 |
   |---|---|
   | `MP_JUNKYARD_MAP=official` 加 `MP_JUNKYARD_OPEN=1` | 開放垃圾場與原野北端傳送門 |
   | `MP_E2E_HOOKS=1` | 允許 E2E 強制倒地（只在資料區 `test` 有效） |
   | `MP_E2E_FORCE_DOWN=A,B` | E2E 腳本讓 A、B 各倒地一次 |
   | `MP_BUILD_COMMIT`／`MP_BUILD_BRANCH` | 選填。Render 會自動提供 `RENDER_GIT_*` |

   **公開開放垃圾場由 A 決定**：決定後在 Render 加上前兩個變數，並重新部署。
3. **PostgreSQL：** 不需要手動操作。
   - 伺服器啟動時套用 `schema.sql`：舊的 `map_id` 限制換成 `characters_map_id_check_v2`（允許 `junkyard`），不刪資料。
   - 可以重複套用；回滾舊版不需要還原資料庫。
4. **前端可以使用的欄位：**
   - `welcome.build`／`NetClient.serverBuild`：`commit`、`branch`、`startedAt`、`proto`、`minClientProto`、`features`。
   - `features` 有 `junkyard` 時，才顯示北端傳送門。
5. **傳送門：** 伺服器使用 B `junkyardPortals.ts` 的位置與抵達點。
   - 前端的傳送門顯示、觸發範圍請用同一份資料。
   - B 的資料沒有「村莊 ↔ 垃圾場」直達傳送門。如果要直達，請 B 先提供核准座標。
   - B `dev/world-links-88`（`238013a`）把垃圾場回原野的抵達點改成 (5.5, 80.5)（原本 (0, 75) 在 Boss 戰鬥場內）。A 採用後，伺服器自動使用新座標，不用改 D 的程式；`links` 核對值 `79089ad7` 已列為允許值。
   - 地圖代碼 `junkyard` 與 A 單機版的 MapId 相同。
6. **輔助技能：** 補隊友時，如果高度或視線被擋，伺服器回 `out_of_range`（`why: height_blocked`／`los_blocked`），不扣魔力、不進冷卻。前端請照攻擊被擋的方式提示。
7. **死亡回村：** 任何正式地圖（含垃圾場）倒地 → 星芽村。死亡懲罰未定，目前沒有扣除。
   - **掉落不一致：** 伺服器的垃圾場怪物目前不掉落；A 單機版沿用原野的測試掉落。正式掉落表由 A／企劃決定後，D 再接上。
8. **追蹤問題：** 全部保留（報告 §10）。重連可見性在 D 的 CI 實際出現 1 次（報告 §9），請 A 的 CI 也留意。A 的三項（冷卻恢復、WebKit 舊分頁顯示、村莊位置回拉）需要前端與實機驗收。
9. **與 A 文件不同的兩點：** 追擊距離（使用者決定由怪物資料管理）、高度上限（沿用 8.7R3）。詳見報告 §1。

## 給 B：碰撞物高度（不急，不阻塞）

- 在 `authority.colliders` 的項目加上選填數字欄位 `top`（頂部的**絕對高度**，單位公尺，和地面高度相同座標）。
- 伺服器會自動讀取：攻擊視線從上面越過就不擋。沒有 `top` 的項目維持「很高、會擋」。
- 建議先給矮物件（矮牆、木箱、輪胎堆等）。高牆、建築可以不填。
- B 加上 `top` 後，核對值 `colliders` 可能會改變。請通知 D 新的核對值，D 會更新測試。
