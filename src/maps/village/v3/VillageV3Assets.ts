import { type ArtClass, setArtClass } from "../../../render/starwishToon.ts";
import "@babylonjs/loaders/glTF";
import { type AbstractMesh, type AssetContainer, Color3, type Material, Matrix, Mesh, type Scene, SceneLoader, type ShadowGenerator, StandardMaterial, type Texture, TransformNode, Vector3, VertexBuffer } from "@babylonjs/core";
import { copyNormalMap } from "../NpcP3.ts";
import { applyTripoFill } from "../tripoFill.ts";
import { V3_ASSETS, type V3Asset, type V3Category, type V3Region, v3PlacementsFor } from "./assetCatalog.ts";
import { anyRegion, carveIndices, fitScale } from "./carve.ts";
import { type FountainV3Fx, setupFountainV3Fx } from "./fountainFx.ts";

/**
 * 星芽村 V3：正式 Tripo GLB 匯入（遊戲端）。
 * - 讀 public/models/village-v3/manifest.json：只載入「已交付並處理完成」的資產；清單是空的就什麼都不做（不放任何替代模型）。
 * - 依資產目錄（assetCatalog.ts）自動貼合尺寸、底面中心落在擺放點、正面朝目錄指定方向；重複的資產用實例（1 個模型 1 次繪製）。
 * - 載入成功後才隱藏／挖除對應的 P3 舊模型；任何一個失敗都保留舊模型（村莊照常可玩）。
 * - 碰撞、NPC、出生點、傳送門、道路通行全部沿用 layout.ts，不因模型而改變。
 * - 網址 &v3=0：不載入正式模型（前後比較用）。
 */
/** 2026-11-29 V3 資產目錄分類 → 美術分類（卡通材質白名單；GLB 內節點可用 extras.swArt 再細分，例如水面） */
const V3_ART_CLASS: Record<V3Category, ArtClass> = {
  building: "building",
  landmark: "landmark",
  portal: "building",
  boundary: "prop",
  ground: "terrain",
  vegetation: "vegetation",
  street: "prop",
  cargo: "prop",
  market: "prop",
};

export interface V3Manifest {
  /** 主幹 → 已有的檔案層級與修正值 */
  assets: Record<string, { files: ("hq" | "lite" | "far")[]; /** 模型正面不在 +Z 時的轉向修正（弧度，Babylon rotation.y） */ yawFix?: number }>;
}
export interface V3Report {
  manifest: string[];
  /** 星願之泉程式特效（啟用時） */
  fountainFx?: { triangles: number; meshes: number; delivered: boolean };
  /** 已交付但暫不擺放（門口道具等依附建築尚未交付） */
  deferred: { id: string; reason: string }[];
  loaded: { id: string; file: string; tris: number; ms: number; lod: boolean }[];
  placed: { id: string; count: number; size: number[]; scale: number[] }[];
  hiddenMeshes: number;
  carved: Record<string, number>;
  failed: { id: string; error: string }[];
}

function toStandard(scene: Scene, m: Material, cache: Map<Material, StandardMaterial>): StandardMaterial {
  const hit = cache.get(m);
  if (hit) return hit;
  const s = new StandardMaterial(`${m.name}_v3`, scene);
  const src = m as unknown as { albedoTexture?: Texture | null; albedoColor?: Color3; emissiveTexture?: Texture | null };
  const tex = src.albedoTexture ?? null;
  s.diffuseTexture = tex;
  if (!tex && src.albedoColor) s.diffuseColor = src.albedoColor.clone();
  s.specularColor = new Color3(0.06, 0.06, 0.06);
  s.specularPower = 16;
  s.emissiveColor = new Color3(0.05, 0.05, 0.05);
  if (src.emissiveTexture) s.emissiveTexture = src.emissiveTexture;
  copyNormalMap(m, s);
  applyTripoFill(s, tex);
  s.maxSimultaneousLights = 2;
  cache.set(m, s);
  return s;
}

/** 把容器內容展開成「模型空間」的網格：烘焙 glTF 階層變換（含右手座標翻轉）與 yawFix，回傳網格與包圍盒 */
function bakeModel(c: AssetContainer, tag: string, yawFix: number, scene: Scene, cache: Map<Material, StandardMaterial>): { meshes: Mesh[]; min: Vector3; max: Vector3 } {
  const ent = c.instantiateModelsToScene((n) => `v3_${tag}_${n}`, false, { doNotInstantiate: true });
  for (const g of ent.animationGroups) g.dispose();
  const holder = new TransformNode(`v3_${tag}_bake`, scene);
  holder.rotation.y = yawFix;
  for (const r of ent.rootNodes) r.parent = holder;
  holder.computeWorldMatrix(true);
  const meshes: Mesh[] = [];
  for (const r of ent.rootNodes) for (const m of [r, ...r.getChildMeshes(false)]) if (m instanceof Mesh && m.getTotalVertices() > 0) meshes.push(m);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const m of meshes) {
    const wm = m.computeWorldMatrix(true).clone();
    m.setParent(null);
    m.position.setAll(0);
    m.rotationQuaternion = null;
    m.rotation.setAll(0);
    m.scaling.setAll(1);
    m.bakeTransformIntoVertices(wm);
    m.refreshBoundingInfo();
    const bb = m.getBoundingInfo().boundingBox;
    min.minimizeInPlace(bb.minimumWorld);
    max.maximizeInPlace(bb.maximumWorld);
    if (m.material) m.material = toStandard(scene, m.material, cache);
    m.isPickable = false;
  }
  for (const r of ent.rootNodes) if (!(r instanceof Mesh && meshes.includes(r))) r.dispose(false, false);
  holder.dispose();
  return { meshes, min, max };
}

/** 依範圍挖除 P3 合併網格的三角形（舊模型被正式資產取代的部分） */
export function carveMeshes(meshes: AbstractMesh[], regions: readonly V3Region[], lite: boolean, rep: { carved: Record<string, number> }): void {
  const test = anyRegion(regions, lite);
  for (const m of meshes) {
    if (!m.isEnabled()) continue;
    const pos = m.getVerticesData(VertexBuffer.PositionKind);
    const idx = m.getIndices();
    if (!pos || !idx) continue;
    const wm = m.computeWorldMatrix(true);
    const world = new Float32Array(pos.length);
    const v = new Vector3();
    for (let i = 0; i < pos.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(pos[i]!, pos[i + 1]!, pos[i + 2]!, wm as Matrix, v);
      world[i] = v.x;
      world[i + 1] = v.y;
      world[i + 2] = v.z;
    }
    const r = carveIndices(world, idx, test);
    if (r.removed > 0) {
      (m as Mesh).setIndices(r.indices, m.getTotalVertices());
      rep.carved[m.name] = (rep.carved[m.name] ?? 0) + r.removed;
    }
  }
}

/**
 * 星願之泉程式特效（天球儀雙環、魔法環、光暈、星光、星晶自發光）：
 * 正式 VL-LM01 或 LM02 已擺放時自動啟用；網址 &fountainfx=v3 可在模型到貨前預覽（&fountainfx=p3 強制維持舊版）。
 * 啟用時挖除 P3 金飾中的舊雙環與舊魔法環（星晶周圍 r 2.6、高 4.4 m 以上），水面、落水、泡沫、上層魔法陣沿用 P3。
 */
export function applyFountainV3(scene: Scene, rep: V3Report, opts: { lite: boolean; p3: Map<string, AbstractMesh[]> }): FountainV3Fx | null {
  const flag = new URLSearchParams(location.search).get("fountainfx");
  const delivered = rep.placed.some((p) => p.id === "VL-LM01" || p.id === "VL-LM02");
  if (flag === "p3" || (!delivered && flag !== "v3")) return null;
  const fountain = opts.p3.get("fountain") ?? [];
  carveMeshes(fountain.filter((m) => m.name.startsWith("WishFountain_gold")), [{ type: "circle", x: 0, z: 0, r: 2.6, y0: 4.4, y1: 9 }], opts.lite, rep);
  const crystal = rep.placed.some((p) => p.id === "VL-LM02") ? scene.getTransformNodeByName("v3_vl_lm02_wishcrystal_0") : null;
  const fx = setupFountainV3Fx(scene, { lite: opts.lite, crystal });
  rep.fountainFx = { triangles: Math.round(fx.triangles), meshes: fx.meshes.length, delivered };
  return fx;
}

export async function loadVillageV3(
  scene: Scene,
  opts: { baseUrl: string; lite: boolean; shadows: ShadowGenerator | null; p3: Map<string, AbstractMesh[]>; statics: AbstractMesh[]; onProgress?: (msg: string) => void },
): Promise<V3Report> {
  const rep: V3Report = { manifest: [], loaded: [], placed: [], hiddenMeshes: 0, carved: {}, failed: [], deferred: [] };
  if (typeof location !== "undefined" && new URLSearchParams(location.search).get("v3") === "0") return rep;
  let man: V3Manifest;
  try {
    const r = await fetch(`${opts.baseUrl}manifest.json`, { cache: "no-cache" });
    if (!r.ok) return rep;
    man = (await r.json()) as V3Manifest;
  } catch {
    return rep;
  }
  rep.manifest = Object.keys(man.assets ?? {});
  if (!rep.manifest.length) return rep;
  const cache = new Map<Material, StandardMaterial>();
  const q = opts.lite ? "lite" : "hq";
  const allP3 = [...opts.p3.values()].flat();
  const hide = (ms: AbstractMesh[]): void => {
    for (const m of ms) {
      if (!m.isEnabled()) continue;
      m.setEnabled(false);
      rep.hiddenMeshes++;
      const i = opts.statics.indexOf(m);
      if (i >= 0) opts.statics.splice(i, 1);
    }
  };
  const loadFile = async (a: V3Asset, level: "hq" | "lite" | "far"): Promise<AssetContainer | null> => {
    const file = `${a.stem}_${level}.glb`;
    const t0 = performance.now();
    opts.onProgress?.(`載入 V3 ${file}`);
    const c = await SceneLoader.LoadAssetContainerAsync(opts.baseUrl, file, scene);
    rep.loaded.push({ id: a.id, file, tris: Math.round(c.meshes.reduce((s, m) => s + m.getTotalIndices() / 3, 0)), ms: Math.round(performance.now() - t0), lod: false });
    return c;
  };
  /** 依附建築是否也在 manifest（＝該建築正式模型已交付） */
  const attachReady = (b: string): boolean => V3_ASSETS.some((x) => x.category === "building" && x.placements.some((p) => p.tag === b) && !!man.assets[x.stem]);
  for (const a of V3_ASSETS) {
    const ent = man.assets[a.stem];
    if (!ent) continue;
    if (!v3PlacementsFor(a, opts.lite).some((pl) => !pl.attach || attachReady(pl.attach))) {
      rep.deferred.push({ id: a.id, reason: "依附的建築尚未交付正式模型" });
      continue;
    }
    try {
      const level = ent.files.includes(q) ? q : ent.files.includes("hq") ? "hq" : "lite";
      const c = await loadFile(a, level);
      if (!c) continue;
      const yawFix = ent.yawFix ?? 0;
      const proto = bakeModel(c, a.stem, yawFix, scene, cache);
      let far: Mesh[] | null = null;
      // 遠距 LOD：高畫質 farDistance、中低畫質提早到 0.7 倍距離切換（守住每幀 ≤10 萬面）
      if (a.farDistance && ent.files.includes("far")) {
        const fc = await loadFile(a, "far");
        if (fc) {
          const f = bakeModel(fc, `${a.stem}_far`, yawFix, scene, cache);
          if (f.meshes.length === proto.meshes.length) {
            far = f.meshes;
            const dist = opts.lite ? a.farDistance * 0.7 : a.farDistance;
            proto.meshes.forEach((m, i) => m.addLODLevel(dist, far![i]!));
            rep.loaded[rep.loaded.length - 1]!.lod = true;
          } else for (const m of f.meshes) m.dispose();
        }
      }
      const bw = proto.max.x - proto.min.x;
      const bh = proto.max.y - proto.min.y;
      const bd = proto.max.z - proto.min.z;
      const cx = (proto.min.x + proto.max.x) / 2;
      const cz = (proto.min.z + proto.max.z) / 2;
      // 門口道具：依附的建築也已交付正式模型才擺放（否則與 P3 建築原有的道具重複）
      const pls = v3PlacementsFor(a, opts.lite).filter((pl) => !pl.attach || attachReady(pl.attach));
      let first = true;
      let sc = { x: 1, y: 1, z: 1 };
      pls.forEach((pl, k) => {
        const target = pl.size ?? a.size;
        sc = fitScale(a.fit, { w: bw, d: bd, h: bh }, target);
        const place = new TransformNode(`v3_${a.stem}_${k}`, scene);
        place.position.set(pl.x, pl.y, pl.z);
        place.rotation.y = pl.yaw;
        setArtClass(place, V3_ART_CLASS[a.category]);
        // 風車葉片等繞前後軸旋轉的零件：中間多一層旋轉節點（place 管朝向、spin 管轉動）
        const spin = a.anim?.spinZ ? new TransformNode(`v3_${a.stem}_${k}_spin`, scene) : null;
        if (spin) spin.parent = place;
        const fitN = new TransformNode(`v3_${a.stem}_${k}_fit`, scene);
        fitN.parent = spin ?? place;
        fitN.scaling.set(sc.x, sc.y, sc.z);
        // 原點：預設底面中心；pivot＝center 時為包圍盒中心（葉片轉軸）
        const oy = a.pivot === "center" ? (proto.min.y + proto.max.y) / 2 : proto.min.y;
        fitN.position.set(-cx * sc.x, -oy * sc.y, -cz * sc.z);
        for (const m of proto.meshes) {
          const node: AbstractMesh = first ? m : m.createInstance(`${m.name}_i${k}`);
          node.parent = fitN;
          node.isPickable = false;
          if (a.shadow) opts.shadows?.addShadowCaster(node, false);
          node.receiveShadows = true;
          if (!a.anim) opts.statics.push(node);
        }
        first = false;
        place.computeWorldMatrix(true);
        fitN.computeWorldMatrix(true);
        if (a.anim) {
          // 星晶：自轉＋上下浮動（與 P3 星晶相同的速度）；風車葉片：繞前後軸慢轉；不凍結
          const y0 = pl.y;
          const an = a.anim;
          let t = 0;
          scene.onBeforeRenderObservable.add(() => {
            t += scene.getEngine().getDeltaTime() / 1000;
            if (an.spinY) place.rotation.y = pl.yaw + t * an.spinY;
            if (an.spinZ && spin) spin.rotation.z = t * an.spinZ;
            if (an.bob) place.position.y = y0 + an.bob[0] * Math.sin(t * an.bob[1]);
          });
        } else
          for (const m of fitN.getChildMeshes(true)) {
            m.computeWorldMatrix(true);
            m.freezeWorldMatrix();
          }
      });
      if (far) for (const m of far) m.receiveShadows = true;
      rep.placed.push({ id: a.id, count: pls.length, size: [bw, bd, bh].map((v, i) => +(v * [sc.x, sc.z, sc.y][i]!).toFixed(2)), scale: [sc.x, sc.y, sc.z].map((v) => +v.toFixed(3)) });
      // 舊模型：整個零件隱藏／指定網格隱藏／範圍挖除
      for (const part of a.replaces.hideParts ?? []) hide(opts.p3.get(part) ?? []);
      const pool = a.replaces.part ? (opts.p3.get(a.replaces.part) ?? []) : allP3;
      const named = (m: AbstractMesh, names: string[]): boolean => names.some((n) => m.name === n || m.name.startsWith(n));
      if (a.replaces.hideMeshes) hide(pool.filter((m) => named(m, a.replaces.hideMeshes!)));
      if (a.replaces.carve) carveMeshes(pool.filter((m) => named(m, a.replaces.carve!.meshes)), a.replaces.carve.regions, opts.lite, rep);
    } catch (e) {
      rep.failed.push({ id: a.id, error: String((e as Error)?.message ?? e).slice(0, 200) });
    }
  }
  return rep;
}
