// 星芽村 V3：從合併的 P3 舊網格挖除被正式 GLB 取代的部分（純計算，不依賴 Babylon，可單元測試）
// P3 的長椅、路燈、樹、樹籬等都合併在同一個網格（例如 Plaza_props、Env_props），無法單獨隱藏；
// 正式模型載入成功後，依資產目錄的範圍移除三角形（以三角形中心點判斷），其他部分保持原樣。
import type { V3Region } from "./assetCatalog.ts";
import { TREE_SPOTS_HQ, TREE_SPOTS_LITE, type TreeSpot } from "./treeSpots.gen.ts";
import { isCherrySpot } from "./treeVariants.ts";

export type PointTest = (x: number, y: number, z: number) => boolean;

const bearingOf = (x: number, z: number): number => (((Math.atan2(x, z) * 180) / Math.PI) % 360 + 360) % 360;
/** 方位 b 是否在 a0→a1（順時針，可跨 0°） */
export function inArc(b: number, a0: number, a1: number): boolean {
  const s = ((a0 % 360) + 360) % 360;
  let e = ((a1 % 360) + 360) % 360;
  if (Math.abs(a1 - a0) >= 360) return true;
  if (e < s) e += 360;
  const bb = b < s ? b + 360 : b;
  return bb >= s && bb <= e;
}

/** 樹：每個點歸屬最近的樹（2.6 m 內、r ≥ 52.5） */
function nearestTree(spots: readonly TreeSpot[], x: number, z: number): TreeSpot | null {
  if (Math.hypot(x, z) < 52.5) return null;
  let best: TreeSpot | null = null;
  let bd = 2.6;
  for (const t of spots) {
    const d = Math.hypot(t.x - x, t.z - z);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
}

export function regionTest(r: V3Region, lite = false): PointTest {
  switch (r.type) {
    case "circle":
      return (x, y, z) => y >= r.y0 && y <= r.y1 && Math.hypot(x - r.x, z - r.z) <= r.r;
    case "box": {
      const c = Math.cos(r.rot);
      const s = Math.sin(r.rot);
      // 與 layout.ts boxLocal 相同的旋轉：本地 +Z＝方位方向
      return (x, y, z) => {
        if (y < r.y0 || y > r.y1) return false;
        const dx = x - r.x;
        const dz = z - r.z;
        return Math.abs(dx * c - dz * s) <= r.hw && Math.abs(dx * s + dz * c) <= r.hd;
      };
    }
    case "ring":
      return (x, y, z) => {
        if (y < r.y0 || y > r.y1) return false;
        const d = Math.hypot(x, z);
        if (d < r.r0 || d > r.r1) return false;
        return r.a0 === undefined || r.a1 === undefined || inArc(bearingOf(x, z), r.a0, r.a1);
      };
    case "trees": {
      const spots = lite ? TREE_SPOTS_LITE : TREE_SPOTS_HQ;
      return (x, y, z) => {
        if (y <= -1) return false;
        const t = nearestTree(spots, x, z);
        if (!t || t.kind !== r.kind) return false;
        return r.variant === undefined || (r.variant === "cherry") === isCherrySpot(t);
      };
    }
  }
}

export function anyRegion(regions: readonly V3Region[], lite = false): PointTest {
  const tests = regions.map((r) => regionTest(r, lite));
  return (x, y, z) => tests.some((t) => t(x, y, z));
}

/**
 * 依世界座標頂點（xyz 連續）與索引，回傳保留下來的索引與移除的三角形數。
 * 三角形中心點落在任一範圍內 → 移除。
 */
export function carveIndices(world: ArrayLike<number>, indices: ArrayLike<number>, test: PointTest): { indices: Uint32Array; removed: number } {
  const keep: number[] = [];
  let removed = 0;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]! * 3;
    const b = indices[t + 1]! * 3;
    const c = indices[t + 2]! * 3;
    const cx = (world[a]! + world[b]! + world[c]!) / 3;
    const cy = (world[a + 1]! + world[b + 1]! + world[c + 1]!) / 3;
    const cz = (world[a + 2]! + world[b + 2]! + world[c + 2]!) / 3;
    if (test(cx, cy, cz)) removed++;
    else keep.push(indices[t]!, indices[t + 1]!, indices[t + 2]!);
  }
  return { indices: Uint32Array.from(keep), removed };
}

/**
 * 模型尺寸貼合：依包圍盒（套用 yawFix 後的寬 bw、深 bd、高 bh）與目標尺寸，回傳三軸縮放。
 * - height：等比，依高度
 * - footprint：等比，寬深取較小比例
 * - box：三軸分別貼合（模組伸縮）
 */
export function fitScale(fit: "height" | "footprint" | "box", b: { w: number; d: number; h: number }, target: { w: number; d: number; h: number }): { x: number; y: number; z: number } {
  const sw = target.w / Math.max(1e-6, b.w);
  const sd = target.d / Math.max(1e-6, b.d);
  const sh = target.h / Math.max(1e-6, b.h);
  if (fit === "box") return { x: sw, y: sh, z: sd };
  const s = fit === "height" ? sh : Math.min(sw, sd);
  return { x: s, y: s, z: s };
}
