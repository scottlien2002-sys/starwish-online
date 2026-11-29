/**
 * 2026-11-29 星芽村 V3：星願之泉的程式特效（正式模型 VL-LM01／LM02 交付後自動啟用；&fountainfx=v3 可提前預覽）
 *
 * 沿用 P3 已驗收的部分（不重做、尺寸已對齊 V3 規格）：
 *  - 外池水面（r 6.0、高 0.62）與上層水盤水面（r 2.9、高 2.24）：捲動光紋＋HQ 水波法線（FountainP3.ts）
 *  - 8 道落水（出水口 r 3.0、高 2.2，每 45°）、入水泡沫、上層水面魔法陣（FountainP3.ts）
 * 本模組新增（依美術願景圖）：
 *  - 金色天球儀雙環：中心 6.05 m（包住 1.8 × 2.2 m 星晶），直徑 3.0／3.4 m，兩環不同傾角、慢速反向旋轉
 *  - 星晶下方魔法環：高 4.72 m（托盤與星晶之間），細金環＋八芒星連線，加法發光、慢轉
 *  - 星晶發光：自發光＋邊緣菲涅耳；外圍 1 張加法光暈看板（不開 GlowLayer）
 *  - 星光：少量（HQ 14、Lite 6）繞星晶緩慢飄動的光點，單一網格、1 次繪製（不是粒子系統）
 * 效能（實測）：HQ 約 3.6k 三角面、5 個網格（雙環各 1、魔法環 1、光暈 1、星光實例 1）；不投射陰影、不產生渲染目標。
 */
import {
  type AbstractMesh,
  Color3,
  Constants,
  DynamicTexture,
  FresnelParameters,
  Mesh,
  MeshBuilder,
  type Observer,
  type Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { setArtClass } from "../../../render/starwishToon.ts";

export const FOUNTAIN_V3 = {
  crystalCenterY: 6.05,
  ringA: { d: 3.0, tube: 0.07, tilt: 0.42 },
  ringB: { d: 3.4, tube: 0.06, tilt: -0.62 },
  magicY: 4.72,
  magicR: 1.05,
} as const;

export interface FountainV3Fx {
  meshes: AbstractMesh[];
  triangles: number;
  /** 截圖用：固定時間（null＝即時） */
  setTime(t: number | null): void;
  dispose(): void;
}

let glowTex: DynamicTexture | null = null;
function radialTex(scene: Scene): DynamicTexture {
  if (glowTex && glowTex.getScene() === scene) return glowTex;
  const t = new DynamicTexture("v3f_glowTex", { width: 64, height: 64 }, scene, true);
  const ctx = t.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(190,225,255,0.55)");
  g.addColorStop(1, "rgba(120,170,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  t.update();
  t.hasAlpha = true;
  glowTex = t;
  return t;
}

const fresnel = (l: Color3, r: Color3, bias: number, power: number): FresnelParameters => {
  const f = new FresnelParameters();
  f.leftColor = l;
  f.rightColor = r;
  f.bias = bias;
  f.power = power;
  return f;
};

/**
 * @param crystal 星晶擺放節點（VL-LM02 的 v3_* 節點）；有的話把它的材質改成自發光，光暈與星光跟著它上下浮動
 */
export function setupFountainV3Fx(scene: Scene, opt: { lite: boolean; crystal?: TransformNode | null; goldMat?: StandardMaterial | null }): FountainV3Fx {
  const hq = !opt.lite;
  const root = new TransformNode("v3f_root", scene);
  setArtClass(root, "fx");
  const meshes: Mesh[] = [];
  const own = (m: Mesh): Mesh => {
    m.parent = root;
    m.isPickable = false;
    m.receiveShadows = false;
    meshes.push(m);
    return m;
  };

  // ---- 金色天球儀雙環（受光金屬，與村莊金飾同色；卡通材質不套用：分類 fx 在 root） ----
  const gold = opt.goldMat ?? (() => {
    const m = new StandardMaterial("v3f_gold", scene);
    m.diffuseColor = new Color3(0.95, 0.74, 0.3);
    m.specularColor = new Color3(1, 0.9, 0.6);
    m.specularPower = 48;
    m.emissiveColor = new Color3(0.22, 0.16, 0.05);
    return m;
  })();
  const ringPivotA = new TransformNode("v3f_ringA_pivot", scene);
  const ringPivotB = new TransformNode("v3f_ringB_pivot", scene);
  for (const [p, cfg] of [[ringPivotA, FOUNTAIN_V3.ringA], [ringPivotB, FOUNTAIN_V3.ringB]] as const) {
    p.parent = root;
    p.position.y = FOUNTAIN_V3.crystalCenterY;
    const tilt = new TransformNode(`${p.name}_tilt`, scene);
    tilt.parent = p;
    tilt.rotation.x = cfg.tilt;
    // 細管環（沿圓周 72／40 段、管 8／6 邊）＋4 顆小金珠，合併成 1 個網格（每環 1 次繪製）
    const segs = hq ? 72 : 40;
    const path: Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      path.push(new Vector3(Math.cos(a) * cfg.d * 0.5, 0, Math.sin(a) * cfg.d * 0.5));
    }
    const parts: Mesh[] = [MeshBuilder.CreateTube(`v3f_${p.name}_tube`, { path, radius: cfg.tube * 0.5, tessellation: hq ? 8 : 6, cap: Mesh.NO_CAP }, scene)];
    for (let i = 0; i < 4; i++) {
      const b = MeshBuilder.CreateSphere(`v3f_${p.name}_bead${i}`, { diameter: cfg.tube * 2.6, segments: hq ? 4 : 3 }, scene);
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      b.position.set(Math.cos(a) * cfg.d * 0.5, 0, Math.sin(a) * cfg.d * 0.5);
      parts.push(b);
    }
    const ring = own(Mesh.MergeMeshes(parts, true, true)!);
    ring.name = `v3f_${p.name}_ring`;
    ring.parent = tilt;
    ring.material = gold;
  }

  // ---- 魔法環（加法發光、不受光） ----
  const magicMat = new StandardMaterial("v3f_magic", scene);
  magicMat.disableLighting = true;
  magicMat.emissiveColor = hq ? new Color3(0.62, 0.86, 1) : new Color3(0.42, 0.62, 0.9);
  magicMat.alphaMode = Constants.ALPHA_ADD;
  magicMat.disableDepthWrite = true;
  magicMat.backFaceCulling = false;
  const magic = own(buildMagicRing(scene, FOUNTAIN_V3.magicR, hq));
  magic.position.y = FOUNTAIN_V3.magicY;
  magic.material = magicMat;
  magic.alphaIndex = 5;

  // ---- 光暈看板＋星光（加法混合、1 張共用漸層貼圖） ----
  const glowMat = new StandardMaterial("v3f_glow", scene);
  glowMat.disableLighting = true;
  glowMat.opacityTexture = radialTex(scene);
  glowMat.emissiveColor = hq ? new Color3(0.55, 0.78, 1) : new Color3(0.4, 0.58, 0.85);
  glowMat.alphaMode = Constants.ALPHA_ADD;
  glowMat.disableDepthWrite = true;
  const halo = own(MeshBuilder.CreatePlane("v3f_halo", { size: 3.6 }, scene));
  halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
  halo.position.y = FOUNTAIN_V3.crystalCenterY;
  halo.material = glowMat;
  halo.alphaIndex = 6;
  const nSpark = hq ? 14 : 6;
  // 星光：同一個看板網格的實例（硬體實例化，1 次繪製）
  const sparkSrc = own(MeshBuilder.CreatePlane("v3f_spark", { size: 0.26 }, scene));
  sparkSrc.billboardMode = Mesh.BILLBOARDMODE_ALL;
  sparkSrc.material = glowMat;
  sparkSrc.alphaIndex = 6;
  const sparks: AbstractMesh[] = [sparkSrc];
  for (let i = 1; i < nSpark; i++) {
    const inst = sparkSrc.createInstance(`v3f_spark${i}`);
    inst.parent = root;
    inst.billboardMode = Mesh.BILLBOARDMODE_ALL;
    inst.scaling.setAll(0.8 + (i % 3) * 0.25);
    sparks.push(inst);
  }

  // ---- 星晶：自發光＋邊緣亮（模型底色當自發光，維持 Tripo 的藍白漸層） ----
  if (opt.crystal) {
    setArtClass(opt.crystal, "fx");
    for (const m of opt.crystal.getChildMeshes(false)) {
      const src = m.material as StandardMaterial | null;
      if (!src || !(src instanceof StandardMaterial)) continue;
      // 新建材質（不 clone：避免複製到地圖材質外掛）
      const cm = new StandardMaterial(`${src.name}_v3glow`, scene);
      cm.diffuseTexture = src.diffuseTexture;
      cm.diffuseColor = src.diffuseColor.clone();
      cm.emissiveTexture = src.diffuseTexture;
      cm.emissiveColor = new Color3(0.78, 0.86, 1);
      cm.emissiveFresnelParameters = fresnel(new Color3(1.5, 1.5, 1.5), new Color3(0.8, 0.8, 0.8), 0, 1.6);
      cm.specularColor = new Color3(1, 1, 1);
      cm.specularPower = 160;
      m.material = cm;
    }
  }

  // ---- 動畫 ----
  let fixed: number | null = null;
  let t = 0;
  const obs: Observer<Scene> | null = scene.onBeforeRenderObservable.add(() => {
    t += scene.getEngine().getDeltaTime() / 1000;
    const tt = fixed ?? t;
    ringPivotA.rotation.y = tt * 0.28;
    ringPivotB.rotation.y = -tt * 0.2 + 1.1;
    magic.rotation.y = -tt * 0.12;
    const cy = opt.crystal ? opt.crystal.position.y + 1.1 : FOUNTAIN_V3.crystalCenterY;
    halo.position.y = cy;
    halo.scaling.setAll(1 + Math.sin(tt * 1.7) * 0.05);
    sparks.forEach((s, i) => {
      const a = tt * (0.25 + (i % 4) * 0.05) + (i * Math.PI * 2) / nSpark;
      const r = 1.35 + (i % 3) * 0.28;
      s.position.set(Math.cos(a) * r, cy + Math.sin(tt * 0.6 + i) * 0.7, Math.sin(a) * r);
      if (i === 0) s.visibility = 0.85 + 0.15 * Math.sin(tt * 2.1);
    });
  });
  const triangles = meshes.reduce((n, m) => n + m.getTotalIndices() / 3, 0);
  return {
    meshes,
    triangles,
    setTime: (v) => (fixed = v),
    dispose: () => {
      if (obs) scene.onBeforeRenderObservable.remove(obs);
      root.dispose(false, true);
      ringPivotA.dispose();
      ringPivotB.dispose();
    },
  };
}

/** 細金環＋{8/3} 八芒星連線（水平，一個網格） */
function buildMagicRing(scene: Scene, R: number, hq: boolean): Mesh {
  const pos: number[] = [];
  const idx: number[] = [];
  const quad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3): void => {
    const k = pos.length / 3;
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const seg = hq ? 72 : 40;
  const w = 0.045;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const P = (r: number, a: number): Vector3 => new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
    quad(P(R - w, a0), P(R, a0), P(R, a1), P(R - w, a1));
  }
  // 八芒星：每個頂點連到 +3 的頂點
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2;
    const a1 = (((i + 3) % 8) / 8) * Math.PI * 2;
    const p0 = new Vector3(Math.cos(a0) * (R - w), 0, Math.sin(a0) * (R - w));
    const p1 = new Vector3(Math.cos(a1) * (R - w), 0, Math.sin(a1) * (R - w));
    const d = p1.subtract(p0).normalize();
    const n = new Vector3(-d.z, 0, d.x).scale(0.016);
    quad(p0.subtract(n), p0.add(n), p1.add(n), p1.subtract(n));
  }
  const m = new Mesh("v3f_magicRing", scene);
  const data = new VertexData();
  data.positions = pos;
  data.indices = idx;
  data.applyToMesh(m);
  return m;
}
