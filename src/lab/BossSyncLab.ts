/**
 * Stage 8.7 RC2（Claude A）：Boss 伺服器同步的獨立測試頁 ?lab=bosssync（星廢垃圾場正式地圖交接前，不放進任何地圖）。
 *
 * 用 A 的 RiggedMonsterVisual 載入 M014 V1.1、C 的 CombatFx＋BossCastSync、A 的 MpBossSync（遊戲裡用的同一個模組），
 * 模擬 D 的 boss 事件（編碼與 D 的 BossDirector 相同；D 與 C 的逐項比對另由 tests/boss-sync-compat 驗證）。
 * 驗證：晚加入／重連時動作從「已過時間 × 倍率」接著播、同一個 bc 不重播、狀態機的 attack 不會讓動作從頭開始、
 * bcancel 0.18 秒淡出、播完回待機、死亡中斷。
 *
 * &manual=1：不跑自動迴圈，由測試用 step(秒) 逐格推進（1/60 秒），結果與畫面幀率無關。
 * 結果：window.__starwishBossLab
 */
import { ArcRotateCamera, Color3, Color4, DirectionalLight, Engine, HemisphericLight, MeshBuilder, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { CombatFx } from "../combat-vfx/integration/CombatFx.ts";
import { BOSS_SERVER_SKILLS, decodeBossEvent, type BossServerEvent } from "../combat-vfx/core/bossSync.ts";
import { RiggedMonsterVisual } from "../monsters/rigged/RiggedMonsterVisual.ts";
import { M014_SCRAP_MECH_KING_V11, type RigLod } from "../monsters/rigged/riggedSpec.ts";
import { MpBossSync } from "../game/bossSyncBridge.ts";
import type { MonsterState } from "../monsters/anim/types.ts";

type Skill = "M014_Slam" | "M014_CoreBlast";

export async function startBossSyncLab(canvas: HTMLCanvasElement, hudRoot: HTMLElement): Promise<void> {
  const q = new URLSearchParams(location.search);
  const lod: RigLod = q.get("q") === "hq" ? "hq" : "lite";
  const manual = q.get("manual") === "1";
  const engine = new Engine(canvas, true, { stencil: true, adaptToDeviceRatio: false });
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.86, 0.9, 0.97, 1);
  const cam = new ArcRotateCamera("cam", -Math.PI / 2.2, 1.05, 16, new Vector3(0, 2, 2), scene);
  cam.attachControl(canvas, true);
  new HemisphericLight("hemi", new Vector3(0, 1, 0), scene).intensity = 0.8;
  const sun = new DirectionalLight("sun", new Vector3(-0.5, -1, 0.4), scene);
  sun.intensity = 1.4;
  const ground = MeshBuilder.CreateGround("ground", { width: 40, height: 40 }, scene);
  const gm = new StandardMaterial("groundMat", scene);
  gm.diffuseColor = new Color3(0.55, 0.5, 0.45);
  gm.specularColor = Color3.Black();
  ground.material = gm;

  const visual = new RiggedMonsterVisual({ scene, baseUrl: import.meta.env.BASE_URL, spec: M014_SCRAP_MECH_KING_V11, lod, hpBar: false });
  await visual.load();
  visual.setTransform(0, 0, 0, 0);
  if (manual) visual.setAnimMode("manual");

  const fx = new CombatFx({ scene, camera: cam, hudRoot, tier: "medium", env: "bright", ground: () => 0 });
  const boss = { x: () => 0, z: () => 0, yaw: () => 0, visual };
  const sync = new MpBossSync(fx, (nid) => (nid === 14 ? boss : null), () => 0);

  // ---------- 模擬伺服器（D 的 boss 事件編碼：公分、毫弧度、毫秒） ----------
  const EPOCH = 1_700_000_000_000;
  const serverNow = (): number => EPOCH + Math.round(fx.time * 1000);
  const events = new Map<number, BossServerEvent>();
  let seq = 0;
  let hiddenUntil = -1;
  function makeEvent(skill: Skill, o: { ago?: number; rate?: number } = {}): BossServerEvent {
    const r = o.rate && o.rate > 0 ? o.rate : 1;
    const slam = skill === "M014_Slam";
    const a = BOSS_SERVER_SKILLS[skill]!;
    const fwd = slam ? a.slam!.telegraph!.centreForward : a.cone!.cone.apexForward;
    const tel = slam ? { from: a.slam!.telegraph!.from, until: a.slam!.telegraph!.until } : { from: a.cone!.chargeFrom, until: a.cone!.releaseAt };
    const hits = slam ? [a.slam!.hitTime] : a.cone!.hitTicks;
    const duration = slam ? 2.6 : a.cone!.clipEnd;
    const radius = slam ? a.slam!.telegraph!.radius : a.cone!.cone.radius;
    const cm = (m: number): number => Math.round(m * 100);
    return {
      k: "boss", bc: ++seq, m: 14, s: skill, st: serverNow() - Math.round((o.ago ?? 0) * 1000),
      x: 0, z: 0, y: 0, r: Math.round(r * 1000), sh: slam ? 1 : 2, cx: 0, cz: cm(fwd), rad: cm(radius),
      ...(slam ? {} : { ang: a.cone!.cone.angleDeg }),
      tf: Math.round((tel.from / r) * 1000), tu: Math.round((tel.until / r) * 1000), hs: hits.map((h) => Math.round((h / r) * 1000)), dur: Math.round((duration / r) * 1000),
    };
  }
  /** NetClient.bossCastsActive() 的模擬：已結束的移除；hide 期間清單是空的（斷線重連時伺服器完整同步前） */
  function active() {
    const now = serverNow();
    const out = [];
    for (const [bc, e] of events) {
      if (now - e.st > e.dur) {
        events.delete(bc);
        continue;
      }
      if (fx.time < hiddenUntil) continue;
      out.push(decodeBossEvent(e, now));
    }
    return out;
  }

  const DT = 1 / 60;
  let frames = 0;
  function frame(dt: number): void {
    fx.advance(dt);
    visual.update(dt);
    sync.update(active());
    fx.updateVisuals(dt);
    frames++;
  }
  if (!manual) {
    engine.runRenderLoop(() => {
      frame(Math.min(0.05, engine.getDeltaTime() / 1000));
      scene.render();
    });
  } else scene.render();
  window.addEventListener("resize", () => engine.resize());

  const groups = (visual.asset?.container.animationGroups ?? []).map((g) => g.name);
  const api = {
    ready: true,
    clips: groups,
    /** 伺服器開始一次 Boss 施放（ago＝已經過幾秒＝晚加入） */
    cast(skill: Skill, o: { ago?: number; rate?: number } = {}): number {
      const e = makeEvent(skill, o);
      events.set(e.bc, e);
      return e.bc;
    },
    /** 斷線重連：清單清空 sec 秒後，伺服器完整同步再送同一批施放 */
    reconnect(sec: number): void {
      hiddenUntil = fx.time + sec;
    },
    /** 伺服器 bcancel */
    cancel(bc: number): void {
      events.delete(bc);
      sync.cancel(bc);
    },
    /** 狀態機切換（多人：伺服器快照 attack／death…） */
    stateEnter(s: MonsterState): void {
      visual.onStateEnter(s);
    },
    step(sec: number): void {
      const n = Math.max(1, Math.round(sec / DT));
      for (let i = 0; i < n; i++) frame(DT);
      scene.render();
    },
    state() {
      return {
        time: Math.round(fx.time * 1000) / 1000,
        frames,
        ext: visual.extState(),
        extStats: { ...visual.extStats },
        clip: visual.clip,
        sync: sync.info(),
        cancelStats: { ...fx.cancelStats },
        active: active().map((c) => ({ bc: c.bc, ago: Math.round(c.startedAgoS * 1000) / 1000 })),
        core: visual.boneWorld("Chest", [0, 0.476, 1.048])?.asArray().map((v) => Math.round(v * 100) / 100) ?? null,
      };
    },
  };
  (window as unknown as { __starwishBossLab: typeof api }).__starwishBossLab = api;
  const box = document.createElement("div");
  box.style.cssText = "position:absolute;left:8px;top:8px;z-index:20;background:rgba(20,26,60,.72);color:#fbf6ea;padding:6px 10px;border-radius:10px;font:12px -apple-system,'PingFang TC',sans-serif";
  box.textContent = `Boss 同步測試（M014 V1.1，${lod === "hq" ? "HQ" : "Lite"}）：伺服器事件模擬，不是正式地圖`;
  hudRoot.appendChild(box);
}
