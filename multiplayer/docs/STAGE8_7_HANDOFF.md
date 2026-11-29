# Stage 8.7 交接：星廢垃圾場多人怪物與 Boss 同步（Claude D → Claude A、C、B）

作者：Claude D　日期：2026-11-29
分支：`integration/multiplayer-stage8-7`，從 8.6R `12400350` 開出。
參考：C 的 `docs/monsters/CLAUDE_C_DELIVERY_M008-M014.md`（`assets/monster-rigs-m008-m014` `03cef4d`）、V1.1 `assets/monster-m014-coreblast` `90878cd`、特效 `feature/combat-vfx-m014-coreblast` `b179efc`；A 的 `claude/Starwish_Stage8_7_Handoff_ClaudeA_to_ClaudeD_C.md`。

> **所有戰鬥數值都是測試參數**（`multiplayer/server/junkyard/junkyardTest.ts`）：血量、攻擊、防禦、速度、距離、冷卻、重生時間、經驗、精英倍率、Boss 技能傷害與輪替。每隻怪物都標成 `testOnly`、`provisional`。
> 沒有改 A 的 `monsterRules.ts`、`MONSTER_DEFINITIONS`、`RIGGED_MONSTERS`，也沒有改任何正式數值檔。
> 動作資料（動作長度、命中時間、移動速度、碰撞半徑、Boss 範圍）來自 C 的 GLB。CI 會直接讀 C 的分支逐項比對（263 項）。

## 1. 測試場景 jytest（給 B：正式地圖完成後換掉）

| 項目 | 內容 |
|---|---|
| 地形 | 80 × 80 m 平地，有 3 塊測試岩石（`multiplayer/shared/junkyardArena.ts`）。不是正式地圖 |
| 進入條件 | 伺服器同時開啟 `dev` 和 `junkyardTest`（環境變數 `MP_DEV=1`、`MP_JUNKYARD_TEST=1`），並在 hello 帶 `devMap: "jytest"`。正式伺服器不開 |
| 資料隔離 | 位置、經驗不寫入存檔；不掉落道具或金幣；PostgreSQL 讀到 jytest 一律當成村莊 |
| 倒地 | 在場景出生點復活，不送回村莊 |
| 出生點 | 依規格書分區測試配置：山丘 M008～M010、回收區 M011～M012、工廠 M013、熔煉場 M014。共 10 隻 |
| 遊戲畫面 | 客戶端沒有 jytest 場景。`MpWorld` 不會把 jytest 交給遊戲畫面 |

**B 的正式地圖完成後，D 要做的事：**
- 把 `shared/maps.ts` 的 `junkyardTestAuthority` 換成 B 的地形和碰撞；
- 把 `JY_SPAWNS` 換成 B 的出生區；
- 地圖代碼由 A 決定。

## 2. 給 A：多人接入

### 2.1 怪物資料

完整同步時，`monMeta` 會多送三個欄位：`[nid, instanceId, monsterId, maxHp, level, element, rank]`。星芽原野的怪物維持原本的 4 個欄位，舊客戶端不受影響。

`NetClient.monsters()` 新增選填欄位：`level`、`element`（water／fire／wood／light／dark）、`rank`（normal／elite／boss）。

動作狀態和 M002～M007 相同：`idle`／`move`／`attack`／`hit`／`death`／`dead`／`respawn`。命中時間照 C 的動作檔。

### 2.2 屬性判定介面（`server/combat/elements.ts`）

- 伺服器每次結算傷害都會呼叫 `ElementRules.resolve(攻擊屬性, 防禦屬性)`，得到倍率和克制關係。
- **預設規則 `NEUTRAL_ELEMENT_RULES`：倍率一律 1.0**，現有傷害完全不變，也不送 `el`。
- 測試相剋表 `TEST_ELEMENT_RULES` 只在伺服器設定 `elementRules: "test"` 時使用，數值是測試值：
  - 水剋火、火剋木、木剋水：克制 ×1.25、被克制 ×0.8；
  - 光、暗互剋：×1.25。
- 命中事件新增 `el`：1 代表攻擊方克制，-1 代表被克制，無關時不送。`hit`（玩家打怪）和 `mh`（怪打玩家）都有。客戶端可以拿來選特效顏色或顯示提示，但不能拿來算傷害。
- 玩家目前沒有屬性（`none`），客戶端不能送屬性。
- **請 A 提供：** 正式相剋表和倍率；玩家或技能的屬性來源。給了之後，D 新增一個 `ElementRules` 實作替換即可，判定流程不用改。

### 2.3 M013 精英

使用者指定 M013 為 Lv19 暗屬性精英，所以 `rank` 設為 `elite`。

測試值：一般怪的 3 倍血量（1200）、1.5 倍攻擊（30）。

精英的光環、名牌、體型放大由 A 決定。**請 A 提供正式的精英數值與規則。**

### 2.4 M014 Boss 範圍技能事件

伺服器在攻擊**開始**的那一格廣播一次 `boss` 事件。之後的命中、取消、結束都由伺服器決定。

```
boss    { bc, m, s, st, x, z, y, r, sh, cx, cz, rad, ang?, tf, tu, hs[], dur }
bhit    { bc, m, i, n }               第 i 段結算完成，打到 n 人
mh      { m, p, d, b, hp, bc, hi }    每位被打到的玩家（bc＝施放編號、hi＝第幾段）
bcancel { bc, m, why }                dead 死亡／interrupted 中斷／reset 脫戰；之後沒有命中
bend    { bc, m }                     正常結束
```

`boss` 事件的欄位：

| 欄位 | 意思 |
|---|---|
| `bc` | 施放編號 |
| `m` | 怪物 |
| `s` | 技能：`M014_Slam` 或 `M014_CoreBlast` |
| `st` | 開始的伺服器時間（毫秒） |
| `x`、`z` | Boss 原點（公分） |
| `y` | 朝向（毫弧度） |
| `r` | 播放倍率 × 1000 |
| `sh` | 形狀：1 圓、2 扇形 |
| `cx`、`cz` | 圓心或扇形頂點（公分） |
| `rad` | 半徑（公分） |
| `ang` | 扇形全角（度） |
| `tf`、`tu` | 危險範圍顯示的開始、結束時間（毫秒） |
| `hs` | 每段命中時間（毫秒） |
| `dur` | 結束時間（毫秒） |

| 技能 | 形狀 | 範圍（C 的建議值） | 預警 | 命中 | 結束 | 傷害（測試值） |
|---|---|---|---|---|---|---|
| 重拳震地 `M014_Slam`（V1 `Attack`） | 圓 | 中心在 Boss 前方 0.83 m，半徑 4.1 m | 0.15～1.35 s | 1.35 s | 2.6 s | 55 |
| 魔導核心噴射 `M014_CoreBlast`（V1.1 `AttackCoreBlast`） | 扇形 | 頂點在前方 1.24 m，半徑 9 m，全角 50° | 0.20～1.60 s | 1.65、1.90、2.15 s | 3.0 s | 每段 22 |

判定規則：
- 開始時鎖定 Boss 的原點和朝向。危險範圍就是判定範圍，Boss 之後轉身不會改變範圍。
- 每段命中時，用**當下**玩家的伺服器位置判定。
  - 圓形：玩家身體外緣碰到圓就算。
  - 扇形：C 的 `inCone`，`shared/bossGeometry.ts` 是同一個公式，2000 點比對一致。
- 只判定在線、沒有倒地的玩家（和怪物選目標的規則相同）。
- 測試設定：不可格擋；每 3 次攻擊中第 3 次用魔導核心噴射。
- Boss 的攻擊一律走範圍技能，不走一般單體攻擊。

**客戶端：**
- `NetClient.bossCastsActive()` 回傳進行中的技能，其中 `startedAgoS` 代表已經過了幾秒。
- A 可以直接接 C 的 `CombatFx.monsterAttack()`／`zone("bossWarning")`（重拳），或 `bossSkill(BOSS_SKILL_FX.M014_CoreBlast, …, { startedAgo, radius, angleDeg })`（噴射）。
- 半徑和角度請用事件裡的值，不要用客戶端常數。
- 收到 `bcancel` 時呼叫 C 回傳的 `cancel()`。
- 被打到的數字和鏡頭震動，看 `mh` 是否 `p === 自己`。
- 晚加入或重連的玩家：完整同步會補送進行中的 `boss` 事件（同一個 `bc`、同一個 `st`），用 `bc` 去重。
- `NetClient` 有安全網：結束事件遺失時，超過技能時間 2 秒會自動移除。

**動作狀態：** 伺服器的攻擊狀態長度用兩招中較長的 3.0 s，這樣魔導核心噴射播得完。重拳震地的動作在 2.6 s 播完後停在待機姿勢。客戶端選哪段動作，請看 `boss.s`。

**請 A 決定：**
- 兩招的正式傷害、範圍、輪替、冷卻；
- 是否可以格擋；
- 是否採用 V1.1。

### 2.5 怪物移動

- 測試場景裡，怪物的移動用 `FieldTerrainQuery.clampMove` 限制，不會穿過岩石和場景邊界。
- 星芽原野維持原本的行為，沒有改。
- 怪物與玩家之間不互相阻擋（和 8.6R 相同）。

### 2.6 技能冷卻（回覆 A 8.7 交接 §2.9）

自己的 `cast` 事件新增 `cd`：這次施放的冷卻長度，單位毫秒，從 `cast.st` 起算，數值由伺服器決定。A 的技能列冷卻遮罩可以直接用這個值。

普通攻擊的間隔原本就在 `cast.dur`。

## 3. 給 C

- 動作資料、Boss 預警時間、扇形、`skillTimeline` 的命中時間都和 C 的交付一致。CI 會直接比對 C 的三個分支，只讀不改。
- 伺服器的 `boss` 事件已經包含 C 文件 §10 的 `BossSkillStart` 需要的資料：`monsterId`→`m`（怪物編號）、`skill`→`s`、`startTime`→`st`、`origin`→`x`／`z`、`yaw`→`y`、`rate`→`r`、`radius`→`rad`、`angleDeg`→`ang`。
- **請 C 確認：** 重拳震地的圓形預警，伺服器也送了 `tf`／`tu`／`cx`／`cz`／`rad`。`monsterAttack()` 的 telegraph 能不能改成吃伺服器給的半徑與中心？目前 C 的配方裡是固定的 4.1 m、0.83 m。

## 4. 8.6R 待追蹤事項

### 重連後 A 看不到 B 恢復

- CI 失敗紀錄：8.6R 最後一次執行 `46179769059`，以及 A 的候選分支 `46191169818`，都是 Chromium 預設流程。
- 失敗時的資料：
  - A 看得到 B，但 `link` 一直是 0；
  - B 的 `lastResyncMs` 是 0，表示重連後 600 ms 內沒有收到完整同步；
  - 兩邊在同一個房間。
- 推測方向：伺服器在那段時間認為 B 不在線，或判定時 B 其實還沒完成這一次重連。舊的等待條件 `reconnects >= 1` 可能被之前的計數提前滿足。**原因未確定。**
- 8.7 的處理：
  - 等待條件改成「這一次」的重連（`reconnects > 斷線前`）。
  - 判定時間點維持重連後 600 ms，門檻沒有放寬。
  - 失敗時多記錄：B 的連線狀態、ws `readyState`、`awaitingResync`、`noReconnect`；伺服器看到的 B（`connected`、稽核紀錄）；接下來 5 秒內 B 是否恢復、何時恢復。
  - 結果放在 `samples.reconnectTrace`。
- **持續追蹤，不算已解決。**

### 245 ms 偶發延遲

伺服器 `/metrics` 新增：
- `slowTicks`：超過 40 ms 的 tick，記錄各階段耗時（每個房間的 step、broadcast）、前後 1 秒內的 GC、和上一個 tick 的間隔；
- `loopDelayMs`：事件迴圈延遲（p50、p99、max）；
- `gcRecent`：最近的 GC 統計。

壓力測試報告會帶出這些資料。之後再出現時，就能分辨是程式本身、GC，還是主機被其他工作占用。本機到目前 0 筆慢 tick。**持續追蹤。**

## 5. 不在這次範圍

- iPhone 實機：未驗證。
- 遊戲畫面接入：由 A 排程。
- 正式垃圾場地圖：B 開發中。
- 正式數值：由 A 決定。
- Render 部署：未部署。
