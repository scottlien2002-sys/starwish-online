/**
 * Stage 8.7（Claude D）：Boss 範圍技能的幾何判定（伺服器判定與客戶端預警共用同一份）。
 * 扇形判定＝Claude C core/monsterFx.ts 的 inCone／coneApex（同一個公式；CI 拿 C 分支的檔案逐點比對）。
 * 圓形判定：玩家身體外緣進入圓內就算（距離 − 玩家半徑 ≤ 半徑）。
 */
export interface XZ {
  x: number;
  z: number;
}

/** 怪物原點往前 forward 公尺（yaw：+Z 為 0，與 C、A 相同） */
export function forwardPoint(origin: XZ, yaw: number, forward: number): XZ {
  return { x: origin.x + Math.sin(yaw) * forward, z: origin.z + Math.cos(yaw) * forward };
}

/** C 的 inCone（XZ 平面；頂點、朝向、半徑、全角） */
export function inCone(p: XZ, apex: XZ, yaw: number, radius: number, angleDeg: number): boolean {
  const dx = p.x - apex.x;
  const dz = p.z - apex.z;
  const d = Math.hypot(dx, dz);
  if (d > radius) return false;
  if (d < 1e-6) return true;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const cos = (dx * fx + dz * fz) / d;
  return cos >= Math.cos((angleDeg * Math.PI) / 360);
}

export function inCircle(p: XZ, centre: XZ, radius: number, bodyRadius = 0): boolean {
  return Math.hypot(p.x - centre.x, p.z - centre.z) - bodyRadius <= radius;
}
