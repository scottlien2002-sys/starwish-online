/**
 * 2026-11-29 星芽村 V3：粉紅櫻花樹（VL-VG07，使用者核准）
 * 不新增位置：從外圍圓頂闊葉樹的位置（全部在可行走範圍 r 50 外）挑約 1/5 改種櫻花樹，
 * 避開四座傳送門方位 ±15°（從廣場看傳送門時背景不被粉紅樹搶走焦點）。HQ／Lite 用同一規則。
 */
import type { TreeSpot } from "./treeSpots.gen.ts";

const PORTAL_BEARINGS = [0, 90, 180, 270];
const hash01 = (x: number, z: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
const bearingOf = (x: number, z: number): number => ((Math.atan2(x, z) * 180) / Math.PI + 360) % 360;

export function isCherrySpot(t: TreeSpot): boolean {
  if (t.kind !== "round") return false;
  const b = bearingOf(t.x, t.z);
  if (PORTAL_BEARINGS.some((p) => Math.abs(((b - p + 540) % 360) - 180) < 15)) return false;
  return hash01(t.x, t.z) < 0.35;
}
