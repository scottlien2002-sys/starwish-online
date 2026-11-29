/**
 * 星願共用卡通材質（Starwish Toon）— 原型 v0.1（Claude B 起草，Claude A 審核整合）
 *
 * 目的：讓村莊、星芽原野、星廢垃圾場使用同一套「柔和卡通」光影，而不必更換任何模型或貼圖。
 * 作法：StandardMaterial 外掛（MaterialPluginBase），只動片段著色器的三件事：
 *  1. 光照分階（soft banding）：把燈光累積 diffuseBase 的亮度重新映射成「暗／中／亮」三階，
 *     階與階之間用 smoothstep 柔和過渡，並與原始亮度混合（amount），避免硬色塊。
 *  2. 陰影提亮＋色調：暗部加入藍紫（或各地圖指定）色，不會變成死黑。
 *  3. 底色調整：飽和度、暖色偏移、輕微對比；高光強度縮放（卡通感不要塑膠反光）。
 * 貼圖細節（底色貼圖、法線、村莊細節貼圖）完全保留 → 「保留適度材質細節，不做成塑膠玩具」。
 *
 * 注入點：Babylon 9 的 default.fragment 在燈光迴圈與 `vec3 finalDiffuse=` 之間沒有 CUSTOM 點，
 * 因此使用外掛管理器支援的正規表示式注入（鍵以 "!" 開頭）在 `vec3 finalDiffuse=`（3 種變體）之前插入重映射。
 * 只支援 GLSL（WebGL2/WebGL1）；WGSL 時外掛自動不注入（getCustomCode 回傳 null）。
 *
 * 只套用在地圖：以 metadata 分類（swArt）白名單決定，見下方「美術資產分類」；名稱只用於稽核警告。
 * disableLighting／unlit 與半透明材質一律不套用。
 * 開關：網址 &toon=0 關閉（對照用），&toon=1 強制開啟。預設值由各地圖頁決定（目前原型預設開）。
 */
import {
  type AbstractEngine,
  type AbstractMesh,
  type Material,
  MaterialPluginBase,
  PBRBaseMaterial,
  RegisterClass,
  type MaterialDefines,
  type Observer,
  type Scene,
  ShaderLanguage,
  StandardMaterial,
  type SubMesh,
  type UniformBuffer,
} from "@babylonjs/core";

export interface ToonProfile {
  /** 暗→中 階界（0–1.5 的燈光亮度） */
  t1: number;
  /** 中→亮 階界 */
  t2: number;
  /** 過渡寬度（越大越柔） */
  soft: number;
  /** 分階強度 0=原始光照 1=完整三階 */
  amount: number;
  /** 三階的亮度值 */
  lo: number;
  mid: number;
  hi: number;
  /** 暗部色（線性 RGB）與強度 */
  shadowTint: [number, number, number];
  shadowLift: number;
  /** 飽和度倍率、暖色偏移（+R −B）、對比 */
  saturation: number;
  warm: number;
  contrast: number;
  /** 高光倍率 */
  specular: number;
  /** PBR 材質的燈光累積值換算成與 Standard 相同刻度的倍率（PBR 的 diffuseBase 未乘底色、強度刻度不同） */
  pbrScale: number;
}

/** 三張地圖共用基底；地圖只微調少數參數，維持同一世界觀 */
export const TOON_BASE: ToonProfile = {
  t1: 0.55,
  t2: 1.0,
  soft: 0.1,
  amount: 0.8,
  lo: 0.5,
  mid: 0.8,
  hi: 1.08,
  shadowTint: [0.42, 0.4, 0.72],
  shadowLift: 0.1,
  saturation: 1.1,
  warm: 0.015,
  contrast: 1.04,
  specular: 0.35,
  pbrScale: 1,
};

export const TOON_PROFILES: Record<"village" | "starsprout" | "junkyard", ToonProfile> = {
  village: { ...TOON_BASE, saturation: 1.06 },
  // 原野：明亮清新，草地綠不過飽和，陰影偏藍
  starsprout: { ...TOON_BASE, saturation: 1.06, warm: 0.01, shadowTint: [0.38, 0.42, 0.74], amount: 0.58 },
  // 垃圾場：明亮卡通蒸汽龐克 — 提高暖色與飽和，把灰褐金屬拉向橘銅／青綠，陰影帶紫，對比略高
  junkyard: { ...TOON_BASE, saturation: 1.12, warm: 0.012, contrast: 1.06, shadowTint: [0.46, 0.38, 0.7], shadowLift: 0.12, lo: 0.54, specular: 0.45 },
};

const FRAG_DEFS = `
#ifdef SWTOON
float swToonBand(float x){
  float w=swToonA.z;
  float b1=smoothstep(swToonA.x-w,swToonA.x+w,x);
  float b2=smoothstep(swToonA.y-w,swToonA.y+w,x);
  float banded=mix(mix(swToonB.x,swToonB.y,b1),swToonB.z,b2);
  // 超過亮階的部分保留一點原始層次（避免陽光面整片平塗）
  banded+=max(x-swToonA.y-w,0.0)*0.35;
  return mix(x,banded,swToonA.w);
}
vec3 swToonRemap(vec3 db){
  float l=dot(db,vec3(0.2126,0.7152,0.0722));
  float lt=swToonBand(l);
  vec3 c=db*(lt/max(l,1e-4));
  float shade=1.0-smoothstep(0.0,swToonA.x+swToonA.z,lt);
  return c+swToonC.rgb*(swToonC.a*shade);
}
#endif
`;

const FRAG_GRADE = `
#ifdef SWTOON
{
  vec3 sc=baseColor.rgb;
  float sl=dot(sc,vec3(0.2126,0.7152,0.0722));
  sc=mix(vec3(sl),sc,swToonD.x);
  sc+=vec3(swToonD.y,swToonD.y*0.35,-swToonD.y);
  sc=(sc-0.5)*swToonD.z+0.5;
  baseColor.rgb=clamp(sc,0.0,1.0);
}
#endif
`;

/** PBR：沒有 UPDATE_DIFFUSE 點 → 在同一個注入點調整 surfaceAlbedo（之後的環境光、環境反射都用同一底色） */
const FRAG_REMAP_PBR = `#ifdef SWTOON
{
  vec3 sc=surfaceAlbedo.rgb;
  float sl=dot(sc,vec3(0.2126,0.7152,0.0722));
  sc=mix(vec3(sl),sc,swToonD.x);
  sc+=vec3(swToonD.y,swToonD.y*0.35,-swToonD.y)*0.6;
  sc=(sc-0.5)*swToonD.z+0.5;
  surfaceAlbedo.rgb=clamp(sc,0.0,1.0);
}
diffuseBase=swToonRemap(diffuseBase*swToonB.w)/swToonB.w;
#ifdef SPECULARTERM
specularBase*=swToonD.w;
#endif
#endif
vec3 finalDiffuse=`;

const FRAG_REMAP = `#ifdef SWTOON
diffuseBase=swToonRemap(diffuseBase);
#ifdef SPECULARTERM
specularBase*=swToonD.w;
#endif
#endif
vec3 finalDiffuse=`;

export class StarwishToonPlugin extends MaterialPluginBase {
  profile: ToonProfile;
  private _on = true;
  setOn(on: boolean): void {
    this._on = on;
    this._enable(on);
  }
  readonly isPbr: boolean;
  constructor(material: Material, profile: ToonProfile = TOON_BASE) {
    super(material, "StarwishToon", 300, { SWTOON: false });
    this.profile = profile;
    this.isPbr = material instanceof PBRBaseMaterial;
    this._enable(true);
  }
  override getClassName(): string {
    return "StarwishToonPlugin";
  }
  override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL;
  }
  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh): void {
    // 逐網格判斷（同一材質可能同時用在地圖與角色上）：只有分類在白名單內的網格開啟
    defines["SWTOON"] = this._on && toonAllowedNode(mesh as unknown as ArtNode);
  }
  override getUniforms(): { ubo: { name: string; size: number; type: string }[]; fragment: string } {
    return {
      ubo: [
        { name: "swToonA", size: 4, type: "vec4" },
        { name: "swToonB", size: 4, type: "vec4" },
        { name: "swToonC", size: 4, type: "vec4" },
        { name: "swToonD", size: 4, type: "vec4" },
      ],
      fragment: "#ifdef SWTOON\nuniform vec4 swToonA;\nuniform vec4 swToonB;\nuniform vec4 swToonC;\nuniform vec4 swToonD;\n#endif",
    };
  }
  override bindForSubMesh(ubo: UniformBuffer, _scene: Scene, _engine: AbstractEngine, _subMesh: SubMesh): void {
    const p = this.profile;
    ubo.updateFloat4("swToonA", p.t1, p.t2, p.soft, p.amount);
    ubo.updateFloat4("swToonB", p.lo, p.mid, p.hi, this.isPbr ? p.pbrScale : 1);
    ubo.updateFloat4("swToonC", p.shadowTint[0], p.shadowTint[1], p.shadowTint[2], p.shadowLift);
    ubo.updateFloat4("swToonD", p.saturation, p.warm, p.contrast, p.specular);
  }
  override getCustomCode(shaderType: string, shaderLanguage?: ShaderLanguage): Record<string, string> | null {
    if (shaderType !== "fragment" || (shaderLanguage !== undefined && shaderLanguage !== ShaderLanguage.GLSL)) return null;
    if (this.isPbr)
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: FRAG_DEFS,
        "!vec3 finalDiffuse=": FRAG_REMAP_PBR,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: FRAG_DEFS,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: FRAG_GRADE,
      "!vec3 finalDiffuse=": FRAG_REMAP,
    };
  }
}

// material.clone()／序列化時 Babylon 依類別名稱重建外掛 → 需要註冊（複製出的材質使用預設設定，仍只對白名單網格生效）
RegisterClass("BABYLON.StarwishToonPlugin", StarwishToonPlugin);

/* ============================================================================================
 * 美術資產分類（metadata）— 取代長期依賴物件名稱判斷
 *
 * 每個節點可標 `node.metadata.swArt = <ArtClass>`；網格的分類＝自己或最近一個有標記的祖先（最近者優先）。
 * 卡通材質「只套白名單分類」（opt-in）：env（一般地圖環境）／terrain／road／building／landmark／prop／vegetation。
 * 沒有標記的網格一律不套用 → 新加入的角色、NPC、怪物、寵物、特效就算沒人記得標，也不會被誤套。
 * 地圖內需要排除的子物件（例如村莊 NPC、寵物商人、水面）標 npc／pet／water 等即可覆蓋上層的地圖分類。
 *
 * 誰負責標：
 *  - 地圖（B）：地圖根節點與各載入器的根節點（地形、建築、地標、道具、植被、水、傳送門光效）。
 *  - 角色／NPC／怪物／寵物／特效（A／C／D）：建議在各自載入器根節點標 character／npc／monster／pet／fx。
 *    不標也不會被套用（白名單），標了可讓稽核報表更清楚。
 *  - GLB 資產：可在 glTF node extras 寫 {"swArt":"building"}，Babylon 載入時會放進 node.metadata.gltf.extras，
 *    artClassOf 也會讀取（Tripo 匯入工具可自動寫入）。
 * 名稱關鍵字只保留為「稽核警告」：白名單內的網格若名稱像角色或特效，audit() 會列出，不會影響套用結果。
 * ========================================================================================== */
export type ArtClass =
  | "env"
  | "terrain"
  | "road"
  | "building"
  | "landmark"
  | "prop"
  | "vegetation"
  | "water"
  | "character"
  | "npc"
  | "monster"
  | "pet"
  | "creature"
  | "fx"
  | "ui"
  | "sky";

export const TOON_CLASSES: ReadonlySet<ArtClass> = new Set<ArtClass>(["env", "terrain", "road", "building", "landmark", "prop", "vegetation"]);

interface ArtNode {
  name: string;
  parent: unknown;
  metadata?: unknown;
}

/** 標記分類（保留節點原有 metadata） */
export function setArtClass(node: { metadata: unknown } | null | undefined, cls: ArtClass): void {
  if (!node) return;
  const md = node.metadata;
  if (md && typeof md === "object") (md as Record<string, unknown>)["swArt"] = cls;
  else node.metadata = { swArt: cls };
}

function ownClass(n: ArtNode): ArtClass | null {
  const md = n.metadata as { swArt?: ArtClass; gltf?: { extras?: { swArt?: ArtClass } } } | undefined | null;
  if (!md || typeof md !== "object") return null;
  return md.swArt ?? md.gltf?.extras?.swArt ?? null;
}

/** 自己或最近祖先的分類；都沒有標記回傳 null */
export function artClassOf(node: ArtNode | null | undefined): ArtClass | null {
  let n: ArtNode | null = node ?? null;
  for (let d = 0; n && d < 32; d++) {
    const c = ownClass(n);
    if (c) return c;
    n = (n.parent as ArtNode | null) ?? null;
  }
  return null;
}

export function toonAllowedNode(node: ArtNode | null | undefined): boolean {
  const c = artClassOf(node);
  return c !== null && TOON_CLASSES.has(c);
}

/** 把場景中「目前還沒有分類」的根節點（含其下所有物件）標成指定分類；skip 可略過特定根節點（例如玩家） */
export function tagUntaggedRoots(scene: Scene, cls: ArtClass, skip?: (n: ArtNode) => boolean): number {
  let k = 0;
  for (const r of scene.rootNodes) {
    const n = r as unknown as ArtNode & { metadata: unknown };
    if (ownClass(n) || skip?.(n)) continue;
    // 根節點底下若已有子節點自帶分類（例如 NPC），最近者優先，不受影響
    setArtClass(n, cls);
    k++;
  }
  return k;
}

/** 稽核用：名稱看起來像角色／特效，卻被歸在卡通白名單內 */
const SUSPICIOUS = /(player|novice|avatar|npc|monster|slime|boss|pet_|vfx|glow|spark|beam|trail|aura)/i;

export function toonEligible(m: Material): m is StandardMaterial | PBRBaseMaterial {
  if (m instanceof StandardMaterial) {
    if (m.disableLighting) return false;
  } else if (m instanceof PBRBaseMaterial) {
    if ((m as unknown as { _unlit?: boolean })._unlit) return false;
  } else return false;
  if (m.needAlphaBlending()) return false;
  return m.getBindedMeshes().some((x) => toonAllowedNode(x as unknown as ArtNode));
}

/** 網址開關：&toon=0 關、&toon=1 開；未指定時回傳 fallback */
export function toonFlag(fallback: boolean): boolean {
  try {
    const v = new URLSearchParams(location.search).get("toon");
    if (v === "0") return false;
    if (v === "1") return true;
  } catch {
    /* 非瀏覽器環境 */
  }
  return fallback;
}

/** 調參用：&toonp=amount:0.8,lo:0.4,saturation:1.2 覆寫 profile 的數值欄位（只供美術比對，不影響預設） */
export function toonProfileFromUrl(base: ToonProfile): ToonProfile {
  const out: ToonProfile = { ...base, shadowTint: [...base.shadowTint] as [number, number, number] };
  try {
    const raw = new URLSearchParams(location.search).get("toonp");
    if (!raw) return out;
    for (const kv of raw.split(",")) {
      const [k, v] = kv.split(":");
      const n = Number(v);
      if (k && k in out && k !== "shadowTint" && Number.isFinite(n)) (out as unknown as Record<string, number>)[k] = n;
    }
  } catch {
    /* 非瀏覽器環境 */
  }
  return out;
}

export interface ToonAudit {
  /** 套用卡通材質的網格數 */
  toonMeshes: number;
  /** 依分類統計網格數（null＝未分類，不套用） */
  byClass: Record<string, number>;
  /** 未分類、且使用受光材質的網格名稱（前 40 個；地圖物件出現在這裡代表漏標） */
  untagged: string[];
  /** 名稱像角色／特效卻在白名單內（前 40 個；應檢查是否標錯） */
  suspicious: string[];
}

export interface ToonHandle {
  count: () => number;
  names: () => string[];
  audit: () => ToonAudit;
  /** 新標記分類後呼叫：重新檢查所有材質 */
  refresh: () => void;
  setProfile: (p: Partial<ToonProfile>) => void;
  setOn: (on: boolean) => void;
  dispose: () => void;
}

/**
 * 套用到場景中「被白名單分類網格使用」的材質，並監聽之後新增的材質與網格（GLB 地標、建築）。
 * 尚未綁定網格的新材質會在之後幾秒內持續重試（GLB 載入時材質先建立、網格稍後才指定）。
 */
export function applyStarwishToon(scene: Scene, profile: ToonProfile): ToonHandle {
  const live: StarwishToonPlugin[] = [];
  const prof = { ...profile };
  const attach = (m: Material): boolean => {
    if (m.pluginManager?.getPlugin("StarwishToon")) return true;
    if (!toonEligible(m)) return false;
    live.push(new StarwishToonPlugin(m, prof));
    return true;
  };
  const mats = (): Material[] => live.map((p) => (p as unknown as { _material: Material })._material);
  const effective = (): Material[] => mats().filter((m) => m.getBindedMeshes().some((x) => toonAllowedNode(x as unknown as ArtNode)));
  const scanAll = (): void => {
    for (const m of scene.materials) attach(m);
  };
  scanAll();
  // 新材質／新網格：延後重試（最多約 10 秒），等網格綁定與分類標記完成
  const pending = new Map<Material, number>();
  const obsMat: Observer<Material> = scene.onNewMaterialAddedObservable.add((m) => pending.set(m, 600));
  let meshDirty = false;
  const obsMesh = scene.onNewMeshAddedObservable.add(() => (meshDirty = true));
  let tick = 0;
  const obsTick = scene.onBeforeRenderObservable.add(() => {
    if (meshDirty && ++tick % 30 === 0) {
      meshDirty = false;
      scanAll();
    }
    if (!pending.size) return;
    for (const [m, left] of pending) {
      if (!scene.materials.includes(m) || attach(m) || left <= 1) pending.delete(m);
      else pending.set(m, left - 1);
    }
  });
  const label = (node: ArtNode | undefined): string => {
    const chain: string[] = [];
    let n = node;
    while (n && chain.length < 4) {
      chain.push(n.name);
      n = n.parent as ArtNode | undefined;
    }
    return chain.reverse().join("/");
  };
  return {
    count: () => effective().length,
    names: () => effective().map((m) => `${m.name} @ ${label(m.getBindedMeshes()[0] as unknown as ArtNode | undefined)}`),
    audit: () => {
      const byClass: Record<string, number> = {};
      const untagged: string[] = [];
      const suspicious: string[] = [];
      let toonMeshes = 0;
      for (const mesh of scene.meshes) {
        const m = mesh.material;
        if (!m || !(m instanceof StandardMaterial || m instanceof PBRBaseMaterial)) continue;
        if (m instanceof StandardMaterial && m.disableLighting) continue;
        const node = mesh as unknown as ArtNode;
        const c = artClassOf(node);
        byClass[c ?? "null"] = (byClass[c ?? "null"] ?? 0) + 1;
        if (c === null && untagged.length < 40) untagged.push(label(node));
        if (c !== null && TOON_CLASSES.has(c)) {
          toonMeshes++;
          if (SUSPICIOUS.test(label(node)) && suspicious.length < 40) suspicious.push(label(node));
        }
      }
      return { toonMeshes, byClass, untagged, suspicious };
    },
    refresh: scanAll,
    setOn: (on) => {
      for (const p of live) p.setOn(on);
    },
    setProfile: (p) => {
      Object.assign(prof, p);
    },
    dispose: () => {
      scene.onNewMaterialAddedObservable.remove(obsMat);
      scene.onNewMeshAddedObservable.remove(obsMesh);
      scene.onBeforeRenderObservable.remove(obsTick);
      for (const p of live) p.setOn(false);
    },
  };
}
