/**
 * 角色金飾的局部環境反射（Claude C，Stage 8.8-P2-R1 美術修正）。
 *
 * 問題：C1.0-B5b 男女初心者的金飾（徽記、金邊、扣環、鉚釘…）是金屬材質（metallic 0.72、roughness 0.36，頂點色＝金色）。
 * 金屬的反射顏色＝環境 × 金色。原本角色的反射探針只拍天空球；Stage 8.8 把天空的上下方向修正後，
 * 金屬（粗糙度 0.36，反射是大範圍模糊的平均）主要反射到藍色天空，金色 × 藍色 → 偏黃綠、偏暗。
 * （修正前看起來溫暖，是因為反射到被顛倒到上方的淡粉白「地平線以下」顏色。）
 *
 * 修正：只給「角色的金色金屬材質」一個固定的暖色局部反射環境（上方中性偏暖的白光、地平線最亮、下方暖灰棕地面），
 * 有明暗變化、仍是真正的金屬反射；不用自發光、不改底色（頂點色）、不改 metallic／roughness、不改模型與貼圖。
 * - 不影響：天空、地圖光照、其他角色（n75 新男性的金屬由貼圖決定，不在範圍內）、NPC、怪物、建築。
 * - 寶石（藍色金屬）不套用：只套用頂點色偏暖（金色）的金屬材質。
 * - 網址 &metalenv=sky 恢復原本的天空反射（比較用）。
 * - 成本：一張 6 面 32×32 的程序產生立方體貼圖（含 mipmap 約 33 KB），不增加繪製次數、不需要每格更新。
 */
import { Constants, type AbstractMesh, type BaseTexture, PBRMaterial, RawCubeTexture, type Scene, VertexBuffer } from "@babylonjs/core";

import { warmGoldEnvFaces, WARM_GOLD_ENV_SIZE as SIZE } from "./warmGoldEnvData.ts";
export { WARM_GOLD_ENV_STOPS, warmGoldEnvFaces } from "./warmGoldEnvData.ts";

const cache = new WeakMap<Scene, BaseTexture>();

/** 每個場景一張（場景釋放時跟著釋放） */
export function warmGoldEnvironment(scene: Scene): BaseTexture {
  const hit = cache.get(scene);
  if (hit) return hit;
  const tex = new RawCubeTexture(scene, warmGoldEnvFaces(), SIZE, Constants.TEXTUREFORMAT_RGBA, Constants.TEXTURETYPE_UNSIGNED_BYTE, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  tex.name = "charWarmGoldEnv";
  tex.gammaSpace = true;
  cache.set(scene, tex);
  return tex;
}

/** 金色金屬：PBR、metallic > 0.3（與 NoviceAvatar.setMetalReflection 同一條件）、沒有金屬度貼圖、頂點色偏暖 */
export function isGoldMetal(mesh: AbstractMesh): boolean {
  const mat = mesh.material;
  if (!(mat instanceof PBRMaterial) || mat.metallic == null || mat.metallic <= 0.3 || mat.metallicTexture) return false;
  const col = mesh.getVerticesData?.(VertexBuffer.ColorKind);
  if (!col || col.length < 4) return false;
  let r = 0, b = 0, n = 0;
  const stride = col.length % 4 === 0 ? 4 : 3;
  for (let i = 0; i < col.length; i += stride * 8) {
    r += col[i]!;
    b += col[i + 2]!;
    n++;
  }
  return n > 0 && r / n > 0.15 && r > b * 2.5;
}

export type MetalEnvMode = "warm" | "sky";

export function metalEnvModeFrom(params: URLSearchParams): MetalEnvMode {
  return params.get("metalenv") === "sky" ? "sky" : "warm";
}

/**
 * 把角色金色金屬材質的反射換成暖色局部環境（mode = "sky" 時換回原本的天空反射）。
 * 只改反射貼圖；回傳套用的材質數。
 */
export function applyWarmGoldMetal(scene: Scene, meshes: readonly AbstractMesh[], skyReflection: BaseTexture | null, mode: MetalEnvMode = "warm"): number {
  const env = mode === "warm" ? warmGoldEnvironment(scene) : skyReflection;
  const done = new Set<PBRMaterial>();
  for (const m of meshes) {
    if (!isGoldMetal(m)) continue;
    const mat = m.material as PBRMaterial;
    if (done.has(mat)) continue;
    mat.reflectionTexture = env;
    done.add(mat);
  }
  return done.size;
}
