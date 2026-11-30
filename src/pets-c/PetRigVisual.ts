/**
 * 第 11 輪（Claude C）：星靈寵物正式模型的畫面元件（正式模型到貨前用「管線測試替身」驗證）。
 *
 * - 載入：每個場景、每個檔案只載入一次（AssetContainer），每隻寵物用 instantiateModelsToScene 複製；
 *   **場景釋放時自動清掉快取**（scene.onDisposeObservable）→ 換地圖不會留下舊場景的模型（第 11 輪對 A 的怪物載入提出的同一個修正）。
 * - 檔案不存在（正式模型還沒到）：create() 回傳 null，呼叫端繼續用 A 的程式占位模型（PetFollower），不替換。
 * - 位置：由呼叫端每格給（A 的 PetFollower.position／角色朝向），這裡不改 A 的跟隨規則。
 * - 動作：PetAnimState（Idle／Follow／Eat／Happy／Hatch／Evolve）；每格手動驅動動作時間，LOD 降級時每 N 格才更新一次。
 * - LOD：自己的寵物 full；其他玩家的寵物用 Lite，10 m 外降頻、24 m 外隱藏（petLodTier）。
 * - 靈魂狀態（A 的方案 B）：半透明淡藍白。
 */
import {
  type AbstractMesh,
  type AnimationGroup,
  type AssetContainer,
  Color3,
  PBRMaterial,
  type Scene,
  SceneLoader,
  StandardMaterial,
  TransformNode,
  type Material,
} from "@babylonjs/core";
import { GLTFFileLoader, GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF";
import { PET_LOD, petLodTier, type PetAssetSpec, type PetClip, type PetLodTier, PET_TEST_STANDIN } from "./petAssets.ts";
import { PetAnimState, type PetOneShot } from "./petAnim.ts";

type Lod = "hq" | "lite";
interface Loaded { container: AssetContainer; file: string; heightRaw: number; minY: number }
const cache = new Map<string, Promise<Loaded>>();
const cleanupHooked = new WeakSet<Scene>();
/** 測試用：目前快取的檔案數（換地圖後應該回到 0） */
export function petAssetCacheSize(): number { return cache.size; }

function loadOnce(scene: Scene, baseUrl: string, file: string): Promise<Loaded> {
  const key = `${scene.uid}|${file}`;
  let p = cache.get(key);
  if (p) return p;
  if (!cleanupHooked.has(scene)) {
    cleanupHooked.add(scene);
    // 場景釋放（換地圖）：清掉這個場景的快取（容器已隨場景釋放，這裡只放掉參考，讓記憶體可以回收）
    scene.onDisposeObservable.addOnce(() => { for (const k of [...cache.keys()]) if (k.startsWith(`${scene.uid}|`)) cache.delete(k); });
  }
  p = (async () => {
    const obs = SceneLoader.OnPluginActivatedObservable.add((plugin) => {
      if (plugin instanceof GLTFFileLoader) plugin.animationStartMode = GLTFLoaderAnimationStartMode.NONE;
    });
    let container: AssetContainer;
    try {
      const slash = file.lastIndexOf("/");
      container = await SceneLoader.LoadAssetContainerAsync(`${baseUrl}models/${file.slice(0, slash + 1)}`, file.slice(slash + 1), scene);
    } finally {
      SceneLoader.OnPluginActivatedObservable.remove(obs);
    }
    for (const g of container.animationGroups) g.stop();
    let minY = Infinity, maxY = -Infinity;
    for (const m of container.meshes) {
      if (m.getTotalVertices() === 0) continue;
      m.computeWorldMatrix(true);
      const bb = m.getBoundingInfo().boundingBox;
      minY = Math.min(minY, bb.minimumWorld.y); maxY = Math.max(maxY, bb.maximumWorld.y);
    }
    return { container, file, heightRaw: Math.max(1e-3, maxY - minY), minY: Number.isFinite(minY) ? minY : 0 };
  })();
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  return p;
}

let manifest: Promise<Set<string>> | null = null;
/** 正式寵物模型是否已交付（public/models/pets/manifest.json；沒有這個檔＝都還沒交付） */
export async function petAssetAvailable(baseUrl: string, file: string): Promise<boolean> {
  manifest ??= fetch(`${baseUrl}models/pets/manifest.json`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { files: [] }))
    .then((j: { files?: string[] }) => new Set(j.files ?? []))
    .catch(() => new Set<string>());
  return (await manifest).has(file);
}

export interface PetVisualOptions {
  scene: Scene;
  baseUrl: string;
  /** 正式資產；null＝用管線測試替身（只在測試頁） */
  asset: PetAssetSpec | null;
  owner: "self" | "other";
  /** 自己的寵物依畫質；其他玩家的寵物一律 lite */
  lod: Lod;
  /** 替身縮放到的高度（正式資產用 asset.heightM） */
  heightM?: number;
}

let seq = 0;
export class PetRigVisual {
  readonly root: TransformNode;
  anim: PetAnimState;
  private skeletons: { dispose(): void }[] = [];
  tier: PetLodTier = "full";
  private readonly opts: PetVisualOptions;
  private groups = new Map<PetClip, AnimationGroup>();
  private meshes: AbstractMesh[] = [];
  private materials: Material[] = [];
  private clip: PetClip = "Idle";
  private clipT = 0;
  private frame = 0;
  private soul = false;
  /** 統計（測試用）：動作實際更新次數 */
  animUpdates = 0;

  private constructor(opts: PetVisualOptions) {
    this.opts = opts;
    this.root = new TransformNode(`petRig_${opts.asset?.id ?? "standin"}_${++seq}`, opts.scene);
    this.anim = new PetAnimState({}, (c) => this.groups.has(c));
  }

  /** 檔案沒交付回傳 null（呼叫端保留 A 的程式占位模型） */
  static async create(o: PetVisualOptions): Promise<PetRigVisual | null> {
    const lod: Lod = o.owner === "other" ? "lite" : o.lod;
    const file = o.asset ? o.asset.files[lod] : PET_TEST_STANDIN.file;
    if (o.asset && !(await petAssetAvailable(o.baseUrl, file))) return null;
    const v = new PetRigVisual({ ...o, lod });
    await v.build(await loadOnce(o.scene, o.baseUrl, file));
    return v;
  }

  private async build(a: Loaded): Promise<void> {
    const id = this.root.name;
    const inst = a.container.instantiateModelsToScene((n) => `${n}#${id}`, false, { doNotInstantiate: true });
    const holder = new TransformNode(`${id}_scale`, this.opts.scene);
    holder.parent = this.root;
    for (const r of inst.rootNodes) r.parent = holder;
    const h = this.opts.heightM ?? this.opts.asset?.heightM ?? 0.22;
    const k = h / a.heightRaw;
    holder.scaling.set(k, k, k);
    // 原點＝寵物身體中心：把模型往下移半個高度
    holder.position.y = -(a.minY + a.heightRaw / 2) * k;
    this.meshes = this.root.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0);
    const cloned = new Map<Material, Material>();
    for (const m of this.meshes) {
      m.isPickable = false;
      if (m.material) {
        let c = cloned.get(m.material);
        if (!c) { c = m.material.clone(`${m.material.name}#${id}`) ?? m.material; cloned.set(m.material, c); }
        m.material = c;
      }
    }
    this.materials = [...cloned.values()];
    const map = this.opts.asset ? null : PET_TEST_STANDIN.clipMap;
    a.container.animationGroups.forEach((src, i) => {
      const g = inst.animationGroups[i];
      if (!g) return;
      g.stop();
      for (const c of ["Idle", "Follow", "Happy", "Eat", "Evolve", "Hatch"] as PetClip[]) {
        const want = map ? map[c] : c;
        if (src.name === want && !this.groups.has(c)) this.groups.set(c, g);
      }
    });
    this.skeletons = inst.skeletons;
    // 動作長度用動作檔的實際長度
    const durs: Partial<Record<PetClip, number>> = {};
    for (const c of this.groups.keys()) durs[c] = this.clipLen(c);
    this.anim = new PetAnimState(durs, (c) => this.groups.has(c));
    this.startClip("Idle");
  }

  private startClip(c: PetClip): void {
    for (const g of new Set(this.groups.values())) { g.stop(); }
    const g = this.groups.get(c) ?? this.groups.get("Idle");
    if (!g) return;
    g.start(false, 1, g.from, g.to);
    g.pause();
    this.clip = c;
    this.clipT = 0;
  }

  private clipLen(c: PetClip): number {
    const g = this.groups.get(c);
    if (!g) return 1;
    const fps = g.targetedAnimations[0]?.animation.framePerSecond ?? 60;
    return Math.max(1e-3, (g.to - g.from) / fps);
  }

  /** 事件：餵食（Eat→Happy）、孵化、進化。何時發生由 A／伺服器決定 */
  trigger(c: PetOneShot): boolean {
    return this.anim.trigger(c);
  }

  /** 每格：pos／yaw＝跟隨結果；speed＝寵物水平速度；camDist＝和鏡頭（自己角色）的距離 */
  update(dt: number, pos: { x: number; y: number; z: number }, yaw: number, speed: number, camDist: number): void {
    this.root.position.set(pos.x, pos.y, pos.z);
    this.root.rotation.y = yaw;
    const tier = petLodTier(this.opts.owner, camDist);
    if (tier !== this.tier) { this.tier = tier; this.root.setEnabled(tier !== "hidden"); }
    const o = this.anim.update(dt, speed);
    if (o.started) this.startClip(o.clip);
    this.clipT += dt;
    if (tier === "hidden") return;
    this.frame++;
    if (tier === "reduced" && this.frame % PET_LOD.reducedEvery !== 0) return;
    const g = this.groups.get(this.clip) ?? this.groups.get("Idle");
    if (!g) return;
    const len = this.clipLen(this.clip);
    const t = o.loop ? this.clipT % len : Math.min(this.clipT, len);
    const fps = g.targetedAnimations[0]?.animation.framePerSecond ?? 60;
    g.goToFrame(g.from + t * fps);
    this.animUpdates++;
  }

  /** 靈魂狀態（A 的方案 B）：半透明淡藍白 */
  setSoul(on: boolean): void {
    if (on === this.soul) return;
    this.soul = on;
    for (const m of this.materials) {
      m.alpha = on ? 0.42 : 1;
      if (m instanceof PBRMaterial) m.emissiveColor = on ? new Color3(0.55, 0.7, 0.85) : Color3.Black();
      else if (m instanceof StandardMaterial) m.emissiveColor = on ? new Color3(0.55, 0.7, 0.85) : Color3.Black();
    }
  }

  get meshCount(): number { return this.meshes.length; }
  get currentClip(): PetClip { return this.clip; }

  dispose(): void {
    for (const g of new Set(this.groups.values())) { g.stop(); g.dispose(); }
    this.groups.clear();
    for (const m of this.materials) m.dispose();
    this.root.dispose(false, false);
    for (const s of this.skeletons) s.dispose();
    this.skeletons = [];
  }
}
