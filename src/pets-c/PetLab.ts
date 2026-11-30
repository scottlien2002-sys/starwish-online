/**
 * ?lab=pets — 第 11 輪（Claude C）：星靈寵物正式模型到貨前的測試頁。
 *
 * - 跟隨位置：A 的 PetFollower（唯讀使用，沒有修改；程式占位模型保留）。
 * - 正式模型管線：PetRigVisual ＋「管線測試替身」（現有骨骼動畫測試檔縮到寵物大小；不是寵物美術）。
 * - 遠距離／換地圖：PetMotionPolicy（給 A 的建議規則）；這頁用「重建 PetFollower」模擬 A 之後可以加的 place()。
 * - 特效：孵化、進化、餵食、重新出現（CombatFx 共用特效）。
 * 圓柱＝角色位置標記（不是角色模型）。
 */
import { ArcRotateCamera, Color3, Engine, HemisphericLight, MeshBuilder, Scene, StandardMaterial, Vector3, type Mesh } from "@babylonjs/core";
import { PetFollower, type PetLook } from "../pets/PetFollower.ts";
import { CombatFx } from "../combat-vfx/integration/CombatFx.ts";
import { PetRigVisual, petAssetCacheSize } from "./PetRigVisual.ts";
import { PetMotionPolicy } from "./petMotion.ts";
import { PET_FX, petCuePalette, type PetCue } from "./petFx.ts";
import { PET_ASSETS, type PetAssetSpec } from "./petAssets.ts";
import type { PetOneShot } from "./petAnim.ts";

const BASE = import.meta.env.BASE_URL;
const HEAD_Y = 1.2;

interface World { scene: Scene; cam: ArcRotateCamera; fx: CombatFx; ownerMat: StandardMaterial }

export async function startPetLab(canvas: HTMLCanvasElement, hudRoot: HTMLElement): Promise<void> {
  const qs = new URLSearchParams(location.search);
  const manual = qs.get("manual") === "1";
  const errors: string[] = [];
  window.addEventListener("error", (e) => errors.push(String(e.message)));
  const engine = new Engine(canvas, true, { antialias: true, adaptToDeviceRatio: false });

  const makeWorld = (): World => {
    const scene = new Scene(engine);
    new HemisphericLight("h", new Vector3(0.2, 1, 0.1), scene).intensity = 1.0;
    const cam = new ArcRotateCamera("c", Math.PI / 2 - 0.5, 1.0, 6, new Vector3(0, 1, 0), scene);
    cam.attachControl(canvas, true);
    cam.minZ = 0.02;
    const g = MeshBuilder.CreateGround("g", { width: 200, height: 200 }, scene);
    const gm = new StandardMaterial("gm", scene);
    gm.diffuseColor = new Color3(0.5, 0.68, 0.42);
    g.material = gm;
    const ownerMat = new StandardMaterial("om", scene);
    ownerMat.diffuseColor = new Color3(0.95, 0.95, 1);
    ownerMat.alpha = 0.45;
    const fx = new CombatFx({ scene, camera: cam, hudRoot, tier: "medium", env: "bright", audio: false });
    return { scene, cam, fx, ownerMat };
  };
  let W = makeWorld();
  const mkOwner = (w: World, name: string): Mesh => {
    const m = MeshBuilder.CreateCylinder(`owner_${name}`, { height: 1.4, diameter: 0.6, tessellation: 12 }, w.scene);
    m.material = w.ownerMat;
    m.position.y = 0.7;
    return m;
  };

  const cue = (w: World, kind: PetCue, at: Vector3, a: Pick<PetAssetSpec, "palette" | "accent" | "heightM">, queue: { t: number; run: () => void }[], now: number) => {
    for (const s of PET_FX[kind]) {
      queue.push({ t: now + s.at, run: () => w.fx.spawn("self", s.key, at.add(new Vector3(0, s.up * a.heightM, 0)), { palette: petCuePalette(a, s.palette), scale: s.scale * (a.heightM / 0.22) * 1.6, ...(s.duration ? { duration: s.duration } : {}) }) });
    }
  };

  // ------------------------------------------------------------------ 1. 跟隨情境（A 的 PetFollower ＋ 建議的遠距離規則）
  async function follow(o: { species?: string; stage?: number; withStandin?: boolean } = {}) {
    const look: PetLook = { species: o.species ?? "bird", stage: o.stage ?? 4, motion: (o.species ?? "bird") === "bird" ? "fly" : "float" };
    let w = W;
    let owner = mkOwner(w, "me");
    let pet = new PetFollower(w.scene);
    pet.setLook(look);
    const policy = new PetMotionPolicy();
    const asset = PET_ASSETS.find((a) => a.species === (o.species ?? "bird") && a.stage === "complete")!;
    let vis = o.withStandin ? await PetRigVisual.create({ scene: w.scene, baseUrl: BASE, asset: null, owner: "self", lod: "lite", heightM: asset.heightM }) : null;
    const fxQueue: { t: number; run: () => void }[] = [];
    let mapId = "village";
    let yaw = 0, t = 0;
    const pos = new Vector3(0, 0, 0);
    const prevPet = new Vector3();
    let minGap = Infinity, maxLagWalk = 0, settleAt: number | null = null, stopAt: number | null = null;
    const frames: { t: number; phase: string; gap: number; lag: number; speed: number; clip: string | null }[] = [];
    const phases: [number, string][] = [[3, "walk"], [5, "turnWalk"], [7, "stop"], [7.04, "teleport"], [9, "afterTeleport"], [9.04, "map"], [11, "afterMap"]];
    const dt = 1 / 30;
    let reappearFx = 0;
    while (t < 11) {
      const phase = phases.find(([e]) => t < e)![1];
      if (phase === "walk") { yaw = 0; pos.z += 5 * dt; }
      else if (phase === "turnWalk") { yaw = Math.PI; pos.z -= 5 * dt; }
      else if (phase === "teleport" && frames[frames.length - 1]?.phase !== "teleport") { pos.x += 20; }
      else if (phase === "map" && frames[frames.length - 1]?.phase !== "map") {
        // 換地圖：釋放整個場景，新場景重新建立角色與寵物
        vis?.dispose(); pet.dispose(); w.fx.dispose(); w.scene.dispose();
        W = w = makeWorld();
        owner = mkOwner(w, "me");
        pet = new PetFollower(w.scene); pet.setLook(look);
        vis = o.withStandin ? await PetRigVisual.create({ scene: w.scene, baseUrl: BASE, asset: null, owner: "self", lod: "lite", heightM: asset.heightM }) : null;
        mapId = "starsprout"; pos.set(3, 0, 3);
      }
      if (phase === "stop" && stopAt === null) stopAt = t;
      owner.position.set(pos.x, 0.7, pos.z);
      owner.rotation.y = yaw;
      const head = new Vector3(pos.x, HEAD_Y, pos.z);
      const pol = policy.step({ x: head.x, z: head.z }, pet.visible ? { x: pet.position.x, z: pet.position.z } : null, mapId);
      if (pol.snap) {
        // A 之後可以加 PetFollower.place()；這頁先用重建模擬「直接放到角色旁」
        pet.dispose(); pet = new PetFollower(w.scene); pet.setLook(look);
        reappearFx++;
        prevPet.copyFrom(head);
      }
      pet.update(dt * pol.gain, head, yaw);
      if (pol.snap) cue(w, "reappear", pet.position.clone(), asset, fxQueue, t);
      const speed = Vector3.Distance(pet.position, prevPet) / dt;
      prevPet.copyFrom(pet.position);
      const gap = pet.headGap;
      const lag = Math.hypot(pet.position.x - head.x, pet.position.z - head.z);
      if (Number.isFinite(gap)) minGap = Math.min(minGap, gap);
      if (phase === "walk" && t > 0.5) maxLagWalk = Math.max(maxLagWalk, lag);
      if (stopAt !== null && settleAt === null && phase === "stop" && speed < 0.05) settleAt = t;
      if (vis) vis.update(dt, pet.position, yaw, speed, 0);
      for (let i = fxQueue.length - 1; i >= 0; i--) if (fxQueue[i]!.t <= t) { fxQueue[i]!.run(); fxQueue.splice(i, 1); }
      w.fx.update(dt);
      w.cam.target.copyFrom(head);
      w.scene.render();
      frames.push({ t: Math.round(t * 1000) / 1000, phase, gap: Math.round(gap * 1000) / 1000, lag: Math.round(lag * 1000) / 1000, speed: Math.round(speed * 100) / 100, clip: vis ? vis.currentClip : null });
      t += dt;
    }
    const clipsByPhase: Record<string, string[]> = {};
    for (const f of frames) if (f.clip) (clipsByPhase[f.phase] ??= []).includes(f.clip) || clipsByPhase[f.phase]!.push(f.clip);
    const res = {
      minGap: Math.round(minGap * 1000) / 1000, maxLagWalk: Math.round(maxLagWalk * 1000) / 1000,
      settleSeconds: settleAt !== null && stopAt !== null ? Math.round((settleAt - stopAt) * 100) / 100 : null,
      reappear: policy.events.filter((e) => e.kind === "reappear"), reappearFx, clipsByPhase,
      lagAfterTeleport: frames.find((f) => f.phase === "afterTeleport")?.lag ?? null, lagAfterMap: frames.find((f) => f.phase === "afterMap")?.lag ?? null,
      frames: frames.filter((_, i) => i % 6 === 0),
    };
    vis?.dispose(); pet.dispose(); owner.dispose();
    return res;
  }

  // ------------------------------------------------------------------ 2. 動作與特效：餵食、孵化、進化（管線測試替身）
  async function events() {
    const w = W;
    const a = PET_ASSETS.find((x) => x.id === "PET01_StarSprout_Initial")!;
    const vis = await PetRigVisual.create({ scene: w.scene, baseUrl: BASE, asset: null, owner: "self", lod: "lite", heightM: 0.22 });
    if (!vis) return null;
    const at = new Vector3(0, 1.2, 0);
    const q: { t: number; run: () => void }[] = [];
    const script: [number, PetOneShot | null, PetCue | null][] = [[0.5, "Hatch", "hatch"], [3.0, "Eat", "feed"], [3.05, "Happy", null], [6.0, "Evolve", "evolve"], [6.5, "Eat", null]];
    const accepted: Record<string, boolean> = {};
    let t = 0;
    const dt = 1 / 30;
    let maxActive = 0;
    while (t < 10) {
      for (const [st, ev, c] of script) if (Math.abs(t - st) < dt / 2) {
        if (ev) accepted[`${st}:${ev}`] = vis.trigger(ev);
        if (c) cue(w, c, at, a, q, t);
      }
      for (let i = q.length - 1; i >= 0; i--) if (q[i]!.t <= t) { q[i]!.run(); q.splice(i, 1); }
      vis.update(dt, at, 0, 0, 0);
      w.fx.update(dt);
      w.scene.render();
      maxActive = Math.max(maxActive, w.fx.stats().vfx.meshFx);
      t += dt;
    }
    for (let k = 0; k < 90; k++) { w.fx.update(dt); w.scene.render(); }
    const res = { log: vis.anim.log, ignored: vis.anim.ignored, accepted, maxActive, leftActive: w.fx.stats().vfx.meshFx, leftParticles: w.fx.stats().budget.particles };
    vis.dispose();
    return res;
  }

  // ------------------------------------------------------------------ 3. 多人：大量寵物同時出現
  async function crowd(o: { n?: number; seconds?: number; standin?: boolean } = {}) {
    const n = o.n ?? 40, seconds = o.seconds ?? 6;
    const w = W;
    const species = ["sprout", "wisp", "bird"];
    const base = { meshes: w.scene.meshes.length, materials: w.scene.materials.length };
    const ps: { owner: Mesh; pet: PetFollower; vis: PetRigVisual | null; r: number; ph: number; prev: Vector3 }[] = [];
    for (let i = 0; i < n; i++) {
      const owner = mkOwner(w, `p${i}`);
      const pet = new PetFollower(w.scene);
      const sp = species[i % 3]!;
      pet.setLook({ species: sp, stage: 1 + (i % 4), motion: sp === "bird" ? "fly" : "float" });
      const vis = o.standin ? await PetRigVisual.create({ scene: w.scene, baseUrl: BASE, asset: null, owner: i === 0 ? "self" : "other", lod: "lite", heightM: 0.16 }) : null;
      ps.push({ owner, pet, vis, r: 2 + (i % 8) * 4, ph: (i * 2.4) % (Math.PI * 2), prev: new Vector3() });
    }
    w.cam.target.set(0, 1, 0);
    w.cam.radius = 14;
    const dt = 1 / 30;
    let t = 0, frames = 0, petMs = 0, worst = 0, activeMax = 0;
    const tiers = { full: 0, reduced: 0, hidden: 0 };
    let animUpdates0 = 0;
    while (t < seconds) {
      const t0 = performance.now();
      for (const p of ps) {
        const a = p.ph + t * (5 / p.r);
        const x = Math.cos(a) * p.r, z = Math.sin(a) * p.r;
        p.owner.position.set(x, 0.7, z);
        const yaw = Math.atan2(-Math.sin(a), Math.cos(a)) + Math.PI / 2;
        p.pet.update(dt, new Vector3(x, HEAD_Y, z), yaw);
        if (p.vis) {
          const sp = Vector3.Distance(p.pet.position, p.prev) / dt;
          p.vis.update(dt, p.pet.position, yaw, sp, Math.hypot(x - ps[0]!.owner.position.x, z - ps[0]!.owner.position.z));
        }
        p.prev.copyFrom(p.pet.position);
      }
      const ms = performance.now() - t0;
      petMs += ms; worst = Math.max(worst, ms); frames++;
      w.scene.render();
      activeMax = Math.max(activeMax, w.scene.getActiveMeshes().length);
      t += dt;
    }
    for (const p of ps) if (p.vis) { tiers[p.vis.tier]++; animUpdates0 += p.vis.animUpdates; }
    const created = { meshes: w.scene.meshes.length, materials: w.scene.materials.length };
    for (const p of ps) { p.vis?.dispose(); p.pet.dispose(); p.owner.dispose(); }
    w.scene.render();
    const after = { meshes: w.scene.meshes.length, materials: w.scene.materials.length };
    return { n, standin: !!o.standin, frames, petUpdateMsAvg: Math.round((petMs / frames) * 100) / 100, petUpdateMsWorst: Math.round(worst * 100) / 100,
      activeMeshesMax: activeMax, tiers, animUpdatesPerPetPerFrame: o.standin ? Math.round((animUpdates0 / n / frames) * 100) / 100 : null, base, created, after };
  }

  // ------------------------------------------------------------------ 4. 換地圖：寵物模型的快取在場景釋放後清掉、可以回收
  async function mapSwitch(n = 4) {
    const gc = (window as unknown as { gc?: () => void }).gc;
    const refs: WeakRef<object>[] = [];
    const cacheBefore = petAssetCacheSize();
    for (let i = 0; i < n; i++) {
      const w = makeWorld();
      for (let k = 0; k < 3; k++) {
        const v = await PetRigVisual.create({ scene: w.scene, baseUrl: BASE, asset: null, owner: "self", lod: "lite", heightM: 0.16 });
        if (v) refs.push(new WeakRef(v.root));
      }
      w.scene.render();
      w.fx.dispose();
      w.scene.dispose();
      await new Promise((r) => setTimeout(r, 30));
    }
    const cacheAfter = petAssetCacheSize();
    if (gc) { for (let i = 0; i < 3; i++) gc(); await new Promise((r) => setTimeout(r, 100)); gc(); }
    // 最後一個被釋放的場景可能還被 Babylon 的全域參考留著一個（不會隨次數增加）；檢查的是「不會隨換地圖次數累積」
    return { n, cacheBefore, cacheAfter, gcAvailable: !!gc, rootsStillAlive: gc ? refs.filter((r) => r.deref() !== undefined).length : null, rootsCreated: refs.length };
  }

  if (!manual) engine.runRenderLoop(() => { W.fx.update(engine.getDeltaTime() / 1000); W.scene.render(); });
  (window as unknown as Record<string, unknown>).__pets = { ready: true, errors, follow, events, crowd, mapSwitch, assets: PET_ASSETS.map((a) => ({ id: a.id, heightM: a.heightM, files: a.files })) };
}
