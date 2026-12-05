/**
 * 角色特寫拍照與金飾遮罩（只供自動測試，Claude C）。
 * - photo：鏡頭暫時固定在角色附近（背後徽記、正面胸前、背後全身），每格在遊戲鏡頭更新後覆寫位置。
 * - goldMask：只畫角色的金色金屬材質（純白、不受光照），其他東西都不畫 → 用來找出畫面上哪些像素是金飾。
 * 兩者都不改遊戲行為；關掉後恢復原狀。
 */
import { type AbstractMesh, type ArcRotateCamera, type BaseTexture, Color3, Color4, type Material, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { applyWarmGoldMetal, isGoldMetal, metalEnvModeFrom, type MetalEnvMode } from "./warmGoldMetal.ts";

export type CharPhotoView = "back" | "front" | "backFull" | "frontFull";

/** 鏡頭位置（以角色腳底為原點、角色面向為前方）：距離、鏡頭高度、注視高度、從正後方算起的水平角度 */
const VIEWS: Record<CharPhotoView, { dist: number; camY: number; lookY: number; behind: boolean }> = {
  back: { dist: 0.95, camY: 0.45, lookY: 0.38, behind: true },
  front: { dist: 0.95, camY: 0.62, lookY: 0.55, behind: false },
  backFull: { dist: 2.4, camY: 0.75, lookY: 0.55, behind: true },
  frontFull: { dist: 2.4, camY: 0.75, lookY: 0.55, behind: false },
};

export function placePhotoCamera(cam: ArcRotateCamera, pos: Vector3, yaw: number, view: CharPhotoView): void {
  const v = VIEWS[view];
  const s = v.behind ? -1 : 1;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  cam.position.set(pos.x + fx * v.dist * s, pos.y + v.camY, pos.z + fz * v.dist * s);
  cam.setTarget(new Vector3(pos.x, pos.y + v.lookY, pos.z));
}

// 預設 layerMask 是 0x0FFFFFFF，遮罩用它以外的位元，地圖與天空才會完全不畫
const MASK = 0x10000000;
const maskMats = new WeakMap<Scene, { white: StandardMaterial; black: StandardMaterial }>();
let saved: { meshes: [AbstractMesh, number, Material | null][]; camMask: number; clear: Color4; cam: ArcRotateCamera; scene: Scene } | null = null;

/** 只畫金飾（on）／恢復（off）。回傳金飾網格數 */
export function goldMask(scene: Scene, cam: ArcRotateCamera, avatarMeshes: readonly AbstractMesh[], on: boolean): number {
  if (saved) {
    for (const [m, mask, mat] of saved.meshes) {
      m.layerMask = mask;
      m.material = mat;
    }
    saved.cam.layerMask = saved.camMask;
    saved.scene.clearColor = saved.clear;
    saved = null;
  }
  if (!on) return 0;
  // 角色其他部位畫成黑色（仍會遮住後面的金飾），地圖、天空都不畫；材質每個場景只建一次（著色器只編譯一次）
  let mm = maskMats.get(scene);
  if (!mm) {
    const mk = (name: string, c: number): StandardMaterial => {
      const m = new StandardMaterial(name, scene);
      m.disableLighting = true;
      m.emissiveColor = new Color3(c, c, c);
      m.diffuseColor = new Color3(0, 0, 0);
      m.specularColor = new Color3(0, 0, 0);
      m.backFaceCulling = false;
      m.fogEnabled = false;
      return m;
    };
    mm = { white: mk("charGoldMask", 1), black: mk("charGoldMaskOcc", 0) };
    maskMats.set(scene, mm);
  }
  const { white, black } = mm;
  const all = avatarMeshes.filter((m) => m.getTotalVertices() > 0);
  const hits = all.filter((m) => isGoldMetal(m));
  saved = { meshes: all.map((m) => [m, m.layerMask, m.material]), camMask: cam.layerMask, clear: scene.clearColor.clone(), cam, scene };
  for (const m of all) {
    m.material = hits.includes(m) ? white : black;
    m.layerMask = MASK;
  }
  cam.layerMask = MASK;
  scene.clearColor = new Color4(0, 0, 0, 1);
  return hits.length;
}

/** 測試 API（window.__starwishPlay.metalPhoto／window.__starwishWorld.metalPhoto） */
export interface MetalPhotoApi {
  view(v: CharPhotoView | null): void;
  mask(on: boolean): number;
  /** 遮罩材質的著色器編譯完成（場景所有材質就緒）後才回傳 */
  ready(): Promise<boolean>;
  setEnv(mode: MetalEnvMode): number;
  info(): { mode: MetalEnvMode; goldMaterials: number; skyProbe: boolean };
}

/** 遊戲裡的掛勾：載入角色後呼叫 setup，每格鏡頭更新後呼叫 frame */
export class CharMetalHook {
  private view: CharPhotoView | null = null;
  private mode: MetalEnvMode;
  private gold = 0;
  private sky: BaseTexture | null = null;
  private readonly sceneOf: () => Scene;
  private readonly cam: () => ArcRotateCamera;
  private readonly meshes: () => readonly AbstractMesh[];
  constructor(sceneOf: () => Scene, cam: () => ArcRotateCamera, meshes: () => readonly AbstractMesh[], params: URLSearchParams) {
    this.sceneOf = sceneOf;
    this.cam = cam;
    this.meshes = meshes;
    this.mode = metalEnvModeFrom(params);
  }
  /** skyReflection：原本的天空反射探針（沒有天空球時為 null） */
  setup(skyReflection: BaseTexture | null): void {
    this.sky = skyReflection;
    this.gold = applyWarmGoldMetal(this.sceneOf(), this.meshes(), this.sky, this.mode);
  }
  frame(pos: Vector3, yaw: number): void {
    if (this.view) placePhotoCamera(this.cam(), pos, yaw, this.view);
  }
  api(): MetalPhotoApi {
    return {
      view: (v) => (this.view = v),
      mask: (on) => goldMask(this.sceneOf(), this.cam(), this.meshes(), on),
      ready: async () => {
        // 最多等 8 秒（有些地圖物件可能一直不就緒）
        return Promise.race([this.sceneOf().whenReadyAsync().then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 8000))]);
      },
      setEnv: (m) => {
        this.mode = m;
        this.gold = applyWarmGoldMetal(this.sceneOf(), this.meshes(), this.sky, m);
        return this.gold;
      },
      info: () => ({ mode: this.mode, goldMaterials: this.gold, skyProbe: !!this.sky }),
    };
  }
}
