# QA 報告（每輪附加在最上面）

## 2026-12-26 02:21～（台北）｜第 9 輪：9.5 第 2 段（單機技能扣魔力）與第 3 段（伺服器）；兩組 integration CI 都第一次就通過；部署的公開網址閘門 4/5（主機端）

### A. 開始時
- 上一輪沒有待看的 CI 或部署（`integration/stage9-eqtest3` 五個通過；沒有部署）。`gh` 列出的最近執行和 RESUME_STATE 一致，沒有需要修的失敗。

### B. 本機
- 新增單元測試 8 項（`tests/unit/stage95-skill-rules.test.ts`，共 12 項）：存檔上的魔力（扣、回復、上限、0 會留著、舊存檔＝滿的）、坐下加成的節奏（2 秒後）、`FieldSkills` 的順序（目標 → 魔力；不夠時不扣、不播放、不進冷卻；沒有提供魔力的宿主照常施放）。第一次執行 2 項不通過——是我寫的測試用了假的動作檔資料（`SkillTimeline` 讀不到時間標記），改成讀真正的 `novice_combat_male.json` 後通過；程式沒有改。
- 整包單元測試分兩批：404＋340 通過（不含本機一定不通過的 `starwish-toon-class`）。
- `tsc --noEmit`：修改前後逐行比對。第一次比對多 1 個錯誤（我在村莊的測試資訊裡加了重複的欄位名稱 `mp`，那個名稱已經給多人連線用）→ 改名後和修改前相同。
- `WorldSession` 用機器上的 esbuild 打包後在 Node 裡跑過一次（假的 localStorage）：扣魔力、不夠不扣、坐下加成的統計、升級回滿、存檔再讀回來＝3。不是遊戲畫面。
- 伺服器測試（第 3 段；機器上已有的 `ws`）：`targeting` 9＋`rest` 2、`combat` 19、`combat-sync` 2、`cooldown-down` 3、`cooldown-sync` 3、`displacement` 5、`displacement-n75` 3、`height-combat` 4、`crossmap` 6、`equip` 5、`shop` 3、`unit` 18、`reach` 6、`integration` 12、`authority` 4、`junkyard` 11、新的 `skill-mp` 3，都通過。`skill-mp` 第一次 1 項不通過：我讓拿劍的機器人放魔法彈（伺服器回 `wrong_weapon`）→ 測試改用劍的技能；伺服器程式沒有改。需要 `postgres` 套件的（`pg`、`replaced-session`）與 `reconnect-visibility`、`load-stage85` 本機沒有跑。
- 裝備 E2E 的新步驟本機不能跑（沒有建置環境），只做了語法檢查 → 靠 CI。

### C. CI `integration/stage9-mp1`（`03e9028`；第 2 段。第 3 段的 `70eeb8b` 不在這一次裡）——第一次結果，沒有重跑
- **五個工作流程全部通過**：Chunk retry gate（51830251052）、P3 compat＋login（51830250975；compat 30 分、login 4 分）、three-map playthrough（51830251015）、Multiplayer Stage 8（51830251029；`server` 49 分、`game` 64 分、`pages-c-migration` 36 分、兩個 stability）、Stage 7.5 CombatFx（51830250998；test 49 分、village 36 分、maps 73 分）。從推上去到最後一個跑完約 73 分鐘。
- 裝備 E2E（playthrough 工作裡；CI 軟體繪製，不是 iPhone）：**Chromium 37/37、WebKit 34/34**（原本各 29）。新的 9.5 檢查：
  - Chromium（男性，有技能）8 項：三連斬扣 6、只扣一次、魔力 20 → 14；魔力 1 時回 `no_mp`、不扣、不進冷卻、提示「魔力不足」；六個技能鍵變灰，補到 3 時只有魔法彈恢復；自然回復每秒 2（遊戲時間）；MP 條文字；坐下加成；回村保留；村莊回復。
  - WebKit（女性，沒有技能動作）5 項：自然回復、MP 條、坐下加成、回村保留、村莊回復。**施放、魔力不足、技能鍵變灰 3 項在 WebKit 沒有驗證**（結果檔記 `mpCastSkipped`）。
- 單機三地圖：chromium 30/30、webkit 30/30（原有的「未驗證」兩項不變：男性髮色、重新整理後的冷卻還原）。既有 E2E 裡施放技能的步驟（世界 E2E 連放六個、三地圖放蓄力爆發）沒有因為魔力而不合格。
- 三地圖多人：webkit 47/47（略過 1）、chromium 42/42（略過 4）。chromium 這一次合作戰鬥有人被打倒（合作經驗、實際打怪掉裝備、斷線重連的冷卻還原記為沒有驗證）；webkit 驗證到合作經驗。這一輪沒有改多人的程式。

### D. 部署 `feature/render-stage9`＝`03e9028`（CI & Deploy run 51839085573）——**工作結果是不合格：公開網址閘門 4/5**（第一次結果，保留）
- 部署前備份：`backup/gh-pages-stage9-pre-9`＝`c117914`。推上去 37 分鐘後預覽更新（gh-pages `0a8a1f8`，20:27 UTC）。和備份比對：只有 `preview-stage9/` 34 個檔案與 `shared-assets/index.json` 不同，其他預覽資料夾沒有變。
- 工作裡的其他測試都通過（摘要檔：HUD 版面 success、E2E success、Stage 6 地圖 E2E success）；整個工作 93 分鐘（上限 200）。
- **公開網址閘門 `FAIL 1/5 組`**（WebKit 的 iPhone 尺寸模擬與 Chromium，不是實機）：`sp-high-iphone-land`、`mp-high-iphone-port`、`mp-medium-iphone-land`、`mp-high-chromium` 通過；**`mp-high-iphone-land` 不合格 1 項**「資源沒有 4xx／5xx」——GitHub Pages 對 `preview-stage9/assets/meshUboDeclaration-B7hV5PKZ.js` 回了一次 503。這一組其他項目都通過：遊戲顯示「遊戲資料下載失敗…2 秒後自動重新載入（第 1／2 次）」、自動重新載入後進入村莊、移動、走到原野、重新整理、攻擊，沒有例外。
  - 查到的事實：這個檔案在 gh-pages 上存在，而且和部署前是同一個檔案（內容代碼 `25669e0`，這一輪沒有變）；503 發生在 20:29:52 UTC 左右，Pages 的發佈工作 20:29:06 才結束（差 46 秒）；同一次閘門的另外四組、之後第二次檢查的五組都沒有再出現 4xx／5xx。→ 判斷是 GitHub Pages 剛發佈完的暫時性 503，不是這一輪的程式造成的；**只出現 1 次，沒有辦法直接證明**。遊戲的分塊重試照設計處理了它。
- **第二次檢查**（不是把第一次蓋掉；`verify/public-entry-stage9-r9`，同樣五組，Public entry verify run 51851061133，21:34～21:44 UTC）：**也是 `FAIL 1/5 組`，同一組 `mp-high-iphone-land`，原因不同**——沒有任何 4xx／5xx；被記成失敗的請求是 `Load request cancelled https://starwish-mp-test.onrender.com/auth/config`。資料：這一組是第一個連多人伺服器的，Render 的免費主機在休眠，畫面顯示「免費測試主機休眠中時喚醒約需 1 分鐘」，第 90.6 秒才開始連線、第 96 秒進入；前端對 `/auth/config` 的等待上限是 90 秒，到時間就放棄那一次請求、繼續連線（原本的設計）——被閘門算成「失敗的請求」。這一組其他項目都通過；後面三組（伺服器已經醒了）2～4 秒進入、全部通過。
  - 這是閘門第一次遇到喚醒超過 90 秒的冷啟動（第一次檢查時喚醒 55 秒，沒有這個問題）。順帶的觀察：**真正的 Render 冷啟動（約 90 秒）下，新前端等得到、進得去**（CI 的 WebKit 模擬，不是 iPhone）。
- 結論：兩次都是 4/5，**閘門沒有通過**；兩次不合格的都是主機端的狀況（Pages 的暫時 503、Render 冷啟動），功能檢查兩次五組都通過。沒有再重跑、沒有改判定。預覽留在 `03e9028`。後續（TASK_QUEUE）：閘門開始前先喚醒 Render 並記錄喚醒時間（冷啟動另外列一項檢查，不混在「資源沒有失敗」裡）；Pages 的 503 再出現時比對時間點。

### E. 9.5 第 3 段的 CI `integration/stage9-mp2`（`0079fff`＝`70eeb8b`＋文件）——第一次結果
- **五個工作流程第一次就全部通過**：Chunk retry gate（51845345971）、P3 compat＋login（51845345912）、three-map playthrough（51845345953）、Stage 7.5 CombatFx（51845345908）、Multiplayer Stage 8（51845346011；`server` 49 分——新的 `skill-mp.test.ts` 3 項通過，含 PostgreSQL 的步驟；`game` 85 分；`pages-c-migration` 53 分；兩個 stability 通過）。這一組和部署工作的後半、第二次公開網址檢查重疊，`game` 比上一組慢約 20 分鐘，沒有不合格。
- 原本擔心的地方都沒有不合格：多人 E2E 連續放技能的步驟、壓力測試機器人（20 人 30 分鐘、40 人 15 分鐘）、P3 compat 的新舊前端 × 新舊伺服器、pages-c-migration。**沒有逐一確認這些測試裡有沒有實際遇到 `no_mp`**（通過只代表沒有因此不合格）。
- 三地圖多人（新伺服器＋新前端）：webkit 47/47（合作經驗驗證到）、chromium 42/42（合作戰鬥有人被打倒，記為沒有驗證）。裝備 E2E：兩個瀏覽器合計 71 項通過（37＋34，和上一組相同）。
- **沒有部署**：這一版的前端只多了「伺服器有 `skillMp` 時技能鍵變灰」，連線上的舊伺服器時和 `03e9028` 一樣；公開網址閘門要先處理冷啟動（D 段）再部署，留到下一輪。
- 瀏覽器裡「多人模式技能鍵依伺服器的魔力變灰、按下去顯示魔力不足」沒有 E2E（伺服器端由 `skill-mp.test.ts` 驗證）。

### F. 沒有驗證的項目
- **iPhone 實機**：這一輪全部是 CI（Chromium 與 WebKit 的 iPhone 尺寸模擬）。技能鍵變灰的樣子、「魔力不足」提示、MP 條的可讀性要實機確認。
- WebKit 沒有驗證技能扣魔力（女性模型沒有技能）；男性 n75 在 WebKit 的施放由世界 E2E 的技能步驟涵蓋（那些步驟不檢查魔力）。
- 9.5 第 3 段（伺服器）：integration CI 通過（E 段），但沒有部署；多人模式技能鍵變灰的瀏覽器檢查還沒有；線上要等 Render 更新。
- 魔力在「倒地 → 回村」之後回滿：只用打包後的 `WorldSession` 在 Node 裡跑過（一般傳送保留 7、倒地回村後是滿的）；瀏覽器 E2E 沒有專門的檢查。

## 2026-12-25 14:20～（台北）｜第 8 輪：9.4c 補測（多人裝備在瀏覽器裡的檢查）；三次 CI 的第一次結果與修正；強化草案、9.5 規則層

### A. 開始時
- 上一輪沒有待看的 CI 或部署（`integration/stage9-equipfe3` 五個通過、CI & Deploy 51669079246 通過）。沒有需要修的失敗。

### B. 本機
- 新增：`multiplayer/tests/equip-hooks.test.ts` 3 項、`tests/unit/stage9x-enhance.test.ts` 7 項、`tests/unit/stage95-skill-rules.test.ts` 4 項，都通過。
- 整包單元測試分兩批：401＋332 通過，`starwish-toon-class` 不通過（本機缺 Babylon，一直如此）。
- 伺服器測試（機器上已有的 `ws`）：`equip` 5、`crossmap` 6、`rest` 2、`shop` 3、`equip-client` 2 通過。需要 `postgres` 套件的本機不能跑。
- `tsc --noEmit`：和修改前逐行比對，沒有新增的錯誤（修改前後都是 447 個，都是缺套件；上一輪記的 446 少算一個）。
- 三地圖多人 E2E 的新步驟本機不能跑（沒有建置環境），只做了語法檢查 → 靠 CI。

### C. 第一次 CI `integration/stage9-eqtest`（`d28f037`）——保留，沒有重跑
- 通過 3 個：Chunk retry gate（51740464685）、P3 compat＋login（51740464623）、Stage 7.5 CombatFx（51740464606）。
- **不合格 1 個**：three-map playthrough（51740464603）。playthrough、server-resume 工作通過；mp-threemap chromium 43/43；**webkit 43/44**。
  - 新步驟的結果（兩個瀏覽器相同，除非另外寫）：4c 遠距離模型的坐姿 2 項通過（B 離 A 17 m、`lod: far`、坐姿權重 1、名牌「休息中」）；5b 掉落物出現、走近撿起 2 項通過；6c 鑑定、再鑑定被拒、穿著的不能賣、出售 4 項通過；合作目標必掉——兩人的畫面都出現（通過），chromium 由 A 撿起、背包 0 → 1（通過），webkit 歸屬的 A 已經倒地、沒有撿（記為沒有驗證）。
  - **5b「背包滿了」兩個瀏覽器都記成「沒有驗證」**：我把頭飾的裝備代號寫錯（`t1_head`；正確是 `t1_headwear`），掛鉤回 `bad_def`，測試卻把它當成「走不到掉落物旁邊」。這是我這一輪新加的步驟的錯，遊戲沒有問題。修正（`e5e0c5c`）：代號改對；掛鉤本身失敗改成算不合格，不再記成沒有驗證。
  - **webkit 不合格的那一項**「垃圾場倒地 → 伺服器送回星芽村」：預期經驗 0、實際 55。資料：合作結束時 A 已經被 M008 打倒（生命 0、`down: true`），經驗 55（倒地時經驗是 0，懲罰扣不到；之後 B 打倒目標，A 在範圍內照規則拿到 55）。走到第 6 步時 A 的頁面還在垃圾場等復活，測試只看「地圖是不是垃圾場」就把 A 當成還站著，送掛鉤 `dev_down`（伺服器回 `already_down`），判定多算一次死亡懲罰。伺服器的結果是對的。這個漏洞是原本就有的（不是這一輪的新步驟造成），這次第一次碰到。修正（`e5e0c5c`，只改測試）：已經倒地就等牠回村，照「合作時已經被打倒」的路徑判定；門檻與懲罰的算法沒有改。
- **第一次結果是「取消」1 個**：Multiplayer Stage 8（51740464747）。`pages-c-migration`、`game`、兩個 stability 工作通過；`server` 工作到 70 分鐘的時間上限被取消——卡在「Install browsers」那一步 22 分鐘（07:22～07:44 UTC），前面的伺服器測試步驟全部通過（包含新的 `equip-hooks.test.ts`、`equip`、`rest`、`equip-client`、WSS、PostgreSQL），後面的 2D 雙人測試頁（Chromium、WebKit）與推結果分支沒有跑到。安裝瀏覽器偶爾很慢是已知的（2026-12-24 記錄過 38 分鐘）。沒有重跑這個工作：下一次 CI（`e5e0c5c`，伺服器程式相同）的 Multiplayer 整個通過（見 D）。

### D. 第二次 CI `integration/stage9-eqtest2`（`e5e0c5c`）——保留
- 通過 4 個：Chunk retry gate（51746864001）、P3 compat＋login（51746864095）、Stage 7.5 CombatFx（51746864107）、Multiplayer Stage 8（51746863931；`server` 工作這次跑完，含 PostgreSQL 與 `equip-hooks`）。
- **不合格 1 個**：three-map playthrough（51746864029）：mp-threemap **webkit 41/43、chromium 41/42**。**第 6 步的修正在 chromium 實際用到 1 次並通過**（結果裡有 `samples.downAtStep6`：A 已倒地、頁面還在垃圾場 → 等回村 → 「垃圾場倒地 → 送回星芽村」那一項合格）；webkit 這次沒有遇到。不合格的都在 5b（我這一輪新加的步驟）：
  1. webkit「A 的畫面也收到掉落物」讀到 null：測試在 B 一看到就立刻讀 A，A 的頁面還沒收到那一筆事件（chromium 與第一次 CI 都有收到）。測試少等一步。
  2. 兩個瀏覽器「騰出空位後撿起來」：B 穿上兩件之後，地上那一件已經不見、B 沒有撿到。資料：第二件掉落物放在 B 原本站的位置（x＝−0.5／0.5），離 A 只有約 1 m；背包滿的檢查做完時已經超過 30 秒的歸屬時間，A（背包是空的）照遊戲規則自動撿走——之後 6b 讀到 A 的背包是 1 件、而這次合作目標沒有打倒，那 1 件只可能是這一件。遊戲的行為是對的（30 秒後任何人可撿）。
  - 修正（`3c92eb8`，只改測試）：等 A 也收到再讀；兩件掉落物都往遠離 A 的方向放（離 A 2.5 m 以上），並把距離與 A 的背包件數記進結果。判定沒有放寬。
- 這一次兩個瀏覽器的合作戰鬥都有人被打倒（合作經驗、實際打怪掉裝備記為沒有驗證）。和新步驟有沒有關係沒有證據；第一次與第三次 CI 的四組裡 3 組打倒目標。繼續看。

### E. 第三次 CI `integration/stage9-eqtest3`（`3c92eb8`；只改測試與文件，伺服器程式和 `d28f037` 相同）
- three-map playthrough（51751820438）mp-threemap：**webkit 47/47、chromium 40/40**。
  - 5b 四項兩個瀏覽器都通過：掉落物出現（A 也看到、不是 A 的）、走近撿起、40 件滿了留在地上並提示、穿上兩件後同一件自動撿起（背包 39、身上 2；掉落物離 A 2.5 m 與 4.5～5.5 m，A 的背包 0）。
  - 4c、6c 兩個瀏覽器都通過。
  - 實際打怪掉裝備：webkit 通過（兩人的畫面都出現、A 撿起、背包 0 → 1）；chromium 這次有人被打倒，沒有驗證。
- **五個工作流程全部通過**：Chunk retry gate（51751820411）、P3 compat＋login（51751820404）、three-map playthrough（51751820438）、Stage 7.5 CombatFx（51751820490）、Multiplayer Stage 8（51751820573；`server` 工作含 `equip-hooks.test.ts` 與 PostgreSQL）。
- 補充：第二次 CI 的 three-map playthrough（51746864029）最後結果是不合格（mp-threemap 兩個瀏覽器如 D 所述；playthrough、server-resume 工作通過）。
- 這三組 CI 有部分時間重疊（等前一組的 mp-threemap 與 pages-c-migration 跑完才推下一組）：第三組的 Multiplayer `game` 工作跑了 97 分鐘（平常約 65 分鐘），沒有不合格。

### F. 三次合計：新步驟各自驗證到幾次
| 檢查 | webkit | chromium |
|---|---|---|
| 4c 遠距離模型的坐姿（2 項） | 3／3 次通過 | 3／3 |
| 5b 掉落物出現、走近撿起 | 出現 2／3（1 次是測試少等一步）、撿起 3／3 | 3／3、3／3 |
| 5b 背包滿、騰出空位後撿起 | 第 1 次沒有做（代號寫錯）、第 2 次不合格（測試流程）、第 3 次通過 | 同左 |
| 實際打怪掉裝備：兩人的畫面都出現 | 2 次驗證到（都通過）、1 次沒有驗證 | 1 次驗證到（通過）、2 次沒有驗證 |
| 實際打怪掉裝備：歸屬的人撿起 | 1 次驗證到 | 1 次驗證到 |
| 6c 鑑定、再鑑定被拒、穿著的不能賣、出售 | 3／3 | 3／3 |

### G. 沒有驗證的項目
- 這一輪沒有部署，也沒有公開網址閘門的結果（遊戲前端沒有改；見 CHANGELOG）。
- iPhone 實機：沒有。以上都是 CI（Chromium 與 WebKit），不是實機。
- 線上的 Render 伺服器是舊版本：多人裝備與坐下只在 CI 的本機伺服器驗證過。
- 多人冷卻還原（斷線重連）：chromium 三次都沒有驗證到（重連 3.9～5.5 秒或沒有施放成功）；webkit 三次都驗證到資料層（其中 1 次讀遮罩時冷卻剛結束，遮罩沒有驗證）。重新整理頁面的版本三次都沒有做（重新載入 9～23 秒）。
- 強化與 9.5 的規則層：只有單元測試，遊戲裡還用不到。
- 戰鬥中被打到站起來、45 m 以外的坐姿：瀏覽器裡沒有測（伺服器測試有前一項）。

## 2026-12-25 02:21～（台北）｜第 7 輪：9.4c 前端（多人裝備、坐下多人版）；三次 CI 的第一次結果與修正

### A. 上一輪留下的 CI：`integration/stage9-equipsrv`（`0fde651`）
- 通過 4 個：Chunk retry gate（51588233333）、P3 compat＋login（51588233388）、Stage 7.5 CombatFx（51588233400）、Multiplayer Stage 8（51588233334；含 `equip.test.ts`、`rest.test.ts`、`pg.test.ts` 的 PostgreSQL 版裝備檢查、`trade.test.ts`）。
- **第一次結果是「取消」1 個**：three-map playthrough（51588233365）。裡面的 mp-threemap 兩個瀏覽器與 playthrough 工作都通過；`server-resume` 工作卡在第一步「下載程式碼」（`git fetch` 全部分支）30 分鐘，被工作的時間上限取消——測試一項都還沒開始跑。這個 repo 的分支很多，同樣的抓取在本機也會逾時。
- 處理：只重跑那一個工作（同一個 run 的第 2 次嘗試）：8 分 35 秒跑完、通過。這是基礎設施問題，沒有測試不合格；程式與時間上限都沒有改。如果再發生，要把這個工作改成只抓需要的 commit。

### B. 本機
- 新增單元測試 `stage94c-mp-equipment`（6 項）通過；整包分兩批：401＋325 通過，`starwish-toon-class` 不通過（本機缺 Babylon，一直如此）。
- 伺服器測試（機器上已有的 `ws`）：`equip-client` 2（新）、`equip` 5、`rest` 2、`shop`＋`trade`＋`unit`＋`authority`＋`integration` 共 41、`combat` 19、`crossmap` 6，都通過。`junkyard`、`reconnect-visibility` 這一輪本機沒有跑完（指令時間上限），由 CI 驗證。需要 `postgres` 套件的本機不能跑。
- `tsc --noEmit`：和修改前逐行比對，沒有新增的錯誤（都是缺套件）。
- 鐵匠鋪視窗的多人流程：本機把視窗＋多人那一層打包，用假的延遲伺服器（300 ms）在 Chromium 開（393×852）——按下購買後顯示「處理中…」、所有按鈕停用，回覆後顯示結果、金幣更新；鑑定、出售同樣。這只是視窗，不是遊戲畫面。
- 「坐下」鍵的位置（多人戰鬥地圖的新按鈕）：本機用靜態樣式看四種畫面尺寸（852×393、667×375、393×852、360×780），和藥水、技1～3、攻擊、搖桿區、狀態列都不重疊、都在畫面內。**不是遊戲畫面，也不是 iPhone 實機**。

### C. 第一次 CI `integration/stage9-equipfe`（`3c35b37`）——保留，沒有重跑
- 通過 3 個：Chunk retry gate（51647746498）、P3 compat＋login（51647746548）、Stage 7.5 CombatFx（51647746521）。
- **不合格 2 個**：
  1. three-map playthrough（51647746505）：mp-threemap webkit 27/29、chromium 24/26。新加的坐下檢查（4b）兩個瀏覽器都通過（自己坐下、另一位玩家的畫面看到坐姿權重 1 與名牌「休息中」、移動後兩邊站起來）。不合格的是新加的裝備步驟（6b）第一項：`smith:false`，下一行讀到 null 丟出例外。根因：這一步前面剛重新整理村莊，鐵匠鋪視窗要等村莊的 NPC 美術載入完才建立，測試沒有等。遊戲沒有問題。修正（`dea27f6`，只改測試）：先等視窗出現（上限 180 秒）。同一個 run 的 playthrough、server-resume 工作通過。
  2. Multiplayer Stage 8（51647746665）：`pages-c-migration` 的 preview-mp82 migrated chromium 30/31（其他工作都通過，包含 server 工作的 `equip-client.test.ts`、PostgreSQL 測試）。這是上一輪補的「被打倒後回原野」第一次實際用到：B 被打倒 → 回村 → 走回原野成功，後面的掉落、重生、重連檢查也通過；最後「沿原路走回營地傳送陣」逾時（等 B 回村 420 秒）。根因（讀舊測試確認）：舊測試在原野會記錄走過的路、回營地時倒著走；補的那一段是在記錄還開著的時候走的，村莊的座標被記進原野的路線，而且 B 回原野後已經不在路線的終點。這個工作用的是 9 月的舊前端、舊伺服器、舊測試，和這一輪的遊戲程式無關。

### D. 第二次 CI `integration/stage9-equipfe2`（`dea27f6`）
- 通過 4 個：Chunk retry gate（51648986792）、P3 compat＋login（51648986941）、Stage 7.5 CombatFx（51648986835）、three-map playthrough（51648986815：mp-threemap webkit 35/35、chromium 33/33——6b 全部通過：太遠被拒、走到鐵匠、買披風扣 100 金幣、穿上後伺服器生命上限 300 → 315、重新整理後還穿著）。
- **不合格 1 個**：Multiplayer Stage 8（51648986763）的 `pages-c-migration`，preview-mp82 migrated chromium 35/37，兩項（都是舊測試、舊程式）：
  1. 「怪物重生同步」：取樣時兩邊生命都回滿、狀態都還是 death，A 畫面的怪物在倒下的位置、B 畫面正在移到重生點，差 2.1 m。根因：舊測試等「生命回滿而且狀態不是 dead」就比對，但狀態有 death／dead／respawn 三種，等待條件少排除兩種；通過的幾次取樣時已經是 idle／move。
  2. 「洛恩巡邏兩邊位置一致」：差 0.52 m（門檻 0.5）；B 畫面的洛恩是暫停中、A 畫面與伺服器不是。**原因沒有直接證據**（推測是 B 的畫面狀態比伺服器舊）→ 沒有修，繼續追蹤。
- 這兩次 CI 是同時跑的（第一次還沒跑完就推了第二次），機器比平常慢；之後同一時間只跑一組。

### E. 第三次 CI `integration/stage9-equipfe3`（`14df252`；只改 CI 用的舊測試修補工具與文件，遊戲與伺服器程式和 `dea27f6` 相同）
- 修正（`tools/mp-old-e2e-knockdown-recover.mjs`）：回村前停止記錄路線、回原野後照舊測試自己的做法重新開始記錄；怪物重生等到兩邊都離開 death／dead／respawn 才比對。「位置一致 < 0.5 m」的判定與 40 秒的等待上限都沒有改。
- **五個工作流程全部第一次就通過，沒有重跑**：Chunk retry gate（51658397408）、P3 compat＋login（51658397431）、three-map playthrough（51658397397：mp-threemap chromium 33/33、webkit 34/34，各有 2 項冷卻還原沒有驗證）、Stage 7.5 CombatFx（51658397360：test 48 分、village 60 分、maps 73 分）、Multiplayer Stage 8（51658397482）。
- `pages-c-migration` 六組都通過（mp81 各 28/28、mp82 各 37/37）。兩個修正都實際用到：preview-mp82 migrated chromium 又有人被打倒（B，回村再走回原野 198 秒）→ 之後走回營地傳送陣成功、37/37；preview-mp82 migrated webkit 的「怪物重生同步」等了 9.2 秒才比對（兩邊都是 idle、位置相同），其他組 0.5 秒。洛恩巡邏三組差 0.08～0.19 m（這一次沒有重現 0.52 m）。
- 新加的多人檢查（4b 坐下 5 項、6b 裝備 5 項）在第二、三次 CI 的四組都通過。

### F. 部署
- 部署前備份 `backup/gh-pages-stage9-pre-8`（`a08eeff`）。五個 integration 工作流程在 `14df252` 通過後，推 `feature/render-stage9`（`66bce1c` → `14df252`，往前，不是 force push）。
- CI & Deploy（run 51669079246）：型別檢查（CI 有完整套件，這一輪的 3D 相關程式在這裡才真的被檢查）、整包單元測試、建置、Stage 5.6／Stage 6 的 E2E 通過後，預覽在 06:23（台北）更新：gh-pages `a08eeff` → `c117914`（往前 1 個 commit）。
- 和備份比對（最上層 28 個項目的雜湊）：只有 `preview-stage9` 與 `shared-assets` 不同；`shared-assets` 169 個檔案裡只有 `index.json` 不同，內容只差 `updatedAt` 那一行。其他預覽資料夾（含 `preview-stage88-p2r2`、`preview-stage88-p3`）相同。
- 公開網址閘門記錄 `PASS 5/5 組`；HUD 版面測試與舊版 E2E 通過；整個工作 success（07:50 台北結束）。這些都是 CI，不是 iPhone 實機。公開網址閘門連的多人伺服器是線上的 Render（舊版本）→ 它驗證的是「新前端連舊伺服器可以正常進入」，不是 9.4c 的多人功能。
- **這個工作跑了 149 分 23 秒，時間上限是 150 分鐘**（上一次 131 分鐘；這一次 Stage 6 地圖 E2E 48 分、舊版 E2E 75 分，都比上次慢）。差 37 秒就會被取消。已把上限改成 200 分鐘（`ci-deploy.yml`，下一次部署生效；測試內容與判定沒有改）。

### G. 沒有驗證的項目
- **真實 iPhone**：這一輪所有結果都是 CI（Chromium、WebKit）或本機，沒有實機。
- **線上的多人伺服器（Render）**：仍是舊版本，沒有 `equip`、`rest` 功能。多人的鐵匠鋪、裝備、坐下只在 CI 的本機伺服器驗證過；公開網址連 Render 時這些功能不會出現（和原本一樣）。
- 多人模式在瀏覽器裡沒有測的：鑑定、出售（伺服器測試與前端層測試有）、實際打怪掉裝備與撿取、裝備背包滿了的提示、戰鬥中被打到站起來（伺服器測試有）。
- 三地圖多人 E2E 的冷卻還原：這三次 Chromium 斷線重連都沒有驗證到（重連 4.5～6.6 秒 > 冷卻 4 秒）、「重新整理頁面的冷卻還原」兩個瀏覽器都沒有做；第一次的 Chromium 有玩家被打倒，合作經驗沒有驗證（第二、三次四組都驗證到）。
- 其他玩家的坐姿只在「近距離模型」驗證（兩人站在一起）；遠距離版模型（14 m 以外）與 45 m 以外停止繪製的情況沒有測。

## 2026-12-24 14:21～（台北）｜第 6 輪：9.4b-2 命中／暴擊／格擋接單機；9.4c 第 1、2 段

### A. 上一輪的 CI
- 沒有待看的項目（上一輪的 integration 與部署都已結案）。

### F. 部署 `66bce1c`（CI & Deploy run 51566669083）
- 部署前備份 `backup/gh-pages-stage9-pre-7`（`b03e81a`）。推 `feature/render-stage9`（往前，不是 force push）。
- 工作流程裡的型別檢查、整包單元測試、建置、Stage 5.6／Stage 6 的 E2E 通過後，預覽在 19:28（台北）更新：gh-pages `b03e81a` → `a08eeff`（往前 1 個 commit）。
- 和備份比對（最上層 28 個項目的雜湊）：只有 `preview-stage9` 與 `shared-assets` 不同；`shared-assets` 169 個檔案裡只有 `index.json` 不同，內容只差 `updatedAt` 那一行。其他預覽資料夾（含 `preview-stage88-p2r2`、`preview-stage88-p3`）相同。
- 公開網址閘門記錄 `PASS 5/5 組`（單機高畫質橫向、多人高畫質橫向／直向、多人中畫質橫向——WebKit 的 iPhone 尺寸模擬；多人高畫質 Chromium；每組資源沒有 4xx／5xx）。HUD 版面測試與舊版 E2E 通過；整個工作 success（20:45 台北結束）。這些都是 CI，不是 iPhone 實機。

### G. 9.4c 伺服器端（還沒跑 CI）
- 本機發現機器上已經有 `ws` 套件（不是新安裝）→ 多人伺服器測試可以在本機跑（做法在 RESUME_STATE「環境注意」）。
- 新測試：`equip.test.ts` 5 項（連跑 3 次都通過）、`rest.test.ts` 2 項（連跑通過；回血的判定改用伺服器的房間時鐘，不靠測試端的時間）。
- 回歸（本機）：combat 19、junkyard 11、integration 12、crossmap 6、combat-sync 2、cooldown-sync 3、cooldown-down 3、targeting 9、displacement 5、displacement-n75 3、height-combat 4、height-quantize 7、reach 6、reconnect-visibility 1、resume-seq 2、resume-seq-crossmap 3、p2r1-stability 4、final-r1-observations 2、junkyard-official 2、wall-slide 3、auth 7、authority 4、unit 18、shop 3、trade 4——全部通過。
- 本機不能跑：需要 `postgres` 套件的 `pg.test.ts`、`replaced-session.test.ts`（裝備交易在 PostgreSQL 版的擋法只有 CI 能驗證）；所有瀏覽器 E2E。
- 寫測試時找到並修掉 2 個問題（都在還沒上線的新程式裡）：賣出後重送同一個請求回「沒有這件裝備」；舊的 `equip` 指令可以繞過等級檢查穿正式裝備。

### B. 本機
- 單元測試：新增 `stage94b2-combat-rules`（12 項）、`stage94c-equip-store`（1 項）、`stage94c-equip-service`（6 項）全部通過；整包分兩批跑，除了 `starwish-toon-class`（本機缺 Babylon，一直如此）都通過。
- `tsc --noEmit`：447 個缺套件的錯誤，和修改前逐行比對相同（沒有新增）。`multiplayer` 的 tsc 本機不能跑（缺型別套件）。
- 模擬器 `tools/sim/equipment-sim.ts`、`growth-sim.ts` 重跑：數字寫進 GDD §裝備「9.4b-2」。
- 背包選單的「命中／暴擊／格擋」那一行：本機把選單打包起來用 Chromium 開（393×852），穿上暴擊 +20%、格擋 +8%、+6% 的裝備 → 顯示「命中 95%｜暴擊 30%（傷害 ×1.5）｜格擋 14%」。這只是選單的版面，不是遊戲畫面。

### C. 第一次 CI `integration/stage9-combat`（`0991b0e`）——保留，沒有重跑
- 通過 4 個：Chunk retry gate（51527575917）、P3 compat＋login（51527575913）、Stage 7.5 CombatFx（51527575923；世界 E2E 含這次改的兩個檢查）、Multiplayer Stage 8（51527575961）。
- **不合格 1 個**：three-map playthrough（51527575950），裡面兩個工作：
  1. **playthrough 工作的裝備 E2E**。新加的 9.4b-2 檢查 5 項兩個瀏覽器都通過；不合格的是排在後面的「坐下」檢查——WebKit「原野坐下：坐低」「生命自然回復」2 項（狀態是 Attack／Hurt、生命 50 → 17），Chromium 在同一段角色被打倒回村、測試中斷（`Cannot read properties of undefined (reading 'world')`）。
     - 根因（我這一輪的測試造成，不是遊戲錯誤）：新加的步驟把一隻星露啵啵打成會反擊，結束時沒有處理，牠繼續打玩家；遊戲規則本來就是「戰鬥中不能坐、被打會站起來」。
     - 修正（`646e30a`，只改測試）：這一步結束前把那隻怪物打倒，等遊戲時間 4 秒內沒有再受傷，並加 1 項檢查確認。
  2. **mp-threemap（chromium）22/23**：「合作打倒 M008：兩人各得經驗一次（+55）」經驗是 [55, 0]。
     - 資料：`coopTrace` 最後一筆 B 生命 0、目標生命 0（同一個 3 秒取樣內）；這一場 95 秒，兩人只按了 9、7 下攻擊（CI 很慢）。同一次的後面檢查記錄到 Lv.11 的死亡懲罰是 75。
     - 判斷：B 在打倒目標之後、測試讀經驗之前（等 2.5 秒）被其他 M008 打倒，死亡懲罰把剛拿到的 55 扣回 0。那一次的測試只看最後的經驗值，**分不出「沒拿到」和「拿到後被扣」，所以當時沒有直接證據**。
     - 修正（`646e30a`）：前端加經驗事件的統計（`expEvents`／`expTotal`，診斷用），檢查改成「伺服器的經驗事件兩人各 1 次、各 +55」＋最後的經驗值對帳（沒被打倒＝+55；之後被打倒＝再扣死亡懲罰）；讀不到統計（頁面已回村）記為沒有驗證。
     - 多人模式這一輪沒有改任何戰鬥規則（多人由伺服器判定，前端的新規則只在單機啟用）。

### D. 第二次 CI `integration/stage9-combat2`（`646e30a`）
- 通過 4 個：Chunk gate（51538382924）、P3 compat（51538382910）、three-map playthrough（51538382909）、Stage 7.5（51538382871）。
  - 裝備 E2E：Chromium 男、WebKit 女各 29/29。每下傷害 29、暴擊 44（29 × 1.5 四捨五入）；未命中扣血 0、有「未命中」文字；格擋時生命 180 → 180、受擊次數 +0、有「格擋」文字；Chromium 那一組衣服鑑定到格擋 +4%，機率顯示 4%（WebKit 鑑定到防禦 +10%，格擋 0%）。收尾：怪物打倒、4.1～4.2 秒沒有受傷。
  - mp-threemap：兩個瀏覽器的經驗事件都是各 1 次、各 55，沒有人被打倒（修正後的對帳那條路這次沒有用到）。
  - PostgreSQL：`pg.test.ts` 10 項通過（含新的裝備資料層檢查，和記憶體版同一份）。
- **不合格 1 個**：Multiplayer Stage 8（51538382965）的 pages-c-migration：preview-mp82 migrated chromium 23/24，「E2E 執行完成」——`field()` 讀不到原野頁面。其他五組通過；server、game、兩個 stability 工作通過。
  - 這個工作測的是 9 月的 Stage 8.2 舊前端＋舊伺服器＋舊測試（另外 checkout 舊 commit），和這一輪的程式無關。
  - 資料：這一組的合作戰鬥花了 187.7 秒（同一次 WebKit 56.2 秒），B 被怪物打 13 下、打倒目標時生命 0、`down: true`；舊前端 3 秒後把 B 送回星芽村，之後讀原野狀態的步驟中斷。舊測試固定「B 先放魔法彈 → A 才開始打」，怪物整場追著 B。
  - 同一個機制上一輪出現在對照組（51369006343），當時列在 TASK_QUEUE；這次出現在計入結論的那一組。
  - 修正（`66bce1c`，只改 CI 用的舊測試；遊戲、伺服器、判定都沒改）：`tools/mp-old-e2e-knockdown-recover.mjs` 在舊測試補上「被打倒的人等回村 → 走南門回原野」再繼續（用舊測試自己的函式），並記在結果裡。

### E. 第三次 CI `integration/stage9-combat3`（`66bce1c`）
- **五個工作流程全部通過（這個 commit 的第一次執行）**：Chunk gate（51550118267）、P3 compat（51550118286）、three-map playthrough（51550118254）、Multiplayer Stage 8（51550118321）、Stage 7.5（51550118237；其中 village 工作花了 97 分鐘，是安裝瀏覽器那一步花了 38 分鐘，測試本身的時間和平常相同）。
  - pages-c-migration 六組都通過（mp82 三組 37/37）。**這次沒有人被打倒，補上的那條路沒有實際用到**（Chromium 兩組的戰鬥仍然是 189～198 秒、B 被打 9、7 下——離被打倒不遠）。
  - mp-threemap WebKit：**修正後的對帳實際用到 1 次並合格**——B 的經驗事件 1 次、+55，之後被打倒（`down: true`、生命 0），最後經驗 0＝max(0, 55 − 75)。這也回頭證實了 C-2 的判斷（拿到後被扣）。Chromium 兩人都沒被打倒、各 +55。
  - 仍然沒有驗證到（照實記錄，不算通過）：斷線重連的冷卻還原（Chromium 重連 4.4 秒 > 冷卻 4 秒；WebKit 讀遮罩時冷卻剛結束）、重新整理頁面的冷卻還原（兩個瀏覽器，重新載入 15～17 秒）。

## 2026-12-23 22:20～（台北）｜使用者要求：生命詞條調整＋坐下休息
- 本機：單元測試 702 項中 701 通過（`starwish-toon-class` 本機缺 Babylon）；`tsc` 只多 1 個缺套件錯誤（新檔引用 Babylon）。坐姿先用本機 CPU 蒙皮在男女模型上畫出來調整。
- 第一次 CI `integration/stage9-rest`（`7f0bdbf`）：裝備 E2E 23/23（Chromium 男、WebKit 女）。坐下後頭頂降低 0.41／0.16 m、生命增加量＝累計回復量、站起後還原；村莊同樣可用。
- **不合格 1 項（保留，沒有靠重跑）**：Multiplayer Stage 8 的 pages-c-migration（run 51357416132），舊前端 mp82 migrated chromium 36/37「B 自動重連、A 看到 B 恢復」。測的是 Stage 8.2 的舊前端與當時的舊測試；伺服器程式從 `e446d7e` 起沒有改。這一項的判定在 9.1x 已找到根因並改成兩層，但這個工作用的是舊 commit 的測試檔，沒有套到。舊測試沒有記幀率，所以這一次是不是低幀率**沒有直接證據**。
- 修正：`tools/mp-old-e2e-reconnect-check.mjs` 把同一套兩層判定套到舊測試（資料層 600 ms 不放寬），並記下幀率；推新分支 `integration/stage9-rest2`。
- 第二次 CI `integration/stage9-rest2`（`051f142`）：五個工作流程全部第一次通過；mp81／mp82 migrated 四組的重連判定都在 600 ms 當下就合格（幀率 1～5 FPS，沒有用到低幀率那條路）。
- **同一次的對照組不合格（不計入工作結論，照實記錄）**：mp82 original chromium 28/31。B 在戰鬥中被怪物打倒（hp 0）、離開 A 的房間，舊測試沒有「先把 B 帶回原野」的步驟 → 斷線、重連、最後等待村莊都失敗。這個工作的前端、伺服器、測試都是 Stage 8.2 的舊 commit，和現在的程式無關。第一次不合格那次「B 斷線時 A 看到斷線中」是通過的，所以不是同一個情況；那一次的原因仍沒有直接證據。
- 部署：run 51386932913 success、公開網址閘門 5/5；備份 `backup/gh-pages-stage9-pre-6`（`f2d844e`）；其他預覽資料夾沒變。
- 沒有驗證：iPhone 實機；戰鬥中被打到會站起來、戰鬥後 3 秒內不能坐（只有單元測試，瀏覽器沒測）；垃圾場坐下（和原野同一段程式）。

## 2026-12-23 14:21～（台北）｜第 5 輪：上一輪 CI 的 1 個不合格、9.4b 裝備接單機

### A. 上一輪的 CI：`integration/stage9-equip`（`8bdd3ad`）——第一次結果，沒有重跑
- 通過 4 個：Chunk retry gate（51189645274）、three-map playthrough（51189645290）、Multiplayer Stage 8（51189645377）、P3 compat＋login（51189645431）。
- **不合格 1 個**：Stage 7.5 CombatFx（51189645338）的 test 工作——世界 E2E `webkit male` 62/63：「CombatFx：切換畫質後沒有材質引用到已刪除的貼圖、貼圖／材質數沒有累積」。場景材質數 143 → 146（門檻是 +2）；貼圖數沒變、壞掉的貼圖引用 0。同一次執行 chromium male 是 146 → 145。village、maps 兩個工作通過。
  - 之前三次執行（50998754046、51028380250、51139570343）WebKit 都是 143 → 144，Chromium 146 → 145。
  - 這個檢查數的是「整個場景」的材質。那一次的報告只有數量、沒有名稱，所以**不能直接確認多出來的是哪 3 個**。
  - 從程式找到的機制：星露啵啵受擊、死亡、重生時星星會變暗，每隻用 1 個暫時材質（`BoboV38RGame_StarDim_*`，`BoboV38RVisual.setStarBright`），亮度恢復就釋放。這個檢查前面剛打過兩隻啵啵，材質數會跟著「當下有幾隻啵啵的星星是暗的」上下 1～2 個，和切換畫質無關。
  - 修正（`e446d7e`，門檻 +2 不變）：前後的材質數各自扣掉這種暫時材質再比；另外把每一輪多出來與少掉的材質、貼圖**名稱**記進報告（`src/game/sceneDiff.ts`），下次不合格時可以直接看是誰。
  - 這一輪的 CI（51267635541）：四組都合格。chromium male 記錄到開始時有 1 個 `BoboV38RGame_StarDim_BoboV38RGame_Place_2`、最後一輪被釋放（147 → 146）——**同一個機制直接觀察到 1 次**；webkit male 全程 144、沒有變化。原本那次的 +3 沒有重現，所以是「機制已確認、那一次的 3 個名稱沒有直接證據」→ 繼續追蹤，不算已解決。
- 這一次要驗證的三件事：
  - `2006e72`（三地圖多人 E2E：重新載入超過 3 秒就不做「施放後重新整理」）：兩個瀏覽器都走到這條路並記為「沒有驗證」（重新載入 21.2 秒、9.9 秒），沒有再讓 A 被打倒。
  - `d123e15`（Stage 7.5 拆成三個工作）：三個工作都跑完，結果分支 `results/stage75-combatfx-51189645338`、`-village`、`-maps` 都有。時間：test 39 分、village 33 分、maps 67 分（拆開前單一工作約 137 分）。
  - 9.4a 單元測試：CI 通過。
- 合作打倒 M008：chromium 驗證到（+55／+55；第 2 次），webkit 這次有人被打倒 → 沒有驗證。冷卻還原（斷線重連）：webkit 驗證到（第 2 次），chromium 沒有（重連回來 4.6 秒）。洛恩巡走播放速度：16 項都合格（修正後第 3 次執行）。

### B. 9.4b 本機
- 單元測試：699 項中 698 通過、1 失敗（`starwish-toon-class`，本機沒有 Babylon 套件；CI 有）。新增 `stage94b-local-equipment.test.ts` 8 項、`scene-diff.test.ts` 3 項。
- `tsc --noEmit`：446 個錯誤（都是本機缺套件，和修改前數量相同）。
- 模擬（`node tools/sim/equipment-sim.ts`，第二張表＝目前實際生效的能力）：一整套未鑑定每隻損失 6.6～10% 生命（沒穿 11～15%）；一整套＋詞條期望值 3.1～4.5%；極端（6 件生命 +200）1.2～1.9%。
- 畫面（本機，不是遊戲畫面）：用 esbuild 把鐵匠鋪視窗與背包選單單獨打包，在本機 Chromium 393×852 開起來按過購買／鑑定／出售／穿上／脫下，沒有頁面錯誤。過程中發現一個只在這種測試頁出現的問題（沒有宣告編碼時，含中文的正規表示式比對不到）→ 改成不用正規表示式。

### C. 本輪 CI：`integration/stage9-equipb`（`e446d7e`）——五個工作流程全部第一次就通過，沒有重跑
- Chunk retry gate（51267635474）、P3 compat＋login（51267635510）、Multiplayer Stage 8（51267635507）、Stage 7.5 CombatFx（51267635541；test 68 分、village 36 分、maps 67 分）、three-map playthrough（51267635584）。
- 新的裝備 E2E（playthrough 工作裡，`results/stage88-playthrough-51267635584` 的 `equip-e2e/`）：Chromium 男性、WebKit 女性各 18/18。直向 393×852。內容：
  - 走到巴爾克旁邊 → 互動按鈕 → 鐵匠鋪；關閉鍵 44 px 以上、在畫面內、沒有橫向捲動；開著時不能移動、關閉後可以。
  - 真的按視窗按鈕購買（金幣不足時按鈕不能按）、鑑定（扣 20、詞條在已定案的表內、不能再鑑定）、出售（披風 30 金幣）；重送同一個請求只扣一次款。掉落／鑑定／強化紀錄 3／1／0。
  - 背包選單：Lv.1 時「穿上」不能按；Lv.5 後按下去穿上；能力和算式相同（攻擊 +12、防禦 (基礎 +4)×詞條、生命／攻速依詞條）。
  - 重新整理後裝備、詞條、穿著、金幣、紀錄、能力相同。
  - 到星芽原野：每下傷害＝20 × 攻擊／100、生命上限、受傷倍率＝50／防禦；地上的裝備在 2.2 m 外不會被撿、走過去撿起；脫下武器傷害還原。
- 三地圖單機 E2E：兩個瀏覽器各 30/30（和上一輪相同的「沒有驗證」項目：男性髮色、重新整理後的剩餘冷卻、女性沒有技能動作）。
- 三地圖多人：合作打倒 M008 這次 webkit 驗證到、chromium 有人被打倒沒有驗證；冷卻還原（斷線重連）webkit 驗證到、chromium 沒有（5.5 秒）。

### D. 部署
- 備份：`backup/gh-pages-stage9-pre-5`＝`0de3214`（部署前的 gh-pages）。
- `feature/render-stage9`：`65b0271` → `e446d7e`（快轉，沒有 force push）。CI & Deploy run 51279501045：整個工作 success（約 1 小時 48 分）；預覽在 16:29（台北）更新；公開網址閘門記錄 `PASS 5/5 組`（WebKit 的 iPhone 模擬與 Chromium 開真正的公開網址，不是實機）。
- gh-pages `0de3214` → `f2d844e`（往前 1 個 commit）。目錄雜湊和備份比對：只有 `preview-stage9` 不同；`shared-assets` 只差 `index.json` 的更新時間一行；其他預覽資料夾相同。`preview-stage9/preview.json` 的 commit＝`e446d7e`。

### E. 沒有驗證的項目
- iPhone 實機：本輪全部沒有驗收（鐵匠鋪視窗、背包的裝備區、撿裝備都只有 CI 的 Chromium 與 WebKit 模擬）。
- 怪物實際掉落裝備（3%／25%／Boss 必掉）沒有在瀏覽器 E2E 裡打出來——掉落判定由單元測試驗證，E2E 用測試掛鉤放一件在地上，驗證的是「地上的裝備 → 撿起」。
- 裝備背包滿了留在地上：只有單元測試（純邏輯），瀏覽器裡沒有測。
- 垃圾場的裝備掉落：和原野是同一段程式，E2E 只在原野測。
- 命中／暴擊／格擋詞條：沒有效果（還沒做），不是驗證項目。
- 多人模式：確認的是既有的多人測試全部通過（裝備沒有作用）；沒有另外寫「多人模式看不到鐵匠鋪」的瀏覽器檢查。

## 2026-12-23 02:21～（台北）｜第 4 輪：9.3 部署、9.2x-2(a)、9.2x-3、9.4a 裝備規則層

### A. 上一輪的 CI：`integration/stage9-shop3`（`505924d`）——第一次結果，沒有重跑
- 通過 4 個：Chunk retry gate（51028379931）、Multiplayer Stage 8（51028380046）、three-map playthrough（51028380301）、Stage 7.5 CombatFx（51028380250；洛恩巡走 8 組都合格，但都是第一段就量到，上一輪加的「量下一段」沒有被用到）。
- **失敗 1 個**：P3 compat＋login（51028380396）compat 工作，8 組中 `fe-new_srv-new_webkit` 的「多人：村莊 → 原野（走進南門）」——300 秒沒走到，停在 (14.63, 17.76)。和第 2 輪 run 50870968319 是同一組、同一個座標。
  - 根因（記錄檔的前幾步就看得出來）：這一組的出生點在 (6.2, 10.8)，前一步「移動」檢查把角色往北推，走上法師軍團前的石階到高台 (13.6, 23.1)；接著測試用「直線走向南門＋3 秒沒進展往側邊走 0.9 秒」，在斜向的高台邊緣 (14.5～16.0, 16.6～17.8) 來回。遊戲的移動規則在那裡「X、Z 兩個單軸都被擋就不動」，前端與伺服器結果一致——**是測試走法的問題，不是同步錯誤**。純邏輯重現：`tests/unit/village-route.test.ts` 第 1 項（原本的走法 3、4 m/s 會卡在同一區）。
  - 同一次執行另有**第二個問題**：失敗那一組的 Playwright trace 有 293 MB，超過 GitHub 單檔 100 MB → 整個結果分支推不上去（報告、截圖都沒存到），這一步也算失敗。第 2 輪「trace 檔太大沒有存下來」是同一件事。
- 依規則：五個沒有全部通過 → `505924d` **沒有部署**。

### B. 修正（`65b0271`；遊戲程式、碰撞資料、時間上限都沒有改）
- 9.2x-2(a) E2E 走法：`tests/e2e/village-route.ts`——用遊戲自己的 `resolveVillageMove` 在 0.5 m 格點上由目標往外算最短路徑，拉直成繞行點（高台 → 石階 → 廣場 → 南門）；到了繞行點換下一個，3 秒沒進展就從實際位置重新規劃，還是不行才退回原本的側移。P3 compat（`run-public-entry-diag.mjs`）與三地圖多人 E2E（`run-mp-threemap-e2e.mjs`）在星芽村都改用它；其他地圖不變。
  - 單元測試 6 項（本機通過）：原本走法會卡住的對照；CI 兩次停住的座標與起點在 3／4／5 m/s × 三種取樣與畫格時間都走得到（< 120 秒）；高台與石階上每 3 m 一個起點全部走得到、不需要側移；廣場起點不繞遠；規劃不出路線時退回直線。
- P3 compat 工作流程：超過 90 MB 的檔案移到 Actions artifact（`p3-compat-large-<run id>`，保留 14 天），結果分支留說明檔。本機用小檔案試過搬移的指令；**CI 上這一輪沒有失敗的組，所以沒有實際走到這條路**。
- 9.2x-3 三地圖多人 E2E：
  - 技能冷卻還原改成施放後立刻 `dropConnection()`、等伺服器的 welcome，比對冷卻結束時間（容許 80 ms，和伺服器測試相同）與技能列遮罩；不在戰鬥中重新載入頁面。
  - 「施放後立刻重新整理頁面」移到打倒目標、經驗檢查之後。

### C. 本輪 CI：`integration/stage9-route`（`65b0271`）——五個工作流程全部第一次就通過，沒有重跑
| 工作流程 | run | 結果 |
|---|---|---|
| Chunk retry gate | 51139570365 | 通過 |
| P3 compat＋login | 51139570363 | 通過（compat 8/8、login） |
| three-map playthrough（單機＋多人） | 51139570344 | 通過 |
| Multiplayer Stage 8 | 51139570931 | 通過（server、game、兩組穩定性、pages-c-migration） |
| Stage 7.5 CombatFx | 51139570343 | 通過（11 個步驟的 outcome 都是 success；約 137 分鐘） |

- P3 compat「走進南門」8 組都走到（11～31 秒）。報告裡有每組的起點與繞行點：`fe-new_srv-old_webkit` 從石階上 (10.87, 18.83) 出發，沿 (9, 0) → (9, −3.5) → (0, −34.5) → 南門走到。**這次沒有任何一組從高台 (13.6, 23.1) 出發**（出生點不同），所以「高台起點」這個失敗情境在 CI 上沒有重現也沒有直接驗證到——依據是單元測試的模擬。Chromium 有 2 組用了 1 次側移（低幀率下 3 秒沒進展），仍然走到。
- 三地圖多人 E2E（51139570344）：
  - 合作打倒 M008：**兩個瀏覽器都驗證到**（兩人各 +55 經驗）；Chromium 是第一次驗證到（139 秒）。單次通過，繼續追蹤。
  - 冷卻還原（斷線重連）：WebKit **第一次驗證到**——斷線 663 ms 後 welcome（resumed），冷卻結束時間與施放時相同、遮罩剩 0.68 秒。Chromium **沒有驗證**：頁面太慢，重連回來花了 6.2 秒，冷卻已結束（列為略過，不算通過）。
  - **新發現的副作用（我這一輪的修改造成）**：Chromium 那一組在「打倒目標後再施放、重新整理」時，目標已經重生，A 在重新載入期間被打倒回村，測試等了 424 秒才繼續（之後的死亡回村檢查走「戰鬥中被打倒」那條既有的路，全部通過）。冷卻早就結束，這個檢查本來就驗證不到。修正（`2006e72`，**還沒有在 CI 跑過**）：前面量到這台機器重新載入垃圾場超過 3 秒，就不施放、不重新載入，記為沒有驗證。
- Stage 7.5 洛恩巡走：8 組合格；其中第 2 組用到上一輪加的「量下一段步行」（2 段，穩定值 0.968）——這條修正路徑第一次在 CI 上被用到並合格。單次，繼續追蹤。
- 沒有出現：mp-e2e「遠端移動沒有瞬移」、重複登入逾時。

### D. 9.4a 裝備規則層（`e859625`、`9c0b1a7`）——本機
- 單元測試 687 通過／1 失敗（`starwish-toon-class`，本機沒有 Babylon，與本輪無關）；新增 `stage94-equipment.test.ts` 11 項、`village-route.test.ts` 6 項。tsc 錯誤數 446（與修改前相同，皆為本機缺套件）。
- 這一段是純邏輯，還沒有被遊戲或伺服器引用；**沒有跑 CI**（`integration/stage9-route` 是 `65b0271`，不含這些 commit）。
- 我自己寫的測試第一次有 1 項不合格：「一整套讓攻擊提高 9～19%」的上限寫成 0.19，實際 Lv.20 是 19.05%。這是我先寫範圍、後算數字造成的；改成實際數字（9.1～19.0%）並把上限寫成 0.195。裝備數值沒有為了測試而改。
- 模擬（`tools/sim/equipment-sim.ts`）的發現：一整套都鑑定過，打同級一般怪每隻只損失 3～4% 生命（沒穿 11～15%）。主要來自已定案的詞條數值。寫在 GDD §裝備，9.4b 接戰鬥前處理；現在的遊戲數值沒有變。

### E. 部署
- 五個 integration 工作流程都通過 → 依規則部署 `65b0271`（就是 CI 測過的那個 commit；之後的 9.4a 等 commit 不在預覽裡）。
- 備份：`backup/gh-pages-stage9-pre-4` → `5965c7c`（部署前的 gh-pages）。
- `git push origin 65b0271:refs/heads/feature/render-stage9`：`633e8f6..65b0271` fast-forward，沒有 force。
- CI & Deploy run 51168857794：型別檢查、單元測試、建置、Stage 5.6 E2E、村莊 E2E、地圖 E2E 通過 → 「Deploy preview」完成。gh-pages `5965c7c` → `0de3214`：只有 `preview-stage9/` 改變，`shared-assets/` 只有 `index.json` 的 `updatedAt` 時間不同（169 個檔案內容相同）；其他預覽資料夾（含 `preview-stage88-p2r2`、`preview-stage88-p3`）的內容雜湊完全相同。`preview-stage9/preview.json` 的 commit 是 `65b0271`。
- 公開網址閘門（真實公開網址；WebKit 的 iPhone 模擬與 Chromium，**不是 iPhone 實機**）：記錄檔 `PASS 5/5 組`（單機高畫質橫式、多人高畫質橫式／直式、多人中畫質橫式、多人 Chromium）。
- 整個工作（含 HUD 版面與舊版 E2E）結束：**success**（2026-12-23 06:43 台北）；「Fail job if browser tests failed」被略過＝沒有不合格。全部是第一次結果，沒有重跑。→ 9.3 部署結案（實機未驗收）。

### F. 沒有驗證的項目
- iPhone 實機：本輪全部沒有驗收（9.1、9.2、9.3 的項目都在等）。
- 還沒有 CI 結果：`2006e72`（三地圖多人 E2E 略過條件）、`d123e15`（Stage 7.5 工作流程拆成三個工作）、9.4a 的單元測試。本輪結束前推到 `integration/stage9-equip`（`8bdd3ad`），五個工作流程已開始（Stage 7.5 的三個工作都有啟動）；結果下一輪看。
- 冷卻還原在 Chromium、重新整理頁面版本在兩個瀏覽器都沒有驗證到（伺服器測試 `cooldown-sync.test.ts` 有驗證伺服器這一段）。
- 多人模式的藥水沒有瀏覽器 E2E（9.3x）。
- Render 伺服器仍是舊版：公開多人預覽沒有藥水，9.1／9.2 的伺服器規則也不生效。

## 2026-12-22 14:21～（台北）｜第 3 輪：9.2 結案確認、9.3 藥水＋NPC 商店、9.2x-2／9.2x-3

### A. 上一輪留下的確認
- CI & Deploy run 50913703097（`feature/render-stage9`＝`633e8f6`）：**通過**（含最後的舊版 E2E）。`/preview-stage9/` 當時＝`633e8f6`，9.2 結案（實機未驗收）。

### B. 9.3 本機（純邏輯）
- 單元測試 670 通過／1 失敗（`starwish-toon-class`，本機沒有 Babylon，與本輪無關）；新增 `stage93-consumables.test.ts` 17 項全部通過（設定、單機購買與使用、存檔、商會服務、伺服器資料層記憶體版、伺服器指令層）。
- tsc 錯誤數 446（與修改前相同，皆為本機缺套件）。伺服器端的型別檢查本機不能跑，由 CI 驗證。
- 藥水鍵位置：只用靜態樣式模擬（不是遊戲畫面、不是 iPhone）量過 844×390、667×375 不重疊；直向 390、360 寬原本和搖桿區間距不足 4px → 直向把藥水鍵往技1 靠近（間距 6px）後不重疊。寬度 < 360 的直向畫面沒有處理（遊戲以橫式為主）。

### C. 第一次 CI：`integration/stage9-shop`（`e923d54`）——全部是第一次結果，沒有重跑
- 通過：Chunk retry gate（50992760790）、P3 compat＋login（50992760885）、Multiplayer Stage 8 的 server（含新的 `shop.test.ts` 3 項、PostgreSQL 新增的商店測試——都是第一次執行就通過）、jy40x15、field20x30、pages-c-migration、three-map 的 server-resume、mp-threemap chromium 22/22、webkit 22/22。
- **失敗 1**：three-map playthrough（50992760839）chromium／male、webkit／female 各 29/30——「星願商會（Stage 9.3）」這一項。
  - 根因：**測試案例寫錯**。我用「再買 99 瓶」當金幣不足的案例，但那時已經有 3 瓶，3＋99 超過持有上限 99；規格（單元測試定義的檢查順序）是先回「持有上限」。遊戲回的是正確的結果。
  - 修正（`3b2062e`）：拆成兩個案例分別精確比對——買 8 瓶（80 金幣 > 70）→ 金幣不足；買 99 瓶 → 「已經到持有上限。」；中瓶 → 「等級不足，還不能購買。」。不是放寬：原本一個條件變成三個精確條件。
  - 同一次執行裡其他三項藥水檢查都通過（兩個瀏覽器）：村莊買的 3 瓶帶到原野、藥水鍵顯示 3；生命已滿不能用；生命 30 使用 → 90、剩 2 瓶、冷卻 20 秒、冷卻中不能用；藥水鍵 53×53、在畫面內、和其他 HUD 元件不重疊（852×393 視窗，CI，不是 iPhone）。
- **失敗 2**：Multiplayer Stage 8／game（50992760908）：mp-e2e 五組中的 n75 WebKit 55/56——「遠端移動沒有瞬移」：兩次取樣相隔 0.152 秒、A 在 B 畫面上的位移 1.873 m（換算 12.3 m/s，門檻 10）。
  - 這一項在星芽村量 B 畫面上 A 的位置，和 9.3 的修改（商店、藥水、戰鬥地圖的 HUD）沒有共用程式。
  - **根因未定**。推測是 B 的畫面一格跨了 0.3 秒以上（CI 的 WebKit 常只有 2～6 FPS），位置一格跳 1.9 m，但取樣時間是測試端的時間 → 換算速度被放大；**沒有畫格資料可以證實**。
  - 處理：判定不變；取樣時多記錄 B 頁面的畫格計數與頁面時間（`run-mp-e2e.mjs`），下次出現時判定。**未修復**，列入追蹤表 D 區。
  - 第二次 CI（`3b2062e`）同一個工作通過（五組都通過）——單次沒有重現，不算已解決。
- Stage 7.5 CombatFx（50992760783）：**被工作時間上限取消**（180 分鐘；停在最後一步「單機三地圖 E2E」，前面的步驟都通過）。這個工作上一輪跑 159 分鐘，本輪同時有三組 CI 在跑、每一步慢 10～25%。不是測試失敗，但也沒有完整結果。處理：時間上限 180 → 240 分鐘（只改工作的上限，測試內容與判定不變）；拆成兩個工作列入 TASK_QUEUE。（就算沒被取消，最後一步也會因為「失敗 1」的同一個原因不合格。）

### D. 第二次 CI：`integration/stage9-shop2`（`3b2062e`＝`e923d54` 的遊戲程式＋修正後的測試）——第一次結果
- 通過：Chunk retry gate（50998754039）、P3 compat＋login（50998753994）、Multiplayer Stage 8（50998754009：server、game、pages-c-migration、兩組 stability）、three-map playthrough（50998753998：playthrough 兩組 **30/30**、mp-threemap 兩組 22/22、server-resume）。
- **失敗 3**：Stage 7.5 CombatFx（50998754046）的 Village full E2E：8 組中 1 組（chromium 第 5 組）「洛恩巡走：播放速度 0.25～1.25 倍」不合格（0.2）。其餘步驟都通過（world E2E 兩個瀏覽器各 396/396、單機三地圖 30/30 兩組）。
  - 這是追蹤表 D 區既有的偶發項目（之前 3 次），和 9.3 的修改無關。**這一次由資料找到根因**：取樣剛好從一段步行的尾端開始——開始時播放速度 0.865（已在減速），走 0.52 m 後最後一個 Walk 取樣是 0.2（下限），位置 (-9.98, -4.13) 正好是巡邏站點（方位 247.5°、半徑 10.8）；其他組都是從這類站點以 0.2 起步加速到約 1.0。也就是洛恩正在減速進站，播放速度跟著實際速度下降是**正確行為**，這一段沒有穩定步行可以量。
  - 修正（`505924d`，判定條件 0.25～1.25 不變）：一段步行還沒量到穩定步行就進站 → 等下一段步行重新量（最多 3 段）；仍在步行卻 12 秒都沒有到穩定速度 → 不重量、直接判定。**還沒有 CI 驗證**（`integration/stage9-shop3` 執行中）。

### E. 9.2x-3 三地圖多人 E2E「合作打倒 M008」
- 本輪加的診斷（`coopTrace`）找到兩個根因，都是測試流程，不是伺服器錯誤：
  1. run 50992760839 webkit：先到的人在目標旁邊站著等另一位約 20 秒（測試規定兩人都到才開打），期間被 3 隻 M008 圍攻，Lv.11 生命 300 → 0。修正（`063e1a9`）：離目標 9～14 m（M008 仇恨範圍 7 m 之外）先等落後的人。
  2. run 50998753998 chromium：兩人同時到、都在射程內，54 秒只打掉 324 生命（每秒約 6）——攻擊是測試驅動迴圈每一圈按一下，CI 一圈 2.5～5 秒；怪物照伺服器實際時間攻擊。修正（`1e7e91a`）：頁面內每 150 ms 按一次攻擊（等於按住攻擊鍵；攻擊間隔仍由遊戲與伺服器決定），目標倒下就停。
- 第三次執行 `integration/stage9-coop2`（`1e7e91a`，run 51003460904）：
  - **webkit 23/23：合作打倒 M008 第一次驗證到**（兩人各 +55 經驗；77.8 秒；過程中 B 被打倒但已造成傷害）。
  - chromium 22/22 但合作仍是「未驗證」：A 被打倒、連續攻擊沒有啟動。第三個原因：測試在合作戰鬥中途讓 A「施放技能後立刻重新整理頁面」（技能冷卻還原的檢查），CI 上重新載入要 30 秒，A 在怪物旁邊離線期間被打倒。**還沒修**（要把冷卻還原檢查移到打倒目標之後），列入 TASK_QUEUE。
- 結論：9.2x-3 部分解決（webkit 驗證到 1 次；chromium 還沒有）。不標記為已解決。

### D2. `integration/stage9-coop2`（`1e7e91a`）其他工作流程
- Chunk retry gate（51003460682）、P3 compat＋login（51003460743）、three-map playthrough（51003460904）、Multiplayer Stage 8（51003460739，五個工作都通過；「遠端移動沒有瞬移」五組通過）：通過。
- Stage 7.5（51003460756）：我自己取消（同樣的遊戲程式、已被 `integration/stage9-shop3` 取代，讓出執行資源）。另外 `integration/stage9-coopfix`（`063e1a9`）的 4 個執行也是我自己取消的（被 shop2 取代）；Chunk retry gate（50997420509）在取消前已通過。沒有取消任何別人的執行。

### F. 部署：**本輪沒有部署**
- 規則是 integration CI 通過後才推預覽。`3b2062e` 的五個工作流程 4 個通過、Stage 7.5 有 1 項不合格（失敗 3，既有的偶發項目，這次找到根因）→ 不算通過，所以沒有推 `feature/render-stage9`，也沒有建新的 gh-pages 備份。
- `/preview-stage9/` 仍是 `633e8f6`（9.1＋9.2，沒有藥水）。
- 第三次 CI：`integration/stage9-shop3`（`505924d`＝`e923d54` 的遊戲程式＋本輪所有測試修正＋Stage 7.5 時間上限）已推上去，寫這份報告時剛開始跑（約 3 小時）。五個工作流程都通過 → 下一輪備份 gh-pages 後部署 `505924d`。

### G. 沒有驗證的項目
- iPhone 實機：本輪全部沒有驗收（藥水鍵的位置與手感、商會購買流程、9.1／9.2 的項目都還在等）。
- 多人模式的藥水在瀏覽器裡沒有 E2E（伺服器端由 `shop.test.ts` 用真正的伺服器＋NetClient 機器人驗證；商會的多人服務由單元測試驗證）。列入 TASK_QUEUE。
- Render 伺服器仍是舊版：公開多人預覽**沒有藥水**（前端偵測到伺服器沒有 `shop` 功能就不顯示）。
- 9.2x-1 重複登入逾時：本輪三次執行都沒有重現，沒有診斷資料；根因仍未定。

## 2026-12-22 03:40～06:30（台北）｜第 2 輪：9.1 收尾＋9.2a／b／c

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
- 寫這一節時只有本機純邏輯測試結果（上面的 653 項已包含新增的 17 項）；CI 結果見 D2。
- 因規格改變而修改的 E2E 檢查：
  1. `run-playthrough-e2e.mjs`：「垃圾場不掉落」→「垃圾場只掉金幣（M008：18～26）並入帳、背包不變」。
  2. `run-world-e2e.mjs`：金幣範圍由「全部 3～8」改為依來源怪物的範圍（其他原野怪物現在也掉金幣）。
  3. `run-mp-threemap-e2e.mjs`：死亡回村的經驗改為依 9.2c 計算（Lv.11 用掛鉤倒地會扣 5%）。

### D2. 第二次 CI：`integration/stage9-economy`（`633e8f6`）——全部是第一次結果，沒有重跑
- **五個工作流程全部通過**：Chunk retry gate（50882806837）、P3 compat＋login（50882806914，8/8 組＋登入矩陣）、Multiplayer Stage 8（50882806892：server、game、pages-c-migration、jy40x15、field20x30）、three-map playthrough（50882806937：playthrough、mp-threemap chromium 22/22／webkit 20/20、server-resume）、Stage 7.5 CombatFx（50882806887）。
- 新的伺服器測試第一次在 CI 執行就通過：死亡懲罰（`combat.test.ts`）、垃圾場金幣掉落與只入帳一次、`dev_level` 掛鉤（`crossmap.test.ts`）。
- playthrough（單機三地圖）兩組 26/26：「原野打倒 3 隻」——Chromium 遊戲時間 22.3 秒／真實 52 秒；WebKit 遊戲時間 21.4 秒／真實 **194 秒**（約 9 倍慢）→ 上一次失敗的根因（真實時間上限）得到資料佐證。垃圾場 M008 掉 25 金幣並入帳（120 → 145）、背包不變。
- **仍然沒有驗證到**：mp-threemap「合作打倒 M008」兩個瀏覽器還是「未驗證」——角色已是 Lv.11（生命 300），仍有一人在合作中被打倒回村。`dev_level` 掛鉤本身有作用（兩人都是 Lv.11／300），但沒有解決這個項目。原因未定（推測：CI 前端很慢，兩人在怪物群裡站太久；未證實）。伺服器端的合作經驗、金幣由 `crossmap.test.ts` 驗證。列入 TASK_QUEUE 9.2x-3。
- 重複登入新分頁這一次兩個瀏覽器都正常就緒（上一次 WebKit 逾時的問題沒有重現，也沒有得到診斷資料）→ **根因仍未定**，不算已解決。
- P3 compat 這一次 8/8 通過。另外用純邏輯重現了上一次卡住的原因（`tests/diag/village-walker-trap.ts`）：從高台 (13.6, 23.1) 直線走向南門，移動速度 3～4 m/s 時測試的走法會卡在 (14.5～16.0, 16.6～17.8) 的斜向邊緣來回（CI 停在 (14.63, 17.76)）；5 m/s 時 14.8 秒走到。也就是「測試用的直線走法＋斜向高台邊緣兩個方向都被擋（斷崖邊 0 移動帶）」，結果取決於時間點，**不是伺服器同步錯誤**。遊戲裡貼著斜向邊緣推搖桿會不動的手感問題仍在（追蹤項目），還沒有修。
- `integration/stage9-balance`（`6fbebfa`）的 Stage 7.5（50870968308）最後也通過（這一次 WebKit 在舊的時間上限內打完 3 隻，屬於時間邊緣）。

### D3. 部署
- gh-pages 備份：`backup/gh-pages-stage9-pre-3`（`09f2b51`）。
- `633e8f6` → `feature/render-stage9`（CI & Deploy run 50913703097）。
- 2026-12-22 07:30（台北）：型別檢查、單元測試、建置、Stage 5.6／6 的 E2E、**預覽部署、公開網址閘門、HUD 版面測試都通過**；gh-pages `5965c7c`（Pages 發布成功）。`/preview-stage9/` ＝ `633e8f6`。
- 還在跑：同一個工作流程最後的舊版 E2E（約 1 小時）。結果由下一輪記錄；失敗的話預覽已經是新版，要在那一輪註明並處理。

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
