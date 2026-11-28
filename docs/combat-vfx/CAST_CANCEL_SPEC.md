# 施法取消特效規格（Claude C）

日期：2026-11-29　分支：`feature/combat-vfx-cast-cancel`（從 `feature/combat-vfx-m014-coreblast` 分出；V1 特效分支 `feature/combat-vfx-stage3` 不受影響）

## 1. 行為

`SkillFxHandle.cancel()`（A、D 已經在用的同一個介面，沒有新增必要參數）現在會：

| 項目 | 取消後 |
|---|---|
| 尚未觸發的事件（命中 `hit`、投射物、特效、音效、拖尾） | **全部停止**：`onHit`／`onProjectile` 不會再被呼叫，也不會再產生任何特效 |
| 這一格已排入、還沒畫出的事件 | 一起丟掉（不會在取消後的下一格才冒出來） |
| 已出現的施法圈（`magicCircle`、`magicCircleBig`）、蓄力光、地面圈、光環 | **0.18 秒內淡出**（可設定 0.15～0.2 秒），淡完立刻收回物件池 |
| 持續噴發中的粒子（蓄力光點、火焰噴射） | 立即停止發射；已經噴出的粒子照原本壽命自然消失（≤ 0.6 秒） |
| 武器拖尾 | 立即停止 |
| **已發射的投射物**（魔法彈、星隕） | **不收掉**：落點、追蹤、命中由遊戲／伺服器管理（A 的 `steer()` 落點紀錄不受影響） |
| 已經出現的命中特效（取消前就打到的） | 跟著整組淡出 |

選項（可省略）：
```ts
handle.cancel();                    // 預設：0.18 秒淡出
handle.cancel({ fade: 0.15 });      // 0.15～0.2 之間（超出範圍會被限制在這區間）
handle.cancel({ clear: false });    // 舊行為：只停止事件，已出現的特效照原本長度播完
```

同樣適用：
- 同一個角色施放新技能時，前一個施放自動取消（施法圈淡出，不會兩個疊在一起）。
- `fx.unregister(id)`（施放者離開地圖、斷線）：該角色的施放全部取消並淡出。
- 怪物攻擊 `monsterAttack()` 與 Boss 技能 `bossSkill()` 回傳的 `cancel()`：Boss 被打斷或死亡時，**危險範圍（圓形／扇形）與蓄力光在 0.18 秒內淡出**，之後的命中、噴射事件都不會再出現。

## 2. 實作

- `VfxSystem.currentGroup`／`fadeGroup(group, seconds)`：每次施放有自己的特效群組編號；取消時只淡出這一組，不影響其他玩家、其他技能的特效。
- 淡出在原本特效的透明度上再乘一個 1→0 的係數（主層與各層都套用），淡完立刻回收，不另外建立物件。
- `CombatFx.cancelStats`：`cancels`（取消次數）、`faded`（淡出的特效數）、`droppedEvents`（丟掉的排程事件），E2E 用。

## 3. 測試（`tests/e2e/run-monster-showcase-e2e.mjs`，Chromium＋WebKit）

| 檢查 | 條件 |
|---|---|
| `cancel_circles_fade` | 星隕術在施法圈出現後（0.45 秒，釋放點 0.72 秒之前）取消：施法圈在 0.15～0.2 秒內消失 |
| `cancel_no_later_hits` | 取消後 1 秒內 `onHit` 0 次、`onProjectile` 0 次 |
| `boss_cancel_cone_fade` | M014 魔導核心噴射蓄力到 0.8 秒時取消：扇形預警 0.2 秒內消失 |
| `boss_cancel_no_later_events` | 取消後不再有 `release`、`hit`、`jetEnd`，火焰噴射粒子 0 組 |

## 4. 給 A、D

- A：倒地時照舊呼叫 `FieldSkills.cancel()` → `handle.cancel()`，不用改程式，就會有淡出效果（回答 Stage 8.7 §2.8：施法圈現在會在 0.18 秒內收掉）。
- D：伺服器 `cancel` 事件 → `selfCastEnd(c, true)` → `handle.cancel()`，同上。其他玩家的施放（D 的簡化畫面）不受影響。
- Boss：伺服器送出 Boss 技能取消時，客戶端呼叫 `bossSkill()`／`monsterAttack()` 回傳的 `cancel()`。
- 畫面需要 iPhone 實機確認（未驗證）。
