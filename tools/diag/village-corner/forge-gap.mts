// 鍛造台與鐵匠鋪的縫隙（兩者同一個旋轉 240°）
import { BOX_COLLIDERS, PLAYER_RADIUS, standable } from "../../../src/maps/village/layout.ts";
const smith = BOX_COLLIDERS.find((b) => b.kind === "building:smith")!, forge = BOX_COLLIDERS.find((b) => b.kind === "forge")!;
const c = Math.cos(smith.rot), s = Math.sin(smith.rot), dx = forge.x - smith.x, dz = forge.z - smith.z;
const lx = dx * c - dz * s, lz = dx * s + dz * c;
console.log({ rotEqual: smith.rot === forge.rot, forgeInSmithLocal: { lx: +lx.toFixed(4), lz: +lz.toFixed(4) }, smithHalf: [smith.hw, smith.hd], forgeHalf: [forge.hw, forge.hd] });
const gapZ = Math.abs(lz) - smith.hd - forge.hd; // 鍛造台背面到鐵匠鋪前牆
console.log(`鍛造台背面到鐵匠鋪牆面的縫隙 = ${(gapZ * 100).toFixed(1)} cm；角色直徑 ${PLAYER_RADIUS * 200} cm → ${gapZ < 2 * PLAYER_RADIUS ? "角色過不去（縫比直徑窄）" : "可通過"}`);
// 縫隙中央、兩端是否可站
for (const t of [-1.2, -1.0, 0, 1.0, 1.2, 1.5]) {
  const llx = lx + t, llz = Math.sign(lz) * (smith.hd + gapZ / 2);
  const wx = smith.x + llx * c + llz * s, wz = smith.z - llx * s + llz * c;
  console.log(`縫隙中線 沿牆 ${t >= 0 ? "+" : ""}${t} m (${wx.toFixed(3)}, ${wz.toFixed(3)}) standable=${standable(wx, wz)}`);
}
