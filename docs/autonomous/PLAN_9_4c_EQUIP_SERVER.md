# 9.4c 裝備伺服器權威——實作計畫（2026-12-24 寫；2026-12-25：七段的程式都已寫，CI 與預覽狀態看 RESUME_STATE）

目的：多人模式也有裝備（購買、鑑定、穿脫、掉落、出售），資料在伺服器；同一次 Render 更新一起帶上「坐下休息多人版」與「命中／暴擊／格擋詞條（伺服器）」。
規則與數值全部沿用單機已經在用的那一份（`src/economy/equipment.ts`、`src/config/equipment.json`、`src/core/combatRules.ts`、`src/game/rest.ts`），伺服器不另外寫一套。

## 現況（讀程式確認過）
- 伺服器的道具表 `items` 已經有 `attrs jsonb` 欄位（`multiplayer/db/schema.sql`）→ 詞條可以放這裡，**不需要改資料表結構**；`InventoryItem` 目前沒有把 `attrs` 讀出來。
- `CharacterRecord.equipment`（slot → 道具 uid）與 `CharacterStore.equip()` 已存在（Stage 8.x 的測試武器用）。
- 商店的做法可以照抄：`multiplayer/server/shop.ts`（檢查用單機同一組函式 → `CharacterStore.buyItem` 一個交易內扣款＋給物＋`requestId` 冪等）。
- 戰鬥能力：`FieldCombat.tuning(p)`＝`baseStatsForLevel(level)` → `combatTuningFromStats`；命中／暴擊／格擋用 `COMBAT_TEST_RULES` 的固定值（`FieldCombat.ts` 801、802、1092、1174 行附近）。
- 功能旗標：`multiplayer/server/build.ts` 的 `BASE_FEATURES`；前端用 `serverBuild.features.includes(...)` 決定要不要顯示（藥水就是這樣做的）。
- 本機不能跑 `multiplayer/tests`（需要 `ws`）→ 伺服器測試只能靠 CI；規則函式的單元測試本機可以跑。

## 分段（每段可以單獨進 CI）
1. **資料層**：`InventoryItem.attrs`（讀寫）；`CharacterStore` 新增
   - `buyEquip(characterId, requestId, defId, cost, bagMax)`：扣款＋給 1 件（不堆疊），同一個交易；
   - `appraiseEquip(characterId, requestId, uid, expectedVersion, cost, affix)`：扣款＋寫入詞條（`attrs.affix` 原本是空的才寫），同一個交易；
   - `sellEquip(characterId, requestId, uid, expectedVersion, price)`：道具標成 consumed＋入帳；
   - `grantEquip(characterId, requestId, defId, source)`：掉落撿取用（背包滿了回 `bag_full`，不給）。
   MemoryStore 與 PgStore 都要做；`pg.test.ts` 加案例（重送、金幣不足、版本不符、背包滿）。掉落／鑑定紀錄分開存（已定案）：**已選定**——PostgreSQL 用 `request_ledger.kind`＝`equip_drop`／`equip_appraise`（成功的那一筆結果帶 `log`），記憶體版用獨立的清單；讀取用 `listEquipLog(characterId, kind)`。
   - **進度（2026-12-24）**：這一段的程式已寫（`Store.ts`、`PgStore.ts`；`InventoryItem.attrs`、`buyEquip`／`grantEquip`／`appraiseEquip`／`sellEquip`／`listEquipLog`），還沒有任何指令呼叫它（伺服器行為沒有變）。共用的檢查在 `multiplayer/tests/equip-store-contract.ts`：記憶體版本機通過（`tests/unit/stage94c-equip-store.test.ts`）；PostgreSQL 版接在 `pg.test.ts`，**要等 CI 才知道結果**。
2. **指令**（`multiplayer/server/equip.ts`，照 `shop.ts` 的結構）：`eqshop`（目錄）、`eqbuy`、`eqappr`、`eqsell`、`eqwear`、`eqoff`。
   - 買、鑑定、賣：必須在星芽村、站在鐵匠巴爾克附近（`NPC_SPOTS` 的 `smith`＋互動半徑＋3 m）。
   - 鑑定的亂數在伺服器擲（`rollAffix`，和單機同一個函式）；客戶端送的數值一律忽略。
   - 穿：檢查等級、武器種類、欄位（`wearBlocked`）；穿脫後 `statsDirty`，生命上限變動時照單機的比例調整目前生命。
   - **進度（2026-12-24）**：規則層已寫——`multiplayer/server/equip.ts`（`EquipService`：目錄、買、鑑定、賣、穿、脫、`bonus()` 加成快取），測試 `tests/unit/stage94c-equip-service.test.ts`（記憶體版資料層，本機通過）。**還沒有接到 `GameServer` 的指令分派、沒有功能旗標、前端也還沒有**——伺服器的行為沒有變。寫測試時找到並修掉 1 個問題：賣出後重送同一個請求會回「沒有這件裝備」（道具已經不在）→ 改成先問資料層是不是重送。
   - 接指令時要處理：(a) 既有的 `equip` 指令（Stage 8.x 測試武器）和裝備欄 `weapon` 共用同一格——穿上正式武器會取代測試武器的 uid；脫下後 `GameServer` 961 行附近「沒有武器就發起始裝備」的邏輯會不會再發一次，要先看清楚；(b) 穿脫後生命上限變動時照單機的比例調整目前生命；(c) `trade.ts` 要擋掉 `attrs.eq` 的道具（已鑑定裝備能不能交易沒有定案）；(d) 指令名稱 `eqshop`／`eqbuy`／`eqappr`／`eqsell`／`eqwear`／`eqoff` 加進 `GameServer` 476 行的指令清單與 `protocol.ts`。
   - **進度（2026-12-24 晚）**：指令已接上——`GameServer` 分派 `eqshop／eqbuy／eqappr／eqsell／eqwear／eqoff`；背包訊息的裝備多帶 `eq`、`a`（詞條）；上面 (a)(c)(d) 已處理：舊的 `equip` 指令遇到正式裝備回 `use_eqwear`（原本可以繞過等級檢查）、裝備交易在資料層擋掉（`equip_not_tradable`，兩個版本）、`protocol.ts` 有說明。(a) 的後半（脫下正式武器後武器欄是空的；下次登入會重新裝上測試武器）目前沒有影響——外觀與技能看的是角色外觀的武器種類。測試 `multiplayer/tests/equip.test.ts`（真正的伺服器＋機器人）。
3. **戰鬥**：`FieldCombat.tuning(p)` 改成 `baseStatsForLevel` → `applyEquipment`（從玩家身上的裝備快取算，穿脫時更新快取，不在每一下攻擊讀資料庫）；命中／暴擊／格擋改用 `combatRates(bonus)`＋`rollAttack`／`rollBlock`（判定順序本來就一樣）。Boss 招式的 `blockable` 照舊。
   - **進度（2026-12-24 晚）**：已做——`PlayerCombatState.equip`（登入時從資料庫算、穿脫鑑定後更新）；`FieldCombat.tuning()` 用 `applyEquipment`；命中／暴擊／格擋用 `combatRates`（沒有裝備時數值與亂數消耗順序和原本完全相同）；生命上限含裝備，穿脫時目前生命依比例調整（`applyEquipBonus`）。**還沒有功能旗標**（掉落與前端做完才加 `equip`）。本機用已安裝的 `ws` 跑過：equip 4/4（連跑 3 次）、combat 19、junkyard 11、integration 12、crossmap 6、shop 3、trade 4 等都通過；PostgreSQL 的部分本機不能跑。
4. **掉落**：`FieldCombat` 打倒怪物時用 `rollEquipDrop`（獨立亂數）；掉落物帶 `eq` 欄位，歸屬規則沿用現有的（傷害最高的人 30 秒內獨佔）；撿取走 `grantEquip`，背包滿了留在地上。
   - **進度（2026-12-24 晚）**：伺服器端已做，**預設關閉**（`ServerOptions.equipDrops`／環境變數 `MP_EQUIP_DROPS=1`）——前端還沒有裝備畫面，舊前端也不認得這種掉落物；前端做完、發 `equip` 旗標時改成預設開啟。開啟時：`rollEquipDrop`（獨立亂數）、掉落事件多帶 `eq: 1`、撿取走 `grantEquip`（背包滿了回 `bag_full`、留在地上）、歸屬規則沿用。正式垃圾場也會掉（那張地圖的道具掉落表就是裝備）。測試在 `equip.test.ts` 第 5 項（用找出來的戰鬥種子讓第一隻怪必掉）。
5. **前端**：`MpWorld` 加裝備服務（和 `mpGuildService` 類似）；`WorldSession.equipActive` 在伺服器有 `equip` 旗標時為 true，`statsBeforePets()` 用伺服器回來的裝備；鐵匠鋪視窗與背包的裝備區改成吃同一個介面（單機＝`LocalEquipment`、多人＝伺服器）。伺服器沒有 `equip` 旗標（舊的 Render）→ 維持現在的「多人模式尚未開放」。
   - **進度（2026-12-25）**：已做（`3c35b37`）——`src/economy/equipUi.ts`（畫面用的介面；單機立刻有結果、多人等伺服器回覆）、`src/economy/mpEquipment.ts`（多人那一層：讀伺服器的背包訊息、送指令、失敗原因的文字）；鐵匠鋪視窗與背包選單改吃這個介面（單機的行為不變）；`WorldSession.equipActive` 在多人模式看伺服器的 `equip` 旗標，`statsBeforePets()` 用伺服器的等級與裝備；只有單機才做的事（本機掉落、本機的命中／暴擊／格擋）改看 `WorldSession.localEquip`。掉落物：淡藍色方塊、撿到與背包滿了的提示。伺服器發 `equip`、`rest` 旗標；掉落改成預設開啟（`MP_EQUIP_DROPS=0` 可以關）。
6. **坐下休息多人版**：指令 `rest`（開／關）＋旗標 `rest`；伺服器用 `src/game/rest.ts` 的同一個狀態機回血；移動、施放、受傷、格擋都會站起來；`ps` 帶坐下旗標，其他玩家看到坐姿。
   - **進度（2026-12-24 晚）**：伺服器端已做——指令 `rest { on }`（失敗原因和單機相同：`down`／`busy`／`combat`）、`ServerPlayer.rest`（同一個 `RestState`）、`Room.step` 每個 tick 結算回血與「移動／出手／施放／倒地／離線就站起來」、被打（含格擋）站起來並進入 3 秒戰鬥時間、換房間時重設、自己的狀態在 `snap.ps` 第 10 項（舊前端不讀）。村莊也可以坐。**還沒做**：功能旗標 `rest`、其他玩家看到坐姿（要動玩家快照或固定資料，和前端一起做）、前端的坐下鍵接多人。測試 `multiplayer/tests/rest.test.ts`（2 項，本機連跑通過）。
   - **進度（2026-12-25）**：前端已做（`3c35b37`）——村莊用原本的「坐下」鍵；戰鬥地圖多一顆「坐下」鍵（藥水鍵正上方；那裡技3 是技能鍵）；坐姿與按鈕文字跟著伺服器的狀態。其他玩家：玩家狀態的動畫代碼多一個值 `ANIM.Sit`（6；舊前端不認得 → 當成站著不動）→ 名牌「（休息中）」＋同一個程式坐姿（第一次有人坐下才建立；只有坐著的期間才有每幀的處理）。
7. **測試**：`multiplayer/tests/equip.test.ts`（真正的伺服器＋機器人：買、重送、太遠、鑑定只能一次、穿上後傷害變高、格擋詞條生效、掉落歸屬、背包滿）；`rest.test.ts`（伺服器）；三地圖多人 E2E 加一段「村莊買一把劍 → 穿上 → 垃圾場傷害變高」。

## 不做（這一段）
- 強化 +1～+10（`enhance.json` 還是 null；成功率、材料、失敗處理要先設計）。
- 玩家之間交易裝備（`trade` 已有原子交易，但已鑑定裝備能不能交易沒有定案 → 先不開放，列入「等使用者」）。
- 把單機存檔的裝備搬到伺服器（兩邊各自獨立；單機存檔是本機測試資料）。

## 風險
- 一次 Render 更新帶三樣東西（裝備、坐下、詞條）：每一段都用功能旗標，前端看到旗標才開；任何一段有問題可以先不發那個旗標。
- 多人模式一有裝備，一般怪的壓力會下降（GDD §裝備的模擬表）；精英／Boss 專屬機制要排在這之後不久。
- 舊前端（P2-R2、P3 預覽）連到新伺服器：不認得新指令與新的掉落欄位 → 掉落事件的新欄位只能是「多出來的欄位」，不能改既有欄位的意思。

## 第 7 段的進度（2026-12-25）
- `tests/unit/stage94c-mp-equipment.test.ts`（6 項）：伺服器背包 → 畫面資料的整理規則、商品清單、指令內容與請求編號、失敗文字、逾時重送。
- `multiplayer/tests/equip-client.test.ts`（2 項）：前端那一層接真正的伺服器（買、鑑定、穿、能力和伺服器一致、脫、賣）；其他玩家看到 `ANIM.Sit`。
- 三地圖多人 E2E：4b（坐下鍵 → 自己坐下 → 另一位玩家的畫面看到坐姿與名牌 → 移動站起來）、6b（村莊走到鐵匠 → 買披風 → 穿上 → 伺服器的生命上限 +15 → 重新整理後還穿著）。原計畫寫「買劍 → 傷害變高」：測試角色只有 100 金幣，劍要 150，改成買得起、而且效果能直接從伺服器數值看到的披風。
- 還沒有在瀏覽器裡測：多人的鑑定與出售（伺服器測試與前端層測試有）、多人模式實際打怪掉裝備（伺服器測試有）、背包滿了的提示。

## 補測（2026-12-25 下午，第 8 輪）
- 伺服器 E2E 掛鉤 `dev_eq`（`gold`／`drop`／`fill`／`force`；只有測試伺服器有效）＋ `multiplayer/tests/equip-hooks.test.ts`。
- 三地圖多人 E2E：4c（遠距離模型的坐姿）、5b（地上的裝備：出現、撿取、背包滿、騰出空位後撿起）、合作目標必掉（實際打怪 → 掉落 → 撿取）、6c（鑑定只能一次、出售、穿著的不能賣）。CI 結果見 QA_REPORT 第 8 輪。
