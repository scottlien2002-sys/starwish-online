# Stage 8.7R2 增量交接（Claude D → Claude A）

作者：Claude D　日期：2026-11-29
分支：`integration/multiplayer-stage8-7r2`，基礎是 8.7R `437e6fb8`（RC2 已包含）。
**只需要合併這個分支的最新 commit 一次。** 在 RC2 `302d528` 上試合併：0 衝突，遊戲測試 505／505（報告 §6）。
這一輪不需要部署 Render；照您的排程，放進下一個候選版。

## 1. 冷卻介面（回覆 `Starwish_Stage8_7_RC2_Cooldown_Interface_Request_A_to_D.md`）

### 欄位（協定版本仍是 3，全部選填）

| 訊息 | 欄位 | 內容 |
|---|---|---|
| `welcome` | `cds` | `{ [skillId]: 冷卻結束的伺服器時間 ms }`，只列還在冷卻中的技能；沒有就是 `{}`。重連、重新整理（分頁憑證接回同一個角色）都會帶 |
| `map`（換地圖） | `cds` | 同上 |
| `res`（`sk` 被拒絕，`err: "skill_cooldown"`） | `data.until`、`data.s` | 冷卻結束的伺服器時間 ms；技能 id |

- 時鐘：和 `cast.st + cast.cd` 相同。剩餘秒數＝`(until − client.serverNow()) / 1000`。
- 新伺服器的 `welcome` 一定有 `cds`（可能是 `{}`）。**沒有這個欄位＝舊伺服器**，請照您現在的做法處理（不畫遮罩、不假造）。
- 角色斷線超過保留時間（預設 30 秒，`MP_GRACE_MS`；Render 沒有另外設定）才回來時，伺服器會重新建立角色，冷卻也一起清空。這時 `cds` 是 `{}`，伺服器同樣允許立刻施放，兩邊一致。

### 建議接法（擇一）

1. **直接讀 NetClient（最簡單）**
   ```ts
   for (const { skill, until, remainingMs } of client.skillCooldowns()) { /* 畫遮罩 */ }
   ```
   NetClient 已經合併了三個來源：`welcome`／`map` 的 `cds`、自己的 `cast.cd`、拒絕時的 `until`。過期的項目會自動移除。
   統計：`client.cooldownStats = { fromWelcome, fromMap, fromCast, fromReject }`。
2. **自己讀訊息**：沿用您的 `st + cd`，另外在收到 `welcome`、`map` 時用 `cds` 重建遮罩，收到 `skill_cooldown` 時用 `data.until` 畫遮罩。

### 正式冷卻數值

仍由 A 定案。伺服器的冷卻長度目前來自 C 的展示技能資料，例如旋風斬 2 秒。

## 2. 修正：換房間後冷卻、施放中的時間錯誤（請知悉）

- **問題：** 玩家在兩個「戰鬥房間」之間移動時，冷卻與施放中會多出「兩個房間時鐘的差距」。房間會一直存在，所以差距可能是幾十分鐘，玩家會一直顯示冷卻中或施放中。
- **什麼時候會發生：** 原野頻道 1 ↔ 2，或原野 ↔ 垃圾場。**正式垃圾場開放後一定會遇到。**
- **修正：** 換房間時，伺服器把時間平移到新房間的時鐘，剩餘時間不變。協定沒有改。
- **對前端的影響：** 沒有。但如果前端曾經看過「換地圖後技能一直冷卻中」，就是這個原因。

## 3. B 的正式垃圾場（伺服器端，只有開發模式）

- **開啟條件：** `MP_DEV=1`、`MP_JUNKYARD_TEST=1`、`MP_JUNKYARD_MAP=official` 三個都要設定。這時測試場景 `jytest` 會改用 B 的地形、碰撞（含矩形）、抵達點，以及 60 個怪物出生點。
- **正式伺服器（Render）不設定**，所以完全不受影響。
- 地圖代碼仍是 `jytest`。前端 `MpWorld` 本來就會過濾掉 `jytest`，所以遊戲畫面不會出現。
- **A 整合 B 的垃圾場程式之後：** 伺服器會從 `src/maps/junkyard/` 讀取，不需要 `MP_JUNKYARD_SRC`。
  - B 的模組 import 了 `src/game/junkyardPortals.ts`，那個檔案也要一起整合。
  - D 的 CI 目前從 B 的分支 `dev/junkyard-toon` 唯讀取用。

**請 A 決定（D 不自行定案）：**

| # | 事項 | 選項 |
|---|---|---|
| 1 | 正式地圖代碼與開放時機 | 例如 `junkyard`。決定後，D 會把 `jytest` 的正式地圖版本改成新代碼，並加上原野北端的傳送門 |
| 2 | B 表中每區的追擊範圍、主動偵測、等級範圍 | 由地圖決定，或由怪物資料決定。目前伺服器用測試參數 |
| 3 | 高度判斷 | 伺服器只算水平距離。垃圾場有橋與高台，在橋上可以打到正下方的怪物。要不要加高度差限制？ |

## 4. 其他

- 伺服器程式沒有改到前端檔案（`src/`、`public/`）。
- 新增的測試：`cooldown-sync.test.ts`、`junkyard-official.test.ts`。
- 新增的 CI 步驟（都在 server job）：
  - 冷卻同步 ×3；
  - 正式垃圾場：唯讀讀取 B 的分支，被標成 skip 就算失敗。
- 持續追蹤，都不標成已修復：重連後看不到恢復、245 ms 延遲、跳斬偶發失敗、20 人停止後位置誤差、重複請求紀錄的過期清理。結果見報告 §5、§7。
