# Claude C → A：第 10、11 輪集中交接（三地圖可玩版整合用）

日期：2026-11-29
對象：A 的 `integration/stage88-playable`（C 讀到的是 `2484dc4`，只讀、沒有修改）
C 的分支：`feature/combat-vfx-r11-pets` @ `1db47a2`（CI `46272356765` 全部通過）；備份 `backup/combat-vfx-integ-1db47a2`

這份文件取代第 10、11 輪報告裡分散的交接清單，A 只要照這一份整合，不用再對照舊文件。

C 從這一輪起**暫停新開發，進入整合支援**：A 回報相容性問題時，C 只修那個問題。

> ⚠️ iPhone 實機：全部**待驗收**，FPS 不填。下面的數字來自 CI（桌機 Chromium／WebKit 軟體繪圖）。

---

## 0. 使用者 2026-11-29 的決定（整合測試設定）

| 項目 | 設定 | A 的程式要怎麼對上 |
|---|---|---|
| M001 星露啵啵 | 維持已驗收版本（程式模型 V3.8R） | 不用改 |
| M002～M007 | **Lite**：不減面，只換小貼圖 | `StarsproutGame.ts` 約 605 行，世界模式已經是 `"lite"` → 不用改 |
| M008～M014 | **HQ** | `StarsproutGame.ts` 約 2062 行 `spawnJunkyard()` 現在預設是 `"lite"`（會減面）→ **要改成預設 HQ**，見下方 |
| 畫質切換 | 保留 HQ 原檔和網址參數 `monlod=hq\|lite` | 保持原樣 |
| 正式畫質 | 等 iPhone 實機驗收 | — |

垃圾場那一行建議改成：

```ts
// 使用者決定：垃圾場怪物用 HQ（貼圖 1024，不減面）；&monlod=lite 可以比較
const rigLod = this.params.get("monlod") === "lite" ? "lite" : "hq";
```

- 垃圾場 HQ 的貼圖是 1024／1024／512，約 12.6 MB／種，和原野 Lite 一樣。所以改成 HQ 不會增加貼圖記憶體，只是不再減面（10k～18k 面）。
- 垃圾場一次會出 60 隻，但同一種只載入一份。
- iPhone 上的實際表現：**待驗收**。
- 想用 C 的規則函式也可以：`resolveMonsterLod({ quality, isIOS: detectIOS(...), override: params.get("monlod"), family: "junkyard" })`，結果和上面相同。

---

## 1. 優先：兩個記憶體漏洞

### 1.1 先說清楚目前的實際影響

C 讀了 A 現在的整合版，結論是：在正常遊玩流程中，這兩個漏洞**目前不會發生**。原因有兩個：

- 換地圖是**重新載入整頁**（`worldSession.travelTo()` → `location.replace()`），整頁的 GPU 與 JS 記憶體都會釋放。
- 怪物死亡後是在原地重生，用的是同一個視覺物件，遊戲中不會呼叫 `RiggedMonsterVisual.dispose()`。

這兩個漏洞會在下面這些情況出現：

- 之後改成同一頁切換場景，例如為了讓換地圖更快。
- 多人模式依距離動態生成或移除怪物，例如伺服器的視野範圍。
- 測試頁和實驗頁。

修正都很小，也不改變現在的行為，所以仍然照使用者的指示列為優先整合。它也是之後動態生成或移除怪物的前提。

### 1.2 漏洞 ①：切換地圖後，舊場景的怪物模型累積

- **檔案：** `src/monsters/rigged/RiggedMonsterVisual.ts`，`loadRiggedAsset()`。
- **原因：**
  - 快取的 key 是 `${scene.uid}|模型|畫質`。
  - 場景釋放時沒有人呼叫 `asset.dispose()`，舊場景的 `AssetContainer` 和它的貼圖、網格、動畫會一直留在快取裡。
  - container 裡的資源不屬於場景，所以 `scene.dispose()` 不會釋放它們。
- **實測（A 的原樣程式）：** 換地圖 4／8 次，留下 4／8 個舊場景模型，會一直累積。
- **修法：**
  - 第一次在某個場景載入時，掛上 `scene.onDisposeObservable`。
  - 場景釋放時，把這個場景的快取項目全部刪掉並 `dispose()`。
  - `dispose()` 改成可以重複呼叫（第二次不做事），只刪自己那一筆快取。
- **為什麼不會誤釋放：** 只在**場景本身被釋放**時才執行。那時這個場景的怪物已經跟著場景一起釋放，沒有還在使用這些貼圖的怪物。其他場景的快取 key 不同，不會被動到。

### 1.3 漏洞 ②：怪物移除後，複製出來的貼圖物件沒有釋放

- **檔案：** 同一個檔案，`RiggedMonsterVisual.load()` 和 `dispose()`。
- **原因：**
  - 每隻怪物會 `material.clone()` 一份自己的材質，讓閃白和淡出互不影響。
  - Babylon clone PBR 材質時，也會 clone 它的 3 個貼圖物件（底色、Metallic Roughness、法線）。GPU 貼圖仍然共用，只是參考數加 1。
  - `dispose()` 只釋放材質、不釋放這些貼圖物件，所以每隻留下 3 個，GPU 貼圖的參考數也降不回去。
- **實測（A 的原樣程式）：**
  - 6 隻移除後留下 18 個貼圖物件。
  - 資產釋放後，GPU 貼圖比載入前多 3 張（WebKit 4 張）。
- **修法：**
  - 載入時記下「這一隻自己的貼圖」：clone 後材質的貼圖裡，**不在共用 container**、**也不是原始材質本來就引用的**那些。
  - `dispose()` 時只釋放這些。
- **為什麼不會誤釋放：**
  - 共用 container 的原始貼圖永遠不在釋放名單裡。
  - 釋放 clone 出來的貼圖物件只會把共用 GPU 貼圖的參考數減 1；container 還在時，GPU 貼圖不會被釋放。
  - 另外修了一個潛在問題：`clone()` 回傳 null 時，原本會退回**共用的原始材質**，而且 `dispose()` 會把它釋放掉。現在只釋放真正 clone 出來的材質。

### 1.4 修正檔

- 檔案：`docs/integration/a-memfix/RiggedMonsterVisual.memfix.patch`，約 100 行，只改 `RiggedMonsterVisual.ts` 一個檔案。
- 已確認可以直接套用到 `integration/stage88-playable` @ `2484dc4`。

A 套用方式：

```bash
git apply docs/integration/a-memfix/RiggedMonsterVisual.memfix.patch
```

- 公開介面沒有變（`loadRiggedAsset`、`RiggedAsset.dispose`、`RiggedMonsterVisual.dispose`）。
- 遊戲現在的行為不變：還是整頁重新載入、原地重生。

### 1.5 可重現測試

**指令：**

```bash
bash tests/e2e/a-memfix/run.sh integration/stage88-playable
```

**做法：**
1. 讀 A 的分支（唯讀），建兩份暫存副本：原樣、套用修正。
2. 各自建置。
3. 用 `?lab=monstermem` 跑同一組檢查，全部都用 A 自己的 `dispose()`：
   - 6 隻同種怪物載入後移除。
   - 換地圖 8 次。
   - 6 隻移除 5 隻後，剩下那一隻的貼圖是否仍然有效、能不能繼續畫。

| 版本 | 應該看到 |
|---|---|
| 原樣 | 重現兩個漏洞：舊場景模型 ≥ 4、留下的貼圖物件 > 0 |
| 套用修正 | 舊場景模型 ≤ 1；留下的貼圖物件 0；GPU 貼圖回到載入前（允許 1 張 PBR 環境查表）；剩下那一隻的貼圖有效、能繪製；沒有頁面錯誤 |

**CI 實測結果**（run `46272356765`，A 的 `2484dc4`，Chromium）：

| | 換地圖 8 次留下的舊場景模型 | 移除 6 隻留下的貼圖物件 | 資產釋放後多出的 GPU 貼圖 | 剩下那一隻的貼圖 |
|---|---|---|---|---|
| 原樣 | 8 | 18 | 4 | 有效 |
| 套用修正 | **1** | **0** | **1**（PBR 環境查表） | **有效，可繪製** |

- C 的 CI 每次都會跑這一步，步驟名稱是 `A memory fix patch check`。
- 結果放在 `results/combat-vfx-<run>/a-memfix/`。
- 檢查程式：`tests/e2e/a-memfix/check.mjs`。強制回收記憶體需要 Chromium 的 `--expose-gc`，所以只在 Chromium 上跑。
- iPhone Safari：**待驗收**。

---

## 2. 第 10、11 輪 15 項（只看這一張）

| # | 項目 | 檔案／API | A 要做的事 | 優先 |
|---|---|---|---|---|
| 1 | 記憶體 ① 舊場景模型累積 | 修正檔＋§1 | 套用 | **優先** |
| 2 | 記憶體 ② 複製貼圖未釋放 | 修正檔＋§1 | 套用 | **優先** |
| 3 | 怪物畫質整合設定 | §0；`monsterLodPolicy.ts` | 垃圾場預設改 HQ | **優先**；待 iPhone 驗收 |
| 4 | M011 V1.1 死亡動畫 | `M011_RecycleDrone_Rig_V1_1_{HQ,Lite}.glb`（`assets/monster-rigs-m008-m014` @ `39c43e7`） | A 的 stage88 已經用 V1.1 → 確認即可 | 已接 |
| 5 | M013 動作切換淡入 0.3 s | `monsterAnimHint("M013")` | RiggedMonsterVisual 的 Idle⇄Move 用 0.3 s 淡入 | 建議 |
| 6 | M003 回待機起始時間 | `monsterAnimHint("M003").idleResumeAt`：Attack 後 0.77 s、Hurt 後 0.76 s | 回到 Idle 時從這個時間開始播 | 建議 |
| 7 | 原野怪物攻擊特效 | `monsterAttackFxFor(id)`＋`fx.monsterAttack(...)` | 怪物開始攻擊那一格呼叫 | 可選 |
| 8 | 多人去重 | `playSkill(..., { castKey })`、`monsterAttack(..., { castKey })` | 傳伺服器的施放序號 | 建議 |
| 9 | Boss 同步 | `BossCastSync.sync(net.bossCastsActive())` | RC2 已接 | 已接 |
| 10 | 六職業特效主色 | `classKits.ts`（鐵匠 forge、法師 star、祭司 holy、小丑 jester）；`?lab=classfx` | 只當參考 | 參考 |
| 11 | 18 個展示技能 | `CLASS_SHOWCASE` | **尚未定案**，不是正式技能名稱或數值，不要接進正式技能 | 參考 |
| 12 | 其他玩家特效透明度 | `fx.vfx.remoteAlpha`（預設 1） | 實機覺得畫面太花再調 | 可選 |
| 13 | 寵物畫面架構 | `src/pets-c/`；`PET_INTERFACE_SPEC_A_D.md` | **暫停**：正式模型不做，遊戲繼續用 A 的程式寵物。規格保留 | 暫停 |
| 14 | 角色效能 | `CHARACTER_PERF_ANALYSIS_FOR_A.md` | **暫停**：只保留分析，不做減面 | 暫停 |
| 15 | 測試頁 | `?lab=monstermem`、`?lab=monsters`、`?lab=classfx`、`?lab=pets` | 部署後集中驗收 | — |

- 所有 API 都是新增或可選參數，A 現在的呼叫方式不受影響。
- `attackFxFor()` 行為不變，調色盤只新增、沒有刪改。
- 第 5、6、7、8 項不會改變伺服器的判定和任何數值，只影響畫面。

---

## 3. 暫停與保留（使用者 2026-11-29 決定）

| 類別 | 狀態 |
|---|---|
| 6 款寵物正式模型 | **暫停**。名稱與造型未定案；資產卡和提示詞保留（`docs/pets/PET_ASSET_CARDS_BATCH1.md`） |
| 寵物跟隨、孵化、進化、LOD、跨地圖釋放、多人接口規格 | **保留**，不改既定寵物數值與規則 |
| 遊戲中的寵物 | 繼續用 A 現有的程式寵物 |
| 新怪物、角色美術、職業特效、非必要的角色減面 | **暫停** |
| 新男性初心者 n75 | A 繼續整合；C 不做替代版本 |

---

## 4. 整合支援方式

- A 發現相容性問題時，在 Project 寫一份 `A → C` 的文件，寫明分支、commit、重現步驟。C 只修那個問題，在自己的分支修、跑 CI，再交回修正。
- C 不部署、不合併 main、不 force push、不修改 A／B／D 的分支、不取消其他部門的 CI。
- `.github/cvfx-deploy-hold` 保持不動。
