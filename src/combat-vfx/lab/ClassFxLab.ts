/**
 * ?lab=classfx — 第 10 輪（Claude C）：六大職業技能特效辨識度＋多人同時施放檢查頁。
 *
 * - 每個職業 3 個展示草稿技能（core/classShowcase.ts；名稱／數值未定案），按鈕逐一播放。
 * - 施放者位置只放一個「施放者位置標記」（半透明圓柱），不是角色模型：A 正在整合的初心者／職業模型不在這頁使用。
 * - 多人壓力：1 位自己＋N 位其他玩家同時輪流施放六職業技能，量特效預算、畫面遮擋、重複事件、資源釋放、每格特效更新耗時。
 * 網址參數：&tier=high|medium|low、&manual=1（E2E 逐格）、&mute=1
 */
import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { CombatFx, type FxActor, type SkillFxHandle } from "../integration/CombatFx.ts";
import type { Projectile } from "../fx/VfxSystem.ts";
import { CLASS_SHOWCASE, classPalette, type ShowcaseSkill } from "../core/classShowcase.ts";
import { CLASS_KITS } from "../core/classKits.ts";
import { VFX_QUALITY, parseTier, type VfxTier } from "../core/quality.ts";
import { PALETTES } from "../fx/palette.ts";
import type { CombatClassId } from "../core/classes.ts";

interface Caster {
  id: string;
  owner: "self" | "other";
  root: TransformNode;
  pos: Vector3;
  yaw: number;
  target: Vector3;
}

export async function startClassFxLab(canvas: HTMLCanvasElement, hudRoot: HTMLElement): Promise<void> {
  const qs = new URLSearchParams(location.search);
  const manual = qs.get("manual") === "1";
  let tier: VfxTier = parseTier(qs.get("tier"), "medium");
  const errors: string[] = [];
  window.addEventListener("error", (e) => errors.push(String(e.message)));

  const engine = new Engine(canvas, true, { stencil: true, antialias: true, adaptToDeviceRatio: false, preserveDrawingBuffer: true });
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.62, 0.78, 0.92, 1);
  const hemi = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.1), scene);
  hemi.intensity = 1.0;
  hemi.groundColor = new Color3(0.45, 0.5, 0.4);
  const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.6), scene);
  sun.intensity = 0.9;
  const cam = new ArcRotateCamera("cam", Math.PI / 2 - 0.55, 1.05, 11, new Vector3(0, 0.8, 2), scene);
  cam.attachControl(canvas, true);
  cam.minZ = 0.05;
  // 白天草地色（和星芽原野相近的亮背景：特效在亮地面上的辨識度比暗背景難，所以用亮的檢查）
  const ground = MeshBuilder.CreateGround("cfxGround", { width: 80, height: 80 }, scene);
  const gm = new StandardMaterial("cfxGroundMat", scene);
  gm.diffuseColor = new Color3(0.52, 0.72, 0.4);
  gm.specularColor = Color3.Black();
  ground.material = gm;
  ground.isPickable = false;
  const markMat = new StandardMaterial("cfxMarkMat", scene);
  markMat.diffuseColor = new Color3(0.95, 0.95, 1);
  markMat.alpha = 0.35;

  let fx = new CombatFx({ scene, camera: cam, hudRoot, tier, env: "bright", audio: qs.get("mute") === "1" ? false : undefined });
  const casters: Caster[] = [];
  const mkCaster = (id: string, owner: "self" | "other", pos: Vector3, yaw: number): Caster => {
    const root = new TransformNode(`caster_${id}`, scene);
    root.position.copyFrom(pos);
    root.rotation.y = yaw;
    // 施放者位置標記（不是角色模型）
    const m = MeshBuilder.CreateCylinder(`casterMark_${id}`, { height: 1.4, diameter: 0.5, tessellation: 12 }, scene);
    m.position.y = 0.7;
    m.parent = root;
    m.material = markMat;
    m.isPickable = false;
    const c: Caster = { id, owner, root, pos: pos.clone(), yaw, target: pos.add(new Vector3(Math.sin(yaw) * 4, 0.8, Math.cos(yaw) * 4)) };
    const actor: FxActor = { id, owner, root, position: () => c.pos, yaw: () => c.yaw, target: () => c.target };
    fx.register(actor);
    casters.push(c);
    return c;
  };
  const self = mkCaster("me", "self", new Vector3(0, 0, 0), 0);
  // 先預熱（編譯全部特效的 shader）：不然 Chromium 前幾個技能會因為 shader 還在編譯而畫不出來
  await fx.prewarm({ maxMs: 20000 });
  const handles: SkillFxHandle[] = [];

  // 投射物由「遊戲」負責追蹤與結束（CombatFx 不自己收掉）：這頁扮演遊戲，飛到目標或超過射程就結束
  const flying: { p: Projectile; to: Vector3; max: number }[] = [];
  const cast = (c: Caster, s: ShowcaseSkill, castKey?: string): SkillFxHandle | null => {
    const h = fx.playSkill(c.id, s.skill, s.clip, 1, {
      onProjectile: (ev, visual) => { if (visual) flying.push({ p: visual, to: c.target.clone(), max: ev.maxRange }); },
    }, castKey !== undefined ? { castKey } : {});
    if (h) handles.push(h);
    return h;
  };
  const upd = (dt: number) => {
    fx.update(dt);
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i]!;
      if (!f.p.alive) { flying.splice(i, 1); continue; }
      f.p.steer(f.to, 0.25);
      if (Vector3.Distance(f.p.pos, f.to) < 0.6 || f.p.travelled > f.max) { f.p.dispose(true); flying.splice(i, 1); }
    }
  };
  const step = (dt: number) => {
    upd(dt);
    scene.render();
  };

  /** 讀畫面像素（RGBA），回傳一個縮小的取樣 */
  const c2d = document.createElement("canvas");
  const readPixels = async (): Promise<{ w: number; h: number; data: Uint8Array }> => {
    scene.render();
    const w = Math.max(1, Math.floor(canvas.width / 2)), h = Math.max(1, Math.floor(canvas.height / 2));
    c2d.width = w; c2d.height = h;
    const g = c2d.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(canvas, 0, 0, w, h);
    return { w, h, data: new Uint8Array(g.getImageData(0, 0, w, h).data.buffer) };
  };
  /** 和空白畫面比較：有特效的像素比例、平均色相（只看中央區域 center=true 時） */
  const diffStats = (base: { w: number; h: number; data: Uint8Array }, cur: { w: number; h: number; data: Uint8Array }, centerOnly = false) => {
    const { w, h } = base;
    let changed = 0, strong = 0, total = 0, sx = 0, sy = 0, sat = 0, mr = 0, mg = 0, mb = 0;
    const x0 = centerOnly ? Math.floor(w * 0.3) : 0, x1 = centerOnly ? Math.floor(w * 0.7) : w;
    const y0 = centerOnly ? Math.floor(h * 0.3) : 0, y1 = centerOnly ? Math.floor(h * 0.7) : h;
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
      const i = (y * w + x) * 4;
      total++;
      const dr = cur.data[i]! - base.data[i]!, dg = cur.data[i + 1]! - base.data[i + 1]!, db = cur.data[i + 2]! - base.data[i + 2]!;
      const dsum = Math.abs(dr) + Math.abs(dg) + Math.abs(db);
      if (dsum < 60) continue;
      changed++;
      if (dsum >= 240) strong++;
      mr += cur.data[i]!; mg += cur.data[i + 1]!; mb += cur.data[i + 2]!;
      // 特效的顏色：辨識度檢查在中灰色背景上做，直接用畫面上的顏色（灰色背景沒有色相）
      const r = cur.data[i]! / 255, g = cur.data[i + 1]! / 255, b = cur.data[i + 2]! / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx - mn < 0.05) continue;
      let hue = 0;
      if (mx === r) hue = ((g - b) / (mx - mn)) % 6;
      else if (mx === g) hue = (b - r) / (mx - mn) + 2;
      else hue = (r - g) / (mx - mn) + 4;
      const a = (hue * Math.PI) / 3;
      const wgt = mx - mn;
      sx += Math.cos(a) * wgt; sy += Math.sin(a) * wgt; sat += wgt;
    }
    const hueDeg = sat > 0 ? ((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360 : null;
    return { coverage: total ? changed / total : 0, strong: total ? strong / total : 0, hueDeg, chroma: sat > 0 ? Math.hypot(sx, sy) / sat : 0, changed,
      mean: changed ? [Math.round(mr / changed), Math.round(mg / changed), Math.round(mb / changed)] : null };
  };
  const counts = () => ({ meshes: scene.meshes.length, materials: scene.materials.length, textures: scene.textures.length, particles: scene.particleSystems.length, transforms: scene.transformNodes.length });

  /** 單一職業辨識度：每個技能從頭播到尾，取特效最多的那一格的覆蓋率與色相 */
  async function identity(cls: CombatClassId) {
    // 中灰色背景（沒有色相），量到的色相只來自特效
    const oldClear = scene.clearColor.clone(), oldGround = gm.diffuseColor.clone();
    scene.clearColor = new Color4(0.42, 0.42, 0.42, 1);
    gm.diffuseColor = new Color3(0.42, 0.42, 0.42);
    hemi.groundColor = new Color3(0.5, 0.5, 0.5);
    markMat.alpha = 0;
    fx.vfx.clear();
    step(1 / 60);
    const base = await readPixels();
    const out: { skill: string; peakCoverage: number; hueDeg: number | null; chroma: number; mean: number[] | null; maxActive: number; maxParticles: number; ms: number }[] = [];
    for (const s of CLASS_SHOWCASE.filter((x) => x.cls === cls)) {
      fx.vfx.clear();
      cast(self, s);
      let best: ReturnType<typeof diffStats> = { coverage: 0, strong: 0, hueDeg: null, chroma: 0, changed: 0, mean: null };
      let maxActive = 0, maxParticles = 0, ms = 0, n = 0;
      for (let t = 0; t < s.clip.duration + 0.6; t += 1 / 30) {
        const t0 = performance.now();
        upd(1 / 30);
        ms += performance.now() - t0; n++;
        scene.render();
        const st = fx.stats();
        maxActive = Math.max(maxActive, st.vfx.meshFx);
        maxParticles = Math.max(maxParticles, st.budget.particles);
        if (Math.round(t * 30) % 3 === 0) {
          const d = diffStats(base, await readPixels());
          if (d.changed > best.changed) best = d;
        }
      }
      out.push({ skill: s.skill.id, peakCoverage: Math.round(best.coverage * 1000) / 1000, hueDeg: best.hueDeg === null ? null : Math.round(best.hueDeg), chroma: Math.round(best.chroma * 100) / 100, mean: best.mean,
        maxActive, maxParticles, ms: Math.round((ms / n) * 100) / 100 });
    }
    fx.vfx.clear();
    scene.clearColor = oldClear;
    gm.diffuseColor = oldGround;
    hemi.groundColor = new Color3(0.45, 0.5, 0.4);
    markMat.alpha = 0.35;
    return { cls, palette: classPalette(cls), skills: out };
  }

  /**
   * 多人壓力：others 位其他玩家（圍成兩圈，面向中央的目標），每 0.25 s 有人施放（六職業輪流），自己也每 1.2 s 施放一次。
   * 量：預算（同時特效、粒子、拒絕原因）、中央區域被「其他玩家特效」蓋住的比例、重複事件、每格 update 耗時、結束後資源回到起始值。
   */
  async function stress(o: { others?: number; seconds?: number; dupEvery?: number; t?: VfxTier } = {}) {
    const others = o.others ?? 11, seconds = o.seconds ?? 8;
    if (o.t && o.t !== tier) await setTier(o.t);
    for (const c of casters.splice(1)) { fx.unregister(c.id); c.root.dispose(); }
    fx.vfx.clear();
    step(1 / 60);
    const base0 = counts();
    const pxBase = await readPixels();
    for (let i = 0; i < others; i++) {
      const ring = i < 6 ? 4.5 : 8;
      const a = (i / Math.min(6, others)) * Math.PI * 2 + (i >= 6 ? 0.4 : 0);
      const p = new Vector3(Math.sin(a) * ring, 0, 2 + Math.cos(a) * ring);
      const c = mkCaster(`p${i}`, "other", p, Math.atan2(-p.x, 2 - p.z));
      c.target = new Vector3(0, 0.8, 2);
    }
    const created = counts();
    const q = VFX_QUALITY[tier];
    let maxActive = 0, maxParticles = 0, maxRemote = 0, overCap = 0, frames = 0, updMs = 0, worstMs = 0;
    let coverageOthersMax = 0, coverageAllMax = 0, strongOthersMax = 0, coverageOthersAlpha1 = 0, strongOthersAlpha1 = 0;
    let dupSent = 0;
    const dup0 = fx.dedupeStats.skills;
    let k = 0;
    const others_ = casters.slice(1);
    for (let t = 0; t < seconds; t += 1 / 30) {
      // 其他玩家：每 0.25 s 一位施放；每 dupEvery 次故意再送一次同一個施放（模擬重連／重送）
      if (frames % 8 === 0) {
        const c = others_[k % others_.length]!;
        const s = CLASS_SHOWCASE[k % CLASS_SHOWCASE.length]!;
        const key = `cast${k}`;
        cast(c, s, key);
        if (o.dupEvery && k % o.dupEvery === 0) { cast(c, s, key); dupSent++; }
        k++;
      }
      if (frames % 36 === 0) cast(self, CLASS_SHOWCASE[(frames / 36) % CLASS_SHOWCASE.length | 0]!);
      const t0 = performance.now();
      upd(1 / 30);
      const dt = performance.now() - t0;
      updMs += dt; worstMs = Math.max(worstMs, dt); frames++;
      scene.render();
      const st = fx.stats();
      maxActive = Math.max(maxActive, st.budget.active - st.budget.activeCritical);
      maxParticles = Math.max(maxParticles, st.budget.particles);
      maxRemote = Math.max(maxRemote, st.budget.activeRemote);
      if (st.budget.active - st.budget.activeCritical > q.maxActiveEffects || st.budget.particles > q.maxParticlesTotal) overCap++;
      if (frames % 15 === 0) {
        const d = diffStats(pxBase, await readPixels(), true);
        coverageAllMax = Math.max(coverageAllMax, d.coverage);
      }
    }
    const budget = { ...fx.stats().budget };
    // 只有其他玩家特效時的中央遮擋（自己不施放；最壞情況：11 人同一刻施放）。同樣的情況再用不透明（remoteAlpha 1）比較一次
    for (const alpha of [fx.vfx.remoteAlpha, 1]) {
      const keep = fx.vfx.remoteAlpha;
      fx.vfx.remoteAlpha = alpha;
      fx.vfx.clear();
      for (let i = 0; i < others_.length; i++) cast(others_[i]!, CLASS_SHOWCASE[(i * 5) % CLASS_SHOWCASE.length]!, `solo${alpha}_${i}`);
      for (let t = 0; t < 1.6; t += 1 / 30) {
        upd(1 / 30);
        if (Math.round(t * 30) % 6 === 0) {
          const d = diffStats(pxBase, await readPixels(), true);
          if (alpha === 1) { coverageOthersAlpha1 = Math.max(coverageOthersAlpha1, d.coverage); strongOthersAlpha1 = Math.max(strongOthersAlpha1, d.strong); }
          else { coverageOthersMax = Math.max(coverageOthersMax, d.coverage); strongOthersMax = Math.max(strongOthersMax, d.strong); }
        }
      }
      fx.vfx.remoteAlpha = keep;
    }
    // 結束：全部播完（粒子要在畫面更新時才會消失，所以這段也要畫）、移除其他玩家 → 資源回到起始值
    for (let t = 0; t < 4; t += 1 / 30) step(1 / 30);
    const settled = { active: fx.stats().vfx.meshFx, projectiles: fx.stats().vfx.projectiles, playing: fx.stats().playing, particlesLive: fx.stats().budget.particles };
    for (const c of casters.splice(1)) { fx.unregister(c.id); c.root.dispose(); }
    step(1 / 60);
    const after = counts();
    return {
      tier, others, seconds, frames,
      caps: { maxActiveEffects: q.maxActiveEffects, maxParticlesTotal: q.maxParticlesTotal },
      maxActive, maxParticles, maxRemote, overCap,
      budget: { granted: budget.granted, denied: budget.denied, scaled: budget.scaled, deniedBy: budget.deniedBy },
      coverageCenterAllMax: Math.round(coverageAllMax * 1000) / 1000,
      coverageCenterOthersOnlyMax: Math.round(coverageOthersMax * 1000) / 1000,
      strongCenterOthersOnlyMax: Math.round(strongOthersMax * 1000) / 1000,
      opaqueCompare: { coverage: Math.round(coverageOthersAlpha1 * 1000) / 1000, strong: Math.round(strongOthersAlpha1 * 1000) / 1000 },
      dupSent, dupSkipped: fx.dedupeStats.skills - dup0,
      updateMsAvg: Math.round((updMs / frames) * 100) / 100, updateMsWorst: Math.round(worstMs * 100) / 100,
      settled, base0, created, after,
    };
  }

  async function setTier(t: VfxTier): Promise<void> {
    if (t === tier) return;
    tier = t;
    for (const c of casters) fx.unregister(c.id);
    fx.dispose();
    fx = new CombatFx({ scene, camera: cam, hudRoot, tier, env: "bright", audio: qs.get("mute") === "1" ? false : undefined });
    const keep = casters.splice(0);
    for (const c of keep) {
      fx.register({ id: c.id, owner: c.owner, root: c.root, position: () => c.pos, yaw: () => c.yaw, target: () => c.target });
      casters.push(c);
    }
    await fx.prewarm({ maxMs: 20000 });
  }

  /** 進出 n 次（建立→施放全部技能→釋放），scene 資源數不累積 */
  async function lifecycle(n = 3) {
    const runs: ReturnType<typeof counts>[] = [];
    for (let i = 0; i < n; i++) {
      for (const c of casters) fx.unregister(c.id);
      fx.dispose();
      fx = new CombatFx({ scene, camera: cam, hudRoot, tier, env: "bright", audio: false });
      for (const c of casters) fx.register({ id: c.id, owner: c.owner, root: c.root, position: () => c.pos, yaw: () => c.yaw, target: () => c.target });
      for (const s of CLASS_SHOWCASE) { cast(self, s); for (let t = 0; t < 0.2; t += 1 / 30) step(1 / 30); }
      for (let t = 0; t < 3; t += 1 / 30) step(1 / 30);
      for (const c of casters) fx.unregister(c.id);
      fx.dispose();
      step(1 / 60);
      runs.push(counts());
      fx = new CombatFx({ scene, camera: cam, hudRoot, tier, env: "bright", audio: false });
      for (const c of casters) fx.register({ id: c.id, owner: c.owner, root: c.root, position: () => c.pos, yaw: () => c.yaw, target: () => c.target });
    }
    return runs;
  }

  // ---------------------------------------------------------------- UI（手動檢查用）
  const ui = document.createElement("div");
  ui.style.cssText = "position:absolute;left:8px;top:8px;display:flex;flex-direction:column;gap:4px;font:13px sans-serif;z-index:5;max-width:96vw";
  for (const kit of CLASS_KITS) {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:4px;flex-wrap:wrap;align-items:center";
    const lab = document.createElement("span");
    const c = PALETTES[kit.palette].main;
    lab.textContent = kit.label;
    lab.style.cssText = `min-width:3em;color:#fff;background:rgb(${c.r * 255 | 0},${c.g * 255 | 0},${c.b * 255 | 0});padding:2px 6px;border-radius:4px;text-shadow:0 1px 2px #000`;
    row.appendChild(lab);
    for (const s of CLASS_SHOWCASE.filter((x) => x.cls === kit.id)) {
      const b = document.createElement("button");
      b.textContent = `${s.skill.draft.category}（草稿）`;
      b.onclick = () => { cast(self, s); };
      row.appendChild(b);
    }
    ui.appendChild(row);
  }
  const note = document.createElement("div");
  note.textContent = "六大職業技能特效展示（名稱、數值未定案；圓柱＝施放者位置標記，不是角色模型）";
  note.style.cssText = "color:#123;background:#fffc;padding:2px 6px;border-radius:4px";
  ui.appendChild(note);
  hudRoot.appendChild(ui);

  if (!manual) engine.runRenderLoop(() => { upd(engine.getDeltaTime() / 1000); scene.render(); });
  window.addEventListener("resize", () => engine.resize());

  (window as unknown as Record<string, unknown>).__cfx = {
    ready: true,
    errors,
    classes: CLASS_KITS.map((k) => ({ id: k.id, label: k.label, palette: k.palette, accent: k.accent })),
    skills: CLASS_SHOWCASE.map((s) => ({ cls: s.cls, id: s.skill.id, category: s.skill.draft.category, palette: s.skill.palette, signature: s.signature, tbd: s.skill.draft.tbd })),
    identity,
    stress,
    lifecycle,
    setTier,
    tier: () => tier,
    showUi: (on: boolean) => { ui.style.display = on ? "flex" : "none"; },
    view: (alpha: number, beta: number, radius: number) => { cam.alpha = alpha; cam.beta = beta; cam.radius = radius; },
    castShot: (id: string, at: number) => {
      const s = CLASS_SHOWCASE.find((x) => x.skill.id === id);
      if (!s) return false;
      fx.vfx.clear();
      cast(self, s);
      for (let t = 0; t < at; t += 1 / 30) upd(1 / 30);
      scene.render();
      return true;
    },
    render: () => scene.render(),
  };
}
