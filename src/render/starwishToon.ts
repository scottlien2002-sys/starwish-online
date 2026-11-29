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
 * 只套用在地圖材質：applyStarwishToon(scene, profile, filter) 會排除 disableLighting、
 * 半透明特效、以及名稱符合角色／怪物／特效關鍵字的材質；並監聽之後才載入的地圖材質。
 * 開關：網址 &toon=0 關閉（對照用），&toon=1 強制開啟。預設值由各地圖頁決定（目前原型預設開）。
 */
import {
  type AbstractEngine,
  type AbstractMesh,
  type Material,
  MaterialPluginBase,
  PBRBaseMaterial,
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
  constructor(material: Material, profile: ToonProfile) {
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
    // 逐網格判斷：角色 GLB 可能在材質建立後才掛到 player／npc 節點下，所以在編譯時再檢查一次祖先名稱
    defines["SWTOON"] = this._on && !excludedNode(mesh);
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

/** 角色、怪物、特效、UI 不套用（名稱關鍵字，不分大小寫） */
const EXCLUDE = /(player|hero|novice|char|avatar|npc|pet_|pet\d|PM2_|monster|mob|boss|slime|bird|beak|wingM|tailM|fx|vfx|glow|spark|beam|trail|aura|ringmat|ring_|portalcore|water|glass|falls|foam|rune|label|nav|debug|hud|shadowonly|sky)/i;

export function toonEligible(m: Material): m is StandardMaterial | PBRBaseMaterial {
  if (m instanceof StandardMaterial) {
    if (m.disableLighting) return false;
  } else if (m instanceof PBRBaseMaterial) {
    if ((m as unknown as { _unlit?: boolean })._unlit) return false;
  } else return false;
  if (m.needAlphaBlending()) return false;
  if (EXCLUDE.test(m.name)) return false;
  // 依使用此材質的網格與其父節點名稱判斷（Tripo 角色 GLB 的材質名通常是 Material_0 之類，看不出是角色）
  for (const mesh of m.getBindedMeshes()) if (excludedNode(mesh)) return false;
  return true;
}

/** 節點本身或 8 層內祖先名稱符合排除關鍵字 */
export function excludedNode(node: { name: string; parent: unknown } | null | undefined): boolean {
  let n = node ?? null;
  for (let d = 0; n && d < 8; d++) {
    if (EXCLUDE.test(n.name)) return true;
    n = n.parent as { name: string; parent: unknown } | null;
  }
  return false;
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

export interface ToonHandle {
  count: () => number;
  names: () => string[];
  setProfile: (p: Partial<ToonProfile>) => void;
  setOn: (on: boolean) => void;
  dispose: () => void;
}

/**
 * 套用到場景目前所有符合條件的地圖材質，並監聽之後新增的材質（GLB 地標、建築）。
 * extraExclude 可再排除特定材質（例如地圖頁自己的角色預覽）。
 */
export function applyStarwishToon(scene: Scene, profile: ToonProfile, extraExclude?: (m: Material) => boolean): ToonHandle {
  const live: StarwishToonPlugin[] = [];
  const prof = { ...profile };
  const attach = (m: Material): void => {
    if (!toonEligible(m) || extraExclude?.(m)) return;
    if (m.pluginManager?.getPlugin("StarwishToon")) return;
    const p = new StarwishToonPlugin(m, prof);
    live.push(p);
  };
  /** 實際生效的材質：至少一個使用中的網格不是角色／怪物／特效（尚未綁定網格的也算） */
  const effective = (): Material[] =>
    live
      .map((p) => (p as unknown as { _material: Material })._material)
      .filter((m) => {
        const ms = m.getBindedMeshes();
        return ms.length === 0 || ms.some((x) => !excludedNode(x));
      });
  for (const m of scene.materials) attach(m);
  // 新材質建立當下名稱／旗標可能尚未設定完成 → 延到下一幀再判斷
  const pending: Material[] = [];
  const obsAdd: Observer<Material> = scene.onNewMaterialAddedObservable.add((m) => pending.push(m));
  const obsTick = scene.onBeforeRenderObservable.add(() => {
    if (!pending.length) return;
    for (const m of pending.splice(0)) if (scene.materials.includes(m)) attach(m);
  });
  return {
    count: () => effective().length,
    names: () =>
      effective().map((m) => {
        let n = m.getBindedMeshes()[0] as { name: string; parent: unknown } | undefined;
        const chain: string[] = [];
        while (n && chain.length < 4) {
          chain.push(n.name);
          n = n.parent as { name: string; parent: unknown } | undefined;
        }
        return `${m.name} @ ${chain.reverse().join("/")}`;
      }),
    setOn: (on) => {
      for (const p of live) p.setOn(on);
    },
    setProfile: (p) => {
      Object.assign(prof, p);
    },
    dispose: () => {
      scene.onNewMaterialAddedObservable.remove(obsAdd);
      scene.onBeforeRenderObservable.remove(obsTick);
      for (const p of live) p.setOn(false);
    },
  };
}
