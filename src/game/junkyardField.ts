/**
 * Stage 8.8 三地圖可玩版：星廢垃圾場 V3（Claude B）接進完整遊戲（?play=world，存檔地圖＝junkyard）。
 * 只做轉接：地形、碰撞、場景、地標都是 B 的模組（src/maps/junkyard/），不改 B 的檔案。
 * - 地面高度與可走判定：B 的 WalkGrid（含橋面、高台）
 * - 移動：B 的 resolveMove（圓形＋矩形碰撞、坡度限制）
 * - 技能位移／擊退：B 的 authority.terrainQuery（與 D 的伺服器同一份判定）
 * - 場景：JunkyardWorld＋地標 GLB＋共用卡通材質（與 B 的 ?map=junkyard 預覽相同設定）
 */
import { Color3, Color4, type Scene, type ShadowGenerator } from "@babylonjs/core";
import type { TerrainQuery } from "../combat-vfx/core/terrain.ts";
import { createJunkyardAuthority, type JunkyardAuthority } from "../maps/junkyard/authority.ts";
import { COLLIDERS, resolveMove, WalkGrid } from "../maps/junkyard/terrain.ts";
import { JunkyardWorld, type JyTier } from "../maps/junkyard/JunkyardWorld.ts";
import { PLAYER_RADIUS } from "../maps/junkyard/layout.ts";
import { registerJunkyard } from "../../multiplayer/shared/maps.ts";
import { applyStarwishToon, setArtClass, TOON_PROFILES, toonFlag, toonProfileFromUrl, type ToonHandle } from "../render/starwishToon.ts";

export interface FieldGround {
  surface(x: number, z: number): number;
  walkable(x: number, z: number): boolean;
}

export interface FieldScenery {
  update(dt: number, x: number, z: number): void;
  setLabels(on: boolean): void;
}

/** 與 B 的 JunkyardPage tagJunkyardArt 相同的美術分類（卡通材質白名單） */
function tagJunkyardArt(scene: Scene): void {
  for (const n of scene.rootNodes) {
    const nm = n.name;
    if (nm === "jy_root") setArtClass(n, "env");
    else if (nm.startsWith("reactor_")) setArtClass(n, "fx");
    else if (nm === "jy_tuft" || nm === "jy_flower_foliage") setArtClass(n, "vegetation");
    else if (nm.startsWith("jy_src_")) setArtClass(n, "prop");
    else if (nm === "PH_skyDome" || nm === "jy_sky") setArtClass(n, "sky");
  }
  for (const m of scene.meshes) if (m.name === "jy_water") setArtClass(m, "water");
}

export class JunkyardField {
  readonly grid: WalkGrid;
  readonly authority: JunkyardAuthority;
  readonly ground: FieldGround;
  readonly tq: TerrainQuery;
  /** 圓形碰撞（相機遮擋、怪物推擠用；矩形碰撞由 resolveMove／terrainQuery 處理） */
  readonly circles: { x: number; z: number; r: number; kind: string; height: number }[];
  world: JunkyardWorld | null = null;
  toon: ToonHandle | null = null;
  landmarks: { loaded: number; failed: number } | null = null;

  constructor() {
    this.grid = new WalkGrid();
    this.authority = createJunkyardAuthority("junkyard", this.grid);
    const g = this.grid;
    this.ground = { surface: (x, z) => g.height(x, z), walkable: (x, z) => g.walkable(x, z) };
    this.tq = this.authority.terrainQuery;
    this.circles = COLLIDERS.filter((c) => c.kind !== "box").map((c) => ({ x: c.x, z: c.z, r: (c as { r: number }).r, kind: "pillar", height: 3 }));
  }

  move(x0: number, z0: number, x1: number, z1: number): { x: number; z: number } {
    const r = resolveMove(this.grid, x0, z0, x1, z1, PLAYER_RADIUS, COLLIDERS);
    return { x: r.x, z: r.z };
  }

  /** 霧、天空色（B 的預覽頁數值） */
  static sceneLook(scene: Scene, tier: JyTier): number {
    scene.ambientColor = new Color3(0.34, 0.32, 0.36);
    scene.fogMode = 3; // Scene.FOGMODE_LINEAR
    const fogEnd = tier === "high" ? 175 : tier === "medium" ? 145 : 115;
    scene.fogStart = fogEnd * 0.45;
    scene.fogEnd = fogEnd;
    scene.fogColor = new Color3(0.78, 0.86, 0.95);
    scene.clearColor = new Color4(0.62, 0.8, 0.98, 1);
    return fogEnd;
  }

  build(scene: Scene, tier: JyTier, shadows: ShadowGenerator | null, x: number, z: number): FieldScenery {
    const world = new JunkyardWorld(scene, tier, shadows, tier === "high" ? 32 : 20);
    this.world = world;
    tagJunkyardArt(scene);
    if (toonFlag(true)) this.toon = applyStarwishToon(scene, toonProfileFromUrl(TOON_PROFILES.junkyard));
    world.updateStreaming(x, z);
    void import("../maps/junkyard/JunkyardLandmarks.ts")
      .then((m) => m.loadLandmarks(world, { baseUrl: `${import.meta.env.BASE_URL}models/junkyard/`, lite: tier !== "high", tier }))
      .then((r) => {
        this.landmarks = { loaded: r.placed.length, failed: r.failed.length };
      })
      .catch(() => {
        this.landmarks = { loaded: 0, failed: -1 };
      });
    return {
      update: (dt, px, pz) => world.update(dt, px, pz, this.grid.height(px, pz)),
      setLabels: () => undefined,
    };
  }
}

let shared: JunkyardField | null = null;
/** 一頁只建一份（地形格約 36 萬格）：遊戲畫面與多人移動預測共用 */
export function sharedJunkyardField(): JunkyardField {
  return (shared ??= new JunkyardField());
}

/**
 * Stage 8.8 Final：多人模式的垃圾場移動預測（NetClient 收到 map=junkyard 時同步呼叫 getMap）。
 * 用 B 的權威模組（與 D 伺服器的 officialMap 同一份 resolve／legal／ground／spawn）；第一次用到時才建立地形。
 * 傳送門、視線阻隔只在伺服器判定，客戶端不需要。
 */
export function registerJunkyardForClient(): void {
  const a = () => sharedJunkyardField().authority;
  registerJunkyard({
    id: "junkyard",
    resolve: (...args: Parameters<JunkyardAuthority["resolve"]>) => a().resolve(...args),
    legal: (x: number, z: number) => a().legal(x, z),
    ground: (x: number, z: number) => a().ground(x, z),
    spawn: (...args: Parameters<JunkyardAuthority["spawn"]>) => a().spawn(...args),
    portals: [],
    get terrainQuery() {
      return a().terrainQuery;
    },
  } as unknown as Parameters<typeof registerJunkyard>[0]);
}
