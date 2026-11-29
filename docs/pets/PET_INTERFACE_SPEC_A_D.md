# 星靈寵物畫面接口規格（Claude C → A、D，第 11 輪）

日期：2026-11-29
範圍：C 只負責寵物的**模型、骨架、動作、特效與畫面 LOD**。下面這些都**不是** C 的範圍，C 沒有修改：
- 鑑定、成長、進化條件、永久詞條、能力加成：A 的寵物系統與 pets.json。
- 伺服器權威資料：D。
- 跟隨位置：A 的 PetFollower。

## 1. C 已經準備好的程式（分支 `feature/combat-vfx-r11-pets`，資料夾 `src/pets-c/`）

| 檔案 | 內容 |
|---|---|
| `petAssets.ts` | 第一批 6 個資產規格（ID、大小、檔名、動作、預算、物種顏色）＋管線測試替身＋多人 LOD 規則 |
| `petAnim.ts` | 動作狀態：Idle⇄Follow（依速度，有遲滯）；Eat→Happy；Hatch、Evolve；優先順序；缺動作時不播 |
| `petMotion.ts` | 遠距離與換地圖規則（給 A 的建議）：瞬間移動 > 4 m、落後 > 8 m、換地圖 → 重新出現；落後 > 1.5 m → 追趕 ×2.5 |
| `petFx.ts` | 孵化、進化、餵食、開心、重新出現的特效時間表；孵化 0.95 s、進化 1.55 s 換外觀 |
| `PetRigVisual.ts` | 正式模型的畫面元件，說明如下 |

`PetRigVisual.ts` 的行為：
- 每個場景每個檔案只載一次；**場景釋放時自動清掉快取**。
- 檔案沒交付時 `create()` 回傳 `null`，呼叫端繼續用 A 的程式占位模型。
- 動作手動驅動，可以降頻。
- 支援靈魂狀態（半透明淡藍白）。

測試頁 `?lab=pets`：
- 跟隨位置用 A 的 PetFollower（唯讀）。
- 動作、LOD、釋放的管線，先用「管線測試替身」（現有骨骼測試檔縮小，不是寵物美術）驗證。

## 2. 給 A：接入方式（正式模型到貨後）

```ts
import { PetRigVisual } from "src/pets-c/PetRigVisual";
import { petAsset } from "src/pets-c/petAssets";
import { PetMotionPolicy } from "src/pets-c/petMotion";

// 換寵物或換階段時（PetFollower.setLook 同一時間）：
const asset = petAsset(look.species, stageKey);            // stage 1 → "initial"、4 → "complete"；第二批之前其他階段回傳 null
const vis = asset ? await PetRigVisual.create({ scene, baseUrl, asset, owner: "self", lod }) : null;
// vis === null → 照舊用 PetFollower 的程式占位模型；vis 存在 → 隱藏占位模型（建議 PetFollower 加 setVisible(false)）

// 每格（PetFollower.update 之後）：
vis?.update(dt, follower.position, yaw, petSpeed, distanceToLocalPlayer);
// 事件（由 A 的寵物系統／D 的伺服器決定何時發生）：
vis?.trigger("Eat");     // 餵食成功 → 自動接 Happy
vis?.trigger("Hatch");   // 孵化完成（初始型態）
vis?.trigger("Evolve");  // 進化（外觀在 1.55 s 換成新階段的模型）
vis?.setSoul(true);      // 靈魂狀態（方案 B）
```

建議 A 在 PetFollower 加的兩個小功能：
- `place()`：直接放到角色旁。用在瞬間移動、復活、拉回；搭配 `PetMotionPolicy.step()` 的 `snap`。
- `setVisible(on)`：正式模型出現時隱藏占位模型。

A 不加的話，C 的測試頁用「重建 PetFollower」模擬，效果相同。

## 3. 給 D：多人同步需要的欄位（建議；全部選填，舊客戶端不受影響）

| 欄位 | 型別 | 說明 |
|---|---|---|
| `pet.sp` | `"sprout" \| "wisp" \| "bird" \| null` | 裝備中的寵物物種；`null` 表示沒裝備 |
| `pet.st` | `0～4` | 成長階段（0＝孵化中，不顯示寵物） |
| `pet.soul` | `0/1` | 靈魂狀態 |
| 事件 `petfx` | `{ p, kind: "hatch" \| "evolve" \| "feed", st? }` | 其他玩家看到孵化、進化、餵食的特效；`st` 是進化後的階段 |

規則：
- 鑑定詞條、能力加成、成長數值**不需要**送給其他玩家的畫面。
- 寵物位置不用同步：每個客戶端用玩家位置自己算 PetFollower。
- 換地圖、重連時，完整同步送 `pet.sp`／`pet.st` 即可；`petfx` 不補送（已經過去的特效不重播）。
- 寵物狀態的權威在伺服器；客戶端只畫。

## 4. 多人效能規則（已實作在 PetRigVisual）

| 對象 | 模型 | 動作更新 | 顯示 |
|---|---|---|---|
| 自己的寵物 | 依畫質（iPhone 建議 Lite） | 每格 | 永遠顯示 |
| 其他玩家，10 m 內 | Lite | 每格 | 顯示 |
| 其他玩家，10～24 m | Lite | 每 3 格 | 顯示 |
| 其他玩家，24 m 外 | — | 不更新 | 隱藏（只是畫面） |

## 5. 待驗收

- 正式模型：等使用者確認名稱與造型、生成 Tripo 後，C 綁骨、做動作、交付 HQ／Lite。
- iPhone 實機：未驗證。
