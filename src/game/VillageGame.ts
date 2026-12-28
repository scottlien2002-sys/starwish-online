import { Color3, DirectionalLight, type Engine, HemisphericLight, Matrix, ReflectionProbe, RenderTargetTexture, Scene, type ShadowGenerator, Vector3 } from "@babylonjs/core";
import { TUNING } from "../config/tuning.ts";
import { InputState } from "../input/InputState.ts";
import { VirtualJoystick } from "../input/VirtualJoystick.ts";
import { CameraTouchControl } from "../input/CameraTouchControl.ts";
import { KeyboardInput } from "../input/KeyboardInput.ts";
import { Hud } from "../ui/Hud.ts";
import { inputToWorld, turnTowards } from "../actors/movement.ts";
import { ThirdPersonCamera } from "../camera/ThirdPersonCamera.ts";
import { SKY_COLORS, createEngine, createShadows, createSkyDome, pickQuality, setupRendering } from "../render/RenderQuality.ts";
import { WORLD_SHADOW_BOX, type WorldQuality, wantsLegacyWorldQuality, worldQualitySettings } from "../render/worldQuality.ts";
import { VillageShadows } from "../maps/village/villageShadows.ts";
import { PerfOverlay } from "../render/PerfOverlay.ts";
import type { QualitySettings } from "../render/quality.ts";
import { ARRIVAL_SPOT, NPC_SPOTS, RESPAWN_SLOTS, WALK_SPEED, groundHeight, moveVillage } from "../maps/village/layout.ts";
import { buildVillageWorld, type VillageWorld } from "../maps/village/VillageWorld.ts";
import { artCameraDistance } from "../maps/village/artCamera.ts";
import { villageInitialCamera } from "../maps/village/spawnCamera.ts";
import { FIELD_CAMP_ARRIVAL } from "../maps/village/mapLinks.ts";
import type { VillageInteract } from "../maps/village/VillageInteract.ts";
import { credit } from "../economy/wallet.ts";
import { sanitizeProgress } from "../core/progression.ts";
import { modularAvailable, NoviceAvatar, type CharShadowMode, type NoviceLod } from "../characters/NoviceAvatar.ts";
import { PetFollower } from "../pets/PetFollower.ts";
import { isSoul } from "../pets/petSystem.ts";
import { WorldSession } from "./worldSession.ts";
import { WorldPanel } from "../ui/WorldPanel.ts";
import { QuestHud } from "../ui/QuestHud.ts";
import { MODEL_LOD_LABEL, pickModelLod } from "./modelLod.ts";
import { PortalTrigger } from "./portalTrigger.ts";
import { VILLAGE_SOUTH_PORTAL } from "./worldPortals.ts";
import { REST_FAIL_TEXT, RestState, type RestFail } from "./rest.ts";
import { baseStatsForLevel } from "./fieldRules.ts";
import { levelStats } from "../core/progression.ts";
import { combatTuningFromStats } from "./fieldRules.ts";
import { noviceVersionFor } from "./noviceVersion.ts";
import { applyNoviceLook, tintNoviceHair } from "../net/mpAppearance.ts";
import { questProgressToast } from "../quests/questRules.ts";

/**
 * Stage 7：星芽村（完整遊戲循環的起點）。?play=world
 * - 新角色從星願之泉出生；從星芽原野死亡也在這裡復活（星願之泉）
 * - 正式男女初心者（C1.0-B5b）走路、跑步；村莊是安全區，沒有戰鬥、沒有跳躍按鈕
 * - Claude B 的全村整合美術、NPC、洛恩（寵物鑑定接 Claude A 寵物核心＋金幣扣款）、星願商會（接角色存檔的本機服務或正式 API）
 * - 南門 → 星芽原野（存檔後切換地圖）
 */
export async function startVillageGame(canvas: HTMLCanvasElement, hudRoot: HTMLElement, world: WorldSession): Promise<void> {
  const g = new VillageGame(canvas, hudRoot, world);
  await g.init();
  g.start();
}

export interface WorldApi {
  ready: boolean;
  map: "village" | "starsprout";
  info(): Record<string, unknown>;
  [k: string]: unknown;
}
declare global {
  interface Window {
    __starwishWorld?: WorldApi;
  }
}

class VillageGame {
  private readonly params = new URLSearchParams(location.search);
  private readonly lod: NoviceLod = pickModelLod(this.params);
  private readonly charShadow: CharShadowMode = this.params.get("charshadow") === "realtime" ? "realtime" : "blob";
  private readonly quality: QualitySettings;
  /** Stage 8.8-P1：正式遊戲畫質（唯一來源 worldQuality.ts） */
  private readonly wq: WorldQuality;
  /** 高畫質：陰影投射物距離剔除（Stage 6.4 VillageShadows） */
  private vshadows: VillageShadows | null = null;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly world: VillageWorld;
  private readonly sun: DirectionalLight;
  private readonly shadows: ShadowGenerator;
  private readonly camera: ThirdPersonCamera;
  private readonly hud: Hud;
  private readonly perf: PerfOverlay;
  private readonly input = new InputState();
  private readonly keyboard: KeyboardInput;
  private readonly pos = new Vector3();
  private yaw = 0;
  private avatar!: NoviceAvatar;
  /** Stage 8.8：單機髮色染色的材質數 */
  hairTinted = 0;
  private readonly follower: PetFollower;
  private readonly w: WorldSession;
  private readonly panel: WorldPanel;
  private interact: VillageInteract | null = null;
  private smith: import("../maps/village/SmithWindow.ts").SmithWindow | null = null;
  private artStatus = "loading";
  private contextLost = 0;
  private fpsTimer = 0;
  private saveTimer = 0;
  private curSpeed = 0;
  private petTick = 0;
  private readonly hudRoot: HTMLElement;
  private readonly earTmp = new Vector3();

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement, w: WorldSession) {
    this.hudRoot = hudRoot;
    this.w = w;
    performance.mark("sw:village-ctor");
    this.wq = worldQualitySettings(pickQuality().level, { legacy: wantsLegacyWorldQuality(this.params) });
    const base: QualitySettings = this.wq;
    const p3 = this.params.get("p3") !== "0";
    this.quality = p3 && base.postProcess ? { ...base, postProcess: false, canvasAntialias: true } : base;
    this.engine = createEngine(canvas, this.quality);
    this.engine.onContextLostObservable.add(() => this.contextLost++);
    const scene = new Scene(this.engine);
    this.scene = scene;
    createSkyDome(scene);
    scene.ambientColor = new Color3(0.35, 0.33, 0.4);
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogStart = this.lod === "lite" ? 60 : 75;
    scene.fogEnd = this.lod === "lite" ? 150 : 190;
    scene.fogColor = SKY_COLORS.fog.clone();
    scene.skipPointerMovePicking = true;
    const hemi = new HemisphericLight("skyLight", new Vector3(0.2, 1, 0.1), scene);
    hemi.intensity = 0.8;
    hemi.diffuse = new Color3(1, 0.98, 1);
    hemi.groundColor = new Color3(0.62, 0.66, 0.62);
    this.sun = new DirectionalLight("sun", new Vector3(-0.45, -1, 0.35).normalize(), scene);
    this.sun.intensity = 0.75;
    this.sun.diffuse = new Color3(1, 0.95, 0.86);
    this.sun.autoUpdateExtends = false;
    this.sun.orthoLeft = -WORLD_SHADOW_BOX;
    this.sun.orthoRight = WORLD_SHADOW_BOX;
    this.sun.orthoTop = WORLD_SHADOW_BOX;
    this.sun.orthoBottom = -WORLD_SHADOW_BOX;
    this.sun.shadowMinZ = 1;
    this.sun.shadowMaxZ = 90;
    this.shadows = createShadows(this.sun, this.quality);
    this.shadows.darkness = 0.35;
    if (this.wq.world.worldCasters && this.wq.world.cullMode === "village-radius") {
      this.vshadows = new VillageShadows(scene, this.sun, this.shadows, "pcf1024", true);
      this.vshadows.range = this.wq.world.range;
    }

    // 出生位置：存檔的村莊位置 → 否則星願之泉出生點
    const c = w.save.character;
    const spawn = RESPAWN_SLOTS[6]!;
    const atSaved = c.map === "village" && c.x !== null && c.z !== null;
    const x = atSaved ? c.x! : spawn.x;
    const z = atSaved ? c.z! : spawn.z;
    this.yaw = atSaved && c.yaw !== null ? c.yaw : spawn.yaw;
    this.pos.set(x, groundHeight(x, z), z);
    this.camera = new ThirdPersonCamera(scene, this.pos, groundHeight, { keepPitch: true, obstruct: artCameraDistance });
    scene.activeCamera = this.camera.camera;
    const cam0 = villageInitialCamera(x, z);
    this.camera.snap(this.pos, this.alphaBehind(this.yaw), cam0.beta, cam0.distance);
    const render = setupRendering(scene, this.camera.camera, this.quality);
    if (render.glow) render.glow.isEnabled = false;
    this.world = buildVillageWorld(scene, this.wq.world.worldCasters ? this.shadows : null, this.lod === "lite", true);
    this.world.setLabels(false);
    this.world.setMarkers(false);

    this.hud = new Hud(hudRoot);
    this.hud.setLevel(1);
    const build = hudRoot.querySelector<HTMLSpanElement>(".hud-build");
    if (build) build.textContent = `Stage 7 星芽村 ${w.gender === "male" ? "男" : "女"}・${this.lod === "hq" ? "HQ" : "Lite"}${w.mode === "test" ? "・測試設定" : ""}`;
    const relabel = (cls: string, text: string, hide = false): void => {
      const b = hudRoot.querySelector<HTMLButtonElement>(cls);
      if (b) {
        b.textContent = text;
        if (hide) b.style.display = "none";
      }
    };
    // 一般移動沒有跳躍按鈕（企劃規則）；技能專用跳躍動畫保留在角色模型裡
    relabel(".skill-1", "背包");
    relabel(".skill-2", "寵物");
    // Stage 9.4c：多人模式要伺服器有坐下功能才顯示「坐下」鍵（舊的伺服器沒有 → 和原本一樣隱藏）
    if (w.mp && !w.mp.restSupported) relabel(".skill-3", "", true);
    else this.hud.useRestButton();
    this.hud.events.on("skillPressed", ({ slot }) => {
      if (slot === "attack") this.hud.toast("星芽村是安全區，沒有戰鬥。從南門前往星芽原野打怪。", 1600);
      else if (slot === "skill1") this.panel.open("bag");
      else if (slot === "skill2") this.panel.open("pet");
      else if (slot === "skill3" && (!w.mp || w.mp.restSupported)) this.toggleRest();
    });
    const joystick = new VirtualJoystick(this.hud.joystickZone, this.input, TUNING.joystick.radius, TUNING.joystick.deadZone);
    new CameraTouchControl(canvas, this.input, TUNING.camera.rotateSensitivity, TUNING.camera.pitchSensitivity, TUNING.camera.pinchSensitivity);
    const block = (e: Event): void => e.preventDefault();
    for (const ev of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(ev, block, { passive: false });
    canvas.addEventListener("contextmenu", block);
    this.keyboard = new KeyboardInput(this.input, () => joystick.active);
    // Stage 8.8-P2／P3：動態解析度 v2（載入完成前不調整、可回升）＋階段量測
    this.perf = new PerfOverlay(this.engine, scene, this.quality, hudRoot, { world: true });
    // Stage 8.4：多人資訊放進「複製報告」
    if (w.mp) {
      const mp = w.mp;
      mp.perf = this.perf;
      this.perf.setExtra(() => ({ mp: mp.perfInfo() }));
    }
    this.perf.setLabels({ model: MODEL_LOD_LABEL[this.lod], map: "星芽村" });
    this.follower = new PetFollower(scene, w.pets.cfg.visual?.stageSize);
    if (w.quests) {
      // Stage 9.6：任務提示（單機）；任務獎勵升級 → 生命回滿（村莊的生命在存檔裡，null＝滿的）
      w.quests.on((n) => {
        if (n.kind === "progress") this.hud.toast(questProgressToast(n.text, n.completed), 2400);
        else if (n.kind === "accepted") window.setTimeout(() => this.hud.toast(`新任務：${n.title}（選單 → 任務）`, 2600), 2600);
        // Stage 9.6 第 5 段（多人）：領取的結果是伺服器回覆之後才知道的（單機在按下去的當下就提示了）
        else if (n.kind === "claimed" && w.mp) {
          this.hud.toast(`任務完成：${n.title}｜${n.reward}`, 2600);
          this.afterChange();
        } else if (n.kind === "failed") this.hud.toast(n.message, 2400);
      });
      w.onQuestLevelUp = () => {
        w.save.character.hp = null;
        window.setTimeout(() => this.hud.toast(`升級！Lv.${w.progress.level}　生命、攻擊、防禦提升`, 1800), 1500);
      };
    }
    this.panel = new WorldPanel(hudRoot, w, {
      clock: () => Date.now(),
      changed: () => this.afterChange(),
      perf: () => this.perf,
      // Stage 9.3：背包顯示藥水數量（村莊是安全區，不提供使用；戰鬥地圖才有藥水鍵）
      potions: () => (w.mp && !w.mp.shopSupported ? [] : w.potionCfg.items.map((d) => ({ id: d.id, name: d.name, heal: d.heal, mana: d.mana ?? 0, minLevel: d.minLevel, qty: (w.mp ? w.mp.itemCounts() : w.save.consumables)[d.id] ?? 0 }))),
      stats: () => {
        const now = w.pets.characterStats(w.statsBeforePets());
        const t = combatTuningFromStats(now);
        return { base: baseStatsForLevel(w.progress.level), now, combat: `戰鬥（測試設定）：每下 ${t.attackDamage}、${t.attackInterval.toFixed(3)} 秒一下` };
      },
      extra: (_body, btn) => {
        const go = (k: string, v: string | null): void => {
          const q = new URLSearchParams(location.search);
          if (v === null) q.delete(k);
          else q.set(k, v);
          location.search = q.toString();
        };
        btn(`模型 LOD：${MODEL_LOD_LABEL[this.lod]} → 換 ${this.lod === "hq" ? "Lite" : "HQ"}`, () => go("lod", this.lod === "hq" ? "lite" : "hq"));
        btn(this.charShadow === "blob" ? "角色即時陰影" : "腳下柔邊陰影", () => go("charshadow", this.charShadow === "blob" ? "realtime" : null));
      },
    });
    // Stage 9.6 第 3 段：HUD 任務追蹤、完成橫幅、NPC 頭上的「！」（單機；&hud=classic＝不顯示，HUD 和原本相同）
    if (w.quests?.enabled && this.params.get("hud") !== "classic") {
      const qh = new QuestHud(hudRoot, w.quests, {
        openPanel: () => this.panel.open("quest"),
        afterClaim: (ok, msg) => {
          this.hud.toast(msg, ok ? 2600 : 2400);
          if (ok) this.afterChange();
        },
      });
      this.questHud = qh;
      w.quests.on((n) => {
        if (n.kind === "progress" && n.completed) qh.notifyCompleted(n.id);
      });
    }
    window.addEventListener("resize", () => this.engine.resize());
    window.addEventListener("pagehide", () => this.remember());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.remember();
        this.engine.stopRenderLoop(this.frame);
      } else this.engine.runRenderLoop(this.frame);
    });
  }

  async init(): Promise<void> {
    const scene = this.scene;
    const w = this.w;
    // 角色模型：已驗收的初心者 C1.0-B5b（Stage 7.2 新版 Tripo 美術驗收不通過，已封存）。
    // 模組化換裝載入程式保留；只有網址加 &nv72=1 且封存的檔案有部署時才會使用（正式預覽不部署那些檔案）
    const modelsUrl = `${import.meta.env.BASE_URL}models/`;
    const useNew = this.params.get("nv72") === "1" && (await modularAvailable(modelsUrl, w.gender, this.lod));
    this.avatar = useNew
      ? await NoviceAvatar.loadModular(scene, { gender: w.gender, lod: this.lod, baseUrl: modelsUrl, appearance: w.save.character.appearance })
      : await NoviceAvatar.load(scene, { gender: w.gender, lod: this.lod, baseUrl: `${import.meta.env.BASE_URL}models/`, version: noviceVersionFor(w.gender, this.params) });
    this.avatar.setupShadow(this.charShadow, scene, this.shadows);
    // Stage 8.2：多人模式套用伺服器保存的外觀（髮色、武器）
    if (w.mp && !useNew && this.avatar.version !== "n75") await applyNoviceLook(scene, this.avatar, w.gender, w.save.character.appearance);
    else if (!w.mp && !useNew) this.hairTinted = tintNoviceHair(this.avatar, w.save.character.appearance.hairColor);
    const sky = scene.getMeshByName("PH_skyDome");
    if (sky) {
      const probe = new ReflectionProbe("villageEnv", 128, scene, true, true);
      probe.position = new Vector3(0, 0.8, 0);
      probe.renderList!.push(sky);
      probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      this.avatar.setMetalReflection(probe.cubeTexture);
    }
    this.avatar.root.position.copyFrom(this.pos);
    this.avatar.root.rotation.y = this.yaw;
    this.avatar.setAttackSpeed(w.pets.characterStats(w.statsBeforePets()).attackSpeed);
    this.syncFollower();
    this.installApi();
    // Stage 8.1：多人連線（?mp=1）。伺服器決定換地圖；遠端玩家用同一套模組化初心者
    const mp = w.mp;
    if (mp) {
      mp.attach(scene, this.lod, groundHeight, () => this.perf.avgFps(2));
      mp.onMap((map, me) => {
        if (map !== "village") this.w.travelTo({ map, x: me.x, z: me.z, yaw: me.yaw }, this.hp());
      });
    }
    // 正式美術、NPC、洛恩、商會（Claude B 全村整合）
    void import("../maps/village/VillageArtFull.ts")
      .then(async (m) => {
        // Stage 6.7（Claude B）：Tripo 正式 NPC 七位＋洛恩、N008 委託佈告欄；NPC 距離 LOD／遠距動作暫停沿用 B 的畫質設定
        const { villagePerfConfig } = await import("../maps/village/villagePerf.ts");
        const pc = villagePerfConfig(this.params, this.lod === "hq" ? "high" : "medium");
        return m.loadVillageArtFull(scene, this.lod === "lite", this.wq.world.worldCasters ? this.shadows : null, (msg) => (this.artStatus = msg), {
          lod: { lod: pc.npcLod, near: pc.lodNear, animThrottle: pc.animThrottle, animFar: pc.animFar },
          originalModels: false,
          npcSet: pc.npcSet,
        });
      })
      .then(async (full) => {
        const { VillageInteract } = await import("../maps/village/VillageInteract.ts");
        // Stage 9.4b：鐵匠鋪
        // Stage 9.4c：多人模式要伺服器有裝備功能才營業（裝備與金幣都在伺服器）
        if (w.equipActive) {
          const { SmithWindow } = await import("../maps/village/SmithWindow.ts");
          this.smith = new SmithWindow(w.equipUi, () => (w.mp ? (w.mp.client.inventory?.gold ?? w.mp.client.self?.gold ?? 0) : w.gold), () => this.afterChange());
        }
        this.interact = new VillageInteract(scene, full.merchant, {
          avatarUrl: `${import.meta.env.BASE_URL}models/village-p3/pm2_avatar.png`,
          goToMap: () => this.toField(),
          appraisal: w.appraisal,
          // Stage 9.3：多人模式的藥水由伺服器販售（金幣與數量在伺服器）；其餘商會功能不變
          guild: w.mp ? (await import("../economy/mpGuildService.ts")).createMpGuildService(w.guild, w.economy.consumables, { get shopSupported() { return w.mp!.shopSupported; }, get manaPotionSupported() { return w.mp!.manaPotionSupported; }, serverGold: () => w.mp!.client.inventory?.gold ?? w.mp!.client.self?.gold ?? null, itemCounts: () => w.mp!.itemCounts(), buyFromShop: (o, n, rid) => w.mp!.buyFromShop(o, n, rid) }) : w.guild,
          onChange: () => this.afterChange(),
          // Stage 9.6：任務「和某人說話」
          onNpcTalk: (id) => w.quests?.talk(id),
          smith: this.smith ?? undefined,
          autoPortals: true,
        });
        this.interact.npcs = full.npcs;
        this.interact.boardMeshes = full.board;
        this.interact.hookBoardTap();
        this.npcInfo = { ids: [...(full.npcs?.ids ?? [])], board: full.board.length > 0, merchant: !!full.merchant };
        // N009：多人模式時洛恩的巡邏／停下由伺服器決定（所有玩家看到同一個位置）
        w.mp?.bindRoan(full.merchant);
        // 洛恩的其他服務（飼料、進化、復活、培育指南）：接在角色存檔與金幣上
        const { connectPetMerchantService } = await import("../maps/village/petMerchant.ts");
        const { createWorldPetMerchantService } = await import("../economy/worldPetMerchant.ts");
        connectPetMerchantService(createWorldPetMerchantService({ pets: w.pets, save: w.save, economy: w.economy, appraisal: w.appraisal, persist: () => w.persist(), changed: () => this.afterChange() }));
        performance.mark("sw:art-loaded");
        this.perf.phase("mapReady");
        void scene.whenReadyAsync().then(() => this.perf.phase("shadersReady"));
        this.artStatus = full.errors.length ? `部分載入失敗：${full.errors.join("；")}` : "loaded";
      })
      .catch((e: unknown) => {
        this.perf.phase("mapReady");
        void scene.whenReadyAsync().then(() => this.perf.phase("shadersReady"));
        this.artStatus = `error: ${e instanceof Error ? e.message : String(e)}`;
      });
  }

  start(): void {
    performance.mark("sw:start");
    this.engine.runRenderLoop(this.frame);
    this.perf.phase("playable");
    const c = this.w.save.character;
    const first = this.w.isNew ? `歡迎${this.w.save.character.name ? `，${this.w.save.character.name}` : ""}！` + "來到星芽村！從南門前往星芽原野打怪；洛恩可以鑑定寵物、星願商會可以買賣。" : `回到星芽村（${this.w.gold} 金幣）`;
    this.hud.toast(first + (this.w.mode === "test" ? "（測試設定・非正式數值）" : ""), 4000);
    if (c.deaths > 0 && this.params.get("respawned") === "1") this.hud.toast("你在星願之泉復活了", 2500);
    // Stage 9.6：進村時提示目前的任務（任務追蹤的 HUD 還沒做；接在開場提示後面。單機才有）
    const curQuest = this.w.quests?.tracker(1)[0];
    if (curQuest) window.setTimeout(() => this.hud.toast(`目前的任務：${curQuest.title}｜${curQuest.text}（選單 → 任務）`, 3200), 4300);
  }

  private alphaBehind(yaw: number): number {
    return Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
  }

  private readonly portal = new PortalTrigger(VILLAGE_SOUTH_PORTAL);
  /** Stage 7.2：村莊 NPC（B Stage 6.7）載入結果 */
  private npcInfo: { ids: string[]; board: boolean; merchant: boolean } | null = null;

  private readonly rest = new RestState();
  private mpRestBusy = false;
  /** Stage 9.4c：多人模式的坐下／站起由伺服器決定（回血也在伺服器）；畫面的坐姿跟著伺服器的狀態（frame 裡同步） */
  private async mpToggleRest(): Promise<void> {
    const mp = this.w.mp!;
    if (this.mpRestBusy) return;
    this.mpRestBusy = true;
    const r = await mp.setRest(!mp.resting);
    this.mpRestBusy = false;
    if (!r.ok) this.hud.toast(REST_FAIL_TEXT[r.err as RestFail] ?? `現在不能坐下（${r.err}）`, 1400);
    else if (r.on) this.hud.toast("坐下休息：慢慢回復生命，移動會站起來", 1800);
  }
  private toggleRest(): void {
    if (this.w.mp) return void this.mpToggleRest();
    if (this.rest.sitting) return this.standUp();
    const fail = this.rest.sit(0, { down: false, busy: false });
    if (fail) return this.hud.toast(REST_FAIL_TEXT[fail], 1400);
    this.avatar.sitting = true;
    this.hud.setRest(true);
    this.hud.toast("坐下休息：慢慢回復生命，移動會站起來", 1800);
  }
  private standUp(): void {
    if (!this.rest.stand()) return;
    this.avatar.sitting = false;
    this.hud.setRest(false);
  }
  /** 村莊的生命在存檔裡（null＝滿血） */
  private updateRest(dt: number): void {
    // Stage 9.5：單機的魔力自然回復（村莊也會回；坐下開始回復之後另外加成）。多人模式的魔力在伺服器
    if (this.w.manaActive) this.w.tickMana(dt, this.rest.recovering);
    const hp = this.hp();
    if (!this.rest.sitting) return;
    const max = combatTuningFromStats(this.w.pets.characterStats(this.w.statsBeforePets())).maxHp;
    // 滿血（null）也要推進坐下的時間（魔力的坐下加成看這個）；這時候不會回血
    const n = this.rest.update(dt, hp ?? max, max);
    if (hp !== null && n > 0) this.w.save.character.hp = hp + n >= max ? null : hp + n;
  }

  private hp(): number | null {
    return this.w.save.character.hp;
  }

  private remember(): void {
    this.w.remember("village", this.pos.x, this.pos.z, this.yaw, this.hp());
    this.w.persist();
  }

  private toField(): void {
    // 多人模式：只有伺服器的換地圖通知可以切換地圖
    if (this.w.leaving || this.w.mp) return;
    this.w.travelTo({ ...FIELD_CAMP_ARRIVAL }, this.hp());
  }

  private questHud: QuestHud | null = null;
  private readonly markAt = new Vector3();
  private readonly markOut = new Vector3();
  /**
   * NPC 頭上的任務記號：NPC 腳下（站位的樓層高度 spot.floor，和 NpcP3 放模型的高度相同）往上 1.65 m 換成 HUD 座標；在鏡頭後面或 40 m 以外不顯示。
   * 2026-12-27：第一版是 2.3 m，CI 的截圖（run 52079734179）裡記號飄在頭上方約 1 m——從截圖換算 NPC 身高約 1.3 m（Q 版比例；其他玩家的名牌是 1.75 m）。
   */
  private projectNpc = (id: string): { x: number; y: number } | null => {
    const spot = NPC_SPOTS.find((n) => n.id === id);
    const cam = this.scene.activeCamera;
    if (!spot || !cam) return null;
    this.markAt.set(spot.x, spot.floor + 1.65, spot.z);
    const eng = this.scene.getEngine();
    const rw = eng.getRenderWidth();
    const rh = eng.getRenderHeight();
    Vector3.ProjectToRef(this.markAt, Matrix.IdentityReadOnly, this.scene.getTransformMatrix(), cam.viewport.toGlobal(rw, rh), this.markOut);
    if (!(this.markOut.z > 0 && this.markOut.z < 1) || Vector3.Distance(cam.globalPosition, this.markAt) > 40) return null;
    const scale = (this.hudRoot.clientWidth || window.innerWidth) / rw;
    return { x: this.markOut.x * scale, y: this.markOut.y * scale };
  };

  private afterChange(): void {
    this.syncFollower();
    this.avatar.setAttackSpeed(this.w.pets.characterStats(this.w.statsBeforePets()).attackSpeed);
    this.w.persist();
    this.panel.refresh();
    this.updateGold();
  }

  private updateGold(): void {
    const b = this.hudRoot.querySelector<HTMLSpanElement>(".hud-build");
    if (b) b.dataset.gold = String(this.w.gold);
  }

  private syncFollower(): void {
    const p = this.w.pets.enabled ? this.w.pets.equipped() : null;
    const sp = p ? this.w.pets.cfg.species.find((s) => s.id === p.species) : null;
    this.follower.setLook(p && sp && p.stage > 0 ? { species: p.species, stage: p.stage, motion: sp.motion, soul: isSoul(p) } : null);
  }

  private frame = (): void => {
    const dt = Math.min(this.engine.getDeltaTime() / 1000, 0.1);
    this.keyboard.update();
    const busy = this.interact?.busy ?? false;
    const m = busy ? { x: 0, y: 0 } : this.input.getMove();
    const v = inputToWorld(m.x, m.y, this.camera.forwardYaw);
    const l = Math.hypot(v.x, v.z);
    const s = l > 1 ? 1 / l : 1;
    const speed01 = Math.min(1, l);
    if (speed01 > 0.05) this.standUp();
    this.updateRest(dt);
    this.curSpeed = 0;
    const mp = this.w.mp;
    // Stage 9.4c：多人模式的坐姿與按鈕文字跟著伺服器的狀態（移動、換地圖時伺服器會讓角色站起來）
    if (mp && mp.resting !== this.avatar.sitting) {
      this.avatar.sitting = mp.resting;
      this.hud.setRest(mp.resting);
    }
    if (mp) {
      // Stage 8.1：移動交給多人連線（客戶端預測＋伺服器校正；速度與碰撞由伺服器以自己的時間計算）
      const st = mp.step(dt, speed01 > 0.05 ? v.x * s * speed01 : 0, speed01 > 0.05 ? v.z * s * speed01 : 0);
      this.pos.x = st.x;
      this.pos.z = st.z;
      this.yaw = st.yaw;
      this.curSpeed = st.speed;
    } else if (speed01 > 0.05) {
      const step = WALK_SPEED * speed01 * dt;
      const r = moveVillage(this.pos.x, this.pos.z, this.pos.x + v.x * s * step, this.pos.z + v.z * s * step);
      this.curSpeed = Math.hypot(r.x - this.pos.x, r.z - this.pos.z) / Math.max(dt, 1e-4);
      this.pos.x = r.x;
      this.pos.z = r.z;
      this.yaw = turnTowards(this.yaw, v.x, v.z, TUNING.player.turnSharpness, dt);
    }
    // Stage 7.1：踩進已開放的南方傳送陣 → 直接傳送（先存檔；只觸發一次）
    // 多人模式：傳送陣由伺服器判定（收到換地圖通知才切換）
    if (!mp && this.portal.update(this.pos.x, this.pos.z)) this.toField();
    const gy = groundHeight(this.pos.x, this.pos.z);
    this.pos.y = gy;
    this.avatar.update(dt, { speed: this.curSpeed }, gy);
    this.avatar.root.position.copyFrom(this.pos);
    this.avatar.root.rotation.y = this.yaw;
    this.camera.update(dt, this.pos, this.input.consumeCamera());
    this.sun.position.copyFrom(this.pos).subtractInPlace(this.sun.direction.scale(45));
    this.vshadows?.update(performance.now() / 1000, this.pos.x, this.pos.z);
    this.world.update(dt, this.pos.x, this.pos.z);
    this.interact?.update(performance.now() / 1000, this.pos.x, this.pos.z);
    this.follower.update(dt, this.avatar.petAnchor(this.earTmp), this.yaw, this.avatar.headHalfWidth);
    mp?.update(dt);
    this.scene.render();
    this.perf.update(dt);
    if (this.questHud) {
      // 視窗（商會、鐵匠鋪、對話、選單）開著時完成橫幅先不出現；星芽村沒有戰鬥，追蹤區不變淡
      this.questHud.update(false, busy || this.panel.isOpen, performance.now());
      this.questHud.updateMarks(this.projectNpc);
    }
    this.petTick += dt;
    if (this.petTick >= 1) {
      this.petTick = 0;
      const before = this.w.pets.save.pets.map((p) => `${p.stage}:${p.life ?? ""}`).join();
      this.w.pets.tick(Date.now());
      if (before !== this.w.pets.save.pets.map((p) => `${p.stage}:${p.life ?? ""}`).join()) this.afterChange();
    }
    this.saveTimer += dt;
    if (this.saveTimer >= 5) {
      this.saveTimer = 0;
      this.w.remember("village", this.pos.x, this.pos.z, this.yaw, this.hp());
    }
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      this.fpsTimer = 0;
      this.hud.setFps(this.perf.avgFps(2));
      const vMaxHp = combatTuningFromStats(this.w.pets.characterStats(this.w.statsBeforePets())).maxHp;
      const vMp = levelStats(this.w.progress.level).maxMp;
      // Stage 9.4c：伺服器有坐下功能時，村莊的生命條顯示伺服器的生命（坐下回血在伺服器結算）；其他情況和原本一樣
      const srv = this.w.mp?.restSupported ? this.w.mp.client.self : null;
      this.hud.setBars({ hp: srv ? srv.hp : (this.hp() ?? vMaxHp), maxHp: srv ? srv.maxHp : vMaxHp, mp: this.w.manaActive ? Math.floor(this.w.mana) : vMp, maxMp: vMp, exp: this.w.progress.exp, expToNext: this.w.progress.expToNext });
      this.hud.setLevel(this.w.progress.level);
      this.panel.refresh();
    }
  };

  private installApi(): void {
    const self = this;
    window.__starwishWorld = {
      ready: true,
      map: "village",
      info: () => ({
        map: "village",
        gender: self.w.gender,
        file: self.avatar.file,
        npcs: self.npcInfo,
        merchantPose: self.interact?.merchantPose ?? null,
        avatarModel: { modular: self.avatar.parts.length > 0, weapon: self.avatar.weapon, bones: self.avatar.bones, triangles: self.avatar.triangles, parts: self.avatar.parts.map((x) => ({ kind: x.kind, file: x.file, meshes: x.meshes.length, remapped: x.remapped })), clips: [...self.avatar.groups.keys()], attackClips: [...self.avatar.attackClips.keys()] },
        state: self.avatar.state,
        pos: [self.pos.x, self.pos.y, self.pos.z],
        gold: self.w.gold,
        hp: self.hp(),
        mana: { active: self.w.manaActive, mp: self.w.mana, maxMp: self.w.maxMana, saved: self.w.save.character.mp, ...self.w.manaStats, barText: document.querySelector(".bar-mp .bar-text")?.textContent ?? null, resting: self.rest.recovering },
        rest: { sitting: self.w.mp ? self.w.mp.resting : self.rest.sitting, healed: self.rest.healed, weight: self.avatar.sitWeight, headY: self.avatar.headAnchor().y - self.pos.y },
        items: { ...self.w.pets.save.items },
        bag: self.w.pets.bag().map((b) => ({ id: b.id, kind: b.kind, affixes: b.affixes, locked: !!b.locked })),
        pets: self.w.pets.save.pets.map((p) => ({ id: p.id, stage: p.stage, affixes: p.affixes, life: p.life ?? "alive", satiety: p.satiety ?? null, frozen: !!p.frozen })),
        equipped: self.w.pets.save.equippedId,
        followerVisible: self.follower.visible,
        followerSize: self.follower.size,
        ledger: self.w.save.wallet.ledger.slice(-20),
        deaths: self.w.save.character.deaths,
        level: self.w.progress.level,
        exp: self.w.progress.exp,
        appearance: { ...self.w.save.character.appearance },
        name: self.w.save.character.name,
        job: self.w.save.character.job,
        hairTinted: self.hairTinted,
        art: self.artStatus,
        interact: self.interact?.state() ?? null,
        portal: { armed: self.portal.isArmed, fired: self.portal.hasFired, dist: self.portal.distance(self.pos.x, self.pos.z), triggerR: self.portal.spec.triggerR },
        panel: self.panel.where,
        petGap: self.follower.headGap,
        headHalfWidth: self.avatar.headHalfWidth,
        quality: { lod: self.lod, render: self.params.get("quality") ?? "auto", scale: self.engine.getHardwareScalingLevel() },
        mode: self.w.mode,
        render: { drawCalls: self.perf.drawCalls, contextLost: self.contextLost, charShadow: self.charShadow },
        mp: self.w.mp ? { state: self.w.mp.client.state, pid: self.w.mp.client.pid, room: self.w.mp.client.room, stats: { ...self.w.mp.client.stats }, server: { ...self.w.mp.client.server }, remotes: self.w.mp.remoteInfo(), roan: self.w.mp.client.roan, roanPatrol: self.w.mp.client.roanPatrolTime(), merchantPose: self.interact?.merchantPose ? { x: self.interact.merchantPose.x, z: self.interact.merchantPose.z, paused: self.interact.merchantPose.paused } : null } : null,
        jumpButtonVisible: (self.hudRoot.querySelector<HTMLButtonElement>(".skill-3")?.style.display ?? "") !== "none" && /跳/.test(self.hudRoot.textContent ?? ""),
      }),
      teleport: (x: number, z: number, yaw?: number) => {
        self.pos.set(x, groundHeight(x, z), z);
        if (yaw !== undefined) self.yaw = yaw;
        self.avatar.root.position.copyFrom(self.pos);
        self.camera.snap(self.pos, self.alphaBehind(self.yaw), TUNING.camera.defaultBeta, TUNING.camera.distance);
      },
      setMove: (x: number, y: number) => (self.input.moveOverride = x === 0 && y === 0 ? null : { x, y }),
      activate: () => self.interact?.activate() ?? "none",
      confirmDialog: () => {
        const b = document.querySelector<HTMLButtonElement>('.vi-dlg button[data-a="go"]');
        b?.click();
        return !!b;
      },
      guild: (cmd: string) => self.interact?.guildCmd(cmd) ?? Promise.resolve(null),
      appraisal: () => self.w.appraisal,
      guildService: () => self.w.guild,
      // Stage 9.6（自動測試）：任務狀態（單機＝存檔；多人＝伺服器的狀態，多一個 mp: true；伺服器沒有任務功能時 enabled 是 false）
      quests: () => self.w.quests?.debug() ?? null,
      questHud: () => self.questHud?.debug() ?? null,
      // Stage 9.4b（自動測試）：裝備狀態；鐵匠鋪操作（和視窗按鈕走同一條路）；穿、脫
      equip: () => ({ active: self.w.equipActive, remote: self.w.equipUi.remote, bag: self.w.equipUi.bag(), worn: self.w.equipUi.worn().map((x) => ({ slot: x.slot, item: x.item })), offers: self.w.equipUi.offers(), legacy: { ...self.w.save.equipment }, logs: { drop: self.w.save.equip.dropLog.length, appraisal: self.w.save.equip.appraisalLog.length, enhance: self.w.save.equip.enhanceLog.length }, stats: self.w.pets.characterStats(self.w.statsBeforePets()), smith: self.smith?.state() ?? null }),
      smith: (cmd: string, arg = "", rid?: string) => {
        const sm = self.smith;
        if (!sm) return null;
        // 單機：立刻回傳視窗狀態（和原本一樣）；多人：等伺服器回覆後回傳（Promise）
        let pending: boolean | Promise<boolean> = true;
        if (cmd === "open") sm.open((arg || "buy") as never);
        else if (cmd === "tab") sm.show(arg as never);
        else if (cmd === "buy") pending = sm.buy(arg, rid);
        else if (cmd === "appraise") pending = sm.appraise(arg, rid);
        else if (cmd === "sell") pending = sm.sell(arg, rid);
        else if (cmd === "close") sm.close();
        return pending instanceof Promise ? pending.then(() => sm.state()) : sm.state();
      },
      // 自動測試用（單機存檔；和 give 一樣只改本機測試存檔）：給金幣（記在金幣紀錄「測試」）、設定等級
      grant: (gold: number, level?: number) => {
        if (self.w.mp) return null;
        if (gold > 0) credit(self.w.save.wallet, `test:grant:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`, "test", Math.floor(gold), "e2e");
        if (level !== undefined) Object.assign(self.w.save.character, sanitizeProgress(level, 0));
        self.afterChange();
        return { gold: self.w.gold, level: self.w.progress.level };
      },
      equipCmd: (cmd: string, arg: string) => {
        const eq = self.w.equipUi;
        const r = cmd === "wear" ? eq.wear(arg) : cmd === "takeOff" ? eq.takeOff(arg as never) : null;
        if (!r) return null;
        const fin = (x: { ok: true } | { ok: false; fail: string }): { ok: boolean; fail: string | null } => {
          if (x.ok) self.afterChange();
          return { ok: x.ok, fail: x.ok ? null : x.fail };
        };
        return r instanceof Promise ? r.then(fin) : fin(r);
      },
      give: (item: string, n = 1) => {
        self.w.pets.giveItem(item as never, n);
        self.afterChange();
      },
      save: () => JSON.parse(JSON.stringify(self.w.save)),
      toField: () => self.toField(),
      arrival: ARRIVAL_SPOT,
      // 效能診斷（perf/stage88-iphone-diag 分支專用，不部署）：主畫面與陰影貼圖的實際繪製量
      diag: () => {
        const sc = self.scene;
        const sm = self.shadows.getShadowMap();
        const list = (self.sun.shadowEnabled && sm?.renderList) || [];
        let casterTri = 0;
        let skinnedCasters = 0;
        let enabledCasters = 0;
        for (const m of list) {
          if (!m.isEnabled() || !m.isVisible) continue;
          enabledCasters++;
          const inst = (m as unknown as { thinInstanceCount?: number }).thinInstanceCount || 1;
          casterTri += (m.getTotalIndices() / 3) * Math.max(1, inst);
          if (m.skeleton) skinnedCasters++;
        }
        const receivers = sc.meshes.filter((m) => m.receiveShadows && m.isEnabled() && m.isVisible).length;
        const fx = (self.engine as unknown as { _compiledEffects?: Record<string, unknown> })._compiledEffects;
        return {
          quality: self.quality.level,
          worldQuality: { source: self.wq.source, world: self.wq.world, activeCasters: self.vshadows?.activeCasters ?? null, totalCasters: self.vshadows?.totalCasters ?? null },
          shadowCfg: { ...self.quality.shadows },
          postProcess: self.quality.postProcess,
          canvasAntialias: self.quality.canvasAntialias,
          maxPixelRatio: self.quality.maxPixelRatio,
          hwScaling: self.engine.getHardwareScalingLevel(),
          renderSize: [self.engine.getRenderWidth(), self.engine.getRenderHeight()],
          shadow: sm ? { enabled: self.sun.shadowEnabled, size: sm.getSize().width, pcss: self.shadows.useContactHardeningShadow, pcf: self.shadows.usePercentageCloserFiltering, filteringQuality: self.shadows.filteringQuality, refreshRate: sm.refreshRate, casters: list.length, enabledCasters, skinnedCasters, casterTriangles: Math.round(casterTri) } : null,
          main: { activeMeshes: sc.getActiveMeshes().length, activeTriangles: Math.round(sc.getActiveIndices() / 3) },
          drawCalls: self.perf.drawCalls,
          receivers,
          meshes: sc.meshes.length,
          materials: sc.materials.length,
          textures: sc.textures.length,
          skeletons: sc.skeletons.length,
          animationGroups: sc.animationGroups.length,
          effects: fx ? Object.keys(fx).length : null,
          avatarTriangles: self.avatar.triangles,
          art: self.artStatus,
          phases: self.perf.phases(),
          resolution: self.perf.resolutionInfo(),
          avgFps5: Math.round(self.perf.avgFps(5) * 10) / 10,
          marks: performance.getEntriesByType("mark").filter((e) => e.name.startsWith("sw:")).map((e) => [e.name, Math.round(e.startTime)]),
        };
      },
      setShadowEnabled: (on: boolean) => {
        self.sun.shadowEnabled = on;
      },
    };
  }
}
