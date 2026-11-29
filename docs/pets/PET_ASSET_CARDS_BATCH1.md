# 星靈寵物第一批：6 張完整資產卡（Claude C，第 11 輪）

日期：2026-11-29
**名稱與正式造型待使用者確認後再生成。**中文名都是 C 的建議，pets.json 的暫定名稱沒有改。
不含任何能力數值、成長、進化、鑑定規則；那些照 pets.json 與 A 的寵物系統。
每個模型一張獨立建模圖，不同寵物、不同成長型態不要合在同一張圖。

## 共同規格（6 張卡都一樣）

| 項目 | 規格 |
|---|---|
| 大小依據 | pets.json `visual.stageSize`：初始型態高 0.075 m、完成體高 0.22 m（約角色臉部大小） |
| 原點 | 寵物身體中心（漂浮型態的轉動中心） |
| 朝向 | 臉朝 glTF +Z；+Y 向上；左右對稱 |
| 跟隨位置 | A 的 PetFollower：角色耳朵旁，外緣與頭部間距 15～25 cm |
| 面數 | 初始：HQ ≤ 2,500、Lite ≤ 1,200；完成體：HQ ≤ 4,000、Lite ≤ 2,000 |
| 網格／材質 | 1 個網格、1 個材質（1 次 draw call） |
| 貼圖 | HQ 512 底色＋512 ORM；Lite 256 底色（不用法線貼圖，太小看不出） |
| 動作（全部原地播放，最後一格＝Idle 第 0 格） | Idle 2.0 s（漂浮上下、眨眼）、Follow 0.8 s（身體前傾；鳥是快速拍翅）、Happy 1.0 s（轉一圈或小跳）、Eat 1.2 s（低頭啄兩下）、Evolve 2.0 s（往上浮、張開、轉一圈）；初始型態另加 Hatch 1.6 s（從縮成一團到張開） |
| 動作狀態 | `src/pets-c/petAnim.ts`：Idle⇄Follow 依速度；餵食 Eat→Happy；優先順序 Evolve＞Hatch＞Eat＞Happy |
| 特效 | `src/pets-c/petFx.ts`：孵化、進化、餵食、重新出現（只用現有共用特效、依物種上色） |
| C 的交付檔名 | `public/models/pets/pet0X/<資產ID>_Rig_V1_{HQ,Lite}.glb`，並加入 `public/models/pets/manifest.json` |

### Tripo 建議生成設定（6 張相同）

| 項目 | 設定 |
|---|---|
| 模式 | Image to 3D（單張圖） |
| 輸入圖 | 該卡的 `_TripoRef.png`（純白背景、正面偏右 3/4、全身） |
| 貼圖 | 開啟（Texture＋PBR） |
| 面數 | 預設或 10k～20k 皆可（C 會減到上面的預算）；不要開「極低面數」風格 |
| 姿勢 | 不用 A-pose；保持圖上的漂浮／飛行姿勢；翅膀不要貼身 |
| 輸出 | GLB；請不要再另外縮放或旋轉 |
| 交給 C | `<資產ID>_Tripo_RAW.glb`（原始檔不修改，C 另外存備份與 SHA-256） |

### 圖片流程（每張都有名稱，之後可以說「修改名為 X 的圖」）

1. `<資產ID>_Concept.png`：設定圖（用下面的提示詞）。
2. 使用者確認名稱與造型。
3. `<資產ID>_TripoRef.png`：依據 Concept 畫成建模用的單張圖（提示詞在最後）。
4. Tripo → `<資產ID>_Tripo_RAW.glb`。

## 卡 1：PET01_StarSprout_Initial

| 欄位 | 內容 |
|---|---|
| 資產 ID | `PET01_StarSprout_Initial` |
| 建議正式中文名稱 | 芽芽（待確認） |
| 所屬寵物種類 | 星芽靈（sprout，種子孵化） |
| 成長階段 | 初始型態（stage 1） |
| 原始美術參考圖 | 目前沒有正式設定圖；以下面提示詞生成的 `PET01_StarSprout_Initial_Concept.png` 為準（依據：無（新設計；風格參考星芽村 V3 美術方向）） |
| 外觀設定 | 奶油綠色的小圓球身體，頭頂兩片嫩綠小葉（往左前、右前張開），大大的圓眼睛（深棕色、兩個白色高光），小小的微笑嘴，臉頰淡粉腮紅，肚子上一顆小金色星星圖案。沒有手腳。 |
| 配色 | 身體 #CFEFA8（奶油綠）、葉子 #7FD06A、星星 #F5C84C、腮紅 #F7B7C3、眼睛 #4A3426 |
| 模型長寬高 | 寬 0.075 × 高 0.075 × 深 0.07 m；動態：漂浮 |
| 模型原點及朝向 | 原點＝身體中心；臉朝 +Z；+Y 向上 |
| HQ／Lite 面數預算 | HQ ≤ 2,500／Lite ≤ 1,200 |
| 貼圖規格 | HQ：512 底色＋512 ORM；Lite：256 底色 |
| PNG 正式檔名 | 設定圖 `PET01_StarSprout_Initial_Concept.png`；建模圖 `PET01_StarSprout_Initial_TripoRef.png` |
| Tripo RAW GLB 正式檔名 | `PET01_StarSprout_Initial_Tripo_RAW.glb` |
| 骨架 | Root、Body、Head（與身體同一顆，可只做 Body）、Leaf_L、Leaf_R、Star（剛性）— 6 關節 |
| 動畫 | Idle、Follow、Happy、Eat、Evolve、**Hatch** |

**ChatGPT 提示詞：圖片名稱 `PET01_StarSprout_Initial_Concept`（依據的圖片：無（新設計；風格參考星芽村 V3 美術方向））**

> 請畫一隻日系 3D 卡通 MMORPG 風格的寵物「芽芽（星芽靈・初始型態，名稱暫定）」：奶油綠色的小圓球身體，頭頂兩片嫩綠小葉子往左前、右前張開，大大的深棕色圓眼睛（各有兩個白色高光），小小的微笑嘴，淡粉色腮紅，肚子上一顆小金色星星圖案，沒有手腳，漂浮著。明亮、可愛、手繪卡通質感、中低面數風格，參考《希望 Online》。只畫這一隻、正面偏右 3/4 視角、全身完整置中、純白背景、柔和平光、沒有陰影、沒有底座、沒有特效光暈、沒有文字。

## 卡 2：PET01_StarSprout_Complete

| 欄位 | 內容 |
|---|---|
| 資產 ID | `PET01_StarSprout_Complete` |
| 建議正式中文名稱 | 星花靈（待確認） |
| 所屬寵物種類 | 星芽靈（sprout） |
| 成長階段 | 完成體（stage 4） |
| 原始美術參考圖 | 目前沒有正式設定圖；以下面提示詞生成的 `PET01_StarSprout_Complete_Concept.png` 為準（依據：PET01_StarSprout_Initial_Concept） |
| 外觀設定 | 和初始型態同一隻：臉與配色不變，身體稍微橢圓；頭頂兩片葉子長成一朵淡粉色五瓣星星花（花心金色）；身體兩側各一片小葉子像小手；肚子金色星星較大；身邊 2～3 顆小光點（特效，模型不用做）。 |
| 配色 | 身體 #CFEFA8、葉 #6CC35A、花 #F9C6D8／花心 #F5C84C、星星 #F5C84C |
| 模型長寬高 | 寬 0.21 × 高 0.22 × 深 0.18 m；動態：漂浮 |
| 模型原點及朝向 | 原點＝身體中心；臉朝 +Z；+Y 向上 |
| HQ／Lite 面數預算 | HQ ≤ 4,000／Lite ≤ 2,000 |
| 貼圖規格 | HQ：512 底色＋512 ORM；Lite：256 底色 |
| PNG 正式檔名 | 設定圖 `PET01_StarSprout_Complete_Concept.png`；建模圖 `PET01_StarSprout_Complete_TripoRef.png` |
| Tripo RAW GLB 正式檔名 | `PET01_StarSprout_Complete_Tripo_RAW.glb` |
| 骨架 | Root、Body、Leaf_L、Leaf_R（頭頂）、Flower、Arm_L、Arm_R（側邊葉子）、Star — 8 關節 |
| 動畫 | Idle、Follow、Happy、Eat、Evolve |

**ChatGPT 提示詞：圖片名稱 `PET01_StarSprout_Complete_Concept`（依據的圖片：PET01_StarSprout_Initial_Concept）**

> 依據「PET01_StarSprout_Initial_Concept」同一隻寵物，畫它的完成體「星花靈（名稱暫定）」：臉、眼睛、腮紅和奶油綠配色完全不變，身體稍微大一點、略橢圓；頭頂兩片葉子長成一朵淡粉色五瓣星星形狀的花（花心金色），身體左右兩側各一片小葉子像小手，肚子上的金色星星大一點。漂浮著。只畫這一隻、正面偏右 3/4 視角、全身完整置中、純白背景、柔和平光、沒有陰影、沒有底座、沒有光點特效、沒有文字。

## 卡 3：PET02_StarWisp_Initial

| 欄位 | 內容 |
|---|---|
| 資產 ID | `PET02_StarWisp_Initial` |
| 建議正式中文名稱 | 光點點（待確認） |
| 所屬寵物種類 | 星光精靈（wisp，孵化蛋孵化） |
| 成長階段 | 初始型態（stage 1） |
| 原始美術參考圖 | 目前沒有正式設定圖；以下面提示詞生成的 `PET02_StarWisp_Initial_Concept.png` 為準（依據：無（新設計）） |
| 外觀設定 | 淡藍白色、半透明感的小光球（模型做成不透明的淡藍白漸層，發光交給特效），圓臉、大眼睛、微笑，背後一對很小的半透明感翅膀（淡紫），頭頂一顆小金星。 |
| 配色 | 身體 #DDF0FF→#A9D4FF 漸層、翅膀 #D8C8FF、星星 #F5C84C、眼睛 #34406B |
| 模型長寬高 | 寬 0.08 × 高 0.075 × 深 0.07 m；動態：漂浮 |
| 模型原點及朝向 | 原點＝身體中心；臉朝 +Z；+Y 向上 |
| HQ／Lite 面數預算 | HQ ≤ 2,500／Lite ≤ 1,200 |
| 貼圖規格 | HQ：512 底色＋512 ORM；Lite：256 底色 |
| PNG 正式檔名 | 設定圖 `PET02_StarWisp_Initial_Concept.png`；建模圖 `PET02_StarWisp_Initial_TripoRef.png` |
| Tripo RAW GLB 正式檔名 | `PET02_StarWisp_Initial_Tripo_RAW.glb` |
| 骨架 | Root、Body、Wing_L、Wing_R、Star — 5 關節 |
| 動畫 | Idle、Follow、Happy、Eat、Evolve、**Hatch** |

**ChatGPT 提示詞：圖片名稱 `PET02_StarWisp_Initial_Concept`（依據的圖片：無（新設計））**

> 請畫一隻日系 3D 卡通 MMORPG 風格的寵物「光點點（星光精靈・初始型態，名稱暫定）」：淡藍白色漸層的小光球身體（實心、不要透明），圓圓的臉、大大的深藍色眼睛、微笑，背後一對很小的淡紫色翅膀，頭頂一顆小金色星星。漂浮著。明亮、可愛、手繪卡通質感、中低面數風格，參考《希望 Online》。只畫這一隻、正面偏右 3/4 視角、全身完整置中、純白背景、柔和平光、沒有陰影、沒有底座、沒有光暈特效、沒有文字。

## 卡 4：PET02_StarWisp_Complete

| 欄位 | 內容 |
|---|---|
| 資產 ID | `PET02_StarWisp_Complete` |
| 建議正式中文名稱 | 星冠精靈（待確認） |
| 所屬寵物種類 | 星光精靈（wisp） |
| 成長階段 | 完成體（stage 4） |
| 原始美術參考圖 | 目前沒有正式設定圖；以下面提示詞生成的 `PET02_StarWisp_Complete_Concept.png` 為準（依據：PET02_StarWisp_Initial_Concept） |
| 外觀設定 | 同一隻：臉與配色不變；翅膀變成上下兩對（上大下小、邊緣淡紫）；頭頂的星星變成小小的三角星冠；身體周圍三顆小星星（模型做成 3 個獨立小星，掛在骨頭上繞圈）。 |
| 配色 | 身體 #DDF0FF→#A9D4FF、翅膀 #D8C8FF／邊緣 #B49CFF、星冠 #F5C84C |
| 模型長寬高 | 寬 0.26 × 高 0.22 × 深 0.16 m；動態：漂浮 |
| 模型原點及朝向 | 原點＝身體中心；臉朝 +Z；+Y 向上 |
| HQ／Lite 面數預算 | HQ ≤ 4,000／Lite ≤ 2,000 |
| 貼圖規格 | HQ：512 底色＋512 ORM；Lite：256 底色 |
| PNG 正式檔名 | 設定圖 `PET02_StarWisp_Complete_Concept.png`；建模圖 `PET02_StarWisp_Complete_TripoRef.png` |
| Tripo RAW GLB 正式檔名 | `PET02_StarWisp_Complete_Tripo_RAW.glb` |
| 骨架 | Root、Body、Wing_L1、Wing_R1、Wing_L2、Wing_R2、Crown、Orb_1、Orb_2、Orb_3 — 10 關節 |
| 動畫 | Idle、Follow、Happy、Eat、Evolve |

**ChatGPT 提示詞：圖片名稱 `PET02_StarWisp_Complete_Concept`（依據的圖片：PET02_StarWisp_Initial_Concept）**

> 依據「PET02_StarWisp_Initial_Concept」同一隻寵物，畫它的完成體「星冠精靈（名稱暫定）」：臉、眼睛和淡藍白配色完全不變，身體大一點；翅膀變成上下兩對（上面大、下面小，邊緣淡紫色），頭頂的星星變成一頂小小的金色星冠，身體周圍漂著三顆小金色星星。漂浮著。只畫這一隻、正面偏右 3/4 視角、全身完整置中、純白背景、柔和平光、沒有陰影、沒有底座、沒有光暈特效、沒有文字。

## 卡 5：PET03_StarFeather_Initial

| 欄位 | 內容 |
|---|---|
| 資產 ID | `PET03_StarFeather_Initial` |
| 建議正式中文名稱 | 啾啾（待確認） |
| 所屬寵物種類 | 星羽鳥（bird，鳥蛋孵化） |
| 成長階段 | 初始型態（stage 1） |
| 原始美術參考圖 | 目前沒有正式設定圖；以下面提示詞生成的 `PET03_StarFeather_Initial_Concept.png` 為準（依據：無（新設計）） |
| 外觀設定 | 剛孵出的圓胖雛鳥，奶油黃色絨毛，短短的小翅膀，橘色小嘴，大眼睛，尾巴一根小小的星形羽毛，小小的橘色腳縮在肚子下。 |
| 配色 | 絨毛 #FFE7A0、肚子 #FFF5D6、嘴與腳 #F59A3C、尾星 #F5C84C、眼睛 #3A2A1E |
| 模型長寬高 | 寬 0.07 × 高 0.075 × 深 0.08 m（翅膀收起）；動態：飛行 |
| 模型原點及朝向 | 原點＝身體中心；臉朝 +Z；+Y 向上 |
| HQ／Lite 面數預算 | HQ ≤ 2,500／Lite ≤ 1,200 |
| 貼圖規格 | HQ：512 底色＋512 ORM；Lite：256 底色 |
| PNG 正式檔名 | 設定圖 `PET03_StarFeather_Initial_Concept.png`；建模圖 `PET03_StarFeather_Initial_TripoRef.png` |
| Tripo RAW GLB 正式檔名 | `PET03_StarFeather_Initial_Tripo_RAW.glb` |
| 骨架 | Root、Body、Head、Wing_L、Wing_R、Tail、Foot_L、Foot_R — 8 關節 |
| 動畫 | Idle、Follow、Happy、Eat、Evolve、**Hatch** |

**ChatGPT 提示詞：圖片名稱 `PET03_StarFeather_Initial_Concept`（依據的圖片：無（新設計））**

> 請畫一隻日系 3D 卡通 MMORPG 風格的寵物「啾啾（星羽鳥・初始型態，名稱暫定）」：剛孵出來的圓胖雛鳥，奶油黃色絨毛、淺奶油色肚子，短短的小翅膀微微張開，橘色小嘴，大大的深棕色眼睛，尾巴是一根小小的金色星形羽毛，小小的橘色腳縮在肚子下。飛在空中。明亮、可愛、手繪卡通質感、中低面數風格，參考《希望 Online》。只畫這一隻、正面偏右 3/4 視角、全身完整置中、純白背景、柔和平光、沒有陰影、沒有底座、沒有文字。

## 卡 6：PET03_StarFeather_Complete

| 欄位 | 內容 |
|---|---|
| 資產 ID | `PET03_StarFeather_Complete` |
| 建議正式中文名稱 | 星翎鳥（待確認） |
| 所屬寵物種類 | 星羽鳥（bird） |
| 成長階段 | 完成體（stage 4） |
| 原始美術參考圖 | 目前沒有正式設定圖；以下面提示詞生成的 `PET03_StarFeather_Complete_Concept.png` 為準（依據：PET03_StarFeather_Initial_Concept） |
| 外觀設定 | 同一隻：臉與配色不變；翅膀長出漂亮的長羽毛（尖端淡藍色）；尾巴變成三根長長的星形尾羽；頭頂一撮金色星羽冠毛。 |
| 配色 | 羽毛 #FFE3A0、翅尖 #9FD3FF、尾羽 #F5C84C、冠毛 #F5C84C、嘴腳 #F59A3C |
| 模型長寬高 | 寬 0.30（翅膀張開）× 高 0.22 × 深 0.24 m；動態：飛行 |
| 模型原點及朝向 | 原點＝身體中心；臉朝 +Z；+Y 向上 |
| HQ／Lite 面數預算 | HQ ≤ 4,000／Lite ≤ 2,000 |
| 貼圖規格 | HQ：512 底色＋512 ORM；Lite：256 底色 |
| PNG 正式檔名 | 設定圖 `PET03_StarFeather_Complete_Concept.png`；建模圖 `PET03_StarFeather_Complete_TripoRef.png` |
| Tripo RAW GLB 正式檔名 | `PET03_StarFeather_Complete_Tripo_RAW.glb` |
| 骨架 | Root、Body、Head、Crest、Wing_L、WingTip_L、Wing_R、WingTip_R、Tail_1、Tail_2、Tail_3、Foot_L、Foot_R — 13 關節 |
| 動畫 | Idle、Follow、Happy、Eat、Evolve |

**ChatGPT 提示詞：圖片名稱 `PET03_StarFeather_Complete_Concept`（依據的圖片：PET03_StarFeather_Initial_Concept）**

> 依據「PET03_StarFeather_Initial_Concept」同一隻寵物，畫它的完成體「星翎鳥（名稱暫定）」：臉、眼睛和奶油黃配色完全不變，身體大一點；翅膀長出漂亮的長羽毛、羽毛尖端是淡藍色，翅膀張開；尾巴變成三根長長的金色星形尾羽；頭頂一撮金色星羽冠毛。展翅飛行。只畫這一隻、正面偏右 3/4 視角、全身完整置中、純白背景、柔和平光、沒有陰影、沒有底座、沒有文字。

## 建模圖提示詞（設定圖確認後，每張各做一次）

**圖片名稱 `<資產ID>_TripoRef`（依據的圖片：`<資產ID>_Concept`）**

> 依據「<資產ID>_Concept」，畫成給 3D 建模用的參考圖：同一隻角色、外型與顏色完全一樣，正面偏右 3/4 視角、全身完整置中、純白背景、柔和平光、沒有陰影、沒有光暈或光點特效、沒有背景物件、沒有文字。

（把 `<資產ID>` 換成卡上的 ID，例如「依據 PET01_StarSprout_Initial_Concept」。）
