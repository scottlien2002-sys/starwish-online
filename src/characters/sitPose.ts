import { Matrix, Quaternion, type TransformNode, Vector3 } from "@babylonjs/core";

/**
 * 坐姿（程式擺姿勢，不需要新模型或新動畫）：在動畫算完之後，把大腿、小腿、手臂轉到坐下的方向，
 * 其他骨骼仍是待機動作（保留呼吸）。兩種骨架（n75、C1.0-B5b）用同一組方向，只有骨骼名稱與臀部高度不同。
 * 方向是角色座標：x＝左右（外側為正）、y＝上、z＝前。
 *
 * 2026-12-27（使用者要求）：**坐好之後臀部和腳不動**。原本每一格都從待機動作重新算，待機動作裡臀部的左右晃動、
 * 上下起伏、轉動會帶著整個下半身一起動。現在坐到底的那一格把下半身（臀部的位置與角度、大腿、小腿、腳、腳趾）記下來，
 * 之後每一格都寫回同一份 → 完全不動；脊椎、胸、頭、手臂照常跟著待機動作（呼吸）。站起來時解除。
 */
type Dir = readonly [number, number, number];
interface Rig {
  hips: string;
  /** 坐下時臀部骨骼離地高度（公尺） */
  seat: number;
  chain: (side: "L" | "R") => readonly (readonly [bone: string, child: string, dir: Dir])[];
  /** 坐好之後要固定的下半身骨骼（臀部另外算；找不到的略過） */
  lower: (side: "L" | "R") => readonly string[];
  foot: (side: "L" | "R") => string;
}
const RIGS: readonly Rig[] = [
  {
    hips: "Pelvis",
    seat: 0.25,
    chain: (s) => [
      [`${s}_Thigh`, `${s}_Calf`, [0.38, 0.26, 0.89]],
      [`${s}_Calf`, `${s}_Foot`, [0.1, -0.5, 0.86]],
      [`${s}_Foot`, `${s}_ToeBase`, [0.25, 0.75, 0.6]],
      [`${s}_Upperarm`, `${s}_Forearm`, [0.42, -0.85, 0.3]],
      [`${s}_Forearm`, `${s}_Hand`, [-0.1, -0.55, 0.83]],
    ],
    lower: (s) => [`${s}_Thigh`, `${s}_Calf`, `${s}_Foot`, `${s}_ToeBase`],
    foot: (s) => `${s}_Foot`,
  },
  {
    hips: "hips",
    seat: 0.18,
    chain: (s) => [
      [`thigh.${s}`, `shin.${s}`, [0.38, 0.26, 0.89]],
      [`shin.${s}`, `foot.${s}`, [0.1, -0.42, 0.86]],
      [`upper_arm.${s}`, `forearm.${s}`, [0.42, -0.85, 0.3]],
      [`forearm.${s}`, `hand.${s}`, [-0.1, -0.55, 0.83]],
    ],
    lower: (s) => [`thigh.${s}`, `shin.${s}`, `foot.${s}`, `toe.${s}`],
    foot: (s) => `foot.${s}`,
  },
];

export class SitPose {
  /** 0＝站、1＝坐 */
  weight = 0;
  private readonly root: TransformNode;
  private readonly base: TransformNode;
  private readonly baseY: number;
  private readonly hips: TransformNode;
  private readonly seat: number;
  private readonly joints: { node: TransformNode; axis: Vector3; dir: Dir }[];
  private readonly inv = new Matrix();
  private readonly cur = new Vector3();
  private readonly want = new Vector3();
  private readonly q = new Quaternion();
  /** 坐好之後要固定的下半身骨骼（不含臀部） */
  private readonly lower: TransformNode[];
  private readonly feet: TransformNode[];
  /** 坐到底那一格記下來的下半身（null＝還沒坐好或已經站起來） */
  private locked: { baseY: number; hipPos: Vector3; hipRot: Quaternion | null; rots: (Quaternion | null)[] } | null = null;

  private constructor(root: TransformNode, base: TransformNode, hips: TransformNode, seat: number, joints: SitPose["joints"], lower: TransformNode[], feet: TransformNode[]) {
    this.root = root;
    this.base = base;
    this.baseY = base.position.y;
    this.hips = hips;
    this.seat = seat;
    this.joints = joints;
    this.lower = lower;
    this.feet = feet;
  }

  /** 下半身是不是已經固定（坐好了） */
  get lowerLocked(): boolean {
    return this.locked !== null;
  }

  /** 自動測試用：臀部與兩隻腳在角色座標裡的位置（公尺）。坐好之後應該每一格都一樣 */
  probe(): { locked: boolean; hips: number[]; feet: number[][] } {
    const at = (n: TransformNode): number[] => {
      this.sync(n);
      this.root.getWorldMatrix().invertToRef(this.inv);
      Vector3.TransformCoordinatesToRef(n.getAbsolutePosition(), this.inv, this.cur);
      return [this.cur.x, this.cur.y, this.cur.z];
    };
    return { locked: this.lowerLocked, hips: at(this.hips), feet: this.feet.map(at) };
  }

  /** 骨架認不得（缺任何一根）→ null，角色就不擺坐姿 */
  static create(root: TransformNode, base: TransformNode, nodes: readonly TransformNode[], nameOf: (t: TransformNode) => string = (t) => t.name): SitPose | null {
    const find = (n: string): TransformNode | undefined => nodes.find((t: TransformNode) => nameOf(t) === n);
    for (const rig of RIGS) {
      const hips = find(rig.hips);
      if (!hips) continue;
      const joints: SitPose["joints"] = [];
      for (const side of ["L", "R"] as const)
        for (const [bone, child, dir] of rig.chain(side)) {
          const node = find(bone);
          const c = find(child);
          if (!node || !c) return null;
          joints.push({ node, axis: c.position.clone().normalize(), dir });
        }
      const lower: TransformNode[] = [];
      const feet: TransformNode[] = [];
      for (const side of ["L", "R"] as const) {
        for (const n of rig.lower(side)) {
          const t = find(n);
          if (t) lower.push(t);
        }
        const f = find(rig.foot(side));
        if (f) feet.push(f);
      }
      return new SitPose(root, base, hips, rig.seat, joints, lower, feet);
    }
    return null;
  }

  private sync(node: TransformNode): void {
    const chain: TransformNode[] = [];
    for (let n: TransformNode | null = node; n; n = n === this.root ? null : (n.parent as TransformNode | null)) chain.push(n);
    for (let i = chain.length - 1; i >= 0; i--) chain[i]!.computeWorldMatrix(true);
  }

  /** 動畫算完、畫面繪製之前呼叫 */
  apply(): void {
    const w = this.weight * this.weight * (3 - 2 * this.weight);
    this.base.position.y = this.baseY;
    if (w < 1) this.locked = null;
    if (w <= 0) return;
    // 坐好了：下半身寫回坐到底那一格記下來的樣子（待機動作每一格都會把骨骼改回去，所以每一格都要寫）
    const L = this.locked;
    if (L) {
      this.base.position.y = L.baseY;
      this.hips.position.copyFrom(L.hipPos);
      if (L.hipRot && this.hips.rotationQuaternion) this.hips.rotationQuaternion.copyFrom(L.hipRot);
      this.lower.forEach((n, i) => {
        const r = L.rots[i];
        if (r && n.rotationQuaternion) n.rotationQuaternion.copyFrom(r);
      });
      // 手臂不固定：照原本的做法每一格從待機動作算（跟著呼吸）
      this.solve(w, (node) => !this.lower.includes(node));
      return;
    }
    this.sync(this.hips);
    const hipH = this.hips.getAbsolutePosition().y - this.root.getAbsolutePosition().y;
    this.base.position.y = this.baseY - Math.max(0, hipH - this.seat) * w;
    this.solve(w, () => true);
    if (w >= 1)
      this.locked = {
        baseY: this.base.position.y,
        hipPos: this.hips.position.clone(),
        hipRot: this.hips.rotationQuaternion?.clone() ?? null,
        rots: this.lower.map((n) => n.rotationQuaternion?.clone() ?? null),
      };
  }

  /** 把關節轉到坐姿的方向（only：只處理哪些關節） */
  private solve(w: number, only: (node: TransformNode) => boolean): void {
    const rootM = this.root.getWorldMatrix();
    for (const j of this.joints) {
      if (!only(j.node)) continue;
      const q = j.node.rotationQuaternion;
      const parent = j.node.parent as TransformNode | null;
      if (!q || !parent) continue;
      this.sync(j.node);
      // 哪一側：看關節目前在角色的左邊還是右邊（世界座標換回角色座標）
      rootM.invertToRef(this.inv);
      Vector3.TransformCoordinatesToRef(j.node.getAbsolutePosition(), this.inv, this.cur);
      const out = this.cur.x >= 0 ? 1 : -1;
      this.want.set(j.dir[0] * out, j.dir[1], j.dir[2]);
      Vector3.TransformNormalToRef(this.want, rootM, this.want);
      parent.getWorldMatrix().invertToRef(this.inv);
      Vector3.TransformNormalToRef(this.want, this.inv, this.want);
      this.want.normalize();
      j.axis.rotateByQuaternionToRef(q, this.cur);
      Quaternion.FromUnitVectorsToRef(this.cur, this.want, this.q);
      Quaternion.SlerpToRef(Quaternion.Identity(), this.q, w, this.q);
      this.q.multiplyToRef(q, q);
    }
  }
}
