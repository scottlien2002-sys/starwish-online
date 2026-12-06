// 鍛造台補縫候選（只在診斷程序的記憶體中套用；layout.ts 未修改）：
// 鍛造台背面離鐵匠鋪牆 50 cm（< 角色直徑 60 cm，本來就過不去），兩端形成死角。把鍛造台「碰撞」往牆延伸 50 cm 補滿縫隙：
// 半深 1.0 → 1.25、中心往牆移 0.25 m（世界座標沿鐵匠鋪本地 +z）。模型、鍛造台外側三面的碰撞位置都不變；角色能到的區域不變。
import { BOX_COLLIDERS, FORGE } from "../../../src/maps/village/layout.ts";
export const FORGE_FIX = { addDepth: 0.5 };
export function forgeFixBox() {
  const f = BOX_COLLIDERS.find((b) => b.kind === "forge")!;
  const c = Math.cos(f.rot), s = Math.sin(f.rot);
  // 鐵匠鋪在鍛造台本地 +z 方向（forgeInSmithLocal lz = −6.5 → 鍛造台在鐵匠鋪 −z 側 → 牆在鍛造台 +z 側）
  const shift = FORGE_FIX.addDepth / 2;
  return { ...f, x: f.x + shift * s, z: f.z + shift * c, hd: f.hd + shift };
}
export function applyForgeFixForDiag() {
  const f = BOX_COLLIDERS.find((b) => b.kind === "forge")! as { x: number; z: number; hd: number };
  const n = forgeFixBox();
  f.x = n.x; f.z = n.z; f.hd = n.hd;
  void FORGE;
}
