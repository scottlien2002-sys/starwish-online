/**
 * Stage 8.8-P2：陰影投射物「影子能伸多遠」剔除（星芽原野高畫質用）。
 *
 * 不用固定半徑：每個投射物依自己的大小與高度判斷 —
 *   影子最遠伸到：包圍球邊緣再往外「高度 × 太陽水平位移」（太陽方向固定，見 StarsproutGame 的 sun）
 *   只要影子可能落進以玩家為中心的陰影盒（±22 m → 半對角線 31.1 m），就照常畫。
 * 所以大型地標（王冠遺跡等）離得較遠也會保留，小物件只在附近才畫。
 * 移動的物件（有骨架：怪物、寵物）多留 movingMargin，避免在兩次篩選之間走進來卻沒有影子。
 * thin instances（植被、道具）一律保留：包圍盒不一定涵蓋全部實例，而且它們已經依距離分級。
 *
 * 不改 renderList（植被、怪物會自己加減投射物），改用 ShadowGenerator.customAllowRendering 逐網格略過，
 * 所以和其他系統不衝突；關閉時（dispose）恢復原狀。
 */
import type { AbstractMesh, ShadowGenerator, SubMesh } from "@babylonjs/core";

export interface ReachInput {
  /** 包圍球中心到玩家的水平距離 */
  distXZ: number;
  /** 包圍球半徑（世界座標） */
  radius: number;
  /** 包圍盒最高點高度（世界 y） */
  top: number;
  /** 物件所在位置的地面高度 */
  ground: number;
}

export interface ReachParams {
  /** 陰影盒半對角線（m） */
  boxHalfDiag: number;
  /** 每 1 m 高度，影子往水平方向伸多遠（＝太陽方向水平分量 ÷ 垂直分量） */
  reachPerHeight: number;
  /** 額外保留（m） */
  margin: number;
}

/** 純邏輯：這個投射物的影子可能落進陰影盒嗎？ */
export function shadowMayReach(o: ReachInput, k: ReachParams): boolean {
  const height = Math.max(0, o.top - o.ground);
  return o.distXZ - o.radius - height * k.reachPerHeight <= k.boxHalfDiag + k.margin;
}

/** 太陽方向 → 每 1 m 高度的影子水平長度 */
export function reachPerHeight(dir: { x: number; y: number; z: number }): number {
  const v = Math.abs(dir.y);
  return v < 1e-3 ? 50 : Math.hypot(dir.x, dir.z) / v;
}

export interface ShadowReachCullerOptions {
  boxHalfDiag: number;
  sunDir: { x: number; y: number; z: number };
  ground: (x: number, z: number) => number;
  /** 靜態物件額外保留（m） */
  margin?: number;
  /** 有骨架的物件額外保留（m） */
  movingMargin?: number;
  /** 兩次篩選至少間隔（秒）；玩家移動超過 moveM 會提前重算 */
  intervalS?: number;
  moveM?: number;
}

export class ShadowReachCuller {
  private readonly sg: ShadowGenerator;
  private readonly o: Required<ShadowReachCullerOptions>;
  private readonly k: ReachParams;
  private readonly culled = new Set<AbstractMesh>();
  private lastT = -1e9;
  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  private total = 0;
  private readonly prev: ((subMesh: SubMesh) => boolean) | undefined;

  constructor(sg: ShadowGenerator, o: ShadowReachCullerOptions) {
    this.sg = sg;
    this.o = { margin: 2, movingMargin: 10, intervalS: 0.25, moveM: 2, ...o };
    this.k = { boxHalfDiag: o.boxHalfDiag, reachPerHeight: reachPerHeight(o.sunDir), margin: this.o.margin };
    this.prev = sg.customAllowRendering;
    sg.customAllowRendering = (sm: SubMesh) => !this.culled.has(sm.getMesh()) && (!this.prev || this.prev(sm));
  }

  update(nowS: number, px: number, pz: number): void {
    const moved = Number.isNaN(this.lastX) ? Infinity : Math.hypot(px - this.lastX, pz - this.lastZ);
    if (nowS - this.lastT < this.o.intervalS && moved < this.o.moveM) return;
    this.lastT = nowS;
    this.lastX = px;
    this.lastZ = pz;
    this.culled.clear();
    const list = this.sg.getShadowMap()?.renderList ?? [];
    this.total = list.length;
    for (const m of list) {
      // thin instances（植被、道具）：包圍盒不一定涵蓋全部實例 → 一律保留（它們有自己的距離分級）
      if (((m as unknown as { thinInstanceCount?: number }).thinInstanceCount ?? 0) > 0) continue;
      const bi = m.getBoundingInfo();
      const c = bi.boundingSphere.centerWorld;
      const moving = !!m.skeleton;
      const keep = shadowMayReach(
        { distXZ: Math.hypot(c.x - px, c.z - pz), radius: bi.boundingSphere.radiusWorld, top: bi.boundingBox.maximumWorld.y, ground: this.o.ground(c.x, c.z) },
        moving ? { ...this.k, margin: this.o.movingMargin } : this.k,
      );
      if (!keep) this.culled.add(m);
    }
  }

  stats(): { total: number; active: number; culled: number } {
    return { total: this.total, active: this.total - this.culled.size, culled: this.culled.size };
  }

  dispose(): void {
    this.culled.clear();
    this.sg.customAllowRendering = this.prev as (subMesh: SubMesh) => boolean;
  }
}
