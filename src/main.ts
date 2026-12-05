import "./style.css";
import { Game } from "./game/Game.ts";
import { bootWaitStatus } from "./ui/bootWait.ts";
import { LOAD_RETRY_MAX, isChunkLoadError, nextRetry, readRetry, importRetry, reloadForRetry, revalidateChunks, writeRetry } from "./ui/loadRetry.ts";

// Stage 8.8-P2-R1：告訴 index.html 的開機保護「遊戲程式已開始執行」；Service Worker 註冊也在 index.html
(window as unknown as { __starwishMainStarted?: boolean }).__starwishMainStarted = true;

const status = document.getElementById("boot-status");
const boot = document.getElementById("boot-screen");

function fail(message: string): void {
  // Stage 8.8-P2-R1：程式分塊下載失敗（例如 GitHub Pages 偶發 503）→ 自動重新整理，最多 2 次
  if (isChunkLoadError(message)) {
    const n = new URLSearchParams(location.search).get("lr") === "0" ? 0 : nextRetry(readRetry(), Date.now());
    if (n > 0) {
      writeRetry(n, Date.now());
      const wait = n === 1 ? 1500 : 4000;
      if (status) status.textContent = `遊戲資料下載失敗（網路或主機暫時錯誤），${Math.round(wait / 1000)} 秒後自動重新載入（第 ${n}／${LOAD_RETRY_MAX} 次）…`;
      console.warn("[load-retry]", n, message);
      const t0 = Date.now();
      void revalidateChunks(message).then((n) => {
        console.warn("[load-retry] revalidated", n, "chunks in", Date.now() - t0, "ms");
        window.setTimeout(() => reloadForRetry(), Math.max(0, wait - (Date.now() - t0)));
      });
      return;
    }
  }
  if (status) {
    status.textContent = message;
    status.classList.add("error");
    if (isChunkLoadError(message)) addReloadButton(message);
  }
}

/** 同一頁重試下載分塊時的提示（P2-R2） */
function onImportRetry(n: number): void {
  if (status) status.textContent = `遊戲資料下載失敗（網路或主機暫時錯誤），重新下載中（第 ${n} 次）…`;
}

function addReloadButton(message: string): void {
  if (!status || document.getElementById("boot-reload")) return;
  const b = document.createElement("button");
  b.id = "boot-reload";
  b.textContent = "重新載入";
  b.style.cssText = "display:block;margin:14px auto 0;padding:10px 22px;border:0;border-radius:12px;background:#e8c46e;font-weight:700;font-size:16px";
  b.onclick = () => {
    writeRetry(0, Date.now());
    b.disabled = true;
    void revalidateChunks(message).then(() => reloadForRetry());
  };
  status.after(b);
}

// Stage 8.8-P2-R1：開機訊息 45 秒完全沒變（例如 Babylon 著色器分塊 503 被吞掉，永遠停在「載入中…」）
// → 加上說明與「重新載入」按鈕；畫面照常繼續等，不自動重整、不改流程
const BOOT_STUCK_S = 45;
{
  let last = "";
  let since = Date.now();
  const iv = window.setInterval(() => {
    if (!status || !document.body.contains(status) || boot?.classList.contains("hidden") || status.classList.contains("error")) {
      window.clearInterval(iv);
      return;
    }
    const raw = (status.textContent ?? "").replace(/（已等待.*$/, "");
    if (raw !== last) {
      last = raw;
      since = Date.now();
      return;
    }
    // 多人伺服器等待（喚醒）另有 bootWait 的秒數說明，這裡不插手
    if (Date.now() - since >= BOOT_STUCK_S * 1000 && !/伺服器/.test(raw) && !document.getElementById("boot-reload")) {
      console.warn("[boot] status unchanged for", BOOT_STUCK_S, "s:", raw);
      const hint = document.createElement("div");
      hint.id = "boot-stuck";
      hint.textContent = `載入超過 ${BOOT_STUCK_S} 秒沒有進度，可能有遊戲資料沒下載成功，可按「重新載入」再試。`;
      hint.style.cssText = "margin-top:10px;font-size:14px;opacity:.85";
      status.after(hint);
      addReloadButton("Importing a module script failed.");
    }
  }, 1000);
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

function hideBoot(): void {
  boot?.classList.add("hidden");
  window.setTimeout(() => boot?.remove(), 600);
}

function main(): void {
  const canvas = document.getElementById("game-canvas");
  const hudRoot = document.getElementById("hud-root");
  if (!(canvas instanceof HTMLCanvasElement) || !hudRoot) {
    fail("頁面結構錯誤，請重新整理。");
    return;
  }
  if (!hasWebGL()) {
    fail("此瀏覽器不支援 WebGL，無法執行 3D 遊戲。請使用最新版 Safari。");
    return;
  }
  const lab = new URLSearchParams(location.search).get("lab");
  const map = new URLSearchParams(location.search).get("map");
  try {
    // ?play=world：Stage 7 完整遊戲（星芽村出生 → 南門 → 星芽原野 → 星願石返回；共用存檔）；&newgame=1 重新開始、&g=female 新存檔性別
    if (new URLSearchParams(location.search).get("play") === "world") {
      document.body.classList.add("map-mode");
      void importRetry(() => import("./game/worldSession.ts"), onImportRetry, "src/game/worldSession.ts")
        .then(async (ws) => {
          const params = new URLSearchParams(location.search);
          // Stage 8.8：單機新存檔 → 創角畫面（名稱、性別、髮型、髮色），之後在星芽村星願之泉出生。
          // 網址已指定 &g=（自動測試、舊連結）時略過畫面；多人模式的創角在伺服器
          let created: import("./ui/CharacterCreate.ts").CreatedCharacter | null = null;
          if (params.get("mp") !== "1" && !params.has("g") && ws.WorldSession.needsCreation(params)) {
            hideBoot();
            created = await (await importRetry(() => import("./ui/CharacterCreate.ts"), onImportRetry, "src/ui/CharacterCreate.ts")).showCharacterCreate(document.body);
            params.set("g", created.gender);
          }
          const world = new ws.WorldSession(params);
          if (created && world.isNew) world.applyCreation(created);
          // Stage 8.1：多人模式（?mp=1）— 先連線，地圖與位置以伺服器為準
          if (params.get("mp") === "1") {
            const mpm = await importRetry(() => import("./net/mpBoot.ts"), onImportRetry, "src/net/mpBoot.ts");
            // Stage 8.8-P2-R1：免費測試主機休眠時，喚醒期間（登入設定查詢最長 90 秒、連線最長 120 秒）
            // 原本有一段只顯示「確認多人伺服器登入設定…」、沒有秒數也沒有說明，看起來像當機。
            // 同一個步驟停留超過 4 秒時，補上已等待秒數與說明（不改多人流程與逾時，只改顯示）。
            const wait = bootWaitStatus((t) => {
              if (status) status.textContent = t;
            });
            try {
              await mpm.bootMultiplayer(world, hudRoot, params, wait.set);
            } finally {
              wait.stop();
            }
          }
          // Stage 8.8：星芽原野與星廢垃圾場共用同一套野外遊戲（地圖由存檔決定）
          if (world.save.character.map === "starsprout" || world.save.character.map === "junkyard") {
            const m = await importRetry(() => import("./game/StarsproutGame.ts"), onImportRetry, "src/game/StarsproutGame.ts");
            await m.startStarsproutGame(canvas, hudRoot, world);
          } else {
            const m = await importRetry(() => import("./game/VillageGame.ts"), onImportRetry, "src/game/VillageGame.ts");
            await m.startVillageGame(canvas, hudRoot, world);
          }
        })
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`星願物語載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?play=starsprout：Stage 5.6 整合測試（男女初心者在星芽原野打怪、掉落、背包、寵物）；&g=female、&lod=lite、&charshadow=realtime
    if (new URLSearchParams(location.search).get("play") === "starsprout") {
      document.body.classList.add("map-mode");
      void import("./game/StarsproutGame.ts")
        .then((m) => m.startStarsproutGame(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`星芽原野整合測試載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?map=starsprout：Stage 6 星芽原野（第一階段：地形與主要路線，沒有怪物）；&lod=lite、&autoplay=route&loops=3
    if (map === "starsprout") {
      document.body.classList.add("map-mode");
      void import("./maps/starsprout/StarsproutPage.ts")
        .then((m) => m.startStarsproutMap(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`星芽原野載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?map=jylab：星廢垃圾場 V3 地標實驗場景（開發與 CI 截圖用）
    if (map === "jylab") {
      document.body.classList.add("map-mode");
      void import("./maps/junkyard/LandmarkLab.ts")
        .then((m) => m.startLandmarkLab(canvas))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`地標實驗場景載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?map=junkyard：Stage 6.8＋6.9 星廢垃圾場（Lv11–20）；&quality=high|medium|low、&spawns=1、&autoplay=walk|tour
    if (map === "junkyard") {
      document.body.classList.add("map-mode");
      void import("./maps/junkyard/JunkyardPage.ts")
        .then((m) => m.startJunkyardMap(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`星廢垃圾場載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?map=village：Stage 6 P2-3 星芽村（第一階段 Grey-box：配置、佔位建築、道路、碰撞；沒有 NPC 功能）
    if (map === "village") {
      document.body.classList.add("map-mode");
      void import("./maps/village/VillagePage.ts")
        .then((m) => m.startVillageMap(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`星芽村載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // 怪物測試頁（只在需要時載入）：?lab=bobo 星露啵啵、?lab=dummy 測試方塊、?lab=field 多怪物 AI
    // ?lab=bobo3：星露啵啵 V3 模型預覽（只看外觀，不接戰鬥）
    // ?lab=bobo31：星露啵啵 V3.1 美術精修預覽（V3 保留不變，可在頁面上切換對照）
    // ?lab=bobo32：V3.2 材質與光影精修（V3、V3.1 保留不變）
    // ?lab=bobo33：V3.3（只改腹部星星；模型檔 bobo_v33_*.glb）
    // ?lab=bobo34：V3.4（羽翼＋星雲精修；模型檔 bobo_v34_*.glb）
    // ?lab=bobo35：V3.5（羽翼、色彩對比、效能；模型檔 bobo_v35_*.glb）
    // ?lab=bobo36：V3.6（美術強化；使用共用怪物資源模組；模型檔 bobo_v36_*.glb）
    // ?lab=bobo38r：V3.8R 第二階段灰模（依設定圖重建造型；模型檔 bobo_v38r_*.glb；只看造型）
    // ?lab=bobo38：V3.8（造型精修；模型檔 bobo_v38_*.glb）
    // ?lab=bobo37：V3.7（玻璃果凍材質；設定圖對照模式 &ref=1；模型檔 bobo_v37_*.glb，幾何同 V3.6）
    if (
      lab === "bobo3" ||
      lab === "bobo31" ||
      lab === "bobo32" ||
      lab === "bobo33" ||
      lab === "bobo34" ||
      lab === "bobo35" ||
      lab === "bobo36" ||
      lab === "bobo37" ||
      lab === "bobo38" ||
      lab === "bobo38r"
    ) {
      document.body.classList.add("lab-mode");
      void import("./lab/BoboV3Lab.ts")
        .then((m) => m.startBoboV3Lab(canvas, hudRoot, lab === "bobo38r" ? "v38r" : lab === "bobo38" ? "v38" : lab === "bobo37" ? "v37" : lab === "bobo36" ? "v36" : lab === "bobo35" ? "v35" : lab === "bobo34" ? "v34" : lab === "bobo33" ? "v33" : lab === "bobo32" ? "v32" : lab === "bobo31" ? "v31" : "v3"))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`V3 預覽載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?lab=novice：Stage 5.4 男女初心者角色預覽（GLB、共用骨架、6 段動畫）；&bench=1 效能測試
    if (lab === "novice") {
      document.body.classList.add("lab-mode");
      void import("./lab/NoviceLab.ts")
        .then((m) => m.startNoviceLab(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`角色預覽載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?lab=c10b：Stage 5.4 C1.0-B 男女初心者實機整合測試（靜態模型、HQ／Lite 切換、效能測試、複製報告）
    if (lab === "c10b") {
      document.body.classList.add("lab-mode");
      void import("./lab/NoviceC10bLab.ts")
        .then((m) => m.startNoviceC10bLab(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`C1.0-B 測試頁載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?lab=anim：Stage 5.5 角色動畫（C1.0-B4 候選：骨架＋五個動作）＋星靈寵物系統測試頁
    if (lab === "anim") {
      document.body.classList.add("lab-mode");
      void import("./lab/AnimPetLab.ts")
        .then((m) => m.startAnimPetLab(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`動畫／寵物測試頁載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?lab=rigged：Stage 7.2 骨骼動畫怪物接入測試（M004 風羽狐；未交付時用接口測試替身）&q=hq|lite&count=N
    // ?lab=combat：Combat VFX Lab（Claude C；戰鬥動畫與技能特效技術展示，非正式技能）&q=high|medium|low&g=female&auto=1&multi=4
    if (lab === "combat") {
      document.body.classList.add("lab-mode");
      void import("./combat-vfx/lab/CombatVfxLab.ts")
        .then((m) => m.startCombatVfxLab(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`Combat VFX Lab 載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?lab=pets：星靈寵物正式模型到貨前的測試頁（Claude C 第 11 輪）&manual=1
    if (lab === "pets") {
      document.body.classList.add("lab-mode");
      void import("./pets-c/PetLab.ts")
        .then((m) => m.startPetLab(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`寵物測試頁載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?lab=monstermem：怪物貼圖共用、重複載入、資源釋放、換地圖記憶體（Claude C 第 11 輪）
    if (lab === "monstermem") {
      document.body.classList.add("lab-mode");
      void import("./combat-vfx/lab/MonsterMemLab.ts")
        .then((m) => m.startMonsterMemLab(canvas))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`怪物記憶體測試頁載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?lab=classfx：六大職業技能特效辨識度＋多人同時施放檢查（Claude C 第 10 輪）&tier=high|medium|low&manual=1
    if (lab === "classfx") {
      document.body.classList.add("lab-mode");
      void import("./combat-vfx/lab/ClassFxLab.ts")
        .then((m) => m.startClassFxLab(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`職業特效測試頁載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?lab=monsters：怪物展示測試頁（Claude C；星廢垃圾場 M008～M014、M014 V1.1 集中驗收）&m=M008&q=hq|lite&clip=Idle&fx=0&manual=1
    if (lab === "monsters") {
      document.body.classList.add("lab-mode");
      void import("./combat-vfx/lab/MonsterShowcaseLab.ts")
        .then((m) => m.startMonsterShowcaseLab(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`怪物展示測試頁載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    // ?lab=bosssync：Boss 伺服器同步獨立測試（Claude A；M014 V1.1＋C 的 BossCastSync，模擬 D 的 boss 事件）&manual=1&q=hq|lite
    if (lab === "bosssync") {
      document.body.classList.add("lab-mode");
      void import("./lab/BossSyncLab.ts")
        .then((m) => m.startBossSyncLab(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`Boss 同步測試頁載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    if (lab === "rigged") {
      document.body.classList.add("lab-mode");
      void import("./lab/RiggedMonsterLab.ts")
        .then((m) => m.startRiggedMonsterLab(canvas, hudRoot))
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`骨骼動畫怪物測試頁載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    const LAB_MONSTER: Record<string, string> = { bobo: "star_dew_bobo", dummy: "test_dummy" };
    if (lab && (lab in LAB_MONSTER || lab === "field")) {
      const start =
        lab === "field"
          ? import("./lab/MonsterField.ts").then((m) => m.startMonsterField(canvas, hudRoot))
          : import("./lab/MonsterLab.ts").then((m) => m.startMonsterLab(canvas, hudRoot, LAB_MONSTER[lab]));
      document.body.classList.add("lab-mode");
      void start
        .then(() => hideBoot())
        .catch((err: unknown) => {
          console.error(err);
          fail(`測試場景載入失敗：${err instanceof Error ? err.message : String(err)}`);
        });
      return;
    }
    const game = new Game(canvas, hudRoot);
    game.start();
    hideBoot();
  } catch (err) {
    console.error(err);
    fail(`啟動失敗：${err instanceof Error ? err.message : String(err)}`);
  }
}

// Stage 7.4：預覽站共用其他預覽資料夾的大型模型（asset-remap.json；本機與一般建置為空清單）→ 所有頁面開機前先設定
void import("./core/assetRemap.ts")
  .then((m) => m.installAssetRemap())
  .catch(() => 0)
  .then(() => main());
