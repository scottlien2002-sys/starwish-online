/**
 * ?lab=monstermem — 第 11 輪（Claude C）：怪物貼圖共用、重複載入、資源釋放、換地圖記憶體檢查。
 *
 * 用 A 的怪物載入程式（src/monsters/rigged/RiggedMonsterVisual.ts：loadRiggedAsset＋RiggedMonsterVisual，唯讀使用，沒有修改）：
 *   1. lodCompare：13 隻怪物（+M011 V1.1）HQ／Lite 的貼圖記憶體、面數、檔案大小
 *   2. share：同一種怪物 6 隻 → 貼圖、幾何是否共用、GLB 是否只下載一次；移除後資源回到原本
 *   3. mapSwitch：模擬換地圖（新場景 → 載怪物 → 釋放場景）4 次，看舊場景的模型能不能被記憶體回收
 *      fix=false：照 A 現在的遊戲（只釋放場景，不呼叫 asset.dispose()）；fix=true：場景釋放前呼叫 asset.dispose()（建議做法）
 * 需要 Chromium 以 --js-flags=--expose-gc 啟動才能強制回收（WebKit 只回報數量，不做回收檢查）。
 */
import { ArcRotateCamera, Engine, HemisphericLight, Scene, SceneLoader, Vector3, type AssetContainer } from "@babylonjs/core";
import { GLTFFileLoader, GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF";
import { loadRiggedAsset, RiggedMonsterVisual } from "../../monsters/rigged/RiggedMonsterVisual.ts";
import { M004_WINDFEATHER_FOX } from "../../monsters/rigged/riggedSpec.ts";
import { textureBytes } from "../core/monsterLodPolicy.ts";

const BASE = import.meta.env.BASE_URL;

const MONSTER_FILES: { id: string; file: string }[] = [
  { id: "M002", file: "monsters/m002/M002_MossHornBeast_Rig_V1" }, { id: "M003", file: "monsters/m003/M003_CloudFluffBird_Rig_V1" },
  { id: "M004", file: "monsters/m004/M004_WindfeatherFox_Rig_V1_1" }, { id: "M005", file: "monsters/m005/M005_NebulaSheep_Rig_V1" },
  { id: "M006", file: "monsters/m006/M006_CarrotKing_Rig_V1" }, { id: "M007", file: "monsters/m007/M007_CrownHammerRabbit_Rig_V1" },
  { id: "M008", file: "monsters/m008/M008_JunkSlime_Rig_V1" }, { id: "M009", file: "monsters/m009/M009_TinSoldier_Rig_V1" },
  { id: "M010", file: "monsters/m010/M010_ScrapHound_Rig_V1" }, { id: "M011", file: "monsters/m011/M011_RecycleDrone_Rig_V1_1" },
  { id: "M012", file: "monsters/m012/M012_JunkGiant_Rig_V1" }, { id: "M013", file: "monsters/m013/M013_ScrapMantis_Rig_V1" },
  { id: "M014", file: "monsters/m014/M014_ScrapMechKing_Rig_V1_1" },
];

export async function startMonsterMemLab(canvas: HTMLCanvasElement): Promise<void> {
  const errors: string[] = [];
  window.addEventListener("error", (e) => errors.push(String(e.message)));
  const engine = new Engine(canvas, true, { antialias: false, adaptToDeviceRatio: false });
  const mkScene = () => {
    const s = new Scene(engine);
    new HemisphericLight("h", new Vector3(0, 1, 0), s);
    new ArcRotateCamera("c", 1, 1, 8, Vector3.Zero(), s);
    return s;
  };
  const gc = (): boolean => {
    const g = (window as unknown as { gc?: () => void }).gc;
    if (!g) return false;
    for (let i = 0; i < 3; i++) g();
    return true;
  };
  const heapMb = () => {
    const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return m ? Math.round((m.usedJSHeapSize / 1e6) * 10) / 10 : null;
  };
  // textures＝場景裡的 Texture 物件數；gpuTextures＝引擎實際持有的 GPU 貼圖數（共用的只算一次）
  const counts = (s: Scene) => ({ meshes: s.meshes.length, materials: s.materials.length, textures: s.textures.length, gpuTextures: engine.getLoadedTexturesCache().length,
    geometries: s.geometries.length, skeletons: s.skeletons.length, animationGroups: s.animationGroups.length, transforms: s.transformNodes.length });

  async function lodCompare() {
    const out: Record<string, unknown>[] = [];
    for (const m of MONSTER_FILES) {
      const row: Record<string, unknown> = { id: m.id };
      for (const q of ["HQ", "Lite"] as const) {
        const s = mkScene();
        const obs = SceneLoader.OnPluginActivatedObservable.add((p) => { if (p instanceof GLTFFileLoader) p.animationStartMode = GLTFLoaderAnimationStartMode.NONE; });
        const file = `${m.file}_${q}.glb`;
        const t0 = performance.now();
        let c: AssetContainer;
        try { c = await SceneLoader.LoadAssetContainerAsync(`${BASE}models/${file.slice(0, file.lastIndexOf("/") + 1)}`, file.slice(file.lastIndexOf("/") + 1), s); }
        finally { SceneLoader.OnPluginActivatedObservable.remove(obs); }
        const ms = Math.round(performance.now() - t0);
        let tex = 0; const sizes: number[] = [];
        for (const t of c.textures) { const z = t.getSize(); sizes.push(z.width); tex += textureBytes(z.width, z.height); }
        let tris = 0;
        for (const mm of c.meshes) { const ix = mm.getTotalIndices(); if (ix > 0) tris += ix / 3; }
        const entry = performance.getEntriesByType("resource").filter((e) => e.name.endsWith(file)).pop() as PerformanceResourceTiming | undefined;
        row[q] = { texMB: Math.round(tex / 1e5) / 10, texSizes: sizes, tris: Math.round(tris), fileMB: entry ? Math.round((entry.encodedBodySize || entry.transferSize || 0) / 1e4) / 100 : null, loadMs: ms };
        c.dispose();
        s.dispose();
      }
      out.push(row);
    }
    return out;
  }

  /**
   * 建議的釋放方式：A 的 RiggedMonsterVisual 每隻會複製材質（閃白、淡出互不影響），Babylon 複製材質時也會複製貼圖物件
   * （GPU 貼圖仍共用、但引用次數 +1）。A 的 dispose() 只釋放材質、沒有釋放這些複製出來的貼圖物件 → GPU 貼圖的引用次數降不回 0。
   * 建議：釋放材質時一起釋放「不屬於共用容器」的貼圖（共用容器的原始貼圖不能動）。
   */
  function disposeProper(v: RiggedMonsterVisual, container: AssetContainer): void {
    const own = new Set<import("@babylonjs/core").BaseTexture>();
    for (const m of v.root.getChildMeshes(false)) for (const t of m.material?.getActiveTextures() ?? []) if (!container.textures.includes(t as never)) own.add(t);
    v.dispose();
    for (const t of own) t.dispose();
  }

  async function share(n = 6, proper = false) {
    const s = mkScene();
    const before = counts(s);
    const fetches0 = performance.getEntriesByType("resource").filter((e) => e.name.includes("M004_WindfeatherFox_Rig_V1_1_Lite.glb")).length;
    const asset = await loadRiggedAsset(s, BASE, M004_WINDFEATHER_FOX, "lite");
    const afterContainer = counts(s);
    const vis: RiggedMonsterVisual[] = [];
    for (let i = 0; i < n; i++) {
      const v = new RiggedMonsterVisual({ scene: s, baseUrl: BASE, spec: M004_WINDFEATHER_FOX, lod: "lite", hpBar: false });
      await v.load();
      v.root.position.x = i * 1.5;
      vis.push(v);
    }
    s.render();
    const withN = counts(s);
    // 第一隻多出來的貼圖：名稱、類別、GPU 貼圖是否和共用容器同一張
    const shared = new Set(asset.container.textures.map((t) => t.getInternalTexture()));
    const firstTex = new Set<import("@babylonjs/core").BaseTexture>();
    for (const m of vis[0]!.root.getChildMeshes(false)) for (const t of m.material?.getActiveTextures() ?? []) firstTex.add(t);
    const sceneOnly = s.textures.filter((t) => ![...vis].some((v) => v.root.getChildMeshes(false).some((m) => m.material?.getActiveTextures().includes(t)))).map((t) => ({ name: t.name, cls: t.getClassName() }));
    const texDetail = [...firstTex].map((t) => ({ name: t.name, cls: t.getClassName(), sharedGpu: shared.has(t.getInternalTexture()) }));
    const fetches = performance.getEntriesByType("resource").filter((e) => e.name.includes("M004_WindfeatherFox_Rig_V1_1_Lite.glb")).length - fetches0;
    for (const v of vis) proper ? disposeProper(v, asset.container) : v.dispose();
    s.render();
    const afterDispose = counts(s);
    asset.dispose();
    const afterAsset = counts(s);
    s.dispose();
    return { n, proper, before, afterContainer, withN, afterDispose, afterAsset, glbFetches: fetches, texDetail, sceneOnly };
  }

  async function mapSwitch(n = 4, fix = false) {
    const refs: WeakRef<AssetContainer>[] = [];
    gc();
    const heap0 = heapMb();
    for (let i = 0; i < n; i++) {
      const s = mkScene();
      const asset = await loadRiggedAsset(s, BASE, M004_WINDFEATHER_FOX, "lite");
      refs.push(new WeakRef(asset.container));
      for (let k = 0; k < 3; k++) { const v = new RiggedMonsterVisual({ scene: s, baseUrl: BASE, spec: M004_WINDFEATHER_FOX, lod: "lite", hpBar: false }); await v.load(); }
      s.render();
      if (fix) asset.dispose();          // 建議：換地圖時釋放這個場景的怪物資產（會把載入快取清掉）
      s.dispose();                        // A 現在的換地圖：只釋放場景
      await new Promise((r) => setTimeout(r, 50));
    }
    const canGc = gc();
    await new Promise((r) => setTimeout(r, 100));
    gc();
    const alive = refs.filter((r) => r.deref() !== undefined).length;
    return { n, fix, gcAvailable: canGc, containersStillAlive: canGc ? alive : null, heapStartMb: heap0, heapEndMb: heapMb() };
  }

  /**
   * 共用 GPU 貼圖安全檢查（給 A 的記憶體修正用）：同一種怪物 n 隻，移除 n−1 隻後，
   * 剩下那一隻的貼圖仍然有效（GPU 貼圖存在、參考數 > 0），而且還能正常繪製。
   */
  async function keepOneSafe(n = 6) {
    const s = mkScene();
    const asset = await loadRiggedAsset(s, BASE, M004_WINDFEATHER_FOX, "lite");
    const vis: RiggedMonsterVisual[] = [];
    for (let i = 0; i < n; i++) {
      const v = new RiggedMonsterVisual({ scene: s, baseUrl: BASE, spec: M004_WINDFEATHER_FOX, lod: "lite", hpBar: false });
      await v.load();
      vis.push(v);
    }
    s.render();
    for (const v of vis.slice(0, n - 1)) v.dispose();
    const last = vis[n - 1]!;
    const tex = last.root.getChildMeshes(false).flatMap((m) => m.material?.getActiveTextures() ?? []);
    const ok = tex.length > 0 && tex.every((t) => { const it = t.getInternalTexture() as unknown as { _references?: number; isReady?: boolean } | null; return !!it && (it._references ?? 1) > 0; });
    const containerOk = asset.container.textures.every((t) => !!t.getInternalTexture());
    let renderOk = true;
    try { s.render(); s.render(); } catch { renderOk = false; }
    last.dispose();
    asset.dispose();
    s.dispose();
    return { n, remainingTextures: tex.length, remainingValid: ok, containerTexturesValid: containerOk, renderOk };
  }

  (window as unknown as Record<string, unknown>).__mmem = { ready: true, errors, lodCompare, share, mapSwitch, keepOneSafe, list: MONSTER_FILES.map((m) => m.id) };
}
