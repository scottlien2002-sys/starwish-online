import { type Engine, type Scene, SceneInstrumentation } from "@babylonjs/core";
import { QUALITY_LABEL, type QualitySettings, nextQuality, resolutionSteps } from "./quality.ts";
import { switchQuality } from "./RenderQuality.ts";

/**
 * Stage 8.8-P3：效能階段（毫秒，從頁面導覽開始的 performance.now()）
 *   engine       效能面板建立（引擎與場景已建立）
 *   firstFrame   第一幀畫出
 *   playable     可以操作（角色載入完成、開始渲染迴圈）
 *   mapReady     地圖正式美術載入完成（星芽村：NPC、建築、洛恩）
 *   shadersReady 場景全部材質的 Shader 編譯完成（scene.whenReadyAsync）
 *   stable       上面都完成後再過 3 秒：之後的幀才算「正常遊戲」
 */
export type PerfPhase = "engine" | "firstFrame" | "playable" | "mapReady" | "shadersReady" | "stable";
const PHASE_ORDER: readonly PerfPhase[] = ["engine", "firstFrame", "playable", "mapReady", "shadersReady", "stable"];
/** 進入 stable 前的等待（秒） */
export const STABLE_DELAY_S = 3;

/** Stage 8.8-P2：動態解析度（v2）參數 */
export const DYNRES_V2 = Object.freeze({
  /** 載入完成（playable＋mapReady＋shadersReady）後再等幾秒才開始調整 */
  gateDelayS: 2,
  /** 沒有收到載入完成通知時，最晚幾秒後開始調整（保險） */
  gateFallbackS: 90,
  downFps: 40,
  downSustainS: 2,
  upFps: 55,
  upSustainS: 5,
  /** 兩次調整之間至少間隔（秒） */
  downCooldownS: 3,
  upCooldownS: 8,
  /** 往上調後 10 秒內又掉下來：暫停往上調（30 秒起，每次加倍，最多 240 秒） */
  bounceWindowS: 10,
  upBlockBaseS: 30,
  upBlockMaxS: 240,
});

/** 一段時間的幀統計 */
class FrameBucket {
  frames = 0;
  ms = 0;
  slow = 0;
  f33 = 0;
  f100 = 0;
  frameMs: number[] = [];
  add(ms: number): void {
    this.frames++;
    this.ms += ms;
    if (ms > 50) this.slow++;
    if (ms > 33.4) this.f33++;
    if (ms > 100) this.f100++;
    if (this.frameMs.length < 36000) this.frameMs.push(ms);
  }
  summary(): { seconds: number; frames: number; avgFps: number; low1: number; minFps: number; hitches: number; frames33: number; frames100: number } {
    const sorted = [...this.frameMs].sort((a, b) => b - a);
    const worst = sorted.slice(0, Math.max(1, Math.floor(sorted.length / 100)));
    const w = worst.length ? worst.reduce((a, b) => a + b, 0) / worst.length : 0;
    return {
      seconds: Math.round(this.ms / 100) / 10,
      frames: this.frames,
      avgFps: this.ms > 0 ? Math.round(((this.frames * 1000) / this.ms) * 10) / 10 : 0,
      low1: w > 0 ? Math.round((1000 / w) * 10) / 10 : 0,
      minFps: sorted.length ? Math.round((1000 / sorted[0]!) * 10) / 10 : 0,
      hitches: this.slow,
      frames33: this.f33,
      frames100: this.f100,
    };
  }
}

/** Stage 8.8-P3：這一頁是怎麼來的（worldSession.travelTo 寫入 sessionStorage；死亡回村可以獨立量測） */
export interface ArrivalInfo {
  reason: "death" | "travel";
  from: string;
  to: string;
  /** 從按下傳送（或倒地回村）到這一頁載入的毫秒數 */
  navMs: number;
}
export const ARRIVAL_KEY = "starwish.arrival";
function readArrival(): ArrivalInfo | null {
  try {
    const raw = window.sessionStorage.getItem(ARRIVAL_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(ARRIVAL_KEY);
    const a = JSON.parse(raw) as { reason?: string; from?: string; to?: string; at?: number };
    if (!a || typeof a.at !== "number") return null;
    return { reason: a.reason === "death" ? "death" : "travel", from: String(a.from ?? ""), to: String(a.to ?? ""), navMs: Math.max(0, Math.round(Date.now() - a.at)) };
  } catch {
    return null;
  }
}

export interface PerfStats {
  fps: number;
  drawCalls: number;
  activeMeshes: number;
  pixelRatio: number;
  quality: string;
}

/**
 * 效能資訊面板（FPS、Draw Calls、Active Meshes、解析度、畫質）＋ 畫質切換按鈕，
 * 並負責動態解析度：連續 2 秒低於 40 FPS 就降一級（沿用原本的機制）。
 * 顯示的 FPS 是當下瀏覽器實際量到的數字。
 */
export class PerfOverlay {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly q: QualitySettings;
  private readonly instr: SceneInstrumentation;
  private readonly el: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private readonly steps: number[];
  private stepIndex = 0;
  private lowFps = 0;
  private cooldown = 3;
  private uiTimer = 0;
  private last: PerfStats;

  /** Stage 8.8-P2／P3：正式遊戲頁使用（動態解析度 v2＋階段量測）；其他頁面維持原本的行為 */
  private readonly v2: boolean;
  private readonly phaseAt: Partial<Record<PerfPhase, number>> = {};
  private readonly loading = new FrameBucket();
  private steady = new FrameBucket();
  private readonly arrival: ArrivalInfo | null;
  private changeAt = -1e9;
  private lastChange: "up" | "down" | null = null;
  private upBlockedUntil = 0;
  private upBlockS: number = DYNRES_V2.upBlockBaseS;
  private lowSec = 0;
  private lastAdaptAt = 0;
  private pendingScale: number | null = null;
  private highSec = 0;
  private readonly resLog: { t: number; from: number; to: number; why: string }[] = [];

  /** opts.label／onQualityClick：頁面自訂畫質按鈕（例如星芽村三段畫質）；不給則沿用原本的 switchQuality
   *  opts.world：正式遊戲（動態解析度 v2：載入完成前不調整、可回升；階段量測） */
  constructor(engine: Engine, scene: Scene, q: QualitySettings, parent: HTMLElement, opts: { label?: string; onQualityClick?: () => void; world?: boolean } = {}) {
    this.v2 = opts.world === true;
    this.arrival = this.v2 ? readArrival() : null;
    this.phaseAt.engine = Math.round(performance.now());
    this.engine = engine;
    this.scene = scene;
    this.q = q;
    this.instr = new SceneInstrumentation(scene);
    // Stage 7.4：CPU 時間拆解（每幀只多幾次 performance.now()）
    this.instr.captureFrameTime = true;
    this.instr.captureRenderTime = true;
    this.instr.captureAnimationsTime = true;
    this.instr.captureActiveMeshesEvaluationTime = true;
    this.instr.captureRenderTargetsRenderTime = true;
    this.steps = resolutionSteps(window.devicePixelRatio || 1, q.maxPixelRatio);
    engine.setHardwareScalingLevel(1 / this.steps[0]!);
    if (this.v2)
      engine.onBeginFrameObservable.add(() => {
        if (this.pendingScale === null) return;
        if (!this.resolutionLocked) engine.setHardwareScalingLevel(this.pendingScale);
        this.pendingScale = null;
      });

    this.el = document.createElement("div");
    this.el.className = "perf-panel";
    this.text = document.createElement("div");
    this.text.className = "perf-text";
    // 版面檢查標記放在文字與按鈕（兩個同層元件），不放在外框，避免外框與內部按鈕被判定重疊
    this.text.dataset.layout = "perf-text";
    const btn = document.createElement("button");
    btn.className = "perf-quality";
    btn.dataset.layout = "btn-quality";
    btn.textContent = opts.label ?? `畫質：${QUALITY_LABEL[q.level]}`;
    btn.setAttribute("aria-label", "切換畫質（高、中、低）");
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (opts.onQualityClick) opts.onQualityClick();
      else switchQuality(nextQuality(q.level));
    });
    btn.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.el.append(this.text, btn);
    parent.appendChild(this.el);
    this.last = this.read();
  }

  private resolutionLocked = false;

  // ---- Stage 7.1：平均 FPS（不是瞬間讀數）----
  /** 最近的每幀時間（毫秒，環狀，約 10 秒） */
  private readonly ring = new Float32Array(1200);
  private ringN = 0;
  private ringI = 0;
  /** 本頁（或重新量測後）的累計 */
  private sessFrames = 0;
  private sessMs = 0;
  private sessSlow = 0;
  private sessFrameMs: number[] = [];
  /** Stage 7.4：累計 Draw Calls、三角面、較細的卡頓分級 */
  private sessDraw = 0;
  private sessDrawMax = 0;
  private sessTri = 0;
  private sessTriMax = 0;
  private sess33 = 0;
  private sess100 = 0;
  private sessCpu = { frame: 0, render: 0, anim: 0, active: 0, rtt: 0, n: 0 };
  private extra: (() => Record<string, unknown>) | null = null;

  /** 頁面自己的效能資訊（例如怪物距離分級）一起放進報告 */
  setExtra(fn: () => Record<string, unknown>): void {
    this.extra = fn;
  }
  private labels: { model: string; map: string } | null = null;

  /** 顯示模型 LOD 與地圖（只有完整遊戲頁使用；畫質另外顯示） */
  setLabels(l: { model: string; map: string }): void {
    this.labels = l;
  }

  /** 最近 sec 秒的平均 FPS（以實際每幀時間計算） */
  avgFps(sec = 5): number {
    let ms = 0;
    let n = 0;
    for (let k = 0; k < this.ringN && ms < sec * 1000; k++) {
      ms += this.ring[(this.ringI - 1 - k + this.ring.length) % this.ring.length]!;
      n++;
    }
    return ms > 0 ? (n * 1000) / ms : this.engine.getFps();
  }

  /** Stage 8.8-P3：記錄階段（同一階段只記第一次） */
  phase(p: PerfPhase, at = performance.now()): void {
    if (this.phaseAt[p] === undefined) this.phaseAt[p] = Math.round(at);
  }

  /** 載入完成（可操作＋地圖美術＋Shader）的時間；還沒完成時為 null */
  private loadedAt(): number | null {
    const a = this.phaseAt;
    if (a.playable === undefined || a.mapReady === undefined || a.shadersReady === undefined) return null;
    return Math.max(a.playable, a.mapReady, a.shadersReady);
  }

  /** Stage 8.8-P3：階段時間、載入期間與正常遊戲期間分開的 FPS、這一頁的來源（死亡回村）、解析度調整紀錄 */
  phases(): {
    marksMs: Partial<Record<PerfPhase, number>>;
    loadMs: { firstFrame: number | null; playable: number | null; mapReady: number | null; shaderCompile: number | null; loaded: number | null };
    loading: ReturnType<FrameBucket["summary"]>;
    steady: ReturnType<FrameBucket["summary"]>;
    arrival: ArrivalInfo | null;
    resolutionLog: { t: number; from: number; to: number; why: string }[];
    note: string;
  } {
    const a = this.phaseAt;
    const marksMs: Partial<Record<PerfPhase, number>> = {};
    for (const p of PHASE_ORDER) if (a[p] !== undefined) marksMs[p] = a[p];
    const loaded = this.loadedAt();
    return {
      marksMs,
      loadMs: {
        firstFrame: a.firstFrame ?? null,
        playable: a.playable ?? null,
        mapReady: a.mapReady ?? null,
        shaderCompile: a.shadersReady !== undefined && a.mapReady !== undefined ? Math.max(0, a.shadersReady - a.mapReady) : null,
        loaded,
      },
      loading: this.loading.summary(),
      steady: this.steady.summary(),
      arrival: this.arrival,
      resolutionLog: this.resLog.slice(-40),
      note: "毫秒從頁面導覽開始計算；loading＝stable 之前的幀、steady＝stable 之後（按「重新量測」只重設 steady）；shaderCompile＝美術載入完成到全部 Shader 就緒",
    };
  }

  /** 重新開始累計量測 */
  resetSession(): void {
    this.steady = new FrameBucket();
    this.sessFrames = 0;
    this.sessMs = 0;
    this.sessSlow = 0;
    this.sessFrameMs = [];
    this.sessDraw = this.sessDrawMax = this.sessTri = this.sessTriMax = this.sess33 = this.sess100 = 0;
    this.sessCpu = { frame: 0, render: 0, anim: 0, active: 0, rtt: 0, n: 0 };
  }

  /** Stage 7.4：找瓶頸用——畫面中三角面最多的物件、最大的貼圖（只在按「複製報告」或測試時計算） */
  heavy(n = 12): { meshes: { name: string; triK: number; instances: number; skinned: boolean }[]; textures: { name: string; size: string; mb: number }[] } {
    const agg = new Map<string, { tri: number; inst: number; skinned: boolean }>();
    const act = this.scene.getActiveMeshes();
    for (let i = 0; i < act.length; i++) {
      const m = act.data[i]!;
      const tri = m.getTotalIndices() / 3;
      const key = (m.name || "?").replace(/[_.]?\d+$/, "");
      const inst = (m as { instances?: unknown[] }).instances?.length ?? 0;
      const thin = (m as { thinInstanceCount?: number }).thinInstanceCount ?? 0;
      const mult = 1 + inst + (thin > 0 ? thin - 1 : 0);
      const a = agg.get(key) ?? { tri: 0, inst: 0, skinned: !!m.skeleton };
      a.tri += tri * mult;
      a.inst += mult;
      agg.set(key, a);
    }
    const meshes = [...agg.entries()]
      .sort((a, b) => b[1].tri - a[1].tri)
      .slice(0, n)
      .map(([name, a]) => ({ name, triK: Math.round(a.tri / 100) / 10, instances: a.inst, skinned: a.skinned }));
    const tseen = new Set<unknown>();
    const textures = this.scene.textures
      .filter((t) => {
        const it = t.getInternalTexture?.() ?? t;
        if (tseen.has(it)) return false;
        tseen.add(it);
        return true;
      })
      .map((t) => {
        const sz = t.getSize?.();
        const w = sz?.width ?? 0, h = sz?.height ?? 0;
        return { name: (t.name || "?").split("/").pop()!.slice(0, 60), size: `${w}x${h}`, mb: Math.round(((w * h * 4 * 1.33) / 1048576) * 10) / 10 };
      })
      .sort((a, b) => b.mb - a.mb)
      .slice(0, n);
    return { meshes, textures };
  }

  /** Stage 7.4：記憶體與資源（iOS Safari 不提供 JS 記憶體數值 → null；資源數可以判斷有沒有洩漏） */
  memory(): { jsHeapMB: number | null; meshes: number; materials: number; textures: number; gpuTextures: number; textureMB: number; skeletons: number; animationGroups: number; particleSystems: number } {
    const pm = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    // 同一張 GPU 貼圖（複製材質時共用）只算一次
    let tex = 0;
    const seen = new Set<unknown>();
    for (const t of this.scene.textures) {
      const it = t.getInternalTexture?.() ?? t;
      if (seen.has(it)) continue;
      seen.add(it);
      const sz = t.getSize?.();
      if (sz && sz.width > 0) tex += sz.width * sz.height * 4 * ((t as { isCube?: boolean }).isCube ? 6 : 1) * 1.33;
    }
    const gpuTextures = seen.size;
    return {
      jsHeapMB: pm ? Math.round((pm.usedJSHeapSize / 1048576) * 10) / 10 : null,
      meshes: this.scene.meshes.length,
      materials: this.scene.materials.length,
      textures: this.scene.textures.length,
      gpuTextures,
      textureMB: Math.round(tex / 1048576),
      skeletons: this.scene.skeletons.length,
      animationGroups: this.scene.animationGroups.length,
      particleSystems: this.scene.particleSystems.length,
    };
  }

  /** 累計量測報告：平均 FPS、1% Low、最低、卡頓（>50 ms）、秒數 */
  session(): {
    seconds: number;
    frames: number;
    avgFps: number;
    low1: number;
    minFps: number;
    hitches: number;
    pixelRatio: number;
    quality: string;
    model: string;
    map: string;
    hitchRule: string;
    frames33: number;
    frames100: number;
    drawCalls: { avg: number; max: number };
    triangles: { avgK: number; maxK: number };
    cpuMs: { frame: number; render: number; animations: number; activeMeshes: number; renderTargets: number };
    memory: ReturnType<PerfOverlay["memory"]>;
    extra: Record<string, unknown> | null;
    heavy: ReturnType<PerfOverlay["heavy"]>;
    /** Stage 8.8-P3（正式遊戲頁）：階段、載入／正常遊戲分開的 FPS、死亡回村標記、解析度調整紀錄 */
    phases: ReturnType<PerfOverlay["phases"]> | null;
    resolution: ReturnType<PerfOverlay["resolutionInfo"]>;
  } {
    const sorted = [...this.sessFrameMs].sort((a, b) => b - a);
    const worst1 = sorted.slice(0, Math.max(1, Math.floor(sorted.length / 100)));
    const w = worst1.length ? worst1.reduce((a, b) => a + b, 0) / worst1.length : 0;
    return {
      seconds: Math.round(this.sessMs / 100) / 10,
      frames: this.sessFrames,
      avgFps: this.sessMs > 0 ? Math.round(((this.sessFrames * 1000) / this.sessMs) * 10) / 10 : 0,
      low1: w > 0 ? Math.round((1000 / w) * 10) / 10 : 0,
      minFps: sorted.length ? Math.round((1000 / sorted[0]!) * 10) / 10 : 0,
      hitches: this.sessSlow,
      pixelRatio: this.pixelRatio,
      quality: this.q.level,
      model: this.labels?.model ?? "",
      map: this.labels?.map ?? "",
      hitchRule: "卡頓＝單幀超過 50 ms（低於 20 FPS）；另列 >33 ms、>100 ms",
      frames33: this.sess33,
      frames100: this.sess100,
      drawCalls: { avg: this.sessFrames ? Math.round(this.sessDraw / this.sessFrames) : 0, max: this.sessDrawMax },
      triangles: { avgK: this.sessFrames ? Math.round(this.sessTri / this.sessFrames / 1000) : 0, maxK: Math.round(this.sessTriMax / 1000) },
      cpuMs: (() => {
        const c = this.sessCpu;
        const r = (v: number): number => (c.n ? Math.round((v / c.n) * 100) / 100 : 0);
        return { frame: r(c.frame), render: r(c.render), animations: r(c.anim), activeMeshes: r(c.active), renderTargets: r(c.rtt) };
      })(),
      memory: this.memory(),
      extra: this.extra ? this.extra() : null,
      heavy: this.heavy(),
      phases: this.v2 ? this.phases() : null,
      resolution: this.resolutionInfo(),
    };
  }

  private recordFrame(): void {
    const ms = this.engine.getDeltaTime();
    if (!(ms > 0) || ms > 2000) return; // 分頁切到背景等情況不算
    this.ring[this.ringI] = ms;
    this.ringI = (this.ringI + 1) % this.ring.length;
    this.ringN = Math.min(this.ringN + 1, this.ring.length);
    if (this.phaseAt.firstFrame === undefined) this.phaseAt.firstFrame = Math.round(performance.now());
    if (this.v2) {
      if (this.phaseAt.stable === undefined) {
        this.loading.add(ms);
        const la = this.loadedAt();
        if (la !== null && performance.now() - la >= STABLE_DELAY_S * 1000) this.phaseAt.stable = Math.round(performance.now());
      } else this.steady.add(ms);
    }
    this.sessFrames++;
    this.sessMs += ms;
    if (ms > 50) this.sessSlow++;
    if (ms > 33.4) this.sess33++;
    if (ms > 100) this.sess100++;
    if (this.sessFrameMs.length < 36000) this.sessFrameMs.push(ms);
    const dc = this.instr.drawCallsCounter.current;
    const tri = this.scene.getActiveIndices() / 3;
    this.sessDraw += dc;
    this.sessTri += tri;
    if (dc > this.sessDrawMax) this.sessDrawMax = dc;
    if (tri > this.sessTriMax) this.sessTriMax = tri;
    const c = this.sessCpu;
    c.frame += this.instr.frameTimeCounter.lastSecAverage > 0 ? this.instr.frameTimeCounter.current : 0;
    c.render += this.instr.renderTimeCounter.current;
    c.anim += this.instr.animationsTimeCounter.current;
    c.active += this.instr.activeMeshesEvaluationTimeCounter.current;
    c.rtt += this.instr.renderTargetsRenderTimeCounter.current;
    c.n++;
  }

  /** 測試截圖用：固定解析度（不做動態降解析度），讓不同畫質的截圖可比較 */
  lockResolution(ratio: number | null): void {
    this.resolutionLocked = ratio !== null;
    if (ratio !== null) this.engine.setHardwareScalingLevel(1 / ratio);
  }

  /** 上一幀的 Draw Calls（效能測試逐幀讀取；不建立物件） */
  get drawCalls(): number {
    return this.instr.drawCallsCounter.current;
  }

  get pixelRatio(): number {
    return this.steps[this.stepIndex]!;
  }

  /** 實際生效的解析度倍率（＝1 ÷ Hardware Scaling Level；鎖定時是鎖定值，不是動態解析度的階梯值） */
  get actualPixelRatio(): number {
    return 1 / this.engine.getHardwareScalingLevel();
  }

  /** 解析度狀態（報告用：要求值、實際值、framebuffer、Hardware Scaling、動態解析度是否介入、是否鎖定、裝置 DPR） */
  resolutionInfo(): { requestedMax: number; actual: number; hardwareScaling: number; width: number; height: number; dynamicSteps: number[]; dynamicStep: number; dynamicEngaged: boolean; locked: boolean; dpr: number } {
    return {
      requestedMax: this.q.maxPixelRatio,
      actual: Math.round(this.actualPixelRatio * 1000) / 1000,
      hardwareScaling: Math.round(this.engine.getHardwareScalingLevel() * 10000) / 10000,
      width: this.engine.getRenderWidth(),
      height: this.engine.getRenderHeight(),
      dynamicSteps: [...this.steps],
      dynamicStep: this.stepIndex,
      dynamicEngaged: this.stepIndex > 0 && !this.resolutionLocked,
      locked: this.resolutionLocked,
      dpr: window.devicePixelRatio || 1,
    };
  }

  /** Stage 8.8-P2：設定解析度階梯位置並記錄 */
  private setStep(i: number, why: string): void {
    const from = this.steps[this.stepIndex]!;
    this.stepIndex = i;
    // 改解析度會清空畫布：延到下一幀開頭（畫之前）才套用，畫面不會閃一幀空白
    this.pendingScale = 1 / this.steps[i]!;
    const now = performance.now();
    this.resLog.push({ t: Math.round(now), from, to: this.steps[i]!, why });
    if (this.resLog.length > 200) this.resLog.splice(0, this.resLog.length - 200);
    this.changeAt = now;
  }

  /** Stage 8.8-P2：動態解析度 v2 — 載入完成前不調整；低於 40 FPS 持續 2 秒降一級；5 秒平均 ≥ 55 持續 5 秒升一級；
   *  升級後 10 秒內又降：暫停升級（30 秒起每次加倍）。 */
  private adaptV2(_dt: number): void {
    const now = performance.now();
    // 呼叫端的 dt 會被截在 0.1 秒（遊戲邏輯用）；這裡用真實經過時間，低 FPS 時才不會低估持續時間
    const dt = this.lastAdaptAt > 0 ? Math.min(1, (now - this.lastAdaptAt) / 1000) : 0;
    this.lastAdaptAt = now;
    if (this.resolutionLocked) return;
    const la = this.loadedAt();
    const open = la !== null ? now - la >= DYNRES_V2.gateDelayS * 1000 : now >= DYNRES_V2.gateFallbackS * 1000;
    if (!open) {
      this.lowSec = this.highSec = 0;
      return;
    }
    const since = (now - this.changeAt) / 1000;
    const f2 = this.avgFps(2);
    const f5 = this.avgFps(5);
    this.lowSec = f2 < DYNRES_V2.downFps ? this.lowSec + dt : 0;
    this.highSec = f5 >= DYNRES_V2.upFps ? this.highSec + dt : 0;
    if (this.lowSec > DYNRES_V2.downSustainS && since >= DYNRES_V2.downCooldownS && this.stepIndex < this.steps.length - 1) {
      const bounced = this.lastChange === "up" && since < DYNRES_V2.bounceWindowS;
      this.setStep(this.stepIndex + 1, bounced ? `down（升級後 ${since.toFixed(1)} s 又低於 ${DYNRES_V2.downFps}；暫停升級 ${this.upBlockS} s）` : `down（2 秒平均 ${f2.toFixed(1)} FPS）`);
      if (bounced) {
        this.upBlockedUntil = now + this.upBlockS * 1000;
        this.upBlockS = Math.min(DYNRES_V2.upBlockMaxS, this.upBlockS * 2);
      }
      this.lastChange = "down";
      this.lowSec = this.highSec = 0;
    } else if (this.highSec > DYNRES_V2.upSustainS && since >= DYNRES_V2.upCooldownS && this.stepIndex > 0 && now >= this.upBlockedUntil) {
      this.setStep(this.stepIndex - 1, `up（5 秒平均 ${f5.toFixed(1)} FPS）`);
      this.lastChange = "up";
      this.lowSec = this.highSec = 0;
    }
  }

  /** 每幀呼叫（render 之後） */
  update(dt: number): void {
    this.recordFrame();
    if (this.v2) {
      this.adaptV2(dt);
      this.updateText(dt);
      return;
    }
    const fps = this.engine.getFps();
    this.cooldown -= dt;
    this.lowFps = fps < 40 ? this.lowFps + dt : 0;
    if (!this.resolutionLocked && this.lowFps > 2 && this.cooldown <= 0 && this.stepIndex < this.steps.length - 1) {
      this.stepIndex++;
      this.engine.setHardwareScalingLevel(1 / this.steps[this.stepIndex]!);
      this.lowFps = 0;
      this.cooldown = 3;
    }
    this.updateText(dt);
  }

  private updateText(dt: number): void {
    this.uiTimer += dt;
    if (this.uiTimer >= 0.5) {
      this.uiTimer = 0;
      this.last = this.read();
      const s = this.last;
      this.text.innerHTML = this.labels
        ? `FPS ${Math.round(s.fps)}｜平均 ${Math.round(this.avgFps(5))}<br>Draw ${s.drawCalls}｜${Math.round(this.scene.getActiveIndices() / 3000)}k<br>${Math.round(this.actualPixelRatio * 100) / 100}x${this.resolutionLocked ? "🔒" : ""}｜模型 ${this.labels.model}`
        : `FPS ${Math.round(s.fps)}<br>Draw ${s.drawCalls}<br>Tri ${(this.scene.getActiveIndices() / 3000).toFixed(1)}k<br>Mesh ${s.activeMeshes}<br>${Math.round(this.actualPixelRatio * 100) / 100}x${this.resolutionLocked ? "🔒" : ""}`;
    }
  }

  stats(): PerfStats {
    return this.read();
  }

  private read(): PerfStats {
    return {
      fps: this.engine.getFps(),
      drawCalls: this.instr.drawCallsCounter.current,
      activeMeshes: this.scene.getActiveMeshes().length,
      pixelRatio: Math.round(this.actualPixelRatio * 100) / 100,
      quality: this.q.level,
    };
  }
}
