/**
 * Stage 8.1｜正式 3D 遊戲的多人連線接點（Claude D）。只在 ?play=world&mp=1 時載入；單機模式完全不經過這裡。
 *
 * - 本地玩家：移動輸入交給 NetClient（客戶端預測＋伺服器校正），位置／朝向以伺服器權威結果為準
 * - 遠端玩家：Claude A 的 Stage 7.2 模組化初心者（性別、髮型、髮色、武器依伺服器資料），Idle／Run／Attack／Hurt／Death
 * - 傳送陣：由伺服器判定；收到換地圖通知後沿用 WorldSession.travelTo（存檔後切換頁面），新頁面用憑證接回同一角色
 * - N009 洛恩：巡邏時間與停下／面向對象由伺服器決定（所有玩家看到同一個洛恩）
 * - 怪物與戰鬥：Stage 8.2 前仍是各自客戶端的單機行為；這裡只同步動作外觀（畫面標示）
 */
import { Color3, Matrix, Vector3, type AbstractMesh, type Scene } from "@babylonjs/core";
import { NetClient, type NetEvent, type RemotePlayer } from "../../multiplayer/client/NetClient.ts";
import { ANIM } from "../../multiplayer/shared/protocol.ts";
import { isGameMapId, type ActKind, type AppearanceWire, type Gender, type GameMapId } from "../../multiplayer/shared/protocol.ts";
/** 遊戲畫面：村莊、原野＋Stage 8.8 星廢垃圾場（伺服器開放時）；jytest 是伺服器測試場景，不會交給遊戲畫面 */
type MapId = GameMapId | "junkyard";
const isPlayableMap = (v: unknown): v is MapId => isGameMapId(v) || v === "junkyard";
import { NoviceAvatar, type NoviceLod } from "../characters/NoviceAvatar.ts";
import { NOVICE_VERSION } from "../game/noviceVersion.ts";
import { applyNoviceLook, type AppliedLook } from "./mpAppearance.ts";
import { RemoteCombatAvatar } from "./mpRemoteAvatar.ts";

const TOKEN_KEY = "starwish.mp81.token";
const SERVER_KEY = "starwish.mp81.server";

/** 連線設定：?server= → 上次使用的網址 → 建置時設定（VITE_MP_SERVER） → 本機開發預設 */
export function mpServerUrl(params: URLSearchParams): string | null {
  const q = params.get("server");
  const ls = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  if (q) {
    const u = normalizeServer(q);
    if (u) ls?.setItem(SERVER_KEY, u);
    return u;
  }
  const saved = ls?.getItem(SERVER_KEY);
  if (saved) return saved;
  const built = (import.meta.env as Record<string, string | undefined>).VITE_MP_SERVER;
  if (built) return normalizeServer(built);
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return "ws://127.0.0.1:2567/ws";
  return null;
}

/** 接受 https://xxx.onrender.com、wss://xxx/ws、xxx.onrender.com 等寫法 */
export function normalizeServer(s: string): string | null {
  let u = s.trim();
  if (!u) return null;
  if (!/^[a-z]+:\/\//i.test(u)) u = `wss://${u}`;
  u = u.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
  try {
    const url = new URL(u);
    if (url.protocol !== "wss:" && url.protocol !== "ws:") return null;
    if (url.pathname === "/" || url.pathname === "") url.pathname = "/ws";
    return url.toString();
  } catch {
    return null;
  }
}

export function isMpMode(params: URLSearchParams): boolean {
  return params.get("mp") === "1";
}

interface RemoteView {
  id: number;
  key: string;
  avatar: NoviceAvatar | RemoteCombatAvatar | null;
  look: AppliedLook | null;
  loading: boolean;
  label: HTMLDivElement;
  lastActSeq: number;
  lastX: number;
  lastZ: number;
  speed: number;
  link: number;
  /** 模型目前套用的透明度對應的連線狀態（-1＝還沒套用） */
  alphaLink: number;
  dead: boolean;
}

export interface MpStep {
  x: number;
  z: number;
  yaw: number;
  speed: number;
}

export class MpWorld {
  readonly client: NetClient;
  private readonly hudRoot: HTMLElement;
  private readonly bar: HTMLDivElement;
  private readonly detail: HTMLDivElement;
  private scene: Scene | null = null;
  /** 遊戲畫面的效能量測（與「複製報告」同一份；自動測試讀取） */
  perf: { session(): unknown; resetSession(): void } | null = null;
  private lod: NoviceLod = "lite";
  private ground: (x: number, z: number) => number = () => 0;
  private readonly remotes = new Map<number, RemoteView>();
  private mapHandler: ((map: MapId, me: { x: number; z: number; yaw: number }) => void) | null = null;
  private cmdHandler: ((id: string, ok: boolean, err?: string) => void) | null = null;
  /** Stage 9.6 第 5 段：伺服器的 quest 訊息（任務狀態與這一次發生的事） */
  private questHandler: ((msg: { q: unknown; ev?: readonly ({ k: "acc"; q: string } | { k: "prog"; q: string; o: number; n: number; need: number; c?: 1 })[] }) => void) | null = null;
  onQuest(fn: NonNullable<MpWorld["questHandler"]>): void {
    this.questHandler = fn;
  }
  /** 伺服器有沒有任務功能（舊伺服器沒有 → 多人模式和原本一樣沒有任務） */
  get questSupported(): boolean {
    return this.client.serverBuild?.features?.includes("quest") ?? false;
  }
  private fpsFn: () => number = () => 0;
  private barTimer = 0;
  private roanHeld = false;
  private roanSent = 0;
  readonly baseUrl = `${import.meta.env.BASE_URL}models/`;
  /** Stage 8.4：其他玩家模型（remote＝Claude C 合併渲染＋遠距離 LOD；lite＝Stage 8.2 的 Lite 模型，回退用） */
  /**
   * 其他玩家模型：remote＝C 合併模型（8.4 已驗收，預設）；lite＝8.2 Lite；
   * n75＝Stage 7.5 候選（Claude A）：男性用新版 n75 Lite，多人共用同一份網格／材質／貼圖（女性維持合併模型）
   */
  readonly remoteMode: "remote" | "lite" | "n75" = ((m) => (m === "lite" || m === "n75" ? m : "remote"))(new URLSearchParams(location.search).get("remote"));
  /** 畫面統計（測試介面） */
  readonly renderStats = { near: 0, far: 0, culled: 0, remoteTriangles: 0 };
  /** 其他玩家技能動作：開始播放的次數／沒有片段改播普通攻擊的次數 */
  readonly skillAnim = { started: 0, missing: 0 };
  private readonly proj = new Vector3();
  private readonly tmp = new Vector3();

  private constructor(client: NetClient, hudRoot: HTMLElement) {
    this.client = client;
    this.hudRoot = hudRoot;
    const st = document.createElement("style");
    st.textContent = CSS;
    document.head.appendChild(st);
    this.bar = document.createElement("div");
    this.bar.className = "mp-bar";
    this.bar.addEventListener("click", () => this.detail.classList.toggle("open"));
    this.detail = document.createElement("div");
    this.detail.className = "mp-detail";
    document.body.append(this.bar, this.detail);
  }

  /**
   * 連線並等待伺服器歡迎訊息（免費主機休眠時喚醒約需 1 分鐘：畫面顯示等待中，自動重試）。
   * 失敗會丟出錯誤，呼叫端可回到單機或顯示訊息。
   */
  static async connect(o: { url: string; gender: Gender; appearance: AppearanceWire; name?: string; hudRoot: HTMLElement; status: (s: string) => void; auth?: string; cid?: string; devMap?: "starsprout" | "junkyard" }): Promise<MpWorld> {
    let token: string | null = null;
    try {
      token = window.sessionStorage.getItem(TOKEN_KEY);
    } catch {
      token = null;
    }
    const events: NetEvent[] = [];
    let self: MpWorld | null = null;
    const client = new NetClient({
      url: o.url,
      name: o.name,
      gender: o.gender,
      ap: o.appearance,
      resumeToken: token ?? undefined,
      ...(o.auth ? { auth: o.auth, cid: o.cid } : {}),
      // Stage 8.8 測試：新角色直接在指定地圖出生（只有伺服器開 MP_DEV 時有效；正式伺服器忽略）
      ...(o.devMap ? { devMap: o.devMap } : {}),
      onEvent: (e) => {
        events.push(e);
        self?.onEvent(e);
      },
    });
    self = new MpWorld(client, o.hudRoot);
    // 自動測試與診斷用掛點（唯讀資訊與測試輸入；仍經過伺服器權威判定）
    (window as unknown as { __mpWorld?: MpWorld }).__mpWorld = self;
    const t0 = performance.now();
    client.connect();
    // NetClient.update 驅動送收；等待期間由這裡自己驅動
    await new Promise<void>((resolve, reject) => {
      const tick = (): void => {
        client.update(1 / 30, 0, 0);
        const err = events.find((e) => e.type === "error") as { code: string; msg: string } | undefined;
        if (err && (err.code === "proto" || err.code === "full" || err.code === "replaced")) return reject(new Error(err.msg));
        // Stage 8.5 帳號：憑證無效、角色不屬於這個帳號、超過角色數
        if (err && (err.code === "auth" || err.code === "auth_required" || err.code === "not_your_character" || err.code === "character_limit")) return reject(new Error(`登入失敗（${err.code}）：${err.msg}`));
        if (client.state === "online" && client.map) return resolve();
        const s = Math.round((performance.now() - t0) / 1000);
        o.status(s < 4 ? "連線多人伺服器…" : `連線多人伺服器…（${s} 秒；免費測試主機休眠中時喚醒約需 1 分鐘）`);
        if (s > 120) return reject(new Error("無法連線多人伺服器（逾時 120 秒）"));
        window.setTimeout(tick, 33);
      };
      tick();
    });
    try {
      if (client.token) window.sessionStorage.setItem(TOKEN_KEY, client.token);
    } catch {
      /* 私密瀏覽 */
    }
    self.renderBar();
    return self;
  }

  /** 伺服器目前的地圖與位置（換頁後以伺服器為準） */
  get serverMap(): MapId {
    const id = this.client.map!.id;
    // 開發用地圖 jytest 不會交給遊戲畫面；Stage 8.8 正式垃圾場（伺服器開放時）交給野外遊戲
    return isPlayableMap(id) ? id : "starsprout";
  }
  // ---------------- Stage 9.3：藥水與商店（數量、金幣、冷卻都在伺服器） ----------------
  /** 伺服器有沒有商店與藥水指令（舊伺服器沒有 → 前端不顯示藥水商品與藥水鍵） */
  get shopSupported(): boolean {
    return this.client.serverBuild?.features?.includes("shop") ?? false;
  }
  /** Stage 9.5 第 4 段：伺服器有沒有魔力藥水（舊伺服器沒有 → 前端不顯示魔力藥水） */
  get manaPotionSupported(): boolean {
    return this.client.serverBuild?.features?.includes("manaPotion") ?? false;
  }
  /** 伺服器背包裡各種道具的數量（defId → 數量；只算背包裡的） */
  itemCounts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const it of this.client.inventory?.items ?? []) if (it.location === "bag") out[it.defId] = (out[it.defId] ?? 0) + it.qty;
    return out;
  }
  /** 藥水共用冷卻結束的伺服器時間（ms）；來自伺服器的回覆 */
  private potionUntil = 0;
  potionCooldownLeft(): number {
    return (this.potionUntil - this.client.serverNow()) / 1000;
  }
  /** 逾時就用同一個 requestId 再送一次（伺服器只會處理一次） */
  private async ask(kind: string, payload: unknown, requestId?: string): Promise<{ ok: boolean; data?: unknown; err?: string }> {
    const r = await this.client.request(kind, payload, requestId);
    return r.err === "timeout" ? this.client.request(kind, payload, r.id) : r;
  }
  async usePotion(id: string): Promise<{ ok: true; healed: number; restored: number; left: number } | { ok: false; err: string }> {
    const r = await this.ask("use", { i: id });
    const d = (r.data ?? {}) as { healed?: number; restored?: number; left?: number; until?: number };
    if (typeof d.until === "number") this.potionUntil = d.until;
    return r.ok ? { ok: true, healed: d.healed ?? 0, restored: d.restored ?? 0, left: d.left ?? 0 } : { ok: false, err: r.err ?? "error" };
  }
  async buyFromShop(offerId: string, qty: number, requestId: string): Promise<{ ok: true; gold: number; have: number; qty: number } | { ok: false; err: string }> {
    // 商店的 requestId 來自畫面（可能含伺服器不接受的字元或太長）→ 換成合法格式；同一個畫面請求仍對應同一個伺服器請求
    const rid = `g${requestId.replace(/[^A-Za-z0-9_-]/g, "").slice(-40)}`.padEnd(8, "0");
    const r = await this.ask("buy", { o: offerId, n: qty }, rid);
    const d = (r.data ?? {}) as { gold?: number; have?: number; n?: number };
    return r.ok ? { ok: true, gold: d.gold ?? 0, have: d.have ?? 0, qty: d.n ?? qty } : { ok: false, err: r.err ?? "error" };
  }

  // ---------------- Stage 9.4c：裝備與坐下休息（伺服器權威；舊的伺服器沒有這兩個功能 → 前端維持原本的行為） ----------------
  /** 伺服器有沒有裝備指令（鐵匠鋪、穿脫、戰鬥套用裝備、掉落） */
  get equipSupported(): boolean {
    return this.client.serverBuild?.features?.includes("equip") ?? false;
  }
  /** Stage 9.5：伺服器的技能要不要花魔力（沒有這一項的舊伺服器：技能不花魔力，技能鍵不變灰） */
  get skillMpSupported(): boolean {
    return this.client.serverBuild?.features?.includes("skillMp") ?? false;
  }
  /** 伺服器有沒有坐下休息 */
  get restSupported(): boolean {
    return this.client.serverBuild?.features?.includes("rest") ?? false;
  }
  /** 伺服器說自己現在坐著（移動、出手、被打、換地圖時伺服器會讓角色站起來） */
  get resting(): boolean {
    return this.restSupported && this.client.self?.rest === true;
  }
  /** 坐下／站起：伺服器決定能不能坐（倒地、動作中、戰鬥 3 秒內不行） */
  async setRest(on: boolean): Promise<{ ok: true; on: boolean } | { ok: false; err: string }> {
    if (!this.restSupported) return { ok: false, err: "unsupported" };
    const r = await this.ask("rest", { on });
    return r.ok ? { ok: true, on: (r.data as { on?: number } | undefined)?.on === 1 } : { ok: false, err: r.err ?? "error" };
  }

  /** Stage 8.8：伺服器是否開放星廢垃圾場（welcome.build.features） */
  get junkyardOpen(): boolean {
    return this.client.serverBuild?.features?.includes("junkyard") ?? false;
  }
  get spawn(): { x: number; z: number; yaw: number } {
    return { x: this.client.local.x, z: this.client.local.z, yaw: this.client.local.yaw };
  }

  attach(scene: Scene, lod: NoviceLod, ground: (x: number, z: number) => number, fps: () => number): void {
    this.scene = scene;
    this.lod = lod;
    this.ground = ground;
    this.fpsFn = fps;
  }

  onMap(fn: (map: MapId, me: { x: number; z: number; yaw: number }) => void): void {
    this.mapHandler = fn;
  }

  /** 指令結果（攻擊、技能、撿取…）轉給遊戲畫面 */
  onCommand(fn: (id: string, ok: boolean, err?: string) => void): void {
    this.cmdHandler = fn;
  }

  /** 「複製報告」用：多人連線與其他玩家畫面分級（只是畫面資訊，不影響伺服器） */
  perfInfo(): Record<string, unknown> {
    const st = this.client.stats;
    return {
      server: this.client.opts.url,
      room: st.room,
      players: st.players,
      rttMs: st.rttMs,
      rttAvgMs: st.rttAvgMs,
      jitterMs: st.jitterMs,
      downKBs: Math.round((st.bytesDownPerSec / 1024) * 10) / 10,
      reconnects: st.reconnects,
      lastResyncMs: st.lastResyncMs,
      // Stage 8.8-P6：連線事件（關閉代碼、原因、重連等待、恢復時間；不含憑證與個人資料）
      connLog: this.client.connLog.slice(-20),
      remoteModel: this.remoteMode,
      remotes: { ...this.renderStats, loaded: [...this.remotes.values()].filter((v) => v.avatar).length },
    };
  }

  /** 伺服器施放事件 → 其他玩家播 Claude C 的技能動作（時間由技能時間軸決定）；false＝沒有片段，改播普通攻擊 */
  remoteSkill(pid: number, clip: string, t: number): boolean {
    const a = this.remotes.get(pid)?.avatar;
    if (a instanceof NoviceAvatar && a.version === "n75") {
      const g = a.clips.get(clip);
      if (!g) return false;
      const was = a.previewing === clip;
      if (!was) {
        a.playSkill(clip, (g.to - g.from) / 60);
        this.skillAnim.started++;
      }
      a.setSkillTime(t);
      return true;
    }
    if (!(a instanceof RemoteCombatAvatar)) return false;
    const was = a.state === "Skill";
    const ok = a.skillTime(clip, t);
    if (ok && !was) this.skillAnim.started++;
    if (!ok && !was) this.skillAnim.missing++;
    return ok;
  }

  remoteSkillEnd(pid: number): void {
    const a = this.remotes.get(pid)?.avatar;
    if (a instanceof RemoteCombatAvatar) a.skillEnd();
    else if (a instanceof NoviceAvatar && a.previewing?.startsWith("Skill_")) a.stopClip();
  }

  /** 其他玩家目前畫面上的位置（技能特效錨點用） */
  remotePose(pid: number): { x: number; z: number; yaw: number } | null {
    const v = this.remotes.get(pid);
    if (v?.avatar) return { x: v.avatar.root.position.x, z: v.avatar.root.position.z, yaw: v.avatar.root.rotation.y };
    const r = this.client.remotes().find((x) => x.id === pid);
    return r ? { x: r.x, z: r.z, yaw: r.yaw } : null;
  }

  private onEvent(e: NetEvent): void {
    if (e.type === "cmd") {
      this.cmdHandler?.(e.id, e.ok, e.err);
      return;
    }
    if (e.type === "quest") {
      this.questHandler?.(e.msg);
      return;
    }
    if (e.type === "map") {
      for (const r of this.remotes.values()) this.disposeRemote(r);
      this.remotes.clear();
      if (isPlayableMap(e.map)) this.mapHandler?.(e.map, this.spawn);
    } else if (e.type === "error" && e.code === "replaced") {
      this.toast("此角色已在其他分頁或裝置登入，這裡已中斷連線");
    } else if (e.type === "resynced") {
      this.toast(`已重新連線（${(e.ms / 1000).toFixed(1)} 秒）`);
    }
  }

  /** 本地玩家一幀：輸入（世界座標方向，長度 0～1）→ 預測＋校正後的位置 */
  /** 自動測試用：世界座標方向的移動輸入（一樣經過伺服器權威判定，不能瞬移或加速） */
  driveOverride: { x: number; z: number } | null = null;

  step(dt: number, mx: number, mz: number): MpStep {
    const c = this.client;
    if (this.driveOverride) {
      mx = this.driveOverride.x;
      mz = this.driveOverride.z;
    }
    const blocked = c.state !== "online" || c.down;
    c.update(dt, blocked ? 0 : mx, blocked ? 0 : mz);
    const p = c.renderPos;
    return { x: p.x, z: p.z, yaw: p.yaw, speed: c.local.speed };
  }

  act(k: ActKind, yaw?: number): void {
    this.client.act(k, yaw);
  }

  /** 倒地後請伺服器把角色送回星芽村（伺服器確認倒地才接受）；結果透過換地圖通知 */
  respawn(): void {
    this.client.command("respawn");
  }

  /** N009：洛恩的巡邏時鐘改用伺服器狀態（不修改 Claude B 的模組，只替換這個實例的時鐘方法） */
  bindRoan(merchant: { clock: { patrolTime(now: number): number; paused(now: number): boolean; talkTarget(now: number): { x: number; z: number } | null; hold(id: string, now: number, x: number, z: number): void; release(id: string, now: number): void } } | null): void {
    if (!merchant) return;
    const c = this.client;
    const clock = merchant.clock;
    const localPatrol = clock.patrolTime.bind(clock);
    clock.patrolTime = (now: number) => c.roanPatrolTime() ?? localPatrol(now);
    clock.paused = () => !!c.roan?.paused;
    clock.talkTarget = () => (c.roan?.paused ? { x: c.roan.tx, z: c.roan.tz } : null);
    clock.hold = () => {
      const t = performance.now();
      if (!this.roanHeld || t - this.roanSent > 3000) {
        this.roanHeld = true;
        this.roanSent = t;
        c.roanHold(true);
      }
    };
    clock.release = () => {
      if (this.roanHeld) c.roanHold(false);
      this.roanHeld = false;
    };
  }

  // ---------------- 遠端玩家 ----------------
  update(dt: number): void {
    const scene = this.scene;
    if (!scene) return;
    const list = this.client.remotes();
    const seen = new Set<number>();
    this.renderStats.near = this.renderStats.far = this.renderStats.culled = this.renderStats.remoteTriangles = 0;
    for (const r of list) {
      seen.add(r.id);
      let v = this.remotes.get(r.id);
      const key = appearanceKey(r);
      if (v && v.key !== key) {
        this.disposeRemote(v);
        this.remotes.delete(r.id);
        v = undefined;
      }
      if (!v) {
        v = this.createRemote(r, key);
        this.remotes.set(r.id, v);
      }
      this.updateRemote(v, r, dt);
    }
    for (const [id, v] of this.remotes) {
      if (!seen.has(id)) {
        this.disposeRemote(v);
        this.remotes.delete(id);
      }
    }
    this.barTimer += dt;
    if (this.barTimer >= 0.5) {
      this.barTimer = 0;
      this.client.stats.fps = Math.round(this.fpsFn());
      this.renderBar();
    }
  }

  private createRemote(r: RemotePlayer, key: string): RemoteView {
    const label = document.createElement("div");
    label.className = "mp-name";
    label.textContent = r.name;
    this.hudRoot.appendChild(label);
    const v: RemoteView = { id: r.id, key, avatar: null, look: null, loading: true, label, lastActSeq: r.actSeq, lastX: r.x, lastZ: r.z, speed: 0, link: r.link, alphaLink: 1, dead: false };
    // Stage 8.4：其他玩家預設用 C 的合併渲染模型（C1.0-B5b Lite 合併，2 個 draw call＋遠距離 LOD）；&remote=lite 回到 8.2 的 Lite
    if (this.remoteMode === "n75" && r.gender === "male") {
      void NoviceAvatar.load(this.scene!, { gender: "male", lod: "lite", baseUrl: this.baseUrl, version: "n75", shared: true })
        .then((a) => {
          if (this.remotes.get(r.id) !== v) {
            a.disposeShared();
            return;
          }
          a.setupShadow("blob", this.scene!, null);
          a.root.position.set(r.x, this.ground(r.x, r.z), r.z);
          a.root.rotation.y = r.yaw;
          v.avatar = a;
          v.loading = false;
        })
        .catch(() => {
          v.loading = false;
          label.textContent = `${r.name}（模型載入失敗）`;
        });
      return v;
    }
    if (this.remoteMode !== "lite") {
      void RemoteCombatAvatar.load(this.scene!, import.meta.env.BASE_URL, r.gender, r.ap)
        .then((a) => {
          if (this.remotes.get(r.id) !== v) {
            a.dispose();
            return;
          }
          a.root.position.set(r.x, this.ground(r.x, r.z), r.z);
          a.root.rotation.y = r.yaw;
          v.avatar = a;
          v.loading = false;
        })
        .catch(() => {
          v.loading = false;
          label.textContent = `${r.name}（模型載入失敗）`;
        });
      return v;
    }
    void NoviceAvatar.load(this.scene!, { gender: r.gender, lod: "lite", baseUrl: this.baseUrl, version: NOVICE_VERSION })
      .then(async (a) => {
        if (!this.remotes.has(r.id) || this.remotes.get(r.id) !== v) {
          a.dispose();
          return;
        }
        const look = await applyNoviceLook(this.scene!, a, r.gender, r.ap);
        if (this.remotes.get(r.id) !== v) {
          look.dispose();
          a.dispose();
          return;
        }
        v.look = look;
        a.setupShadow("blob", this.scene!, null);
        a.root.position.set(r.x, this.ground(r.x, r.z), r.z);
        a.root.rotation.y = r.yaw;
        v.avatar = a;
        v.loading = false;
      })
      .catch(() => {
        v.loading = false;
        label.textContent = `${r.name}（模型載入失敗）`;
      });
    return v;
  }

  private updateRemote(v: RemoteView, r: RemotePlayer, dt: number): void {
    // 實際畫面速度（插值後位置的變化）：跑步動畫依此調整播放倍率，避免滑步
    const d = Math.hypot(r.x - v.lastX, r.z - v.lastZ);
    const inst = dt > 0 ? d / dt : 0;
    v.speed = v.speed + (Math.min(inst, 8) - v.speed) * Math.min(1, dt * 12);
    if (r.anim === ANIM.Idle && d < 1e-4) v.speed = Math.max(0, v.speed - dt * 20);
    v.lastX = r.x;
    v.lastZ = r.z;
    const a = v.avatar;
    const gy = this.ground(r.x, r.z);
    const cam0 = this.scene?.activeCamera;
    const camD = cam0 ? Math.hypot(cam0.globalPosition.x - r.x, cam0.globalPosition.y - gy - 1, cam0.globalPosition.z - r.z) : 0;
    if (a instanceof RemoteCombatAvatar) {
      a.setCameraDistance(camD);
      if (a.culled) this.renderStats.culled++;
      else if (a.far) this.renderStats.far++;
      else this.renderStats.near++;
      if (!a.culled) this.renderStats.remoteTriangles += a.triangles;
    }
    if (a) {
      const dead = r.anim === ANIM.Death;
      // Stage 9.4c：其他玩家坐下休息（伺服器的動畫代碼）→ 坐姿（骨架不支援時只有名牌的文字）
      a.sitting = r.anim === ANIM.Sit;
      const newAct = r.actSeq !== v.lastActSeq;
      v.lastActSeq = r.actSeq;
      const h = a.update(
        dt,
        {
          speed: dead ? 0 : v.speed,
          attack: newAct && r.act === ANIM.Attack && !dead,
          hurt: newAct && r.act === ANIM.Hurt && !dead,
          die: dead && a.hasDeathClip && a.state !== "Death",
          revive: !dead && a.state === "Death",
        },
        gy,
      );
      a.root.position.set(r.x, gy + h, r.z);
      a.root.rotation.y = r.yaw;
      if (r.link !== v.alphaLink) {
        v.alphaLink = r.link;
        setAlpha(a.root.getChildMeshes(), r.link ? 1 : 0.45);
      }
      v.dead = dead;
    }
    // Stage 8.7R：連線狀態不依賴模型是否載入完成（8.6R 以前只有模型載入後才更新 link，重新建立模型期間會停在舊值）
    v.link = r.link;
    if (a instanceof RemoteCombatAvatar && a.culled) {
      v.label.style.display = "none";
      return;
    }
    // 名牌
    const scene = this.scene!;
    const cam = scene.activeCamera;
    if (cam) {
      this.tmp.set(r.x, gy + 1.75, r.z);
      const eng = scene.getEngine();
      const w = eng.getRenderWidth();
      const hh = eng.getRenderHeight();
      Vector3.ProjectToRef(this.tmp, Matrix.IdentityReadOnly, scene.getTransformMatrix(), cam.viewport.toGlobal(w, hh), this.proj);
      const scale = (this.hudRoot.clientWidth || window.innerWidth) / w;
      const vis = this.proj.z > 0 && this.proj.z < 1 && Vector3.Distance(cam.globalPosition, this.tmp) < 45;
      v.label.style.display = vis ? "block" : "none";
      if (vis) v.label.style.transform = `translate(${(this.proj.x * scale).toFixed(1)}px, ${(this.proj.y * scale).toFixed(1)}px) translate(-50%, -100%)`;
      v.label.classList.toggle("off", !r.link);
      v.label.textContent = `${r.name}${r.link ? "" : "（斷線中）"}${r.anim === ANIM.Death ? "（倒地）" : r.anim === ANIM.Sit ? "（休息中）" : ""}`;
    }
  }

  private disposeRemote(v: RemoteView): void {
    v.look?.dispose();
    v.look = null;
    v.avatar?.dispose();
    v.avatar = null;
    v.label.remove();
  }

  /** 測試用：遠端玩家畫面狀態 */
  remoteInfo(): { id: number; name: string; loaded: boolean; rest: boolean; sitWeight: number; label: string; state: string | null; pos: [number, number] | null; yaw: number | null; link: number; parts: number; file: string | null; weapon: string | null; hairTinted: number; lod: string; hairColor: string | null; gender: string }[] {
    const list = this.client.remotes();
    return [...this.remotes.values()].map((v) => {
      const r = list.find((x) => x.id === v.id);
      return {
        id: v.id,
        name: r?.name ?? "",
        loaded: !!v.avatar,
        // Stage 9.4c：伺服器說這位玩家坐著／畫面上的坐姿權重（0＝站、1＝坐；骨架不支援時一直是 0）／名牌文字
        rest: r?.anim === ANIM.Sit,
        sitWeight: v.avatar?.sitWeight ?? 0,
        label: v.label.textContent ?? "",
        state: v.avatar?.state ?? null,
        pos: v.avatar ? [v.avatar.root.position.x, v.avatar.root.position.z] : null,
        yaw: v.avatar ? v.avatar.root.rotation.y : null,
        link: v.link,
        parts: v.avatar instanceof NoviceAvatar ? v.avatar.parts.length : 0,
        file: v.avatar?.file ?? null,
        weapon: v.avatar instanceof RemoteCombatAvatar ? v.avatar.av.weaponRig.kind : v.look?.weapon?.kind ?? null,
        hairTinted: v.avatar instanceof RemoteCombatAvatar ? v.avatar.hairTinted : v.look?.hairTinted ?? 0,
        lod: v.avatar instanceof RemoteCombatAvatar ? (v.avatar.culled ? "culled" : v.avatar.far ? "far" : "near") : "lite",
        hairColor: r?.ap.hairColor ?? null,
        gender: r?.gender ?? "",
      };
    });
  }

  // ---------------- 畫面 ----------------
  private renderBar(): void {
    const s = this.client.stats;
    const dot = s.state === "online" ? "🟢" : s.state === "reconnecting" ? "🟡" : "🔴";
    const state = s.state === "online" ? "線上" : s.state === "reconnecting" ? "重新連線中" : s.state === "connecting" ? "連線中" : "離線";
    this.bar.textContent = `${dot} 多人 ${state}｜同場 ${s.players} 人｜延遲 ${s.rttMs} ms｜FPS ${s.fps}`;
    this.detail.innerHTML = [
      `<b>多人連線診斷（Stage 8.2 測試）</b>`,
      `房間 ${s.room}（${this.client.realm === "test" ? "測試資料區" : this.client.realm}）・玩家#${s.pid}`,
      `RTT ${s.rttMs} ms（平均 ${s.rttAvgMs}）・抖動 ${s.jitterMs} ms`,
      `下載 ${(s.bytesDownPerSec / 1024).toFixed(1)} KB/s（${s.msgsDownPerSec} 包/秒）・上傳 ${(s.bytesUpPerSec / 1024).toFixed(2)} KB/s（${s.msgsUpPerSec} 包/秒）`,
      `快照 ${s.snapsPerSec}/秒・待確認輸入 ${s.pendingInputs}`,
      `位置校正 ${s.corrections} 次（最大 ${s.maxCorrectionCm} cm）・重連 ${s.reconnects} 次`,
      ...(this.client.self ? [`Lv.${this.client.self.level}・經驗 ${this.client.self.exp}/${this.client.self.expNext}・金幣 ${this.client.self.gold}・HP ${this.client.self.hp}/${this.client.self.maxHp}`] : []),
      ...(this.client.inventory ? [`背包 ${this.client.inventory.items.filter((i) => i.location === "bag").length} 件・倉庫 ${this.client.inventory.items.filter((i) => i.location === "storage").length} 件`] : []),
      `<span class="mp-warn">戰鬥、經驗、金幣、掉落由伺服器判定（數值為測試設定）</span>`,
    ].join("<br>");
  }

  toast(msg: string): void {
    const t = document.createElement("div");
    t.className = "mp-toast";
    t.textContent = msg;
    document.body.appendChild(t);
    window.setTimeout(() => t.remove(), 2600);
  }
}

function appearanceKey(r: RemotePlayer): string {
  return `${r.gender}|${r.ap.hair}|${r.ap.hairColor ?? ""}|${r.ap.weapon}`;
}

function setAlpha(meshes: AbstractMesh[], a: number): void {
  for (const m of meshes) m.visibility = a;
}

void Color3;

const CSS = `
.mp-bar{position:fixed;left:max(10px,env(safe-area-inset-left,0px));top:calc(env(safe-area-inset-top,0px) + 104px);z-index:60;padding:4px 10px;border-radius:12px;background:rgba(20,26,60,.72);color:#fbf6ea;font:600 11px/1.4 -apple-system,'PingFang TC',sans-serif;white-space:nowrap;cursor:pointer;max-width:92vw;overflow:hidden;text-overflow:ellipsis}
.mp-detail{display:none;position:fixed;left:max(10px,env(safe-area-inset-left,0px));top:calc(env(safe-area-inset-top,0px) + 130px);z-index:60;padding:8px 12px;border-radius:12px;background:rgba(20,26,60,.9);color:#fbf6ea;font:500 11px/1.5 -apple-system,'PingFang TC',sans-serif;width:min(92vw,360px);box-sizing:border-box}
.mp-detail.open{display:block}
.mp-warn{color:#ffd36b}
.mp-name{position:absolute;left:0;top:0;z-index:30;pointer-events:none;padding:1px 7px;border-radius:9px;background:rgba(20,26,60,.6);color:#fff;font:600 12px/1.3 -apple-system,'PingFang TC',sans-serif;white-space:nowrap;will-change:transform}
.mp-name.off{opacity:.6}
.mp-toast{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 150px);transform:translateX(-50%);z-index:70;padding:8px 14px;border-radius:14px;background:rgba(20,26,60,.9);color:#fbf6ea;font:600 13px -apple-system,'PingFang TC',sans-serif}
`;
