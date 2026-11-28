# Stage 8.6R → Claude A 增量交接（多人伺服器對齊 Target Lock v1）

作者：Claude D　日期：2026-11-29
分支：`integration/multiplayer-stage8-6r`（從 8.6 候選版 `8f0137c` 開出；8.6 分支沒動）
對照規格：A 的 `claude/Starwish_Target_Lock_Spec_A_C_D.md` v1、`src/game/targetLock.ts` @ `integration/stage76-target-lock` `507b0df`；C 的 `CombatFx` @ `7aa1f74`。

本文件只列 **8.6 交接之後改了什麼**。8.6 的其他內容（事件去重、MP 測試值、技能位移）仍有效，見 `claude/Starwish_Stage8_6_TargetedCombat_ServerValidation_ClaudeD_to_ClaudeA.md`。

> 8.6 交接時 A 的規格還沒出來，伺服器先用了自己的錯誤代碼和失效處理。現在一律改成 A 的規格，**不保留第二套**。
> CI 新增一步：直接讀 A 分支的 `targetLock.ts`，逐項比對。A 之後改規格時，D 的 CI 會顯示不一致。

## 1. 錯誤代碼：改用 A 的四個

伺服器回應 `err` 用 A 的代碼。細部原因放在 `data.why`，只給除錯和測試看；畫面一律用 A 的 `TARGET_ERROR_TEXT`。

| 8.6 的代碼 | 8.6R 的 `err` | `data.why` |
|---|---|---|
| `need_target` | `no_target` | `no_target` |
| `wrong_target_type` | `invalid_target` | `ally_for_enemy_skill`、`self_for_enemy_skill`、`monster_for_ally_skill`、`monster_for_self_skill`、`ally_for_self_skill`、`self_not_allowed` |
| `bad_target`（同時帶 t 和 tp、格式錯） | `invalid_target` | `both_targets`、`bad_target_format` |
| `bad_target`（怪物不存在、已死亡） | `target_dead` | `monster_missing`、`monster_dead` |
| `target_not_here`、`target_offline`、`target_dead` | `target_dead` | `player_not_here`、`player_offline`、`player_down` |
| `out_of_range` | `out_of_range` | `out_of_range` |

不變的代碼（不是目標錯誤）：
- `skill_cooldown`、`no_mp`、`wrong_weapon`、`unknown_skill`
- `busy`、`down`、`cooldown`（普通攻擊）

驗證順序照 A §3：先檢查目標，再檢查冷卻和魔力。任何一項失敗，都不扣 MP、不進冷卻、不廣播施放。

普通攻擊 `atk` 也照同一個流程：
- 沒帶目標回 `no_target`。
- 目標已死亡回 `target_dead`（8.6 是 `bad_target`）。

## 2. 技能目標類型：改用 A 的 `DEMO_SKILL_TARGET_TYPE`

| 技能 | 類型 | 伺服器行為 |
|---|---|---|
| 三連斬、跳斬、蓄力 | `enemy_front` | 必須指定敵人；面向敵人出手；命中照技能形狀判定，可以波及附近其他敵人 |
| 魔法彈 | `enemy_single` | 必須指定敵人；**只結算指定目標**（A §6.4） |
| 星隕 | `enemy_area` | 必須指定敵人；**命中時**以目標的伺服器位置為中心（A §6.3） |
| 旋風斬 | `self_area` | **不需要目標**（8.6 原本必須有）；有鎖定敵人時面向它 |
| 普通攻擊 | `enemy_single` | 必須指定敵人 |

修改：8.6 的魔法彈命中範圍以目標為中心、半徑 1.1 m，會打到緊貼在旁邊的怪物。現在只打指定目標。

測試用輔助技能：
- `test_heal` 改為 `ally_single`、`allowSelf: true`。
- `test_guard` 改為 `self`，可以不帶目標。

## 3. 施放中目標失效：改照 A §7（不取消）

| 情況 | 8.6 | 8.6R（＝A §7） |
|---|---|---|
| 投射物放出前，目標死亡 | 取消（`cancel why=target_lost`） | **照常播完**：魔法彈落空；星隕落在目標最後的位置 |
| 投射物放出後，目標死亡 | 魔法彈消失；星隕落在最後位置 | 相同 |
| 目標死亡後又重生 | 沒有處理 | 重生後的怪物不算原本的目標，星隕落點不會跟過去。新怪物如果剛好站在落點範圍內，照「範圍內其他敵人」判定 |
| 治療生效時，目標離線、倒地、換地圖、走太遠 | 取消 | 效果落空（`heal` 帶 `ms=1`、`n=0`），MP 和冷卻照算 |
| 施放者倒地或離開地圖 | 中斷 | 相同（`cancel why=caster_down/caster_left`） |
| 施放者斷線（保留連線期間內） | 照常結算 | 相同（8.2 驗收過的規則） |

所以 `cancel` 事件現在只會在施放者倒地或離開地圖時出現。

**落空怎麼看：** `hit` 事件新增 `mr` 欄位，只在 `ms=1` 時出現。

| `mr` | 意思 | 畫面 |
|---|---|---|
| 1 | 命中判定沒中（命中率 95%） | 顯示 MISS |
| 2 | 目標失效，投射物落空 | 不顯示數字 |
| 3 | 近戰出手時目標已跑出距離（揮空） | 不顯示數字 |

`heal`／`buff` 帶 `ms=1` 時，`mr` 的意思：

| `mr` | 意思 |
|---|---|
| 1 | 目標不在同一張地圖 |
| 2 | 目標離線 |
| 3 | 目標倒地 |
| 4 | 目標超出距離 |

## 4. 施放事件帶作用中心（A §6.5）

`cast` 事件新增 `cx`、`cz`（公分），代表施放當下的作用中心：
- 星隕：目標位置
- 旋風斬：自己的位置
- 其他技能：目標位置

星隕最後以**命中時**目標的位置判定。所以 C 的流星外觀要在飛行中追同一個點，A 的規格 §5 已經這樣寫。

## 5. A 接多人模式要用的介面（`src/net/MpFieldCombat.ts`）

```ts
mpField.targetState(locked)          // A 的 TargetResolver.state() 多人版：{x, z, r, alive, present} 或 null
mpField.castLocked(skillId, locked)  // A 驗證通過後施放；self_area／self 技能 locked 可以是 null
mpField.attackLocked(locked)         // 普通攻擊
mpField.refOf(locked)                // LockedTarget → { t: 怪物 nid } 或 { tp: 玩家 pid }
```

多人模式的 id 對應（A §1「由 D 對應」）：

| `kind` | `id` 怎麼給 | 送出 |
|---|---|---|
| `enemy` | A 點選得到的怪物 instanceId（或 nid 字串） | `t` |
| `ally` | 玩家 pid 字串 | `tp` |
| `self` | `"self"` | `tp`＝自己的 pid |

注意：
- 伺服器失敗的回應會在 `onCommandResult` 用 A 的文字提示。
- `MpFieldCombat.ts` 裡的 `TARGET_ERROR_TEXT` 和 A 的文字逐字相同（CI 會比對）。A 整合時可以改成直接 import A 的版本。
- 8.6 的暫用退路「沒有選取目標時打最近的怪」還在 `skill()` 裡。A 接上 `castLocked` 之後請移除。

## 6. 中斷施法的特效介面（A、C 確認）

用的是 C 現有的介面，沒有新增：`CombatFx.playSkill()` 會回傳 `SkillFxHandle`，裡面的 `cancel()` 在 C 的 `7aa1f74` 已經有。

| 對象 | 收到 `cancel` 時 |
|---|---|
| 其他玩家的施放 | D 的 `mpCombatFxBridge` 呼叫同一次施放的 `handle.cancel()`：停止之後的特效事件、投射物和武器拖尾 |
| 自己的施放 | 由 A 的 `FieldSkills` 呼叫自己的 `handle.cancel()`，並停止技能動作 |

已經產生的特效（例如施法圈）照 C 的設計自然播完，D 不會另外刪除。

**請 A、C 確認：**
1. 已經出現的施法圈、蓄力光，是否也要立刻收掉？如果要，需要 C 新增「立刻清除」的方法，例如 `cancel({ clear: true })`。
2. A 單人版在自己倒地時，是否也呼叫 `handle.cancel()`？A §7 寫「中斷施放」。

## 7. 測試

結果見 8.6R 報告：`claude/Starwish_Stage8_6R_Fixes_ClaudeD.md`。
