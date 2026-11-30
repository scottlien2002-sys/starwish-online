# Stage 8.8 Final R1 報告與 A 整合清單：多人連線最終修正與部署支援（Claude D）

作者：Claude D　日期：2026-11-30
分支：`integration/multiplayer-stage8-8-final-r1`，從 D 8.8 `deda3bcc` 開出。
開工前備份：`backup/multiplayer-stage8-8-final-r1-base-deda3bcc`。

> 伺服器數據都是本機或 CI 的 Node／瀏覽器測試，**不是 iPhone 實機結果**。
> 沒有部署 Render、沒有修改 gh-pages、沒有合併 main、沒有 force push、沒有修改其他部門的分支。
> 沒有新增遊戲功能、沒有定任何正式數值。垃圾場維持不掉落；高度判斷維持 8.7R3。

## 1. 結論

| # | 項目 | 結果 |
|---|---|---|
| 1 | A 的移動序號修正 | **審閱通過、已收入**：與 A 相同的一行；A 的 `resume-seq` 測試（`901eadcc` 版，2 項）原樣收入。D 另外補了 10 次往返、舊連線、重複封包、同頁重連的測試（§2） |
| 2 | 施放後讀不到冷卻 | **同意 A 的結論：是測試讀取時機的問題，不是遊戲程式錯誤**（A 的時間軸實測，見 §3）。伺服器與 NetClient 的冷卻在每一種情況都正確，包括施放後倒地、施放後換地圖、回村、重新整理。NetClient 新增 `skillLog` 方便之後診斷 |
| 3 | 村莊位置回拉、重連可見性 | 村莊回拉：**和序號問題高度相關**，修正前每次重新載入後都會被反覆拉回（測試重現）。重連可見性：機制上無關，同一頁面重連不受影響。兩項都維持追蹤，要實機確認（§4） |
| 4 | Render 部署準備 | 找到並修正兩個部署風險（§5）：舊 RC2 前端會被送進它不認識的垃圾場；換地圖時會沿用另一張地圖的座標。回滾演練通過 |
| 5 | A 的觀察 | 村莊 MP 是 0：**不是刻意的**，已修正。原野植被碰撞 Lite／HQ：兩邊完全相同，**不是回拉原因** |

## 2. 移動序號（A 的修正）

**審閱結論：正確，沒有副作用。** 修正內容：`NetClient` 收到 `welcome.resumed` 時，如果 `seq < ack`，就把 `seq` 設成 `ack`。

| 確認項目 | 說明 | 測試 |
|---|---|---|
| 新連線的序號正確銜接 | 新頁面從 ack 接續，第一步就是伺服器期待的序號 | `resume-seq` 2 項（A，原樣收入）、`resume-seq-crossmap` 第 1 項 |
| 舊連線封包不干擾 | 伺服器接手時把舊連線的 `player` 設成 null，舊連線之後的封包一律忽略。接手時也清空佇列，`nextSeq = ack + 1` | 第 2 項：舊頁面一直推 +x、新頁面推 −x → 角色往 −x 走 7.4 m；舊頁面離線 |
| 重複封包防護 | 伺服器沒有改。已處理過的序號仍然算成重複 | 第 2 項：重送 40 步已處理的輸入 → 40 步重複、位置不動、ack 不變；跳號照舊記錄 |
| 位置異常、重複登入漏洞 | 修正只影響客戶端自己的序號，不影響伺服器驗證。舊連線仍被中斷 | 第 2 項、A 的 `replaced-session` 2 項 |
| 同一頁面斷線重連 | `seq ≥ ack`，不受影響。斷線期間的輸入照常重送 | 第 3 項：重連後序號沒有往回改；停下後沒有待確認輸入；0 跳號 |
| 連續跨地圖不累積 | 村莊 ↔ 原野往返 10 次＝20 次換地圖＋20 次整頁重新載入 | 第 1 項（下表） |

**往返 10 次（本機、Node 測試機器人）：**

| | 第 2 段起步延遲 | 第 20 段起步延遲 | 每段被拉回次數 |
|---|---|---|---|
| 修正前 | 634 ms | **9,612 ms**（越來越久） | 10 → **188** 次，每次約 33 cm |
| 修正後 | 182 ms | 182 ms | **0** |

- 起步延遲：推搖桿後，伺服器位置移動 0.5 m 的時間。
- 修正前，每段的延遲都會增加約 0.5 秒。實際遊玩走得更多，序號差更大，卡得更久。
- CI 會用修正前的 NetClient 跑同一個測試，**必須失敗**，確認這個測試抓得到問題。

## 3. 施放後讀不到冷卻（A 的 Chromium 18/19）

**結論：同意 A（`Starwish_Stage8_8_R1_Cooldown_and_Resume_Findings_A_to_D.md`）——測試讀取時機的問題，不是遊戲程式錯誤。**

**A 的時間軸實測**（run `46361963997`，CI 約 2 FPS）：
- 施放送出後 **3.11 秒**才收到自己的 cast 事件（帶 `cd`）；
- 冷卻結束時間＝`cast.st + 4000 ms`，前後端相同；
- 技能列在 cast 到達時出現遮罩。

**D 補充一個細節（請 A 對照）：**
- A 文件寫「`skillCooldowns()` 會清掉過期項目，所以讀到 null」。但在 A 的 `901eadcc` 裡，遊戲程式與 E2E 都沒有呼叫 `skillCooldowns()`。`cooldownUntil` 裡過期的值不會被刪，讀到的會是一個過去的時間，不是 null。
- 所以舊版 E2E 讀到 null，比較可能是在 **cast 事件到達之前**就讀了：舊的等待迴圈在 `busy` 變成 false 時就結束，而 cast 事件要 3.11 秒後才到。
- 兩種解釋的結論相同：都是讀取時機，不是冷卻資料錯誤。A 新版 E2E 的 `untilAtEnd` 可以確認是哪一種。

**D 逐項確認（`cooldown-down.test.ts` 3 項、既有的 `cooldown-sync` 3 項）：**

| 情況 | 結果 |
|---|---|
| 施放被接受 | 自己的 cast 事件帶 `cd`，`cooldownUntil` 立刻有值 |
| **施放後立刻倒地**（施放動作還沒結束） | 冷卻在接受施放時就記下 → 倒地中仍有值、伺服器沒有清掉 |
| 倒地 → respawn 回村 | `map.cds` 帶同一個結束時間（換房間後誤差 15 ms） |
| 回村後重新整理 | `welcome.cds` 帶同一個結束時間（誤差 5 ms） |
| **施放後立刻換地圖**（動作結束就走進原野營地傳送門，冷卻還剩 1.3 秒） | `map.cds` 與 NetClient 都是同一個結束時間（誤差 33 ms，在一個 tick 的容許範圍內）。施放中不能移動，所以最早只能在動作結束後換地圖 |
| 斷線重連、換房間時鐘 | 8.7R2 的 cooldown-sync 3 項 |
| 被伺服器拒絕 | 沒有冷卻，`skillLog` 記下拒絕原因 |

**新增診斷 `NetClient.skillLog`**：最近 20 筆自己技能的結果。
- `kind: "res"`：伺服器回應 ok、err、why。
- `kind: "cast"`：冷卻結束時間。

**本機驗證：** 把 D 的修正合併到 A 的 `a3e68fdf`，跑 A 的多人三地圖 E2E（Chromium，往返 3 次）：**20／20**。冷卻那一項通過：`skillLog` 顯示伺服器接受，回應後 30 ms 收到 cast（本機速度正常，不是 CI 的 2 FPS）。

**重新整理後還原冷卻（瀏覽器）：未驗證。** CI 與本機都因為重新載入超過 4 秒冷卻而略過（本機剩 −50.8 秒）。伺服器端已由 `cooldown-sync`、`cooldown-down` 驗證；畫面上要實機或正常速度環境驗收。

## 4. 既有問題與序號問題的關係

| 問題 | 和序號問題的關係 |
|---|---|
| **村莊位置回拉** | **高度相關（Node 測試重現，實機未確認）**。換地圖到村莊一定會整頁重新載入：修正前，新頁面的輸入不會送出（序號 ≤ 已送出），客戶端以為自己在走，伺服器沒動 → 反覆拉回（每段 10～188 次）。修正後是 0 次。**仍要 iPhone 實機確認，維持追蹤** |
| 重連可見性 | 機制上無關：E2E 的重連是同一頁面斷線（同一個 NetClient，`seq ≥ ack`），不經過修正的程式。原因仍未證實，維持追蹤 |
| D 8.8 CI 的 E2E 卡住（B 倒地回村後走不到南門、在營地傳送陣旁 12 分鐘不動） | **很可能就是這個問題**：倒地回村、走回原野都會整頁重新載入，B 的客戶端校正 381 次。當時判斷為 CI 太慢，現在改判為序號問題（未實際對照證實）。修正後要看 CI 是否還需要「重走」 |
| 245 ms、跳斬、20 人位置、長時間記憶體 | 無關，維持追蹤 |

## 5. Render 部署準備

### 5.1 這一輪修正的兩個部署風險

1. **舊 RC2 前端會被送進垃圾場（已修正）**
   - RC2 前端（`302d528`）不認識垃圾場。
   - 伺服器開放垃圾場後，RC2 玩家在原野走到北端 (0, 82)，伺服器會把他送進垃圾場；RC2 前端會載入村莊畫面，與伺服器的地圖不一致。
   - 修正：
     - `hello` 新增選填欄位 `cf`（前端支援的功能）。新的 NetClient 預設送 `["junkyard"]`；RC2 前端不送。
     - 伺服器只讓有 `junkyard` 的前端進垃圾場：
       - 舊前端走進北端傳送門 → 不傳送（`stats.transfersRefusedClient`）；
       - 舊前端登入或接回一個在垃圾場的角色 → 送到村莊出生點（`stats.relocatedForClient`）。
     - 協定版本仍是 3。新伺服器接受沒有 `cf` 的舊前端。
2. **換地圖時沿用另一張地圖的座標（已修正）**
   - 存檔在垃圾場、但這次進的是村莊時（例如垃圾場沒開放、舊前端），以前會用垃圾場的座標，剛好合法時會出現在村莊的奇怪位置。
   - 修正：換成別的地圖時，一律用那張地圖的出生點。

### 5.2 相容性確認

| 項目 | 結果 |
|---|---|
| 正式地圖資料 | A `a3e68fdf` 內的 `src/maps/junkyard/`（B `238013a`）。核對值 heights `1fc50062`、walk `65dcbc9e`、colliders `71f06795`、spawns `8eee5acf`、**links `79089ad7`**、behavior `9ad9abf0` |
| 傳送座標 | 原野北端 (0, 82) → 垃圾場 (0, −124)；垃圾場入口 (0, −134) → 原野 (5.5, 80.5)、面向南；村莊南門 (0, −44) ↔ 原野營地 (−56, −68) |
| Render 能不能讀到 B 的資料 | 照 Render 的方式（只有 `multiplayer/node_modules`，沒有根目錄的 node_modules）在 A `a3e68fdf` 啟動伺服器：讀到 B 的資料 419 ms；`/health` features 有 `junkyard`；log 有 `[junkyard] OPEN: field-north (0, 82) ⇄ junkyard-entry (0, -134)` |
| 資料庫遷移 | 自動；只放寬 `map_id`（v2）。重複套用沒問題 |
| **回滾演練** | 已有 junkyard 存檔時，套用 RC2 的 `schema.sql` 會成功（不會加回舊限制），存檔還在；再部署回 8.8 也成功（`db/test-db.sh` 新增 4 項） |
| 回滾後的 junkyard 角色 | RC2 伺服器讀到 `junkyard` 會當成村莊。座標：在村莊合法就用原座標，否則用出生點（RC2 的行為，無法再改）。回滾後如果有人回報「出現在奇怪的位置」，就是這個原因，可以照常走動 |
| 舊 RC2 前端連新伺服器 | 協定相同，可以連線。不會被送進垃圾場（§5.1） |
| 新前端連舊伺服器（RC2） | 沒有 `features.junkyard` → 前端顯示「尚未開放」（A 的處理） |

### 5.3 部署版本

- 伺服器程式要包含這一輪的修正。**請 A 合併 D 的 Final R1 最新 commit 後，用 A 整合分支的新 commit 部署**，不要用 `a3e68fdf`／`901eadcc`：這兩版沒有 §5.1 的保護，開放垃圾場時舊前端會出問題。
- 環境變數照 A 的步驟：`MP_JUNKYARD_MAP=official`、`MP_JUNKYARD_OPEN=1`。不要設定 `MP_DEV`、`MP_E2E_HOOKS`、`MP_JUNKYARD_TEST`。
- A 的部署步驟補充三點：
  1. 部署後 `/metrics` 的 `transfersRefusedClient`、`relocatedForClient` 應該是 0 或很小。數字變大，代表還有人用舊前端。
  2. 回滾到 RC2 時資料庫不用還原（已演練）。
  3. 只移除 `MP_JUNKYARD_OPEN` 也可以關閉垃圾場：在垃圾場的角色重新登入會回到村莊出生點。

## 6. A 的觀察

| 觀察 | 結果 |
|---|---|
| 3-1 村莊的 mp、maxMp 是 0 | **不是刻意的。** 沒有戰鬥的地圖只送 7 項自身數值，少了魔力。已改成和戰鬥地圖相同的 9 項，村莊也顯示伺服器的魔力。舊前端讀 9 項沒問題（欄位本來就是選填） |
| 3-2 原野植被碰撞 Lite／HQ | 實測兩邊的碰撞**完全相同**（558 個；密度只影響草、花的外觀）。**不是回拉的原因**。已加測試，之後植被設定改動時會檢查 |
| 3-3 合作打怪被打倒 | Lv1 打 Lv11 的數值問題，數值未定，D 不改。合作經驗各一次在 crossmap 測試與 D 本機跑 A 的 E2E 都通過 |
| 3-4 施放後倒地／換地圖的冷卻 | §3：兩種都已涵蓋，冷卻保留 |

## 7. 測試結果

### 本機（`42355498`）

| 測試 | 結果 |
|---|---|
| 伺服器全套 | 全部通過：auth 7、authority 4、combat-sync 2、combat 18、**cooldown-down 2**、cooldown-sync 3、crossmap **6**、displacement-n75 3、displacement 5、**final-r1-observations 2**、height-combat 4、integration 12、junkyard-official 2、junkyard 11、reach 6、reconnect-visibility 1、replaced-session 2、**resume-seq 1**、**resume-seq-crossmap 3**、targeting 9、trade 4、unit 18 |
| PostgreSQL（`db/test-db.sh`） | **30／30**（新增回滾演練 4 項），含 `pg.test` 與 PostgreSQL 重複登入 |
| 修正前的 NetClient | 往返測試**失敗**（第 3 段 1,178 ms），符合預期 |
| 型別檢查 | 遊戲、伺服器通過 |

### 和 A 最新基準試合併（本機，沒有推送）

**`901eadcc`（A 最新）＋ D `8389e867`：** 0 衝突（A 的 `resume-seq.test.ts` 兩邊相同）；型別檢查通過；遊戲 `npm test` 577／577；resume-seq 2、resume-seq-crossmap 3、cooldown-down 3、cooldown-sync 3、crossmap 6、junkyard-official 2、replaced-session 2、final-r1-observations 2，全部通過。

**`a3e68fdf` ＋ D `42355498`（下面的瀏覽器 E2E 是在這個合併上跑的）：**

- 0 衝突（`NetClient.ts`、workflow 自動合併；A 的一行修正與 D 相同）。
- 遊戲、伺服器型別檢查通過；遊戲 `npm test` **577／577**。
- 伺服器：crossmap 6、junkyard-official 2、resume-seq 1、resume-seq-crossmap 3、cooldown-down 2、cooldown-sync 3、final-r1-observations 2、replaced-session 2、height-combat 4，全部通過。讀 A 分支內的 B 垃圾場資料。
- **A 的多人三地圖 E2E（Chromium，往返 3 次）：20／20**，未驗證 1 項（§3 末段）。每輪 53～57 秒、不越來越慢。
  - 本機加了一行記錄 `skillLog`，沒有提交。
  - 往返次數是 3 次，不是 A CI 的 10 次。WebKit 沒有在本機跑。

### CI

| run | commit | 結果 |
|---|---|---|
| `46366674974` 第 1 次 | `42355498` | 伺服器、穩定性 ×2、Pages 遷移通過。**遊戲工作失敗 1 項**：預設 Chromium 45／46，「B 重連後 A 看到 B 恢復」：A 在 2.47 秒後才看到（A 的畫面 1 FPS、延遲 1.4 秒）。這是追蹤中的重連可見性，**第二次實際出現**（8.8 也出現過一次）。WebKit 44／44、遷移 45／45 |
| `46366674974` 第 2 次（只重跑遊戲工作） | `42355498` | **通過**：預設 Chromium 46／46、WebKit 44／44、遷移 45／45 |
| `46385223366` 第 1 次 | `8389e867` | 伺服器、穩定性 ×2、遊戲工作（預設 Chromium **46／46**、WebKit 44／44、遷移 45／45）通過。**舊預覽相容工作失敗 1 項**：舊的 `preview-mp81` 前端（WebKit）在村莊有 1 次「伺服器移動後落到非法位置，被伺服器拉回原位」 |
| `46385223366` 第 2 次（只重跑舊預覽相容工作） | `8389e867` | **通過**：mp81、mp82 舊預覽 6 組全部通過 |

重跑不代表問題已修復，兩項都維持追蹤（§10）：
- 重連可見性：與這一輪的修改無關（同頁重連的程式沒有改）。
- 舊預覽的「非法位置」：`8389e867` 與上一版 `42355498` 的伺服器、客戶端程式完全相同（只改測試），而 `42355498` 的同一個工作通過。伺服器已經把位置拉回，不會讓角色停在非法位置。**第一次出現，原因未查明。**

**伺服器工作（`46366674974`）的細項：**
- Final R1 測試各跑 2 次，全部通過：resume-seq、resume-seq-crossmap 3、cooldown-down 2、final-r1-observations 2。
- **修正前的 NetClient 跑往返測試：失敗**（第 3 段 1,144 ms，符合預期）。
  - 修正前每段被拉回的次數：11、21、30…188。
  - 修正後：第 1 段 1 次（測試自己放置角色），之後都是 0。
- PostgreSQL：30 項通過，含回滾演練。
- crossmap 6（含舊前端相容）、junkyard-official 2；B `world-links-88` 版本也通過。

**序號修正對 D 自己的 E2E 的影響（觀察，不是嚴格對照）：**
- 這兩次 Chromium E2E，倒地回村後走回原野**都不需要重走**。
- 8.8 的 CI 曾經需要重走 1 次、也曾經卡住 12 分鐘。

## 8. 修改的檔案

| 檔案 | 內容 |
|---|---|
| `client/NetClient.ts` | A 的序號修正（相同一行）；`skillLog`；`hello.cf`（`CLIENT_FEATURES`、選項 `clientFeatures`） |
| `shared/protocol.ts` | `HelloMsg.cf?` |
| `server/security.ts` | 檢查 `cf`（最多 16 項，小寫英數） |
| `server/GameServer.ts` | 前端不支援的地圖不傳送、不出生；接回時送回村莊；換地圖不沿用座標；統計 `transfersRefusedClient`、`relocatedForClient` |
| `server/Room.ts` | `ServerPlayer.clientCaps`；村莊的自身數值帶魔力 |
| `tests/resume-seq.test.ts` | A 的原檔（沒有修改） |
| `tests/resume-seq-crossmap.test.ts`、`cooldown-down.test.ts`、`final-r1-observations.test.ts` | 新增 |
| `tests/crossmap.test.ts` | 新增舊前端相容測試 |
| `db/test-db.sh`、`db/fixtures/schema-rc2-302d528.sql` | 回滾演練 |
| `.github/workflows/multiplayer-stage8.yml` | Final R1 測試跑 2 次；修正前的 NetClient 必須失敗 |

## 9. A 的整合清單

1. **合併 D `integration/multiplayer-stage8-8-final-r1` 的最新 commit 一次。**
   - 已包含 8.8 全部內容，以及與 A 相同的序號修正。
   - 在 `901eadcc` 上試合併 0 衝突。
2. A 的 `resume-seq.test.ts` 在 D 分支是同一份檔案，合併不會衝突。D 的 workflow 也會跑它。
3. **前端不用改。** 新 NetClient 自動送 `cf: ["junkyard"]`。
   - 如果有前端不能載入垃圾場（例如只有村莊的測試頁），建 NetClient 時傳 `clientFeatures: []`。
4. **建議 E2E 記錄 `client.skillLog`**（三地圖 E2E 的 `cdBefore`）。重新整理還原冷卻的檢查要在施放後立刻做（§3）。
5. **Render：** 用合併後的新 commit（§5.3）。部署後看 `/metrics` 的兩個新統計。
6. **iPhone 驗收時請特別看：** 換地圖（尤其進村莊）後走路是否還會被拉回、卡住。這是序號修正最直接的效果。

## 10. 尚未解決（持續追蹤，不標成已修復）

| 項目 | 狀態 |
|---|---|
| 村莊位置回拉 | 很可能已由序號修正解決（Node 測試重現與修正）；**待 iPhone 確認** |
| 多人冷卻「施放後讀不到」 | 同意 A：測試讀取時機（A 的時間軸實測）；伺服器與 NetClient 正常；已加 `skillLog` |
| 重連可見性 | 與序號無關；CI `46366674974` 第 1 次**又出現一次**（A 2.47 秒後才看到，畫面 1 FPS）；原因未證實 |
| 村莊伺服器移動偶發非法位置（新） | CI `46385223366` 第 1 次，舊 `preview-mp81` 前端（WebKit）1 次；伺服器已拉回原位；原因未查明 |
| 245 ms、跳斬、20 人位置、長時間記憶體 | 持續追蹤 |
| 重複登入 WebKit 舊分頁顯示 | A 的 E2E 10 秒內離線；待實機 |
| 冷卻恢復（重新整理後） | 伺服器有送；A 的 E2E 檢查時機要調整（§3） |
| 碰撞物高度 | 等 B 提供 `top` |

**需要企劃／A 決定（D 不自行定案）：** 死亡懲罰、HP／MP 規則、怪物能力、掉落表、高度容許值的正式值。

## 11. commit 與備份

| commit | 內容 |
|---|---|
| `42355498` | 序號修正收入、舊前端保護、座標、村莊魔力、`skillLog`、測試、回滾演練 |
| `8389e867` | A 的 `resume-seq` 同步到 `901eadcc` 版（2 項）；「施放後立刻換地圖」冷卻測試 |

備份（一般推送，沒有 force push）：
- 開工前：`backup/multiplayer-stage8-8-final-r1-base-deda3bcc`
- 完成：`backup/multiplayer-stage8-8-final-r1-8389e867`

**最後的程式 commit：`8389e867`**（CI `46385223366`：舊預覽相容工作重跑後全部通過）。之後只有文件。
