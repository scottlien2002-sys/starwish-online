import {
  Color3,
  Color4,
  Constants,
  DynamicTexture,
  type GlowLayer,
  Mesh,
  MeshBuilder,
  type Scene,
  type ShadowGenerator,
  Sprite,
  SpriteManager,
  StandardMaterial,
  Texture,
  Vector3,
  VertexBuffer,
  VertexData,
} from "@babylonjs/core";
import { ARENA, BRIDGES, MAIN_ROUTE, MAP_HALF, PORTAL, RIVER, RIVER_HALF, SIDE_PATHS, ZONES, type BridgeDef } from "./layout.ts";
import { ARCH_POSTS, PORTAL_POSTS, RUIN_PILLARS } from "./route.ts";
import { terrainColor } from "./colors.ts";
import { RIVER_PATH, pointAt, type StarsproutTerrain } from "./terrain.ts";

/**
 * Stage 6 第一階段：星芽原野的地形與主要路線（畫面層）。
 * 名稱以 "PH_" 開頭的是暫代模型（第三階段換成正式場景物件）。
 *
 * 繪製（預估）：地形 16 塊（看不到的塊不畫）＋水面 1＋橋 2＋遺跡 3＋傳送門 2＋標示線 1＋文字標籤 2（SpriteManager）
 */
export type MapLod = "hq" | "lite";

/**
 * 發光效果設定。
 * legacy = 修正前（實心發光星形符文＋傳送門光芯自發光最高約 1.8 倍，全部以原強度進入發光層）——只用於重現與對照。
 * 預設（修正後）：符文改為細線金色紋路、傳送門光芯自發光上限 1.0，並以每個物件各自的發光強度進入發光層。
 * runeOff／portalOff：診斷用，關閉符文或傳送門光芯的自發光。
 */
export interface MapFxOptions {
  legacy: boolean;
  runeOff: boolean;
  portalOff: boolean;
}

export interface StarsproutWorld {
  chunks: Mesh[];
  /** 地形頂點／三角形數 */
  terrainVerts: number;
  terrainTris: number;
  setLabels(on: boolean): void;
  readonly labelsOn: boolean;
  /** 重新上色（可走範圍除錯顯示） */
  setNav(on: boolean): void;
  readonly navOn: boolean;
  /** px/pz：玩家位置（太靠近玩家的文字標籤暫時隱藏，避免擋住角色） */
  update(dt: number, px: number, pz: number): void;
}

const CHUNKS = 4;

function vcolor(mesh: Mesh, c: Color3, a = 1): void {
  const n = mesh.getTotalVertices();
  const colors = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    colors[i * 4] = c.r;
    colors[i * 4 + 1] = c.g;
    colors[i * 4 + 2] = c.b;
    colors[i * 4 + 3] = a;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors);
}

function merge(name: string, parts: Mesh[]): Mesh {
  const m = Mesh.MergeMeshes(parts, true, true);
  if (!m) throw new Error(`merge failed: ${name}`);
  m.name = name;
  m.isPickable = false;
  return m;
}

function litMaterial(name: string, scene: Scene, spec = 0.04): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.White();
  m.specularColor = new Color3(spec, spec, spec);
  return m;
}

export function buildStarsproutWorld(
  scene: Scene,
  t: StarsproutTerrain,
  shadows: ShadowGenerator,
  glow: GlowLayer | null,
  lod: MapLod,
  fx: MapFxOptions = { legacy: false, runeOff: false, portalOff: false },
): StarsproutWorld {
  // ---------- 地形（4×4 分區） ----------
  const groundMat = litMaterial("PH_mapGroundMat", scene, 0.02);
  // P2-1：地面細節貼圖（草紋、細碎明暗；乘在各區頂點色上，所以生態色不變）
  groundMat.diffuseTexture = groundDetailTexture(scene, lod === "hq" ? 512 : 256);
  const step = lod === "hq" ? 1 : 1.5;
  const size = (2 * MAP_HALF) / CHUNKS;
  const per = Math.round(size / step);
  const chunks: Mesh[] = [];
  let terrainVerts = 0;
  let terrainTris = 0;
  const colorBuffers: { mesh: Mesh; xs: Float32Array; zs: Float32Array }[] = [];
  for (let cj = 0; cj < CHUNKS; cj++) {
    for (let ci = 0; ci < CHUNKS; ci++) {
      const x0 = -MAP_HALF + ci * size;
      const z0 = -MAP_HALF + cj * size;
      const vn = per + 1;
      const positions = new Float32Array(vn * vn * 3);
      const normals = new Float32Array(vn * vn * 3);
      const uvs = new Float32Array(vn * vn * 2);
      const xs = new Float32Array(vn * vn);
      const zs = new Float32Array(vn * vn);
      const indices: number[] = [];
      for (let j = 0; j < vn; j++) {
        for (let i = 0; i < vn; i++) {
          const k = j * vn + i;
          const x = x0 + i * step;
          const z = z0 + j * step;
          xs[k] = x;
          zs[k] = z;
          positions[k * 3] = x;
          positions[k * 3 + 1] = t.height(x, z);
          positions[k * 3 + 2] = z;
          // 世界座標貼圖座標：細節貼圖每 3 公尺重複一次，跨分區無接縫
          uvs[k * 2] = x / 3;
          uvs[k * 2 + 1] = z / 3;
          // 法線由高度場直接算（分區接縫處完全一致，不會有明暗接縫）
          const e = 0.5;
          const gx = (t.height(x + e, z) - t.height(x - e, z)) / (2 * e);
          const gz = (t.height(x, z + e) - t.height(x, z - e)) / (2 * e);
          const l = Math.hypot(gx, 1, gz);
          normals[k * 3] = -gx / l;
          normals[k * 3 + 1] = 1 / l;
          normals[k * 3 + 2] = -gz / l;
        }
      }
      for (let j = 0; j < per; j++) {
        for (let i = 0; i < per; i++) {
          const a = j * vn + i;
          const b = a + 1;
          const c = a + vn;
          const d = c + 1;
          // 與 MeshBuilder.CreateGround 相同的繞向（正面朝上）
          indices.push(a, b, c, b, d, c);
        }
      }
      const mesh = new Mesh(`PH_mapGround_${ci}_${cj}`, scene);
      const vd = new VertexData();
      vd.positions = positions;
      vd.normals = normals;
      vd.uvs = uvs;
      vd.indices = indices;
      vd.applyToMesh(mesh, true);
      mesh.material = groundMat;
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
      chunks.push(mesh);
      colorBuffers.push({ mesh, xs, zs });
      terrainVerts += vn * vn;
      terrainTris += per * per * 2;
    }
  }
  let navOn = false;
  const paintGround = (nav: boolean): void => {
    for (const cb of colorBuffers) {
      const n = cb.xs.length;
      const colors = new Float32Array(n * 4);
      for (let k = 0; k < n; k++) {
        const c = terrainColor(t, cb.xs[k]!, cb.zs[k]!, nav);
        colors[k * 4] = c[0];
        colors[k * 4 + 1] = c[1];
        colors[k * 4 + 2] = c[2];
        colors[k * 4 + 3] = 1;
      }
      cb.mesh.setVerticesData(VertexBuffer.ColorKind, colors, true);
    }
  };
  paintGround(false);

  // ---------- 溪流水面（含瀑布） ----------
  const water = buildWater(scene);

  // ---------- 橋 ----------
  const woodMat = litMaterial("PH_mapWoodMat", scene, 0.05);
  const bridgeMeshes = BRIDGES.map((b) => buildBridge(scene, t, b, woodMat));
  if (lod === "hq") for (const m of bridgeMeshes) shadows.addShadowCaster(m);

  // ---------- 王冠遺跡：戰鬥場地面、符文、石柱、拱門、石階 ----------
  const stoneMat = litMaterial("PH_mapStoneMat", scene, 0.06);
  const ruins = buildRuins(scene, t, stoneMat);
  if (lod === "hq") shadows.addShadowCaster(ruins.pillars);
  const rune = fx.legacy ? buildRune(scene) : buildRuneLines(scene);
  for (const m of rune) m.setEnabled(!fx.runeOff);
  // 修正後：符文不進發光層。發光層只畫指定物件、不畫角色，因此地面符文的光暈會直接蓋在站在上面的角色身上
  if (glow && fx.legacy) for (const m of rune) glow.addIncludedOnlyMesh(m);

  // ---------- 傳送門（平時可見；擊敗 Boss 並達成條件後才可使用） ----------
  const portal = buildPortal(scene, stoneMat);
  if (glow) glow.addIncludedOnlyMesh(portal.core);
  if (fx.portalOff) portal.core.setEnabled(false);
  if (glow && !fx.legacy) {
    // 每個發光物件各自的發光量：符文只留淡淡金光，傳送門保留夢幻光暈；其他物件不發光
    const runeSet = new Set<Mesh>(rune);
    glow.customEmissiveColorSelector = (mesh, _sub, material, result) => {
      const e = (material as StandardMaterial).emissiveColor ?? Color3.Black();
      const k = runeSet.has(mesh as Mesh) ? 0 : mesh === portal.core ? 0.6 : 0;
      result.set(e.r * k, e.g * k, e.b * k, 1);
    };
  }
  if (lod === "hq") shadows.addShadowCaster(portal.frame);

  // ---------- 標示：區域範圍、路線（1 次繪製）＋文字標籤（SpriteManager，2 次繪製） ----------
  const lines = buildGuideLines(scene, t);
  const labels = buildLabels(scene, t);
  let labelsOn = true;

  let time = 0;
  return {
    chunks,
    terrainVerts,
    terrainTris,
    get labelsOn() {
      return labelsOn;
    },
    setLabels(on: boolean) {
      labelsOn = on;
      lines.setEnabled(on);
      for (const sp of labels.sprites) sp.isVisible = on;
    },
    get navOn() {
      return navOn;
    },
    setNav(on: boolean) {
      if (on === navOn) return;
      navOn = on;
      paintGround(on);
    },
    update(dt: number, px: number, pz: number) {
      time += dt;
      if (labelsOn) {
        for (const sp of labels.sprites) {
          const near = Math.hypot(sp.position.x - px, sp.position.z - pz) < (sp.width > 5 ? 11 : 4);
          sp.isVisible = !near;
        }
      }
      // 水流：貼圖沿流向捲動
      water.tex.vOffset = -time * 0.35;
      // 傳送門光芯緩慢呼吸
      if (fx.legacy) {
        const pulse = 0.35 + 0.1 * Math.sin(time * 1.6);
        portal.coreMat.emissiveColor.set(0.55 * pulse * 2, 0.45 * pulse * 2, 1 * pulse * 2);
      } else {
        // 自發光上限 1.0（不超過色調映射範圍，避免整片泛白）
        const pulse = 0.82 + 0.1 * Math.sin(time * 1.6);
        portal.coreMat.emissiveColor.set(0.58 * pulse, 0.48 * pulse, 1 * pulse);
      }
    },
  };
}

// ======================= 各部件 =======================

/** 程式產生的地面細節貼圖：短草紋＋細碎斑點，平均亮度約 0.93，可無縫平鋪 */
function groundDetailTexture(scene: Scene, size: number): DynamicTexture {
  const tex = new DynamicTexture("PH_groundDetail", { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "rgb(236,238,232)";
  ctx.fillRect(0, 0, size, size);
  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const k = size / 256;
  // 大片柔和明暗
  for (let i = 0; i < 40; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = (14 + rnd() * 30) * k;
    const v = 220 + Math.floor(rnd() * 35);
    for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]] as const) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, `rgba(${v},${v + 4},${v - 6},0.35)`);
      g.addColorStop(1, `rgba(${v},${v + 4},${v - 6},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  // 短草紋與小點
  for (let i = 0; i < 2600 * k * k; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const v = 200 + Math.floor(rnd() * 55);
    ctx.strokeStyle = `rgba(${v - 8},${v},${v - 18},0.55)`;
    ctx.lineWidth = Math.max(1, k * 0.9);
    ctx.beginPath();
    ctx.moveTo(x, y);
    const a = -Math.PI / 2 + (rnd() - 0.5) * 1.2;
    const l = (2 + rnd() * 4) * k;
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  tex.update(true);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

function buildWater(scene: Scene): { mesh: Mesh; tex: DynamicTexture } {
  const half = RIVER_HALF + 0.7;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const L = RIVER_PATH.length;
  const ds = 1.2;
  const n = Math.ceil(L / ds);
  for (let k = 0; k <= n; k++) {
    const s = Math.min(L, k * ds);
    const p = pointAt(RIVER_PATH, s);
    const q = pointAt(RIVER_PATH, Math.min(L, s + 0.5));
    const r = pointAt(RIVER_PATH, Math.max(0, s - 0.5));
    let tx = q.x - r.x;
    let tz = q.z - r.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    // 該弧長的水面高度
    let seg = 0;
    while (seg < RIVER.length - 2 && RIVER_PATH.cum[seg + 1]! < s) seg++;
    const segLen = RIVER_PATH.cum[seg + 1]! - RIVER_PATH.cum[seg]!;
    const u = segLen > 0 ? (s - RIVER_PATH.cum[seg]!) / segLen : 0;
    const y = RIVER[seg]!.water + (RIVER[seg + 1]!.water - RIVER[seg]!.water) * u;
    const falls = seg === 6 ? 1 : 0;
    for (const side of [-1, 1]) {
      positions.push(p.x - tz * half * side, y + 0.02, p.z + tx * half * side);
      uvs.push(side < 0 ? 0 : 1, s / 6);
      const foam = falls ? 0.85 : 0;
      colors.push(0.62 + foam * 0.35, 0.86 + foam * 0.12, 1, 1);
    }
    if (k > 0) {
      const a = (k - 1) * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const mesh = new Mesh("PH_mapWater", scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.colors = colors;
  vd.indices = indices;
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  vd.normals = normals;
  vd.applyToMesh(mesh);
  // 柔和的水紋（程式產生，可無縫平鋪）
  const tex = new DynamicTexture("PH_mapWaterTex", { width: 64, height: 128 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "#7fc4f0";
  ctx.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 18; i++) {
    const y = (i * 128) / 18;
    ctx.strokeStyle = i % 3 === 0 ? "rgba(255,255,255,0.55)" : "rgba(225,245,255,0.3)";
    ctx.lineWidth = i % 3 === 0 ? 2 : 1;
    ctx.beginPath();
    for (let x = 0; x <= 64; x += 4) {
      const yy = y + Math.sin((x / 64) * Math.PI * 2 + i) * 2.2;
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  const mat = new StandardMaterial("PH_mapWaterMat", scene);
  mat.diffuseTexture = tex;
  mat.specularColor = new Color3(0.55, 0.6, 0.65);
  mat.specularPower = 48;
  mat.emissiveColor = new Color3(0.12, 0.2, 0.28);
  mat.alpha = 0.82;
  mat.backFaceCulling = false;
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.freezeWorldMatrix();
  return { mesh, tex };
}

function buildBridge(scene: Scene, t: StarsproutTerrain, b: BridgeDef, mat: StandardMaterial): Mesh {
  const parts: Mesh[] = [];
  const yaw = Math.atan2(b.ux, b.uz);
  const plank = 0.5;
  const n = Math.round(b.length / plank);
  const deckAt = (a: number): Vector3 => {
    const x = b.cx + b.ux * a;
    const z = b.cz + b.uz * a;
    return new Vector3(x, t.surface(x, z), z);
  };
  for (let i = 0; i < n; i++) {
    const a = -b.length / 2 + (i + 0.5) * plank;
    const p = deckAt(a);
    const m = MeshBuilder.CreateBox(`PH_plank_${b.id}_${i}`, { width: b.width, height: 0.16, depth: plank * 0.92 }, scene);
    m.position.set(p.x, p.y - 0.09, p.z);
    // 依橋面坡度微微傾斜
    const p0 = deckAt(a - 0.25);
    const p1 = deckAt(a + 0.25);
    m.rotation.set(-Math.atan2(p1.y - p0.y, 0.5), yaw, 0);
    vcolor(m, i % 2 ? new Color3(0.72, 0.5, 0.32) : new Color3(0.66, 0.45, 0.28));
    parts.push(m);
  }
  // 欄杆：柱子＋扶手
  const posts = Math.round(b.length / 2);
  for (const side of [-1, 1]) {
    const off = (b.width / 2 - 0.08) * side;
    const ox = b.uz * off;
    const oz = -b.ux * off;
    let prev: Vector3 | null = null;
    for (let i = 0; i <= posts; i++) {
      const a = -b.length / 2 + (i * b.length) / posts;
      const p = deckAt(Math.max(-b.length / 2 + 0.1, Math.min(b.length / 2 - 0.1, a)));
      const post = MeshBuilder.CreateBox(`PH_post_${b.id}_${side}_${i}`, { width: 0.16, height: 1.05, depth: 0.16 }, scene);
      post.position.set(p.x + ox, p.y + 0.5, p.z + oz);
      vcolor(post, new Color3(0.56, 0.38, 0.24));
      parts.push(post);
      const top = new Vector3(p.x + ox, p.y + 0.98, p.z + oz);
      if (prev) {
        const mid = prev.add(top).scale(0.5);
        const len = Vector3.Distance(prev, top);
        const rail = MeshBuilder.CreateBox(`PH_rail_${b.id}_${side}_${i}`, { width: 0.1, height: 0.1, depth: len }, scene);
        rail.position.copyFrom(mid);
        rail.rotation.set(-Math.atan2(top.y - prev.y, Math.hypot(top.x - prev.x, top.z - prev.z)), yaw, 0);
        vcolor(rail, new Color3(0.62, 0.42, 0.27));
        parts.push(rail);
      }
      prev = top;
    }
  }
  const bridge = merge(`PH_bridge_${b.id}`, parts);
  bridge.material = mat;
  bridge.receiveShadows = true;
  bridge.freezeWorldMatrix();
  return bridge;
}

/**
 * 2026-11-29 王冠遺跡方案 B：沿用既有石柱／拱門／戰鬥場（位置、尺寸、碰撞、24 m 戰鬥場完全不變），
 * 只在同一個合併網格與同一材質上加裝飾 → Draw Call 不增加。&ruins=v1 關閉（對照用）。
 * - 戰鬥場：內圈石環、8 道放射金色嵌線、中央圓盤（高 ≤ 3 cm，不影響走位）
 * - 完整石柱：柱頭金環＋4 支小王冠尖、柱腳石環
 * - 斷柱：頂部苔蘚、柱腳旁一塊斷落石（在柱腳範圍內，不新增碰撞）
 * - 入口拱門：中央金色拱心石＋五尖王冠飾、門楣兩側金邊
 */
export const RUINS_ART = { enhance: true };
const GOLD = new Color3(0.96, 0.8, 0.4);
const GOLD_DARK = new Color3(0.82, 0.62, 0.28);
const MOSS = new Color3(0.47, 0.68, 0.32);
const STONE_DARK = new Color3(0.72, 0.68, 0.62);

function ruinFloorInlay(scene: Scene): Mesh[] {
  const out: Mesh[] = [];
  const top = ARENA.y + 0.04;
  // 內圈石環：深色薄盤＋淺色薄盤疊出一圈環帶（比圓環省 3/4 面數）
  const ringOuter = MeshBuilder.CreateCylinder("PH_arenaInRingA", { diameter: ARENA.r * 1.2, height: 0.02, tessellation: 40 }, scene);
  ringOuter.position.set(ARENA.x, top - 0.005, ARENA.z);
  vcolor(ringOuter, STONE_DARK);
  out.push(ringOuter);
  const ringInner = MeshBuilder.CreateCylinder("PH_arenaInRingB", { diameter: ARENA.r * 1.08, height: 0.02, tessellation: 40 }, scene);
  ringInner.position.set(ARENA.x, top + 0.005, ARENA.z);
  vcolor(ringInner, new Color3(0.9, 0.87, 0.82));
  out.push(ringInner);
  const disc = MeshBuilder.CreateCylinder("PH_arenaDisc", { diameter: 3.2, height: 0.03, tessellation: 32 }, scene);
  disc.position.set(ARENA.x, top + 0.012, ARENA.z);
  vcolor(disc, new Color3(0.84, 0.8, 0.74));
  out.push(disc);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const len = ARENA.r * 0.62;
    const mid = ARENA.r * 0.18 + len / 2;
    const b = MeshBuilder.CreateBox(`PH_arenaInlay_${i}`, { width: 0.12, height: 0.025, depth: len }, scene);
    b.position.set(ARENA.x + Math.sin(a) * mid, top + 0.014, ARENA.z + Math.cos(a) * mid);
    b.rotation.y = a;
    vcolor(b, GOLD_DARK);
    out.push(b);
  }
  return out;
}

function ruinPillarTrim(scene: Scene, t: StarsproutTerrain): Mesh[] {
  const out: Mesh[] = [];
  for (const [i, p] of RUIN_PILLARS.entries()) {
    const base = t.height(p.x, p.z);
    // 柱腳石環／柱頭金環用短圓柱（面數只有圓環的 1/8）
    const plinth = MeshBuilder.CreateCylinder(`PH_pillarRing_${i}`, { diameter: p.r * 2.12, height: 0.22, tessellation: 12, cap: Mesh.NO_CAP }, scene);
    plinth.position.set(p.x, base + 0.42, p.z);
    vcolor(plinth, STONE_DARK);
    out.push(plinth);
    if (!p.broken) {
      const band = MeshBuilder.CreateCylinder(`PH_pillarBand_${i}`, { diameter: p.r * 2.06, height: 0.2, tessellation: 12, cap: Mesh.NO_CAP }, scene);
      band.position.set(p.x, base + p.height - 0.75, p.z);
      vcolor(band, GOLD);
      out.push(band);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        const spike = MeshBuilder.CreateCylinder(`PH_pillarCrown_${i}_${k}`, { diameterTop: 0, diameterBottom: 0.3, height: 0.5, tessellation: 6 }, scene);
        spike.position.set(p.x + Math.sin(a) * p.r * 0.95, base + p.height + 0.36, p.z + Math.cos(a) * p.r * 0.95);
        vcolor(spike, GOLD);
        out.push(spike);
      }
    } else {
      const moss = MeshBuilder.CreateCylinder(`PH_pillarMoss_${i}`, { diameterTop: p.r * 1.5, diameterBottom: p.r * 2.05, height: 0.6, tessellation: 9 }, scene);
      moss.position.set(p.x, base + p.height - 0.32, p.z);
      vcolor(moss, MOSS);
      out.push(moss);
      // 斷落的石塊：放在柱腳內側（朝戰鬥場外），不新增碰撞
      const ox = p.x - ARENA.x;
      const oz = p.z - ARENA.z;
      const d = Math.hypot(ox, oz) || 1;
      const chunk = MeshBuilder.CreateCylinder(`PH_pillarChunk_${i}`, { diameter: p.r * 1.7, height: 0.9, tessellation: 10 }, scene);
      const cx = p.x + (ox / d) * 1.0;
      const cz = p.z + (oz / d) * 1.0;
      chunk.position.set(cx, t.height(cx, cz) + 0.32, cz);
      chunk.rotation.set(Math.PI / 2, Math.atan2(ox, oz) + 0.5, 0);
      vcolor(chunk, new Color3(0.84, 0.81, 0.76));
      out.push(chunk);
    }
  }
  return out;
}

function ruinArchCrown(scene: Scene, archBase: number): Mesh[] {
  const out: Mesh[] = [];
  const h = ARCH_POSTS[0]!.height;
  const y = archBase + h + 0.2;
  for (const side of [-1, 1]) {
    const trim = MeshBuilder.CreateBox(`PH_archTrim_${side}`, { width: 7.1, height: 0.14, depth: 0.08 }, scene);
    trim.position.set(0, y - 0.25, 54 + side * 0.68);
    vcolor(trim, GOLD);
    out.push(trim);
  }
  const key = MeshBuilder.CreateBox("PH_archKey", { width: 0.8, height: 0.75, depth: 1.36 }, scene);
  key.position.set(0, y + 0.3, 54);
  vcolor(key, new Color3(0.9, 0.86, 0.78));
  out.push(key);
  const crownBase = MeshBuilder.CreateCylinder("PH_archCrownBase", { diameter: 1.5, height: 0.35, tessellation: 16 }, scene);
  crownBase.position.set(0, y + 0.83, 54);
  vcolor(crownBase, GOLD);
  out.push(crownBase);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const spike = MeshBuilder.CreateCylinder(`PH_archCrown_${k}`, { diameterTop: 0, diameterBottom: 0.36, height: k === 0 ? 0.9 : 0.62, tessellation: 6 }, scene);
    spike.position.set(Math.sin(a) * 0.55, y + 1.2 + (k === 0 ? 0.14 : 0), 54 + Math.cos(a) * 0.55);
    vcolor(spike, GOLD);
    out.push(spike);
    const gem = MeshBuilder.CreatePolyhedron(`PH_archGem_${k}`, { type: 1, size: 0.1 }, scene);
    gem.position.set(Math.sin(a) * 0.55, y + 1.2 + (k === 0 ? 0.62 : 0.34), 54 + Math.cos(a) * 0.55);
    vcolor(gem, k === 0 ? new Color3(0.55, 0.75, 1) : new Color3(1, 0.55, 0.6));
    out.push(gem);
  }
  return out;
}

function buildRuins(scene: Scene, t: StarsproutTerrain, mat: StandardMaterial): { floor: Mesh; pillars: Mesh; stairs: Mesh } {
  // 戰鬥場石板地面（圓形、外圈較深）
  const floor = MeshBuilder.CreateCylinder("PH_arenaFloor", { diameter: ARENA.r * 2, height: 0.24, tessellation: 64 }, scene);
  floor.position.set(ARENA.x, ARENA.y - 0.08, ARENA.z);
  vcolor(floor, new Color3(0.9, 0.87, 0.82));
  const rim = MeshBuilder.CreateTorus("PH_arenaRim", { diameter: ARENA.r * 2, thickness: 0.5, tessellation: 64 }, scene);
  rim.position.set(ARENA.x, ARENA.y + 0.02, ARENA.z);
  rim.scaling.y = 0.4;
  vcolor(rim, new Color3(0.74, 0.7, 0.66));
  const floorParts: Mesh[] = [floor, rim];
  if (RUINS_ART.enhance) floorParts.push(...ruinFloorInlay(scene));
  const floorMesh = merge("PH_arenaFloorMerged", floorParts);
  floorMesh.material = mat;
  floorMesh.receiveShadows = true;
  floorMesh.freezeWorldMatrix();

  // 石柱（含柱頭）、拱門
  const parts: Mesh[] = [];
  for (const [i, p] of RUIN_PILLARS.entries()) {
    const base = t.height(p.x, p.z);
    const col = MeshBuilder.CreateCylinder(`PH_pillar_${i}`, { diameter: p.r * 1.9, height: p.height, tessellation: 12 }, scene);
    col.position.set(p.x, base + p.height / 2 - 0.3, p.z);
    vcolor(col, new Color3(0.88, 0.85, 0.8));
    parts.push(col);
    const foot = MeshBuilder.CreateBox(`PH_pillarFoot_${i}`, { width: p.r * 2.4, height: 0.5, depth: p.r * 2.4 }, scene);
    foot.position.set(p.x, base + 0.05, p.z);
    vcolor(foot, new Color3(0.78, 0.75, 0.7));
    parts.push(foot);
    if (!p.broken) {
      const cap = MeshBuilder.CreateBox(`PH_pillarCap_${i}`, { width: p.r * 2.5, height: 0.45, depth: p.r * 2.5 }, scene);
      cap.position.set(p.x, base + p.height - 0.1, p.z);
      vcolor(cap, new Color3(0.8, 0.77, 0.72));
      parts.push(cap);
    }
  }
  if (RUINS_ART.enhance) parts.push(...ruinPillarTrim(scene, t));
  const archBase = t.height(0, 54);
  for (const [i, p] of ARCH_POSTS.entries()) {
    const col = MeshBuilder.CreateBox(`PH_archPost_${i}`, { width: 1.1, height: p.height, depth: 1.1 }, scene);
    col.position.set(p.x, archBase + p.height / 2 - 0.2, p.z);
    vcolor(col, new Color3(0.86, 0.83, 0.78));
    parts.push(col);
  }
  const lintel = MeshBuilder.CreateBox("PH_archLintel", { width: 7, height: 0.9, depth: 1.3 }, scene);
  lintel.position.set(0, archBase + ARCH_POSTS[0]!.height + 0.2, 54);
  vcolor(lintel, new Color3(0.8, 0.76, 0.7));
  parts.push(lintel);
  if (RUINS_ART.enhance) parts.push(...ruinArchCrown(scene, archBase));
  const pillars = merge("PH_ruinPillars", parts);
  pillars.material = mat;
  pillars.receiveShadows = true;
  pillars.freezeWorldMatrix();

  // 石階（只是外觀；行走用地形斜坡，不會卡腳）
  const steps: Mesh[] = [];
  const z0 = MAIN_ROUTE.find((p) => p.id === "P12a")!.z;
  const z1 = MAIN_ROUTE.find((p) => p.id === "P12b")!.z;
  for (let z = z0 + 0.3, i = 0; z < z1; z += 0.55, i++) {
    const y = t.height(0, z);
    const s = MeshBuilder.CreateBox(`PH_step_${i}`, { width: 3.6, height: 0.22, depth: 0.6 }, scene);
    s.position.set(0, y - 0.06, z);
    vcolor(s, i % 2 ? new Color3(0.86, 0.82, 0.76) : new Color3(0.8, 0.76, 0.7));
    steps.push(s);
  }
  const stairs = merge("PH_ruinStairs", steps);
  stairs.material = mat;
  stairs.receiveShadows = true;
  stairs.freezeWorldMatrix();
  return { floor: floorMesh, pillars, stairs };
}

/** 戰鬥場中央的發光星形符文（只有它和傳送門進入發光層） */
function buildRune(scene: Scene): Mesh[] {
  const mat = new StandardMaterial("PH_runeMat", scene);
  mat.disableLighting = true;
  mat.emissiveColor = new Color3(1, 0.86, 0.45);
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  const star = MeshBuilder.CreateCylinder("PH_runeStar", { diameter: 7, height: 0.04, tessellation: 5 }, scene);
  star.position.set(ARENA.x, ARENA.y + 0.06, ARENA.z);
  star.rotation.y = Math.PI / 10;
  star.material = mat;
  star.isPickable = false;
  const ring = MeshBuilder.CreateTorus("PH_runeRing", { diameter: 9.5, thickness: 0.18, tessellation: 64 }, scene);
  ring.position.set(ARENA.x, ARENA.y + 0.06, ARENA.z);
  ring.scaling.y = 0.2;
  ring.material = mat;
  ring.isPickable = false;
  star.freezeWorldMatrix();
  ring.freezeWorldMatrix();
  return [star, ring];
}

/**
 * 修正後的符文：細線金色魔法紋路（星形外框＋內外兩圈），不是整片實心發光面。
 * 實心發光星形直徑 7 公尺，鏡頭靠近時佔滿大半畫面，經發光層模糊後整片泛白（過曝根因之一）。
 */
function buildRuneLines(scene: Scene): Mesh[] {
  const mat = new StandardMaterial("PH_runeLineMat", scene);
  mat.disableLighting = true;
  mat.emissiveColor = new Color3(0.86, 0.7, 0.36);
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  const parts: Mesh[] = [];
  const pts: Vector3[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = i % 2 === 0 ? 3.4 : 1.35;
    pts.push(new Vector3(ARENA.x + Math.sin(a) * r, ARENA.y + 0.06, ARENA.z + Math.cos(a) * r));
  }
  for (let i = 0; i < 10; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % 10]!;
    const len = Vector3.Distance(a, b);
    const seg = MeshBuilder.CreateBox(`PH_runeSeg_${i}`, { width: 0.14, height: 0.02, depth: len + 0.12 }, scene);
    seg.position.copyFrom(a.add(b).scale(0.5));
    seg.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    parts.push(seg);
  }
  const inner = MeshBuilder.CreateTorus("PH_runeRingIn", { diameter: 8.2, thickness: 0.1, tessellation: 72 }, scene);
  inner.position.set(ARENA.x, ARENA.y + 0.05, ARENA.z);
  inner.scaling.y = 0.2;
  const outer = MeshBuilder.CreateTorus("PH_runeRingOut", { diameter: 9.4, thickness: 0.07, tessellation: 72 }, scene);
  outer.position.set(ARENA.x, ARENA.y + 0.05, ARENA.z);
  outer.scaling.y = 0.2;
  parts.push(inner, outer);
  const m = Mesh.MergeMeshes(parts, true, true);
  if (!m) throw new Error("rune merge failed");
  m.name = "PH_runeLines";
  m.material = mat;
  m.isPickable = false;
  m.freezeWorldMatrix();
  return [m];
}

function buildPortal(scene: Scene, stoneMat: StandardMaterial): { frame: Mesh; core: Mesh; coreMat: StandardMaterial } {
  const parts: Mesh[] = [];
  const base = MeshBuilder.CreateCylinder("PH_portalBase", { diameter: 7.4, height: 0.4, tessellation: 40 }, scene);
  base.position.set(PORTAL.x, PORTAL.y + 0.05, PORTAL.z);
  vcolor(base, new Color3(0.82, 0.8, 0.86));
  parts.push(base);
  const ring = MeshBuilder.CreateTorus("PH_portalRing", { diameter: 5.4, thickness: 0.6, tessellation: 48 }, scene);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(PORTAL.x, PORTAL.y + 3, PORTAL.z);
  vcolor(ring, new Color3(0.86, 0.84, 0.92));
  parts.push(ring);
  for (const [i, p] of PORTAL_POSTS.entries()) {
    const post = MeshBuilder.CreateBox(`PH_portalPost_${i}`, { width: 0.8, height: p.height, depth: 0.8 }, scene);
    post.position.set(p.x, PORTAL.y + p.height / 2, p.z);
    vcolor(post, new Color3(0.8, 0.78, 0.86));
    parts.push(post);
  }
  const frame = merge("PH_portalFrame", parts);
  frame.material = stoneMat;
  frame.receiveShadows = true;
  frame.freezeWorldMatrix();

  const coreMat = new StandardMaterial("PH_portalCoreMat", scene);
  coreMat.disableLighting = true;
  coreMat.emissiveColor = new Color3(0.55, 0.45, 1);
  coreMat.diffuseColor = Color3.Black();
  coreMat.specularColor = Color3.Black();
  coreMat.alpha = 0.75;
  coreMat.backFaceCulling = false;
  const core = MeshBuilder.CreateDisc("PH_portalCore", { radius: 2.35, tessellation: 40 }, scene);
  core.position.set(PORTAL.x, PORTAL.y + 3, PORTAL.z);
  core.material = coreMat;
  core.isPickable = false;
  core.freezeWorldMatrix();
  return { frame, core, coreMat };
}

/** 區域範圍圈與路線中線（全部合成 1 個線條網格） */
function buildGuideLines(scene: Scene, t: StarsproutTerrain): Mesh {
  const lines: Vector3[][] = [];
  const colors: Color4[][] = [];
  for (const zn of ZONES) {
    const c = Color3.FromHexString(zn.color);
    const ring: Vector3[] = [];
    const col: Color4[] = [];
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const x = zn.x + Math.sin(a) * zn.r;
      const z = zn.z + Math.cos(a) * zn.r;
      ring.push(new Vector3(x, t.surface(x, z) + 0.25, z));
      col.push(new Color4(c.r, c.g, c.b, 1));
    }
    lines.push(ring);
    colors.push(col);
  }
  const route: Vector3[] = [];
  const rc: Color4[] = [];
  for (let i = 0; i < MAIN_ROUTE.length - 1; i++) {
    const a = MAIN_ROUTE[i]!;
    const b = MAIN_ROUTE[i + 1]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
    for (let k = 0; k < n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      route.push(new Vector3(x, t.surface(x, z) + 0.12, z));
      rc.push(new Color4(1, 0.55, 0.2, 1));
    }
  }
  const last = MAIN_ROUTE[MAIN_ROUTE.length - 1]!;
  route.push(new Vector3(last.x, t.surface(last.x, last.z) + 0.12, last.z));
  rc.push(new Color4(1, 0.55, 0.2, 1));
  lines.push(route);
  colors.push(rc);
  for (const sp of SIDE_PATHS) {
    const pts: Vector3[] = [];
    const cs: Color4[] = [];
    for (let i = 0; i < sp.points.length - 1; i++) {
      const a = sp.points[i]!;
      const b = sp.points[i + 1]!;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
      for (let k = 0; k <= n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n;
        const z = a.z + ((b.z - a.z) * k) / n;
        pts.push(new Vector3(x, t.surface(x, z) + 0.12, z));
        cs.push(new Color4(0.95, 0.85, 0.5, 1));
      }
    }
    lines.push(pts);
    colors.push(cs);
  }
  const m = MeshBuilder.CreateLineSystem("PH_mapGuideLines", { lines, colors }, scene);
  m.isPickable = false;
  m.freezeWorldMatrix();
  return m;
}

interface LabelSpec {
  text: string;
  sub?: string;
  color: string;
  x: number;
  y: number;
  z: number;
  big: boolean;
}

/** 文字標籤：所有標籤畫在兩張圖集上，各用一個 SpriteManager（共 2 次繪製） */
function buildLabels(scene: Scene, t: StarsproutTerrain): { managers: SpriteManager[]; sprites: Sprite[] } {
  const specs: LabelSpec[] = [];
  for (const zn of ZONES) {
    const y = t.surface(zn.x, zn.z);
    const sub = zn.monster ? `${zn.monster}　Lv.${zn.level}　上限 ${zn.cap}` : "出生點";
    specs.push({ text: `${zn.id === "camp" ? "" : zn.id + " "}${zn.name}`, sub, color: zn.color, x: zn.x, y: y + (zn.id === "07" ? 10 : 4.2), z: zn.z, big: true });
  }
  specs.push({ text: "傳送門", sub: "擊敗 Boss 並達成條件後可使用", color: "#8e7cf0", x: PORTAL.x, y: PORTAL.y + 7.2, z: PORTAL.z, big: true });
  for (const p of MAIN_ROUTE) {
    if (p.id === "S" || p.id === "P13" || p.id === "P14") continue;
    specs.push({ text: `${p.id} ${p.label}`, sub: `Y ${p.y}`, color: "#a0673a", x: p.x, y: t.surface(p.x, p.z) + 2.2, z: p.z, big: false });
  }
  const managers: SpriteManager[] = [];
  const sprites: Sprite[] = [];
  for (const big of [true, false]) {
    const list = specs.filter((s) => s.big === big);
    const cw = big ? 512 : 256;
    const ch = big ? 128 : 64;
    const cols = Math.floor(1024 / cw);
    const rows = Math.ceil(list.length / cols);
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = Math.max(ch, rows * ch);
    const ctx = canvas.getContext("2d")!;
    list.forEach((s, i) => {
      const x0 = (i % cols) * cw;
      const y0 = Math.floor(i / cols) * ch;
      const pad = big ? 10 : 5;
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      roundRect(ctx, x0 + pad, y0 + pad, cw - pad * 2, ch - pad * 2, big ? 24 : 12);
      ctx.fill();
      ctx.lineWidth = big ? 6 : 3;
      ctx.strokeStyle = s.color;
      ctx.stroke();
      ctx.fillStyle = "#3a2f5a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `900 ${big ? 44 : 22}px "PingFang TC", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif`;
      ctx.fillText(s.text, x0 + cw / 2, y0 + ch * (s.sub ? 0.4 : 0.5), cw - pad * 4);
      if (s.sub) {
        ctx.font = `700 ${big ? 26 : 15}px "PingFang TC", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif`;
        ctx.fillStyle = "#5a4f78";
        ctx.fillText(s.sub, x0 + cw / 2, y0 + ch * 0.75, cw - pad * 4);
      }
    });
    const mgr = new SpriteManager(big ? "PH_mapLabelsBig" : "PH_mapLabelsSmall", canvas.toDataURL("image/png"), list.length, { width: cw, height: ch }, scene);
    mgr.isPickable = false;
    mgr.fogEnabled = false;
    mgr.blendMode = Constants.ALPHA_COMBINE;
    list.forEach((s, i) => {
      const sp = new Sprite(`PH_label_${big ? "b" : "s"}_${i}`, mgr);
      sp.position.set(s.x, s.y, s.z);
      sp.cellIndex = i;
      sp.width = big ? 8 : 4;
      sp.height = big ? 2 : 1;
      sprites.push(sp);
    });
    managers.push(mgr);
  }
  return { managers, sprites };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
