/**
 * 怪物展示測試頁（Claude C）：?lab=monsters
 * 星廢垃圾場 M008～M013（V1）＋ M014（正式採用 V1.1，含第二種攻擊；V1 保留為 M014v1）集中驗收用：切換怪物、HQ／Lite、每組動作，
 * 可暫停、逐格、改速度、開關攻擊特效（屬性色、Boss 預警、魔導核心噴射）、顯示地面格線與碰撞圈。
 * Stage 8.7：「伺服器事件」按鈕用 D 的 boss 事件格式（公分／毫弧度／毫秒）模擬伺服器施放：可改半徑、角度、朝向、倍率、晚加入秒數、取消。
 * 網址參數：&m=M008～M014|M014v1（M014b＝M014，舊網址相容；預設 M008）、&q=hq|lite、&clip=Idle、&fx=0（關特效）、&manual=1（不自動播放；E2E 逐格控制）、
 *          &tier=high|medium|low（特效品質）、&mute=1
 * 本頁只看模型與動作外觀；怪物數值、技能傷害、範圍正式值都不在這裡決定。
 */
import "@babylonjs/loaders/glTF";
import {
  ArcRotateCamera,
  type AbstractMesh,
  type AnimationGroup,
  type AssetContainer,
  type LinesMesh,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  MeshBuilder,
  Scene,
  SceneLoader,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { GLTFFileLoader, GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF";
import { CombatFx } from "../integration/CombatFx.ts";
import { monsterAttackFxFor, BOSS_SKILL_FX } from "../core/monsterFx.ts";
import { BossCastSync } from "../integration/BossCastSync.ts";
import { BOSS_SERVER_SKILLS, decodeBossEvent, type BossCastInfo, type BossServerEvent } from "../core/bossSync.ts";
import { SKILLS } from "../core/skills.ts";
import type { ClipTiming } from "../core/timeline.ts";
import { parseTier, type VfxTier } from "../core/quality.ts";

const BASE = import.meta.env.BASE_URL;

export interface ShowcaseEntry {
  key: string;
  id: string;
  name: string;
  version: string;
  file: string; // 不含 _HQ.glb／_Lite.glb
  clips: string[];
  /** 碰撞半徑（GLB extras 沒有時用；星芽原野依 A 的 riggedSpec／地圖文件） */
  collision?: number;
}

/** 驗收清單（檔案都在 public/models/monsters/，與 assets/monster-rigs-m008-m014、assets/monster-m014-coreblast 相同） */
export const SHOWCASE: ShowcaseEntry[] = [
  // 第 10 輪：星芽原野 M002～M007（已驗收的版本，沒有重做；M001 星露啵啵是程式模型，不在這個頁面）
  { key: "M002", id: "M002", name: "苔角獸", version: "V1", file: "monsters/m002/M002_MossHornBeast_Rig_V1", clips: [], collision: 0.6 },
  { key: "M003", id: "M003", name: "雲絨鳥", version: "V1", file: "monsters/m003/M003_CloudFluffBird_Rig_V1", clips: [], collision: 0.5 },
  { key: "M004", id: "M004", name: "風羽狐", version: "V1.1", file: "monsters/m004/M004_WindfeatherFox_Rig_V1_1", clips: [], collision: 0.55 },
  { key: "M005", id: "M005", name: "星雲咩咩", version: "V1", file: "monsters/m005/M005_NebulaSheep_Rig_V1", clips: [], collision: 0.6 },
  { key: "M006", id: "M006", name: "胡蘿蔔大王", version: "V1", file: "monsters/m006/M006_CarrotKing_Rig_V1", clips: [], collision: 0.75 },
  { key: "M007", id: "M007", name: "王冠重錘兔", version: "V1", file: "monsters/m007/M007_CrownHammerRabbit_Rig_V1", clips: [], collision: 1.3 },
  { key: "M008", id: "M008", name: "垃圾史萊姆", version: "V1", file: "monsters/m008/M008_JunkSlime_Rig_V1", clips: [] },
  { key: "M009", id: "M009", name: "鐵罐機兵", version: "V1", file: "monsters/m009/M009_TinSoldier_Rig_V1", clips: [] },
  { key: "M010", id: "M010", name: "廢材獵犬", version: "V1", file: "monsters/m010/M010_ScrapHound_Rig_V1", clips: [] },
  { key: "M011", id: "M011", name: "回收無人機", version: "V1", file: "monsters/m011/M011_RecycleDrone_Rig_V1", clips: [] },
  // 第 10 輪修正候選：V1 的 Death 第一格就在地上（懸浮 0.6 m 瞬間掉到地面）；V1.1 只改 Death（從懸浮掉下），其他動作與 V1 完全相同
  { key: "M011v11", id: "M011", name: "回收無人機（V1.1 修正候選）", version: "V1.1", file: "monsters/m011/M011_RecycleDrone_Rig_V1_1", clips: [] },
  { key: "M012", id: "M012", name: "垃圾堆巨人", version: "V1", file: "monsters/m012/M012_JunkGiant_Rig_V1", clips: [] },
  { key: "M013", id: "M013", name: "廢鐵鐮螂", version: "V1", file: "monsters/m013/M013_ScrapMantis_Rig_V1", clips: [] },
  // M014 正式採用 V1.1（使用者 2026-11-29 指定）：重拳震地＋魔導核心噴射都在這個檔案；V1 保留比對用
  { key: "M014", id: "M014", name: "廢棄機甲王", version: "V1.1", file: "monsters/m014/M014_ScrapMechKing_Rig_V1_1", clips: [] },
  { key: "M014v1", id: "M014", name: "廢棄機甲王（V1 舊版，保留）", version: "V1", file: "monsters/m014/M014_ScrapMechKing_Rig_V1", clips: [] },
];
const STD_ORDER = ["Idle", "Move", "Run", "Attack", "AttackCoreBlast", "Hurt", "Death", "Respawn"];
const LOOPING = new Set(["Idle", "Move", "Run"]);

type MonsterExtras = {
  heightM?: number; collisionRadiusM?: number; level?: string; element?: string; class?: string; version?: string;
  hoverHeightM?: number; clips?: Record<string, { duration: number; hitTime?: number; nativeSpeedMps?: number }>;
  bossAttack?: Record<string, unknown>; bossAttack2?: { coreSocket?: { bone: string; localOffsetM: number[] } } & Record<string, unknown>;
  [k: string]: unknown;
};

/** GLB 的 JSON 區塊：讀根節點 extras.monster（Babylon 不一定保留在 metadata） */
async function readExtras(url: string): Promise<{ extras: MonsterExtras; bytes: number; tris: number; joints: number }> {
  const buf = await (await fetch(url)).arrayBuffer();
  const dv = new DataView(buf);
  const len = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len))) as {
    nodes?: { extras?: { monster?: MonsterExtras } }[]; accessors?: { count: number }[]; meshes?: { primitives: { indices?: number }[] }[]; skins?: { joints: number[] }[];
  };
  const node = (json.nodes ?? []).find((n) => n.extras?.monster);
  let tris = 0;
  for (const m of json.meshes ?? []) for (const p of m.primitives) if (p.indices !== undefined) tris += (json.accessors?.[p.indices]?.count ?? 0) / 3;
  return { extras: node?.extras?.monster ?? {}, bytes: buf.byteLength, tris, joints: json.skins?.[0]?.joints.length ?? 0 };
}

export async function startMonsterShowcaseLab(canvas: HTMLCanvasElement, hudRoot: HTMLElement): Promise<void> {
  const qs = new URLSearchParams(location.search);
  const manual = qs.get("manual") === "1";
  const tier: VfxTier = parseTier(qs.get("tier"), "high");
  let fxOn = qs.get("fx") !== "0";
  const errors: string[] = [];
  window.addEventListener("error", (e) => errors.push(String(e.message)));

  const engine = new Engine(canvas, true, { stencil: true, antialias: true, adaptToDeviceRatio: false });
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.09, 0.1, 0.16, 1);
  scene.ambientColor = new Color3(0.35, 0.35, 0.42);
  const hemi = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.1), scene);
  hemi.intensity = 0.95;
  hemi.groundColor = new Color3(0.3, 0.28, 0.36);
  const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.6), scene);
  sun.intensity = 1.15;
  const cam = new ArcRotateCamera("cam", Math.PI / 2 - 0.6, 1.2, 5, new Vector3(0, 0.6, 0), scene);
  cam.attachControl(canvas, true);
  cam.lowerRadiusLimit = 0.5;
  cam.wheelDeltaPercentage = 0.02;
  cam.minZ = 0.05;

  // 地面：每 1 m 一格；原點十字；碰撞圈（依 GLB extras）
  const ground = MeshBuilder.CreateGround("showGround", { width: 60, height: 60 }, scene);
  const gm = new StandardMaterial("showGroundMat", scene);
  gm.diffuseColor = new Color3(0.2, 0.22, 0.27);
  gm.specularColor = Color3.Black();
  ground.material = gm;
  ground.isPickable = false;
  const lines: Vector3[][] = [];
  for (let i = -15; i <= 15; i++) {
    lines.push([new Vector3(i, 0.002, -15), new Vector3(i, 0.002, 15)]);
    lines.push([new Vector3(-15, 0.002, i), new Vector3(15, 0.002, i)]);
  }
  const grid = MeshBuilder.CreateLineSystem("showGrid", { lines }, scene);
  grid.color = new Color3(0.36, 0.4, 0.5);
  grid.isPickable = false;
  const axis = MeshBuilder.CreateLineSystem("showAxis", { lines: [[new Vector3(0, 0.004, 0), new Vector3(0, 0.004, 1.5)], [new Vector3(-0.3, 0.004, 0), new Vector3(0.3, 0.004, 0)]] }, scene);
  axis.color = new Color3(1, 0.85, 0.3);
  let ring: LinesMesh | null = null;

  // 鏡頭預設在怪物正前方偏右（Babylon 中 glTF 的 +Z＝怪物正前方，alpha＝π/2 在 +Z 那一側）
  const fx = new CombatFx({ scene, camera: cam, hudRoot, tier, env: "dark", audio: qs.get("mute") !== "1" });
  fx.setGround(() => 0);

  // ------------------------------------------------------------------ 目前的怪物
  type Loaded = { entry: ShowcaseEntry; q: "hq" | "lite"; container: AssetContainer; root: TransformNode; groups: Map<string, AnimationGroup>; meshes: AbstractMesh[];
    extras: MonsterExtras; bytes: number; tris: number; joints: number; chest: TransformNode | null };
  let cur: Loaded | null = null;
  let clip = qs.get("clip") ?? "Idle";
  let t = 0;
  let speed = 1;
  let paused = false;
  let loop = true;
  let fxHandle: { cancel(o?: { fade?: number }): void } | null = null;
  const fxLog: { t: number; kind: string }[] = [];
  const bossPos = new Vector3(0, 0, 0);
  let bossYaw = 0;
  const src = { position: () => bossPos, yaw: () => bossYaw };

  // ------------------------------------------------------------------ Stage 8.7：模擬伺服器 boss 事件（D 的格式）
  const SERVER_EPOCH_MS = 1_700_000_000_000;
  const serverNow = () => SERVER_EPOCH_MS + Math.round(fx.time * 1000);
  let serverSeq = 0;
  const serverEvents = new Map<number, BossServerEvent>();
  const coreFn = (): (() => Vector3) | undefined => {
    const chest = cur?.chest;
    if (!chest) return undefined;
    const off = cur!.extras.bossAttack2?.coreSocket?.localOffsetM ?? BOSS_SKILL_FX.M014_CoreBlast!.coreSocket.localOffset;
    return () => Vector3.TransformCoordinates(new Vector3(off[0] ?? 0, off[1] ?? 0, off[2] ?? 0), chest.getWorldMatrix());
  };
  const bossSync = new BossCastSync(fx, () => (cur?.entry.id === "M014" ? { position: src.position, yaw: src.yaw, core: coreFn() } : null), {
    onStart: (c, clipName, ct) => { fxLog.push({ t: Math.round(ct * 1000) / 1000, kind: `bossCast:${c.skill}:${clipName}` }); },
  });
  /** 與 D 的 BossDirector.start 相同的編碼（伺服器的範圍值由參數決定；預設＝C 的建議值） */
  function makeServerEvent(skill: "M014_Slam" | "M014_CoreBlast", o: { rate?: number; yawDeg?: number; radius?: number; angleDeg?: number; forward?: number; ago?: number } = {}): BossServerEvent {
    const r = o.rate && o.rate > 0 ? o.rate : 1;
    const yaw = ((o.yawDeg ?? 0) * Math.PI) / 180;
    const slam = skill === "M014_Slam";
    const a = BOSS_SERVER_SKILLS[skill]!;
    const fwd = o.forward ?? (slam ? a.slam!.telegraph!.centreForward : a.cone!.cone.apexForward);
    const tel = slam ? { from: a.slam!.telegraph!.from, until: a.slam!.telegraph!.until } : { from: a.cone!.chargeFrom, until: a.cone!.releaseAt };
    const hits = slam ? [a.slam!.hitTime] : a.cone!.hitTicks;
    const duration = slam ? 2.6 : a.cone!.clipEnd;
    const radius = o.radius ?? (slam ? a.slam!.telegraph!.radius : a.cone!.cone.radius);
    const cm = (m: number) => Math.round(m * 100);
    return {
      k: "boss", bc: ++serverSeq, m: 14, s: skill, st: serverNow() - Math.round((o.ago ?? 0) * 1000),
      x: cm(bossPos.x), z: cm(bossPos.z), y: Math.round(Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 1000), r: Math.round(r * 1000),
      sh: slam ? 1 : 2, cx: cm(bossPos.x + Math.sin(yaw) * fwd), cz: cm(bossPos.z + Math.cos(yaw) * fwd), rad: cm(radius),
      ...(slam ? {} : { ang: o.angleDeg ?? a.cone!.cone.angleDeg }),
      tf: Math.round((tel.from / r) * 1000), tu: Math.round((tel.until / r) * 1000), hs: hits.map((h) => Math.round((h / r) * 1000)), dur: Math.round((duration / r) * 1000),
    };
  }
  /** NetClient.bossCastsActive() 的模擬：已結束的移除 */
  function syncServer(): BossCastInfo[] {
    const now = serverNow();
    const list: BossCastInfo[] = [];
    for (const [bc, e] of serverEvents) {
      if (now - e.st > e.dur) { serverEvents.delete(bc); continue; }
      list.push(decodeBossEvent(e, now));
    }
    bossSync.sync(list);
    return list;
  }
  let serverAnim: { e: BossServerEvent; clip: string } | null = null;

  const dur = (name: string): number => {
    const g = cur?.groups.get(name);
    if (!g) return 0;
    return (g.to - g.from) / 60;
  };

  function applyPose(): void {
    if (!cur) return;
    for (const [name, g] of cur.groups) {
      if (name !== clip) {
        if (g.isPlaying || g.isStarted) g.stop();
        continue;
      }
      if (!g.isStarted) { g.start(false, 1, g.from, g.to); g.pause(); }
      g.goToFrame(g.from + Math.min(t, dur(name)) * 60);
    }
  }

  function startFx(): void {
    fxHandle?.cancel();
    fxHandle = null;
    if (!fxOn || !cur) return;
    if (clip === "Attack") {
      const def = monsterAttackFxFor(cur.entry.id);
      if (def) {
        fxHandle = fx.monsterAttack(def, src, { targetIsSelf: true });
        fxLog.push({ t: 0, kind: `monsterAttack:${def.id}` });
      }
    } else if (clip === "AttackCoreBlast") {
      const def = BOSS_SKILL_FX.M014_CoreBlast!;
      const chest = cur.chest;
      const off = cur.extras.bossAttack2?.coreSocket?.localOffsetM ?? def.coreSocket.localOffset;
      fxHandle = fx.bossSkill(def, src, {
        selfInside: () => true,
        core: chest ? () => Vector3.TransformCoordinates(new Vector3(off[0] ?? 0, off[1] ?? 0, off[2] ?? 0), chest.getWorldMatrix()) : undefined,
        onEvent: (e) => fxLog.push({ t: Math.round(t * 1000) / 1000, kind: e.kind }),
      });
      fxLog.push({ t: 0, kind: "bossSkill:M014_CoreBlast" });
    }
  }

  function resetServer(): void {
    serverEvents.clear();
    serverAnim = null;
    bossSync.sync([]);
    bossYaw = 0;
    if (cur) cur.root.rotation.y = 0;
  }

  function setClip(name: string): void {
    if (!cur || !cur.groups.has(name)) return;
    resetServer();
    clip = name;
    t = 0;
    loop = LOOPING.has(name);
    fx.vfx.clear();
    fxLog.length = 0;
    applyPose();
    startFx();
    refreshUi();
  }

  async function load(key: string, q: "hq" | "lite"): Promise<boolean> {
    const entry = SHOWCASE.find((e) => e.key === (key === "M014b" ? "M014" : key));
    if (!entry) return false;
    fxHandle?.cancel();
    fxHandle = null;
    resetServer();
    fx.vfx.clear();
    if (cur) {
      cur.root.dispose(false, true);
      cur.container.dispose();
      cur = null;
    }
    const file = `${entry.file}_${q === "hq" ? "HQ" : "Lite"}.glb`;
    const info = await readExtras(`${BASE}models/${file}`);
    const obs = SceneLoader.OnPluginActivatedObservable.add((plugin) => {
      if (plugin instanceof GLTFFileLoader) plugin.animationStartMode = GLTFLoaderAnimationStartMode.NONE;
    });
    let container: AssetContainer;
    try {
      const slash = file.lastIndexOf("/");
      container = await SceneLoader.LoadAssetContainerAsync(`${BASE}models/${file.slice(0, slash + 1)}`, file.slice(slash + 1), scene);
    } finally {
      SceneLoader.OnPluginActivatedObservable.remove(obs);
    }
    container.addAllToScene();
    const root = new TransformNode(`show_${key}`, scene);
    for (const n of container.rootNodes) n.parent = root;
    const groups = new Map<string, AnimationGroup>();
    for (const g of container.animationGroups) { g.stop(); groups.set(g.name, g); }
    entry.clips = STD_ORDER.filter((c) => groups.has(c)).concat([...groups.keys()].filter((c) => !STD_ORDER.includes(c)));
    const meshes = root.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0);
    for (const m of meshes) m.isPickable = false;
    const chest = container.transformNodes.find((n) => n.name === "Chest") ?? null;
    cur = { entry, q, container, root, groups, meshes, extras: info.extras, bytes: info.bytes, tris: info.tris, joints: info.joints, chest };
    // 鏡頭與碰撞圈
    const h = info.extras.heightM ?? 1;
    cam.target.set(0, h * 0.5 + (info.extras.hoverHeightM ?? 0) * 0.5, 0);
    cam.radius = Math.max(2.2, h * 2.6 + (key.startsWith("M014") ? 4 : 0));
    ring?.dispose();
    const r = info.extras.collisionRadiusM ?? entry.collision ?? 0.5;
    const pts: Vector3[] = [];
    for (let i = 0; i <= 64; i++) pts.push(new Vector3(Math.sin((i / 64) * Math.PI * 2) * r, 0.006, Math.cos((i / 64) * Math.PI * 2) * r));
    ring = MeshBuilder.CreateLines("showRing", { points: pts }, scene);
    ring.color = new Color3(0.4, 0.95, 0.6);
    setClip(groups.has(clip) ? clip : "Idle");
    return true;
  }

  /** 蒙皮後的世界最低點（m）：檢查穿地、懸浮高度 */
  function minY(): number {
    if (!cur) return 0;
    let y = Infinity;
    for (const m of cur.meshes) {
      m.refreshBoundingInfo({ applySkeleton: true });
      y = Math.min(y, m.getBoundingInfo().boundingBox.minimumWorld.y);
    }
    return y;
  }

  function step(dt: number): void {
    if (!cur) return;
    const d = dur(clip);
    let nt = t + dt * speed;
    if (nt > d) {
      if (loop) { nt = nt % Math.max(d, 1e-3); if (!LOOPING.has(clip)) { fx.vfx.clear(); fxLog.length = 0; startFx(); } }
      else nt = d;
    }
    const adv = nt >= t ? nt - t : nt;
    t = nt;
    fx.advance(adv);
    if (serverEvents.size || bossSync.active().length) {
      syncServer();
      if (serverAnim) {
        // 動作跟著伺服器時間（晚加入從已過時間開始；倍率＝伺服器的 r）
        const e = serverAnim.e;
        const ago = (serverNow() - e.st) / 1000;
        t = Math.min(dur(serverAnim.clip), Math.max(0, ago) * (e.r / 1000));
        if (ago > e.dur / 1000) serverAnim = null;
      }
    }
    applyPose();
    fx.updateVisuals(adv);
  }

  // ------------------------------------------------------------------ 介面（手機直向／橫向都能點）
  const ui = document.createElement("div");
  ui.style.cssText = "position:absolute;left:max(8px,env(safe-area-inset-left));top:max(8px,env(safe-area-inset-top));right:8px;pointer-events:none;font:13px system-ui,sans-serif;color:#eef";
  hudRoot.appendChild(ui);
  const btn = (label: string, on: () => void, active = false): HTMLButtonElement => {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = `pointer-events:auto;margin:2px;padding:6px 9px;border-radius:8px;border:1px solid #7896c8;background:${active ? "#3d5fa8" : "rgba(20,26,44,.8)"};color:#eef;font-size:13px`;
    b.onclick = on;
    return b;
  };
  const info = document.createElement("div");
  info.style.cssText = "pointer-events:none;margin-top:4px;background:rgba(10,14,26,.7);padding:6px 8px;border-radius:8px;max-width:560px;white-space:pre-line";
  function refreshUi(): void {
    ui.innerHTML = "";
    const row1 = document.createElement("div");
    for (const e of SHOWCASE) row1.appendChild(btn(`${e.key}${e.version === "V1.1" ? "" : ""}`, () => void load(e.key, cur?.q ?? "hq"), cur?.entry.key === e.key));
    ui.appendChild(row1);
    const row2 = document.createElement("div");
    row2.appendChild(btn("HQ", () => cur && void load(cur.entry.key, "hq"), cur?.q === "hq"));
    row2.appendChild(btn("Lite", () => cur && void load(cur.entry.key, "lite"), cur?.q === "lite"));
    for (const c of cur?.entry.clips ?? []) row2.appendChild(btn(c, () => setClip(c), c === clip));
    ui.appendChild(row2);
    const row3 = document.createElement("div");
    row3.appendChild(btn(paused ? "▶ 播放" : "⏸ 暫停", () => { paused = !paused; refreshUi(); }));
    row3.appendChild(btn("逐格 +1/60", () => { paused = true; step(1 / 60); refreshUi(); }));
    for (const s of [0.25, 0.5, 1]) row3.appendChild(btn(`${s}×`, () => { speed = s; refreshUi(); }, speed === s));
    row3.appendChild(btn(loop ? "循環：開" : "循環：關", () => { loop = !loop; refreshUi(); }, loop));
    row3.appendChild(btn(fxOn ? "特效：開" : "特效：關", () => { fxOn = !fxOn; setClip(clip); }, fxOn));
    if (cur?.entry.id === "M014" && cur.groups.has("AttackCoreBlast")) {
      // Stage 8.7：用 D 的 boss 事件格式模擬伺服器施放（範圍、時間都從事件讀）
      const row4 = document.createElement("div");
      row4.appendChild(btn("伺服器：重拳", () => { serverCast("M014_Slam"); }));
      row4.appendChild(btn("重拳 半徑 5.5 m", () => { serverCast("M014_Slam", { radius: 5.5 }); }));
      row4.appendChild(btn("伺服器：噴射", () => { serverCast("M014_CoreBlast"); }));
      row4.appendChild(btn("噴射 7 m／35° 轉 40°", () => { serverCast("M014_CoreBlast", { radius: 7, angleDeg: 35, yawDeg: 40 }); }));
      row4.appendChild(btn("晚加入 +0.9 s", () => { serverCast("M014_CoreBlast", { ago: 0.9 }); }));
      row4.appendChild(btn("取消（bcancel）", () => { serverEvents.clear(); serverAnim = null; }));
      ui.appendChild(row4);
    }
    ui.appendChild(row3);
    if (cur) {
      const x = cur.extras;
      const c = x.clips?.[clip];
      info.textContent = `${cur.entry.key} ${cur.entry.name} ${cur.entry.version} ${cur.q.toUpperCase()}　Lv${x.level ?? "?"}・${x.element ?? "?"}・${x.class ?? ""}\n` +
        `高 ${x.heightM ?? "?"} m　碰撞 ${x.collisionRadiusM ?? "?"} m${x.hoverHeightM ? `　懸浮 ${x.hoverHeightM} m` : ""}　${Math.round(cur.tris)} 面　${cur.joints} 關節　${(cur.bytes / 1e6).toFixed(2)} MB\n` +
        `${clip}：${dur(clip).toFixed(2)} s${c?.hitTime !== undefined ? `　命中 ${c.hitTime} s` : ""}${c?.nativeSpeedMps ? `　原生速度 ${c.nativeSpeedMps} m/s` : ""}　t = ${t.toFixed(2)} s\n` +
        "綠圈＝碰撞半徑　黃線＝正前方（+Z）　格線 1 m";
    }
    ui.appendChild(info);
  }

  // ------------------------------------------------------------------ 取消施放測試（Stage 8.7 規格：施法圈 0.15～0.2 秒淡出、停止尚未觸發的命中）
  async function cancelTest(cancelAt = 0.45): Promise<Record<string, unknown>> {
    const res = await fetch(`${BASE}combat-vfx/novice_combat_male.json`);
    const data = (await res.json()) as { clips: Record<string, ClipTiming> };
    const skill = SKILLS.find((s) => s.id === "star_meteor")!;
    const clipT = data.clips[skill.clip]!;
    const node = new TransformNode("cancelActor", scene);
    node.position.set(3, 0, 0);
    fx.register({ id: "caster", owner: "self", root: node, position: () => node.position, yaw: () => 0, target: () => new Vector3(3, 0.8, 4) });
    fx.vfx.clear();
    let hits = 0, projectiles = 0;
    const h = fx.playSkill("caster", skill, clipT, 1, { onHit: () => { hits++; }, onProjectile: (_e, vis) => { projectiles++; vis?.dispose(false); } });
    const dt = 1 / 60;
    let tt = 0;
    while (tt < cancelAt) { fx.advance(dt); fx.updateVisuals(dt); tt += dt; }
    const circleKeys = new Set(["circle", "circleBig"]);   // VfxSystem 物件池的鍵（magicCircle／magicCircleBig）
    const before = fx.vfx.debugActive().filter((a) => circleKeys.has(a.key));
    h?.cancel();
    const trace: { t: number; n: number; maxVis: number }[] = [];
    let goneAt = -1;
    for (let i = 1; i <= 60; i++) {
      fx.advance(dt); fx.updateVisuals(dt);
      const act = fx.vfx.debugActive().filter((a) => circleKeys.has(a.key));
      trace.push({ t: Math.round(i * dt * 1000) / 1000, n: act.length, maxVis: Math.max(0, ...act.map((a) => a.vis)) });
      if (goneAt < 0 && act.length === 0) goneAt = i * dt;
    }
    const releaseT = (clipT.marks["release"] as number | undefined) ?? -1;
    fx.unregister("caster");
    node.dispose();
    return { skill: skill.id, cancelAt, releaseMark: releaseT, circlesBefore: before.length, goneAfterS: Math.round(goneAt * 1000) / 1000, hitsAfter: hits, projectilesAfter: projectiles, trace: trace.slice(0, 16), stats: { ...fx.cancelStats } };
  }

  /** 怪物攻擊取消（Boss 被打斷／死亡）：預警淡出 */
  function bossCancelTest(at = 0.8): Record<string, unknown> {
    if (!cur || !cur.groups.has("AttackCoreBlast")) return { skipped: true };
    setClip("AttackCoreBlast");
    const dt = 1 / 60;
    while (t < at) step(dt);
    const before = fx.vfx.debugActive().filter((a) => a.key.startsWith("cone")).length;
    fxHandle?.cancel();
    let goneAt = -1;
    const kinds: string[] = [];
    const n0 = fxLog.length;
    for (let i = 1; i <= 120; i++) {
      step(dt);
      if (goneAt < 0 && fx.vfx.debugActive().filter((a) => a.key.startsWith("cone")).length === 0) goneAt = i * dt;
    }
    for (const e of fxLog.slice(n0)) kinds.push(e.kind);
    const jet = fx.vfx.debugParticles().filter((p) => p.key.startsWith("flame") && p.emitting).length;
    setClip("Idle");
    return { cancelAt: at, conesBefore: before, goneAfterS: Math.round(goneAt * 1000) / 1000, eventsAfterCancel: kinds, jetSystemsAfter: jet };
  }

  /** FX 時間軸記錄（E2E）：從頭逐格播放 clip，記錄每格作用中的預警／噴射／命中特效 */
  function fxTimeline(name: string, dt = 1 / 60): { clip: string; duration: number; frames: { t: number; keys: string[]; ps: string[] }[]; counts: number[]; events: { t: number; kind: string }[] } {
    setClip(name);
    loop = false;
    const frames: { t: number; keys: string[]; ps: string[] }[] = [];
    const counts: number[] = [];   // 作用中的地裂（groundCrack，池鍵 crack）數量：增加的那一格＝新的命中爆炸
    const nBlast = () => fx.vfx.debugActive().filter((a) => a.key === "crack").length;
    const d = dur(name);
    counts.push(nBlast());
    frames.push({ t: 0, keys: fx.vfx.debugActive().map((a) => a.key), ps: fx.vfx.debugParticles().filter((p) => p.emitting).map((p) => p.key) });
    while (t < d - 1e-6) {
      step(dt);
      frames.push({ t: Math.round(t * 1000) / 1000, keys: [...new Set(fx.vfx.debugActive().map((a) => a.key))], ps: [...new Set(fx.vfx.debugParticles().filter((p) => p.emitting).map((p) => p.key))] });
      counts.push(nBlast());
    }
    return { clip: name, duration: d, frames, counts, events: [...fxLog] };
  }

  /** 開始一次模擬的伺服器施放（Boss 動作與特效都依伺服器時間；ago＞0＝晚加入／重連） */
  function serverCast(skill: "M014_Slam" | "M014_CoreBlast", o: { rate?: number; yawDeg?: number; radius?: number; angleDeg?: number; forward?: number; ago?: number } = {}): BossServerEvent | null {
    if (!cur || cur.entry.id !== "M014") return null;
    const clipName = BOSS_SERVER_SKILLS[skill]!.clip;
    if (!cur.groups.has(clipName)) return null;
    fxHandle?.cancel();
    fxHandle = null;
    resetServer();
    fx.vfx.clear();   // 展示頁：上一次施放留下的地裂不要混進這次畫面
    bossYaw = ((o.yawDeg ?? 0) * Math.PI) / 180;
    cur.root.rotation.y = bossYaw;
    clip = clipName;
    loop = false;
    fxLog.length = 0;
    const e = makeServerEvent(skill, o);
    serverEvents.set(e.bc, e);
    serverAnim = { e, clip: clipName };
    syncServer();
    t = Math.min(dur(clipName), ((serverNow() - e.st) / 1000) * (e.r / 1000));
    applyPose();
    refreshUi();
    return e;
  }

  /** E2E：模擬伺服器施放並逐格記錄（時間＝伺服器施放開始起算的秒數） */
  function serverTimeline(skill: "M014_Slam" | "M014_CoreBlast", o: { rate?: number; yawDeg?: number; radius?: number; angleDeg?: number; forward?: number; ago?: number;
    resendAt?: number; removeAt?: number } = {}, dt = 1 / 60) {
    fx.vfx.clear();
    speed = 1;
    paused = true;
    const s0 = { ...fx.bossSyncStats };
    const e = serverCast(skill, o);
    if (!e) return null;
    const ago0 = o.ago ?? 0;
    const frames: { t: number; keys: string[]; ps: string[]; zones: { key: string; pos: number[]; rotY: number; baseScale: number; vis: number }[]; anim: number; cracks: number; auras: number }[] = [];
    const snap = (tt: number) => {
      const act = fx.vfx.debugActive();
      frames.push({ t: Math.round(tt * 1000) / 1000, keys: [...new Set(act.map((a) => a.key))], ps: [...new Set(fx.vfx.debugParticles().filter((p) => p.emitting).map((p) => p.key))],
        zones: act.filter((a) => a.key === "circleBig" || a.key.startsWith("cone")).map((a) => ({ key: a.key, pos: a.pos, rotY: a.rotY, baseScale: a.baseScale, vis: a.vis })), anim: Math.round(t * 1000) / 1000,
        cracks: act.filter((a) => a.key === "crack").length, auras: act.filter((a) => a.key === "aura").length });
    };
    snap(ago0);
    let tt = ago0;
    const end = e.dur / 1000 + 0.3;
    let resent = false, removed = false;
    while (tt < end) {
      if (o.resendAt !== undefined && !resent && tt >= o.resendAt) { resent = true; serverEvents.set(e.bc, { ...e }); }    // 重連：完整同步補送同一個 bc
      if (o.removeAt !== undefined && !removed && tt >= o.removeAt) { removed = true; serverEvents.delete(e.bc); }       // bcancel：清單拿掉
      step(dt);
      tt += dt;
      snap(tt);
    }
    const counts = frames.map((f) => f.cracks);
    const st = fx.bossSyncStats;
    return { event: e, decoded: decodeBossEvent(e, e.st + ago0 * 1000), frames, counts, log: [...fxLog], sync: { ...bossSync.stats },
      stats: { casts: st.casts - s0.casts, lateJoins: st.lateJoins - s0.lateJoins, skipped: st.skipped - s0.skipped, cancels: st.cancels - s0.cancels } };
  }

  function poseAt(name: string, tt: number): boolean {
    if (!cur?.groups.has(name)) return false;
    if (clip !== name) setClip(name);
    t = tt;
    applyPose();
    scene.render();
    return true;
  }

  (window as unknown as Record<string, unknown>).__mshow = {
    ready: false,
    errors,
    list: () => SHOWCASE.map((e) => ({ key: e.key, id: e.id, version: e.version, file: e.file })),
    load: (key: string, q: "hq" | "lite" = "hq") => load(key, q),
    clips: () => (cur ? cur.entry.clips.map((c) => ({ name: c, duration: Math.round(dur(c) * 1000) / 1000 })) : []),
    extras: () => cur?.extras ?? null,
    info: () => (cur ? { key: cur.entry.key, q: cur.q, tris: cur.tris, joints: cur.joints, bytes: cur.bytes, meshes: cur.meshes.length, skeletons: cur.container.skeletons.length } : null),
    pose: (name: string, tt: number) => poseAt(name, tt),
    setClip,
    step: (dt: number) => step(dt),
    time: () => t,
    minY,
    /** 蒙皮後（CPU 計算）前半部最低的頂點：砸地類攻擊的武器落點（Babylon 世界座標） */
    lowestFront: (name: string, tt: number) => {
      if (!cur) return null;
      poseAt(name, tt);
      const h = cur.extras.heightM ?? 1;
      let best: number[] | null = null;
      for (const m of cur.meshes) {
        m.computeWorldMatrix(true);
        const pd = (m as unknown as { getPositionData(applySkeleton?: boolean): Float32Array | null }).getPositionData(true);
        if (!pd) continue;
        const wm = m.getWorldMatrix();
        const v = new Vector3();
        for (let i = 0; i < pd.length; i += 3) {
          Vector3.TransformCoordinatesFromFloatsToRef(pd[i]!, pd[i + 1]!, pd[i + 2]!, wm, v);
          if (v.z < 0.2 * h) continue;
          if (!best || v.y < best[1]!) best = [v.x, v.y, v.z];
        }
      }
      return best ? best.map((x) => Math.round(x * 1000) / 1000) : null;
    },
    setFx: (on: boolean) => { fxOn = on; },
    setSpeed: (s: number) => { speed = s; },
    setPaused: (p: boolean) => { paused = p; },
    view: (alpha: number, beta: number, radius: number, ty?: number) => { cam.alpha = alpha; cam.beta = beta; cam.radius = radius; if (ty !== undefined) cam.target.y = ty; },
    fxTimeline,
    fxDebug: () => ({ mesh: fx.vfx.debugActive(), ps: fx.vfx.debugParticles(), log: [...fxLog] }),
    cancelTest,
    bossCancelTest,
    serverCast,
    serverTimeline,
    serverEvent: makeServerEvent,
    render: () => scene.render(),
    showUi: (on: boolean) => { ui.style.display = on ? "" : "none"; },
  };

  await load(qs.get("m") ?? "M008", qs.get("q") === "lite" ? "lite" : "hq");
  (window as unknown as { __mshow: { ready: boolean } }).__mshow.ready = true;
  let last = performance.now();
  let uiTick = 0;
  engine.runRenderLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!manual && !paused) step(dt);
    if ((uiTick += dt) > 0.25) { uiTick = 0; if (!manual) refreshUi(); }
    scene.render();
  });
  window.addEventListener("resize", () => engine.resize());
}
