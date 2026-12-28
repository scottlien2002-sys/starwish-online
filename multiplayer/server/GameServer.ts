/**
 * Stage 8.0 多人連線伺服器：HTTP(S) + WebSocket(WSS)。
 * - /health、/metrics（診斷）、/mp/（本機雙人測試頁）
 * - 每 50 ms 一個 tick（20 Hz）：處理輸入 → 移動 → 傳送陣 → 快照
 * - 斷線保留角色 30 秒，期間內用憑證重新連線直接接回並完整重新同步
 * - 同一角色只允許一個連線（新連線登入時踢掉舊連線）
 */
import { quantizeStats } from "../shared/sim.ts";
import { createServer as createHttp, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { createServer as createHttps } from "node:https";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { PerformanceObserver, monitorEventLoopDelay } from "node:perf_hooks";
type IntervalHistogram = ReturnType<typeof monitorEventLoopDelay>;
import { MAX_MESSAGE_BYTES, MOVE_SPEED, PROTOCOL_VERSION, RECONNECT_GRACE_MS, ROOM_CAPACITY, SNAPSHOT_HZ, STEP, TICK_HZ } from "../shared/constants.ts";
import { isDevMapId, type ClientMsg, type ErrorMsg, type Gender, type HelloMsg, type InvMsg, type MapId, type ServerMsg, type BuildInfo } from "../shared/protocol.ts";
import { EQUIP_SLOTS } from "../../src/core/gameSave.ts";
import { elementRulesOf } from "./combat/elements.ts";
import { buildInfo } from "./build.ts";
import { loadOfficialJunkyard, B_JUNKYARD_HASHES, type OfficialJunkyard } from "./junkyard/officialMap.ts";
import { FieldCombat, applyEquipBonus, applyLevelStats } from "./combat/FieldCombat.ts";
import { MAX_LEVEL, gainExp, sanitizeProgress } from "../../src/core/progression.ts";
import { QuestService, type QuestNote } from "./quest.ts";
import type { QuestContext } from "../../src/quests/questRules.ts";
import { AuthService } from "./auth/AuthService.ts";
import { COMBAT_TEST_RULES, STARTER_KIT_TEST, TRADE_TEST, WEAPON_ITEMS_TEST } from "./combat/rules.ts";
import { TradeBook, parseSide, type TradeOffer } from "./trade.ts";
import { ShopService } from "./shop.ts";
import { EquipService } from "./equip.ts";
import { findEquipDef } from "../../src/economy/equipment.ts";
import { loadCombatData } from "./combat/data.ts";
import type { CharacterRecord } from "./persistence/Store.ts";
import { parseAppearance } from "../../src/core/gameSave.ts";
import { RESPAWN_SLOTS } from "../../src/maps/village/layout.ts";
import { getMap, registerJunkyard, setFieldNorthPortal, type PortalRule } from "../shared/maps.ts";
import { Room, ServerPlayer, cooldownsWire, rebaseCombatClock } from "./Room.ts";
import { TokenBucket, originAllowed, parseClientMsg, protocolOk, sanitizeName } from "./security.ts";
import { RequestLedger } from "./RequestLedger.ts";
import { MemoryStore, type CharacterStore } from "./persistence/Store.ts";
import { createEmoteSystem, type RoomSystem } from "./extensions.ts";

/** Stage 9.4c：裝備指令（非同步；走資料庫） */
const EQUIP_CMDS: ReadonlySet<string> = new Set(["eqshop", "eqbuy", "eqappr", "eqsell", "eqwear", "eqoff"]);
/** Stage 9.6 第 4 段：任務指令（quest＝讀狀態、qtalk＝和 NPC 說話、qclaim＝領獎；見 quest.ts） */
const QUEST_CMDS: ReadonlySet<string> = new Set(["quest", "qtalk", "qclaim"]);

export interface ServerOptions {
  /** 測試用（Stage 8.6 之前的位移／負載測試）：允許不指定目標施放攻擊技能。正式伺服器一律不設定（＝false） */
  allowUntargetedSkills?: boolean;
  /** 測試用（Stage 8.6R）：戰鬥亂數種子（命中／暴擊）。未設定＝依時間。測試失敗時可用同一種子重現 */
  combatSeed?: number;
  /**
   * Stage 8.7：開放星廢垃圾場獨立測試場景（jytest，M008～M014 測試參數）。只有同時開啟 dev 時，hello 的 devMap="jytest" 才會生效；
   * 正式伺服器不設定。測試場景的位置、經驗不寫入存檔（測試資料不混入正式資料）。
   */
  junkyardTest?: boolean;
  /** Stage 8.7R2：jytest 用哪一份地圖。test＝80 m 測試平地（預設）；official＝B 的正式垃圾場（要 dev＋junkyardTest；MP_JUNKYARD_MAP=official） */
  junkyardMap?: "test" | "official";
  /**
   * Stage 8.8：在整合環境開放星廢垃圾場（MP_JUNKYARD_OPEN=1，另外要 MP_JUNKYARD_MAP=official）。
   * 開放後：原野北端傳送門 ↔ 垃圾場入口傳送陣（B 的資料）啟用；垃圾場的位置、經驗正常存檔；不需要 MP_DEV。
   * 正式伺服器（Render）不設定 → 垃圾場不開放、傳送門不存在。公開開放由 A 統一處理。
   */
  junkyardOpen?: boolean;
  /**
   * Stage 9.4c：怪物掉落裝備（MP_EQUIP_DROPS=1）。預設關閉——前端的裝備畫面還沒做，舊前端不認得這種掉落物；
   * 前端做完、發 equip 功能旗標時改成預設開啟。
   */
  equipDrops?: boolean;
  /** Stage 8.8：E2E 測試掛鉤（MP_E2E_HOOKS=1；只在資料區 test 生效）。正式伺服器不設定 */
  e2eHooks?: boolean;
  /** Stage 8.7R3（只給自動測試）：垃圾場怪物 AI 的個別覆寫；正式伺服器不設定（＝JY_BEHAVIOR_OVERRIDES，目前是空的） */
  jyOverrides?: Readonly<Record<string, import("./junkyard/junkyardTest.ts").JyBehaviorOverride>>;
  /** Stage 8.7 測試用：屬性規則（"test"＝測試相剋表；未設定＝倍率一律 1.0） */
  elementRules?: "neutral" | "test";
  port: number;
  host: string;
  tls?: { cert: string; key: string };
  dev: boolean;
  graceMs: number;
  /** Stage 8.8 P2R1：保留時間過後仍記住生命、魔力、冷卻、倒地的時間（毫秒，預設 30 分鐘） */
  afterGraceMs?: number;
  roomCapacity: number;
  maxPlayers: number;
  allowedOrigins: string[];
  store?: CharacterStore;
  log?: (msg: string) => void;
  /** Stage 8.5：是否允許訪客角色（不登入）。正式公開測試設 false（MP_ALLOW_GUEST=0） */
  allowGuest?: boolean;
  /** 在反向代理後面（Render）：用 X-Forwarded-For 的第一個位址當玩家 IP（限速用）。直接對外時不可開 */
  trustProxy?: boolean;
}

/** Stage 8.7：超過這個毫秒數的 tick 記錄細節（20 Hz 一個 tick 50 ms） */
const SLOW_TICK_MS = 40;

function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  const xf = req.headers["x-forwarded-for"];
  if (trustProxy && typeof xf === "string" && xf.trim()) return xf.split(",")[0]!.trim().slice(0, 64);
  return req.socket.remoteAddress ?? "?";
}

interface Conn {
  id: number;
  ws: WebSocket;
  ip: string;
  bucket: TokenBucket;
  cmdBucket: TokenBucket;
  violations: number;
  player: ServerPlayer | null;
  helloPending: boolean;
}

interface Live {
  player: ServerPlayer;
  room: Room;
  conn: Conn | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
  /** Stage 8.8 P2R1：連線世代（每接上一條新連線 +1）；舊分頁重連時用來分辨 */
  gen: number;
}

const PROTO_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "proto");
const STATIC: Record<string, string> = {
  "/mp/": "index.html",
  "/mp/index.html": "index.html",
  "/mp/proto.js": "dist/proto.js",
};
const MIME: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8" };

export class GameServer {
  readonly opts: ServerOptions;
  readonly store: CharacterStore;
  readonly auth: AuthService;
  readonly trades: TradeBook;
  /** Stage 9.3：NPC 商店與藥水 */
  readonly shop: ShopService;
  /** Stage 9.4c：裝備指令（eqshop／eqbuy／eqappr／eqsell／eqwear／eqoff）。戰鬥還沒有套用裝備能力 */
  readonly equipSvc: EquipService;
  /** Stage 9.6 第 4 段：任務（進度由伺服器的事件增加；領獎是資料層的一個交易） */
  readonly quests: QuestService;
  private cpuPrev: { user: number; system: number; wall: number } | null = null;
  readonly ledger = new RequestLedger();
  private http!: Server;
  private wss!: WebSocketServer;
  private readonly rooms = new Map<string, Room>();
  private readonly live = new Map<string, Live>();
  private readonly conns = new Set<Conn>();
  private nextConn = 1;
  private nextPid = 1;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private persistTimer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  readonly startedAt = Date.now();
  readonly systems: RoomSystem[] = [createEmoteSystem()];
  readonly stats = {
    ticks: 0,
    authRejected: 0,
    tickMsSum: 0,
    tickMsMax: 0,
    bytesIn: 0,
    bytesOut: 0,
    msgsIn: 0,
    msgsOut: 0,
    badMessages: 0,
    rateLimited: 0,
    kicked: 0,
    replaced: 0,
    resumed: 0,
    graceExpired: 0,
    transfers: 0,
    persistOk: 0,
    persistConflict: 0,
    snapshotsSkippedBackpressure: 0,
    rejectedOrigin: 0,
    rejectedProtocol: 0,
    roanRejected: 0,
    actsIgnoredInCombatRoom: 0,
    autoRespawns: 0,
    /** Stage 8.7：超過 SLOW_TICK_MS 的 tick 次數 */
    slowTicks: 0,
    progressSaved: 0,
    starterKits: 0,
    /** Stage 8.8：目的地地圖沒有開放、拒絕傳送的次數 */
    transfersRefused: 0,
    /** Stage 8.8 Final R1：前端不支援目的地地圖（舊 RC2 前端走進垃圾場傳送門、存檔或接回時在垃圾場）→ 不傳送／改到村莊 */
    transfersRefusedClient: 0,
    /** Stage 8.8 P2R1：已被其他分頁接手的舊分頁自動重連 → 拒絕 */
    staleTabRejected: 0,
    afterGraceRestored: 0,
    afterGraceDownToVillage: 0,
    relocatedForClient: 0,
    /** Stage 8.8：E2E 掛鉤讓玩家倒地的次數（正式伺服器一定是 0） */
    e2eForcedDowns: 0,
  };
  /** 非同步指令（撿取、背包移動、裝備）的重複請求防護：同一角色同一 requestId 只執行一次 */
  private readonly asyncLedger = new Map<string, Promise<{ ok: boolean; data?: unknown; err?: string }>>();
  private rate = { at: Date.now(), bytesIn: 0, bytesOut: 0, msgsIn: 0, msgsOut: 0, perSec: { bytesIn: 0, bytesOut: 0, msgsIn: 0, msgsOut: 0 } };
  private tickWindow: number[] = [];

  constructor(opts: ServerOptions) {
    this.opts = opts;
    this.store = opts.store ?? new MemoryStore();
    this.trades = new TradeBook(this.store);
    this.shop = new ShopService(this.store, loadCombatData().economy.consumables);
    this.equipSvc = new EquipService(this.store, loadCombatData().equip, Math.random);
    this.quests = new QuestService(this.store, loadCombatData().quests, { maxStack: loadCombatData().economy.consumables.rules.maxStack, bagMax: loadCombatData().equip.bagSize });
    this.auth = new AuthService(this.store, { allowedOrigins: opts.allowedOrigins, allowGuest: opts.allowGuest !== false, log: opts.log });
  }

  private log(m: string): void {
    this.opts.log?.(m);
  }

  get port(): number {
    const a = this.http.address();
    return typeof a === "object" && a ? a.port : this.opts.port;
  }

  async start(): Promise<void> {
    // 先建立兩張地圖的權威資料（原野地形約 0.3 秒），避免第一位玩家進入時卡頓
    getMap("village");
    getMap("starsprout");
    if (this.opts.junkyardMap === "official" && ((this.opts.junkyardTest && this.opts.dev) || this.opts.junkyardOpen)) {
      this.jyOfficial = await loadOfficialJunkyard();
      registerJunkyard(this.jyOfficial.authority);
      if (this.opts.junkyardOpen) {
        // Stage 8.8：開放垃圾場 → 兩座傳送門（B 的資料）
        (this.jyOfficial.authority.portals as PortalRule[]).push(this.jyOfficial.portals.entry);
        setFieldNorthPortal(this.jyOfficial.portals.fieldNorth);
        this.build = { ...this.build, features: [...this.build.features, "junkyard"] };
        this.log(`[junkyard] OPEN: ${this.jyOfficial.portals.fieldNorth.id} (${this.jyOfficial.portals.fieldNorth.x}, ${this.jyOfficial.portals.fieldNorth.z}) ⇄ ${this.jyOfficial.portals.entry.id} (${this.jyOfficial.portals.entry.x}, ${this.jyOfficial.portals.entry.z})`);
      }
      const h = this.jyOfficial.hashes;
      const same = h.heights === B_JUNKYARD_HASHES.heights && h.walk === B_JUNKYARD_HASHES.walk;
      this.log(`[junkyard] official junkyard map from ${this.jyOfficial.source} (${this.jyOfficial.buildMs} ms, ${this.jyOfficial.spawns.length} spawns, hashes ${h.heights}/${h.walk} ${same ? "= B" : "≠ B " + B_JUNKYARD_HASHES.heights + "/" + B_JUNKYARD_HASHES.walk})`);
    }
    if (this.opts.junkyardTest) getMap("jytest");
    this.startPerfWatch();
    const handler = (req: IncomingMessage, res: ServerResponse): void => this.onHttp(req, res);
    this.http = this.opts.tls ? createHttps({ cert: this.opts.tls.cert, key: this.opts.tls.key }, handler) : createHttp(handler);
    this.wss = new WebSocketServer({
      server: this.http,
      path: "/ws",
      maxPayload: MAX_MESSAGE_BYTES,
      perMessageDeflate: false,
      verifyClient: (info: { origin?: string; req: IncomingMessage }) => {
        const ok = originAllowed(info.origin || undefined, this.opts.allowedOrigins);
        if (!ok) this.stats.rejectedOrigin++;
        return ok;
      },
    });
    this.wss.on("connection", (ws: WebSocket, req: IncomingMessage) => this.onConnection(ws, req));
    await new Promise<void>((resolve) => this.http.listen(this.opts.port, this.opts.host, resolve));
    this.lastTick = performance.now();
    this.tickTimer = setInterval(() => this.tick(), 1000 / TICK_HZ);
    this.persistTimer = setInterval(() => void this.persistAll(false), 5000);
    this.log(`Starwish MP server listening on ${this.opts.tls ? "https/wss" : "http/ws"}://${this.opts.host}:${this.port}`);
  }

  /** Stage 8.8：伺服器版本資訊（啟動時決定；junkyard 功能在載入正式地圖並開放後加入） */
  build: BuildInfo = buildInfo();
  /** Stage 8.7R2：B 的正式垃圾場（只有 dev＋junkyardTest＋junkyardMap=official） */
  jyOfficial: OfficialJunkyard | null = null;
  private stopping = false;
  private readonly inflight = new Set<Promise<void>>();

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.jyOfficial) {
      registerJunkyard(null);
      if (this.opts.junkyardOpen) setFieldNorthPortal(null);
    }
    this.gcObs?.disconnect();
    this.loopDelay?.disable();
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.persistTimer) clearInterval(this.persistTimer);
    for (const l of this.live.values()) if (l.graceTimer) clearTimeout(l.graceTimer);
    for (const c of this.conns) c.ws.terminate();
    await Promise.allSettled([...this.inflight]);
    for (const l of this.live.values()) await this.persistNow(l, true);
    for (const l of this.live.values()) await this.quests.flush(l.player).catch((e: unknown) => this.log(`quest save error: ${String(e)}`));
    await this.store.close();
    await new Promise<void>((r) => this.wss.close(() => r()));
    await new Promise<void>((r) => this.http.close(() => r()));
  }

  // ---------------- HTTP ----------------
  private onHttp(req: IncomingMessage, res: ServerResponse): void {
    const url = (req.url ?? "/").split("?")[0]!;
    if (url.startsWith("/auth/")) {
      void this.auth.handle(req, res, url, clientIp(req, !!this.opts.trustProxy)).catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      return;
    }
    if (url === "/health") return this.json(res, { ok: true, proto: PROTOCOL_VERSION, build: this.build });
    if (url === "/metrics") return this.json(res, this.metrics());
    if (url === "/mp") {
      res.writeHead(302, { location: "/mp/" });
      res.end();
      return;
    }
    const f = STATIC[url];
    if (f) {
      const p = join(PROTO_DIR, f);
      if (existsSync(p)) {
        res.writeHead(200, { "content-type": MIME[f.split(".").pop()!] ?? "application/octet-stream", "cache-control": "no-store" });
        res.end(readFileSync(p));
        return;
      }
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  }

  private json(res: ServerResponse, body: unknown): void {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
    res.end(JSON.stringify(body));
  }

  metrics(): Record<string, unknown> {
    const tw = this.tickWindow;
    // Stage 8.5：伺服器 CPU（上次查詢以來的平均使用率）與記憶體
    const cpu = process.cpuUsage();
    const wall = performance.now();
    const prev = this.cpuPrev;
    const cpuPct = prev ? Math.round(((cpu.user - prev.user + cpu.system - prev.system) / 1000 / Math.max(1, wall - prev.wall)) * 1000) / 10 : null;
    this.cpuPrev = { user: cpu.user, system: cpu.system, wall };
    const mem = process.memoryUsage();
    return {
      process: { cpuPct, rssMB: Math.round(mem.rss / 1048576), heapUsedMB: Math.round(mem.heapUsed / 1048576), externalMB: Math.round(mem.external / 1048576) },
      auth: { ...this.auth.stats, allowGuest: this.opts.allowGuest !== false },
      trades: { ...this.trades.stats },
      // Stage 8.8-P3-D2：伺服器位置量化（同高度層＋合法移動）的統計；none＝找不到格點、退回 tick 開始位置
      quantize: { ...quantizeStats },
      uptimeS: Math.round((Date.now() - this.startedAt) / 1000),
      build: this.build,
      proto: PROTOCOL_VERSION,
      tickHz: TICK_HZ,
      connections: this.conns.size,
      store: { kind: this.store.kind, realm: this.store.realm },
      combat: [...this.rooms.values()].filter((r) => r.combat).map((r) => ({ room: r.key, monsters: r.combat!.monsters.length, alive: r.combat!.monsters.filter((m) => m.ctl.instance.isAlive).length, loot: r.combat!.loot.size, ...r.combat!.counters, internal: r.combat!.internalSizes() })),
      // Stage 8.7R：伺服器層的累積檢查（連線、房間、保留中的角色、請求紀錄、交易）
      internal: { conns: this.conns.size, live: this.live.size, rooms: this.rooms.size, ledger: this.ledger.size, slowTicks: this.slowTicks.length, gcLog: this.gcLog.length },
      players: this.live.size,
      rooms: [...this.rooms.values()].map((r) => ({ key: r.key, map: r.map, players: r.size, connected: [...r.players()].filter((p) => p.connected).length, tick: r.tick })),
      // Stage 8.7：慢 tick 細節（階段耗時、GC）、事件迴圈延遲（毫秒）、Boss 範圍技能統計
      slowTicks: this.slowTicks,
      slowTickMs: SLOW_TICK_MS,
      loopDelayMs: this.loopDelay ? { p50: +(this.loopDelay.percentile(50) / 1e6).toFixed(1), p99: +(this.loopDelay.percentile(99) / 1e6).toFixed(1), max: +(this.loopDelay.max / 1e6).toFixed(1) } : null,
      gcRecent: { count: this.gcLog.length, maxMs: this.gcLog.reduce((a, g) => Math.max(a, g.ms), 0), totalMs: +this.gcLog.reduce((a, g) => a + g.ms, 0).toFixed(1) },
      // Stage 8.7R3：正式垃圾場（地圖代碼 junkyard；只有開發模式）
      junkyardMap: this.jyOfficial ? { loaded: true, parity: this.jyOfficial.parity, hashes: this.jyOfficial.hashes, spawns: this.jyOfficial.spawns.length, colliders: this.jyOfficial.colliders, occluders: this.jyOfficial.occluders } : { loaded: false },
      boss: [...this.rooms.values()].filter((r) => r.combat?.plan === "junkyard_test").map((r) => ({ room: r.key, ...r.combat!.boss.counters })),
      tick: { count: this.stats.ticks, avgMs: tw.length ? +(tw.reduce((a, b) => a + b, 0) / tw.length).toFixed(3) : 0, maxMs: tw.length ? +Math.max(...tw).toFixed(3) : 0 },
      netPerSec: this.rate.perSec,
      totals: { ...this.stats },
      ledgerEntries: this.ledger.size,
      players_detail: [...this.live.values()].map((l) => ({ pid: l.player.pid, name: l.player.name, room: l.room.key, connected: l.player.connected, queue: l.player.queue.length, ack: l.player.ack, ...l.player.counters, audit: l.player.audit })),
    };
  }

  // ---------------- 房間與分流 ----------------
  /** 地圖分流：同地圖找還有空位的頻道，都滿了就開新頻道（village-1、village-2…） */
  pickRoom(map: MapId): Room {
    for (const r of this.rooms.values()) if (r.map === map && r.size < r.capacity) return r;
    let n = 1;
    while (this.rooms.has(`${map}-${n}`)) n++;
    const r = new Room(`${map}-${n}`, map, this.opts.roomCapacity);
    r.systems.push(...this.systems);
    if (map === "starsprout" || isDevMapId(map)) {
      // jytest＝80 m 測試平地；junkyard＝B 的正式垃圾場（同一套測試怪物參數，出生點、活動區域由地圖決定）
      const jy = map === "junkyard" ? this.jyOfficial : null;
      r.combat = new FieldCombat(r, this.store, this.opts.combatSeed, { plan: isDevMapId(map) ? "junkyard_test" : "starsprout", elements: elementRulesOf(this.opts.elementRules), ...(jy ? { jySpawns: jy.spawns, jyAreas: jy.areas } : {}), ...(map === "junkyard" ? { jyGoldDrops: true } : {}), ...(this.opts.equipDrops ? { equipDrops: true } : {}), ...(this.opts.jyOverrides ? { jyOverrides: this.opts.jyOverrides } : {}) });
      r.combat.onInventory = (p) => void this.sendInventory(p);
      // Stage 9.6 第 4 段：任務的打怪進度（和經驗同一個判定）。測試場景（位置、經驗不存檔的地圖）不算
      r.combat.onExpKill = (p, monsterId) => {
        if (!this.persistentMap(map)) return;
        this.pushQuest(p, [...this.quests.kill(p.characterId, monsterId), ...this.quests.sync(p.characterId, this.questCtx(p, map))]);
      };
    }
    this.rooms.set(r.key, r);
    return r;
  }

  private spawnPoint(map: MapId, x: number | null, z: number | null, yaw: number): { x: number; z: number; yaw: number } {
    const m = getMap(map);
    if (x !== null && z !== null && m.legal(x, z)) return { x, z, yaw };
    for (let i = 0; i < 24; i++) {
      const s = m.spawn(this.nextPid + i);
      if (m.legal(s.x, s.z)) return s;
    }
    return m.spawn(0);
  }

  // ---------------- WebSocket ----------------
  private onConnection(ws: WebSocket, req: IncomingMessage): void {
    const now = Date.now();
    const c: Conn = { id: this.nextConn++, ws, ip: clientIp(req, !!this.opts.trustProxy), bucket: new TokenBucket(120, 240, now), cmdBucket: new TokenBucket(10, 20, now), violations: 0, player: null, helloPending: false };
    this.conns.add(c);
    const helloTimeout = setTimeout(() => {
      if (!c.player) this.close(c, 4001, "hello timeout");
    }, 5000);
    ws.on("message", (data: Buffer, isBinary: boolean) => {
      this.stats.bytesIn += data.length;
      this.rate.bytesIn += data.length;
      this.stats.msgsIn++;
      this.rate.msgsIn++;
      if (!c.bucket.take(Date.now())) {
        this.stats.rateLimited++;
        return this.violation(c);
      }
      const m = isBinary ? null : parseClientMsg(data.toString("utf8"));
      if (!m) {
        this.stats.badMessages++;
        return this.violation(c);
      }
      this.onMessage(c, m).catch((e: unknown) => this.log(`message error: ${String(e)}`));
    });
    ws.on("close", () => {
      clearTimeout(helloTimeout);
      this.conns.delete(c);
      this.onClose(c);
    });
    ws.on("error", () => {});
  }

  private violation(c: Conn): void {
    c.violations++;
    if (c.violations > 50) {
      this.stats.kicked++;
      this.sendTo(c, { t: "err", code: "bad_msg", msg: "too many invalid messages" });
      this.close(c, 4002, "violations");
    }
  }

  private close(c: Conn, code: number, reason: string): void {
    try {
      c.ws.close(code, reason);
    } catch {
      /* 已關閉 */
    }
  }

  private sendTo(c: Conn, m: ServerMsg): void {
    if (c.ws.readyState !== 1) return;
    const s = JSON.stringify(m);
    c.ws.send(s);
    const b = Buffer.byteLength(s);
    this.stats.bytesOut += b;
    this.rate.bytesOut += b;
    this.stats.msgsOut++;
    this.rate.msgsOut++;
  }

  private async onMessage(c: Conn, m: ClientMsg): Promise<void> {
    if (m.t === "hello") {
      if (c.player || c.helloPending) return this.violation(c);
      c.helloPending = true;
      return this.onHello(c, m);
    }
    const p = c.player;
    if (!p) return this.violation(c);
    switch (m.t) {
      case "in":
        p.enqueue(m);
        return;
      case "ping":
        this.sendTo(c, { t: "pong", c: m.c, s: Date.now() });
        return;
      case "resync":
        p.needFull = true;
        return;
      case "roan": {
        const live = this.live.get(p.characterId);
        if (live && !live.room.roanHold(p, m.h === 1, Date.now())) this.stats.roanRejected++;
        return;
      }
      case "act":
        if (!c.cmdBucket.take(Date.now())) {
          this.stats.rateLimited++;
          return;
        }
        // 原野房間的攻擊、受擊、倒地由伺服器戰鬥決定；客戶端的動作回報只在村莊（表情動作）有效
        if (this.live.get(p.characterId)?.room.combat) {
          this.stats.actsIgnoredInCombatRoom++;
          return;
        }
        p.applyAct(m.k, m.y, performance.now() / 1000);
        return;
      case "cmd": {
        if (!c.cmdBucket.take(Date.now())) {
          this.stats.rateLimited++;
          return this.sendTo(c, { t: "res", id: m.id, ok: false, err: "rate" });
        }
        const live = this.live.get(p.characterId);
        if (!live) return;
        if (m.k === "pick" || m.k === "move" || m.k === "equip" || m.k === "inv" || m.k === "trade" || m.k === "shop" || m.k === "buy" || m.k === "use" || m.k === "dev_eq" || EQUIP_CMDS.has(m.k) || QUEST_CMDS.has(m.k)) return this.asyncCmd(c, p, live, m.id, m.k, m.p);
        const sys = live.room.systems.find((s) => s.commands.includes(m.k));
        const now = Date.now();
        const r = this.ledger.run(p.characterId, m.id, now, () => {
          if (m.k === "respawn") return this.respawn(p, live);
          // Stage 9.4c：坐下休息（回血在 Room.step 結算；見 protocol.ts）
          if (m.k === "rest") {
            if ((m.p as { on?: unknown } | null | undefined)?.on === true) {
              const fail = p.rest.sit(live.room.clock, { down: p.down, busy: p.cs.busyUntil > live.room.clock || !!p.disp });
              if (fail) return { ok: false, err: fail };
            } else p.rest.stand();
            p.cs.statsDirty = true;
            return { ok: true, data: { on: p.rest.sitting ? 1 : 0 } };
          }
          // Stage 8.8：E2E 測試掛鉤（只有 MP_E2E_HOOKS=1 且資料區是 test）：讓自己立刻倒地，驗證「倒地 → 回村 → 走回原野」流程
          if (m.k === "dev_down") {
            if (!this.opts.e2eHooks || this.store.realm !== "test") return { ok: false, err: "unknown_cmd" };
            if (!live.room.combat) return { ok: false, err: "no_combat_here" };
            if (p.down) return { ok: false, err: "already_down" };
            live.room.combat.forceDown(p, live.room.clock);
            this.stats.e2eForcedDowns++;
            return { ok: true };
          }
          // Stage 9.2：E2E 測試掛鉤（同樣只有 MP_E2E_HOOKS=1 且資料區是 test）：把自己的等級設成指定值（經驗歸 0、生命與魔力依等級回滿），
          // 讓 E2E 用符合地圖等級的角色測垃圾場（Lv.11～20；Lv.1 角色會被打倒，合作經驗一直無法驗證）
          if (m.k === "dev_level") {
            if (!this.opts.e2eHooks || this.store.realm !== "test") return { ok: false, err: "unknown_cmd" };
            const lv = Math.floor(Number((m.p as { lv?: unknown } | null | undefined)?.lv));
            if (!(lv >= 1 && lv <= MAX_LEVEL)) return { ok: false, err: "bad_level" };
            if (p.down) return { ok: false, err: "down" };
            p.cs.level = lv;
            p.cs.exp = 0;
            applyLevelStats(p.cs, true);
            p.cs.progressDirty = true;
            p.cs.statsDirty = true;
            this.pushQuest(p, this.quests.sync(p.characterId, this.questCtx(p, live.room.map)));
            return { ok: true, data: { level: lv, maxHp: p.cs.maxHp } };
          }
          // Stage 9.5：E2E 測試掛鉤（同樣只有 MP_E2E_HOOKS=1 且資料區是 test）：把自己的魔力設成指定值（0～上限），
          // 讓瀏覽器 E2E 測得到「伺服器的魔力不夠時技能鍵變灰」（技能冷卻比回復慢，正常施放耗不完）
          if (m.k === "dev_mp") {
            if (!this.opts.e2eHooks || this.store.realm !== "test") return { ok: false, err: "unknown_cmd" };
            const v = Number((m.p as { mp?: unknown } | null | undefined)?.mp);
            if (!Number.isFinite(v) || v < 0 || v > p.cs.maxMp) return { ok: false, err: "bad_amount" };
            p.cs.mp = v;
            p.cs.statsDirty = true;
            return { ok: true, data: { mp: Math.floor(p.cs.mp), maxMp: p.cs.maxMp } };
          }
          // Stage 9.6 補測：E2E 測試掛鉤（同樣只有 MP_E2E_HOOKS=1 且資料區是 test）：把自己「進行中」任務的一個目標設成 n（0～需要量−1；
          // 不能直接設成完成——完成一定來自真正的事件）。讓瀏覽器 E2E 測得到「打倒最後一隻 → 完成 → 領獎」
          if (m.k === "dev_quest") {
            if (!this.opts.e2eHooks || this.store.realm !== "test") return { ok: false, err: "unknown_cmd" };
            const r = this.quests.devSetProgress(p.characterId, (m.p && typeof m.p === "object" ? m.p : {}) as Record<string, unknown>);
            if (r.ok) this.pushQuest(p, [], true);
            return r;
          }
          // Stage 9.3x：E2E 測試掛鉤（同樣只有 MP_E2E_HOOKS=1 且資料區是 test）：把自己的生命設成指定值（1～上限的整數），
          // 讓瀏覽器 E2E 測得到「生命不滿時喝治療藥水」（不用真的去挨打）。倒地中不能用（不是復活的方法）
          if (m.k === "dev_hp") {
            if (!this.opts.e2eHooks || this.store.realm !== "test") return { ok: false, err: "unknown_cmd" };
            const v = Number((m.p as { hp?: unknown } | null | undefined)?.hp);
            if (!Number.isInteger(v) || v < 1 || v > p.cs.maxHp) return { ok: false, err: "bad_amount" };
            if (p.down) return { ok: false, err: "down" };
            p.cs.hp = v;
            p.cs.statsDirty = true;
            return { ok: true, data: { hp: p.cs.hp, maxHp: p.cs.maxHp } };
          }
          if (m.k === "appearance") return this.changeAppearance(p, live, m.p);
          if (m.k === "atk" || m.k === "sk") return this.combatCmd(p, live, m.k, m.p);
          if (!sys?.onCommand) return { ok: false, err: "unknown_cmd" };
          const out = sys.onCommand(m.k, m.p, { room: live.room, player: p, requestId: m.id, now });
          return out.ok ? { ok: true, data: out.data } : { ok: false, err: out.err };
        });
        this.sendTo(c, { t: "res", id: m.id, ok: r.entry.ok, ...(r.entry.data !== undefined ? { data: r.entry.data } : {}), ...(r.entry.err ? { err: r.entry.err } : {}), ...(r.dup ? { dup: 1 as const } : {}) });
        return;
      }
    }
  }

  private async onHello(c: Conn, m: HelloMsg): Promise<void> {
    if (!protocolOk(m.v)) {
      this.stats.rejectedProtocol++;
      this.sendTo(c, { t: "err", code: "proto", msg: `protocol ${m.v} != ${PROTOCOL_VERSION}，請重新整理頁面` });
      return this.close(c, 4000, "protocol");
    }
    const now = Date.now();
    let rec: CharacterRecord | null = null;
    let token = "";
    let resumed = false;
    const caps: ReadonlySet<string> = new Set(Array.isArray(m.cf) ? m.cf : []);
    const deny = (code: ErrorMsg["code"], msg: string): void => {
      this.stats.authRejected++;
      this.sendTo(c, { t: "err", code, msg });
      this.close(c, 4005, code);
    };
    if (m.auth) {
      // Stage 8.5：帳號登入。憑證錯誤也算進同一 IP 的登入限速（不能用 WebSocket 暴力猜憑證）
      if (!this.auth.ipAllowed(c.ip, now)) return deny("rate", "登入嘗試太頻繁，請稍後再試");
      const sess = await this.auth.verify(m.auth, now);
      if (!sess) return deny("auth", "登入已失效，請重新登入");
      const chars = await this.store.listCharacters(sess.accountId);
      if (m.cid) {
        rec = chars.find((x) => x.id === m.cid) ?? null;
        // 防止冒用：只能進入自己帳號的角色
        if (!rec) return deny("not_your_character", "這個角色不屬於目前登入的帳號");
      } else rec = chars[0] ?? null;
      if (!rec) {
        const gender: Gender = m.gender === "female" ? "female" : "male";
        const created = await this.store.createCharacter(sess.accountId, sanitizeName(m.name, this.nextPid + 1000), gender, parseAppearance(m.ap), now);
        if (!created) return deny("character_limit", "角色數量已達上限");
        rec = created.character;
      }
    } else if (m.resume) {
      rec = await this.store.findByToken(m.resume);
      // 帳號角色不能只靠角色憑證接回（帳號登出、憑證外流時也冒用不了）
      if (rec?.accountId) return deny("auth_required", "請先登入帳號");
      if (rec) token = m.resume;
    }
    if (!rec) {
      if (this.opts.allowGuest === false) return deny("auth_required", "請先登入帳號");
      if (this.live.size >= this.opts.maxPlayers) {
        this.sendTo(c, { t: "err", code: "full", msg: "伺服器人數已滿" });
        return this.close(c, 4003, "full");
      }
      const gender: Gender = m.gender === "female" ? "female" : "male";
      // 外觀只是造型（不影響數值）：用單機版同一個 parseAppearance 驗證，不合法值回到預設
      const created = await this.store.createGuest(sanitizeName(m.name, this.nextPid + 1000), gender, parseAppearance(m.ap), now);
      rec = created.character;
      token = created.token;
    }
    if (c.ws.readyState !== 1) return;
    const lockEpoch = await this.store.acquireLock(rec.id);
    if (!this.live.has(rec.id)) rec = await this.ensureStarterKit(rec, lockEpoch);
    // Stage 9.4c：新進場的角色先算好身上裝備的加成（還在線上的角色沿用原本的；穿、脫、鑑定時會更新）
    const equipBonus0 = this.live.has(rec.id) ? null : await this.equipSvc.refresh(rec.id);
    // Stage 9.6 第 4 段：任務狀態（已經在線上的角色沿用記憶體裡的）
    await this.quests.load(rec.id);
    if (c.ws.readyState !== 1) {
      // 讀取期間連線斷了、角色也不在線上 → 不留在記憶體
      if (!this.live.has(rec.id)) void this.quests.release({ characterId: rec.id, lockEpoch });
      return;
    }
    let live = this.live.get(rec.id);
    if (live) {
      // Stage 8.8 P2R1：同一頁面重連（帶 rg）但這個角色之後已經被別的頁面接手 → 這是舊分頁，拒絕（不搶回）
      if (typeof m.rg === "number" && m.rg !== live.gen) {
        this.stats.staleTabRejected++;
        this.sendTo(c, { t: "err", code: "replaced", msg: "此角色已在其他分頁或裝置登入" });
        this.close(c, 4004, "replaced");
        return;
      }
      // 同一角色已在線上或在保留期間：接回原本的角色
      resumed = true;
      live.gen++;
      this.stats.resumed++;
      if (live.graceTimer) clearTimeout(live.graceTimer);
      live.graceTimer = null;
      const old = live.conn;
      if (old && old !== c) {
        this.stats.replaced++;
        old.player = null;
        this.sendTo(old, { t: "err", code: "replaced", msg: "此角色已在其他裝置登入" });
        this.close(old, 4004, "replaced");
      }
      live.conn = c;
      // 重新連線：清空尚未處理的輸入，客戶端會重送序號大於 ack 的所有輸入（不遺失、不重複）
      live.player.queue.length = 0;
      live.player.nextSeq = live.player.ack + 1;
      live.player.connected = true;
      live.player.needFull = true;
      live.player.lockEpoch = lockEpoch;
    } else {
      // Stage 8.7：jytest 只在 dev＋junkyardTest 都開啟時可以進入；其他情況照存檔地圖（存檔不會是 jytest：測試場景不存位置）
      // Stage 8.7R3／8.8：開發用出生地圖只在伺服器提供那張地圖時有效；存檔在垃圾場而伺服器沒開放 → 村莊
      // Stage 8.8 P2R1：保留時間過後才重新登入 → 沿用離線當下的生命、魔力、冷卻；倒地中離線 → 和按「回村」相同（不能用離線逃避死亡）
      const memo = this.takeAfterGrace(rec.id);
      const devOk = !memo?.down && this.opts.dev && !!m.devMap && this.mapAvailable(m.devMap) && clientCanEnter(caps, m.devMap);
      const map: MapId = memo?.down ? "village" : devOk ? m.devMap! : this.savedMapUsable(rec.map) && clientCanEnter(caps, rec.map) ? rec.map : "village";
      if (!devOk && map !== rec.map && rec.map === "junkyard" && this.savedMapUsable(rec.map)) this.stats.relocatedForClient++;
      // Stage 8.8 Final R1：換成別的地圖時不沿用存檔座標（垃圾場的座標在村莊可能剛好合法 → 出現在奇怪的位置）
      const sp = map !== rec.map ? this.spawnPoint(map, null, null, 0) : this.spawnPoint(map, rec.x, rec.z, rec.yaw);
      const player = new ServerPlayer({ pid: this.nextPid++, characterId: rec.id, name: rec.name, gender: rec.gender, appearance: rec.appearance, x: sp.x, z: sp.z, yaw: sp.yaw, version: rec.version, lockEpoch });
      // 戰鬥狀態從資料庫載入（等級、經驗、金幣）；生命在重新登入時回滿（測試設定）
      player.cs.level = rec.level;
      player.cs.exp = rec.exp;
      player.cs.gold = rec.gold;
      // Stage 9.1：等級上限 20；生命、魔力上限依等級（重新登入回滿，之後 applyAfterGrace 可能還原離線當下的值）
      { const sp9 = sanitizeProgress(rec.level, rec.exp); player.cs.level = sp9.level; player.cs.exp = sp9.exp; }
      // Stage 9.4c：身上的裝備（伺服器從資料庫算；applyLevelStats 會把裝備的生命加進上限）
      player.cs.equip = equipBonus0;
      applyLevelStats(player.cs, true);
      const room = this.pickRoom(map);
      if (memo) this.applyAfterGrace(player, room, memo);
      room.add(player);
      live = { player, room, conn: c, graceTimer: null, gen: 1 };
      this.live.set(rec.id, live);
      player.persistDirty = true;
    }
    const p = live.player;
    p.clientCaps = caps;
    // Stage 8.8 Final R1：舊前端（不支援垃圾場）接回一個正在垃圾場的角色 → 先送回村莊再 welcome（畫面與伺服器地圖一致）
    if (!clientCanEnter(caps, live.room.map)) {
      this.stats.relocatedForClient++;
      const v = this.spawnPoint("village", null, null, 0);
      this.transfer(p, live.room, { map: "village", x: v.x, z: v.z, yaw: v.yaw });
    }
    c.player = p;
    p.send = (msg) => {
      if (live!.conn !== c) return;
      if (msg.t === "snap" && c.ws.bufferedAmount > 512 * 1024) {
        // 對方網路塞住：先跳過，之後補送完整狀態
        this.stats.snapshotsSkippedBackpressure++;
        p.needFull = true;
        return;
      }
      this.sendTo(c, msg);
    };
    this.sendTo(c, {
      t: "welcome",
      v: PROTOCOL_VERSION,
      pid: p.pid,
      cid: rec.id,
      token,
      map: live.room.map,
      room: live.room.key,
      resumed,
      rg: live.gen,
      g: p.gender,
      ap: { ...p.appearance },
      name: p.name,
      realm: this.store.realm,
      acct: rec.accountId ? 1 : 0,
      tick: live.room.tick,
      st: now,
      e: p.epoch,
      ack: p.ack,
      me: p.me(),
      cfg: { step: STEP, tickHz: TICK_HZ, snapHz: SNAPSHOT_HZ, speed: MOVE_SPEED, graceMs: this.opts.graceMs },
      // Stage 8.7R2：重連／重新整理後還在冷卻中的技能（冷卻結束的伺服器時間 ms）；沒有冷卻中的技能時是 {}
      cds: cooldownsWire(p.cs, live.room.clock, Date.now()),
      // Stage 8.8：伺服器版本資訊（前端比對前後端版本）
      build: this.build,
    });
    p.cs.statsDirty = true;
    void this.sendInventory(p);
    // Stage 9.6 第 4 段：接下現在可以接的任務（新角色的第一個主線），並把狀態送給支援的前端（進線、重連都送一次）
    const questNotes = this.quests.sync(p.characterId, this.questCtx(p, live.room.map));
    this.pushQuest(p, questNotes, true);
    this.log(`${resumed ? "resume" : "join"} pid=${p.pid} ${p.name} room=${live.room.key}`);
  }

  private onClose(c: Conn): void {
    const p = c.player;
    if (!p) return;
    const live = this.live.get(p.characterId);
    if (!live || live.conn !== c) return;
    live.conn = null;
    p.connected = false;
    this.cancelTrades(p.characterId, "disconnected");
    p.disconnectedAt = Date.now();
    void this.persist(live);
    live.graceTimer = setTimeout(() => {
      // 保留時間到：角色離開房間（位置已存檔，下次用憑證登入從存檔位置出生）
      this.stats.graceExpired++;
      this.rememberAfterGrace(p, live.room);
      live.room.remove(p.pid);
      this.live.delete(p.characterId);
      this.equipSvc.forget(p.characterId);
      void this.persist(live, true);
      this.trackQuestSave(this.quests.release(p));
    }, this.opts.graceMs);
    this.log(`disconnect pid=${p.pid} (grace ${this.opts.graceMs} ms)`);
  }

  // ---------------- Stage 8.7：慢 tick 追蹤（8.6R 的 245 ms 偶發延遲） ----------------
  /** 超過 SLOW_TICK_MS 的 tick：各階段耗時、當時人數、前後 1 秒內的 GC（最近 20 筆） */
  readonly slowTicks: { at: number; ms: number; stepMs: number; broadcastMs: number; rooms: { key: string; ms: number; players: number; monsters: number }[]; players: number; gapMs: number; gcMs: number; gc: { kind: number; ms: number }[] }[] = [];
  /** 最近的 GC（PerformanceObserver；時間、種類、耗時） */
  private readonly gcLog: { at: number; kind: number; ms: number }[] = [];
  private gcObs: PerformanceObserver | null = null;
  private loopDelay: IntervalHistogram | null = null;
  private startPerfWatch(): void {
    try {
      this.gcObs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          this.gcLog.push({ at: performance.timeOrigin + e.startTime, kind: (e as unknown as { detail?: { kind?: number } }).detail?.kind ?? 0, ms: +e.duration.toFixed(2) });
          if (this.gcLog.length > 200) this.gcLog.shift();
        }
      });
      this.gcObs.observe({ entryTypes: ["gc"] });
    } catch {
      this.gcObs = null;
    }
    try {
      this.loopDelay = monitorEventLoopDelay({ resolution: 10 });
      this.loopDelay.enable();
    } catch {
      this.loopDelay = null;
    }
  }
  private noteSlowTick(t0: number, ms: number, stepMs: number, broadcastMs: number, roomMs: { key: string; ms: number; players: number; monsters: number }[], gapMs: number): void {
    const at = performance.timeOrigin + t0;
    const gc = this.gcLog.filter((g) => g.at >= at - 1000 && g.at <= at + ms + 50).map((g) => ({ kind: g.kind, ms: g.ms }));
    this.slowTicks.push({ at: Math.round(at), ms: +ms.toFixed(1), stepMs: +stepMs.toFixed(1), broadcastMs: +broadcastMs.toFixed(1), rooms: roomMs.filter((r) => r.ms >= 1), players: this.live.size, gapMs: +gapMs.toFixed(1), gcMs: +gc.reduce((a, g) => a + g.ms, 0).toFixed(1), gc });
    if (this.slowTicks.length > 20) this.slowTicks.shift();
    this.stats.slowTicks++;
  }

  // ---------------- tick ----------------
  private tick(): void {
    const t0 = performance.now();
    const gapMs = t0 - this.lastTick;
    const dt = Math.min(0.25, (t0 - this.lastTick) / 1000);
    this.lastTick = t0;
    const now = Date.now();
    const roomMs: { key: string; ms: number; players: number; monsters: number }[] = [];
    // Stage 9.6 第 4 段：任務進度有變化就寫回（和經驗一樣立刻存；同一個角色的寫入在 QuestService 裡依序執行）
    if (!this.stopping) for (const l of this.live.values()) if (this.quests.isDirty(l.player.characterId)) this.trackQuestSave(this.quests.flush(l.player));
    for (const room of this.rooms.values()) {
      const r0 = performance.now();
      const transfers = room.step(dt, now);
      roomMs.push({ key: room.key, ms: +(performance.now() - r0).toFixed(2), players: room.size, monsters: room.combat?.monsters.length ?? 0 });
      for (const tr of transfers) this.transfer(tr.player, room, tr.to);
      if (!room.combat) continue;
      for (const p of [...room.players()]) {
        const live = this.live.get(p.characterId);
        if (!live) continue;
        // 經驗、等級：擊殺結算後立即存檔（伺服器重啟不會遺失）
        if (p.cs.progressDirty) void this.persist(live, false, true);
        // 倒地太久：自動送回星芽村（測試設定 30 秒）
        if (p.down && room.clock - p.cs.downAt >= COMBAT_TEST_RULES.autoRespawnSeconds) {
          this.stats.autoRespawns++;
          this.respawn(p, live);
        }
      }
    }
    const b0 = performance.now();
    for (const room of this.rooms.values()) room.broadcast(now);
    const b1 = performance.now();
    const ms = b1 - t0;
    if (ms >= SLOW_TICK_MS) this.noteSlowTick(t0, ms, b0 - t0, b1 - b0, roomMs, gapMs);
    this.stats.ticks++;
    this.stats.tickMsSum += ms;
    this.stats.tickMsMax = Math.max(this.stats.tickMsMax, ms);
    this.tickWindow.push(ms);
    if (this.tickWindow.length > TICK_HZ * 5) this.tickWindow.shift();
    if (now - this.rate.at >= 1000) {
      const s = (now - this.rate.at) / 1000;
      this.rate.perSec = { bytesIn: Math.round(this.rate.bytesIn / s), bytesOut: Math.round(this.rate.bytesOut / s), msgsIn: Math.round(this.rate.msgsIn / s), msgsOut: Math.round(this.rate.msgsOut / s) };
      this.rate.bytesIn = this.rate.bytesOut = this.rate.msgsIn = this.rate.msgsOut = 0;
      this.rate.at = now;
      for (const o of this.trades.expire(now)) this.tradeNotify(o, "cancel", "expired");
    }
  }

  /** 伺服器決定的換地圖：離開舊房間 → 放到目的地 → 通知客戶端（地圖世代 +1，舊輸入作廢） */
  /** Stage 8.8：這台伺服器有沒有提供這張地圖 */
  mapAvailable(map: MapId): boolean {
    if (map === "village" || map === "starsprout") return true;
    if (map === "jytest") return !!this.opts.dev && !!this.opts.junkyardTest;
    return !!this.jyOfficial && (!!this.opts.junkyardOpen || (!!this.opts.dev && !!this.opts.junkyardTest));
  }
  /** 存檔裡的地圖能不能直接使用（垃圾場只有開放時才算；jytest 不存檔） */
  private savedMapUsable(map: MapId): boolean {
    return map === "village" || map === "starsprout" || (map === "junkyard" && !!this.opts.junkyardOpen && !!this.jyOfficial);
  }
  /** 位置、經驗是否寫入存檔 */
  private persistentMap(map: MapId): boolean {
    return map === "village" || map === "starsprout" || (map === "junkyard" && !!this.opts.junkyardOpen);
  }

  private transfer(p: ServerPlayer, from: Room, to: { map: MapId; x: number; z: number; yaw: number }): void {
    const live = this.live.get(p.characterId);
    if (!live) return;
    if (!this.mapAvailable(to.map)) {
      // 伺服器沒有提供目的地地圖（例如未開放的垃圾場）：不傳送
      this.stats.transfersRefused++;
      return;
    }
    if (!clientCanEnter(p.clientCaps, to.map)) {
      // Stage 8.8 Final R1：前端不支援目的地地圖（舊 RC2 前端走進原野北端傳送門）：不傳送
      this.stats.transfersRefused++;
      this.stats.transfersRefusedClient++;
      return;
    }
    from.remove(p.pid);
    this.cancelTrades(p.characterId, "map_changed");
    p.noteAudit("transfer", `→ ${to.map}`);
    p.disp = null;
    p.queue.length = 0;
    p.epoch++;
    p.nextSeq = p.ack + 1;
    const sp = this.spawnPoint(to.map, to.x, to.z, to.yaw);
    p.state.x = sp.x;
    p.state.z = sp.z;
    p.state.yaw = sp.yaw;
    p.state.speed = 0;
    const room = this.pickRoom(to.map);
    // Stage 8.7R2：冷卻、施放中、倒地時間換成新房間的時鐘（剩餘時間不變）
    rebaseCombatClock(p.cs, room.clock - from.clock);
    p.rest.reset();
    room.add(p);
    live.room = room;
    // Stage 9.6 第 4 段：「到達地圖」的任務目標
    this.pushQuest(p, this.quests.sync(p.characterId, this.questCtx(p, to.map)));
    p.persistDirty = true;
    this.stats.transfers++;
    p.send({ t: "map", map: room.map, room: room.key, e: p.epoch, ack: p.ack, me: p.me(), cds: cooldownsWire(p.cs, room.clock, Date.now()) });
    void this.persist(live);
  }

  /** 倒地後回星芽村星願之泉（只有倒地中可以使用；Stage 8.2 起倒地由伺服器戰鬥判定） */
  private respawn(p: ServerPlayer, live: Live): { ok: boolean; data?: unknown; err?: string } {
    if (!p.down) return { ok: false, err: "not_down" };
    p.cs.hp = p.cs.maxHp;
    p.cs.statsDirty = true;
    p.cs.busyUntil = 0;
    this.respawnCount = (this.respawnCount + 1) % RESPAWN_SLOTS.length;
    const slot = RESPAWN_SLOTS[this.respawnCount]!;
    p.down = false;
    p.disp = null;
    // Stage 8.7：測試場景裡倒地 → 在場景出生點復活（不送回村莊，測試可以連續進行）
    // jytest（80 m 測試平地）在場景內復活；其他地圖（含垃圾場）一律回星芽村（Stage 8.8：死亡回村）
    if (live.room.map === "jytest") {
      this.transfer(p, live.room, { map: "jytest", x: NaN, z: NaN, yaw: 0 });
      return { ok: true, data: { map: "jytest" } };
    }
    this.transfer(p, live.room, { map: "village", x: slot.x, z: slot.z, yaw: slot.yaw });
    return { ok: true, data: { map: "village" } };
  }
  private respawnCount = 0;

  // ---------------- Stage 8.8 P2R1：離線超過保留時間後重新登入，不能變成回血、重置冷卻、逃避死亡的方法 ----------------
  /**
   * 保留時間到期時記下生命、魔力、冷卻、是否倒地（只在記憶體，預設 30 分鐘；伺服器重新啟動會清掉）。
   * 以前：重新登入一律滿血、冷卻歸零；倒地中離線再登入會回到倒地的位置、滿血（等於不用回村就復活）。
   * 正式規則（死亡懲罰、HP／MP 是否保留）仍由企劃決定；這裡只保證「離線再登入」和「一直在線」結果相同。
   */
  private readonly afterGrace = new Map<string, { at: number; hp: number; mp: number; down: boolean; cds: [string, number][] }>();
  private rememberAfterGrace(p: ServerPlayer, room: Room): void {
    const now = Date.now();
    const cds: [string, number][] = [];
    for (const [k, v] of p.cs.cds) if (v > room.clock) cds.push([k, Math.round(now + (v - room.clock) * 1000)]);
    this.afterGrace.set(p.characterId, { at: now, hp: p.cs.hp, mp: p.cs.mp, down: p.down, cds });
    // 過期清理（上限 5000 筆，避免長時間累積）
    const ttl = (this.opts.afterGraceMs ?? 30 * 60 * 1000);
    for (const [k, v] of this.afterGrace) if (now - v.at > ttl || this.afterGrace.size > 5000) this.afterGrace.delete(k);
    else break;
  }
  private takeAfterGrace(cid: string): { hp: number; mp: number; down: boolean; cds: [string, number][] } | null {
    const v = this.afterGrace.get(cid);
    if (!v) return null;
    this.afterGrace.delete(cid);
    if (Date.now() - v.at > (this.opts.afterGraceMs ?? 30 * 60 * 1000)) return null;
    this.stats.afterGraceRestored++;
    return v;
  }
  private applyAfterGrace(player: ServerPlayer, room: Room, memo: { hp: number; mp: number; down: boolean; cds: [string, number][] }): void {
    const now = Date.now();
    for (const [k, end] of memo.cds) if (end > now) player.cs.cds.set(k, room.clock + (end - now) / 1000);
    player.cs.mp = Math.max(0, Math.min(memo.mp, player.cs.maxMp));
    // 倒地中離線：和按「回村」相同（村莊出生點、生命回滿，與 respawn() 一致）
    if (memo.down) {
      this.stats.afterGraceDownToVillage++;
      player.cs.hp = player.cs.maxHp;
    } else player.cs.hp = Math.max(1, Math.min(memo.hp, player.cs.maxHp));
    player.cs.statsDirty = true;
  }

  /** 換外觀（髮型、髮色、武器）：只是造型，驗證後存檔並通知同房間玩家 */
  private changeAppearance(p: ServerPlayer, live: Live, payload: unknown): { ok: boolean; data?: unknown; err?: string } {
    if (!payload || typeof payload !== "object" || JSON.stringify(payload).length > 200) return { ok: false, err: "bad_appearance" };
    // 武器由裝備決定（Stage 8.2）：換外觀不能直接換武器
    p.appearance = { ...parseAppearance(payload), weapon: p.appearance.weapon };
    live.room.metaChanged(p);
    const pr = this.store.saveAppearance(p.characterId, p.lockEpoch, p.appearance).then(() => {}, () => void this.stats.persistConflict++);
    this.inflight.add(pr);
    void pr.finally(() => this.inflight.delete(pr));
    return { ok: true, data: { ap: p.appearance } };
  }

  // ---------------- 存檔 ----------------
  private persist(live: Live, force = false, progressOnly = false): Promise<void> {
    if (this.stopping) return Promise.resolve();
    // Stage 8.7／8.8：測試場景（jytest；未開放時的 junkyard）的位置、經驗不寫入存檔
    if (!this.persistentMap(live.room.map)) {
      live.player.cs.progressDirty = false;
      return Promise.resolve();
    }
    const pr = (progressOnly ? this.saveProgress(live.player) : this.persistNow(live, force)).catch((e: unknown) => this.log(`persist error: ${String(e)}`));
    this.inflight.add(pr);
    void pr.finally(() => this.inflight.delete(pr));
    return pr;
  }

  private async saveProgress(p: ServerPlayer): Promise<void> {
    if (!p.cs.progressDirty) return;
    p.cs.progressDirty = false;
    const ok = await this.store.saveProgress(p.characterId, p.lockEpoch, p.cs.level, p.cs.exp);
    if (ok) this.stats.progressSaved++;
    else this.stats.persistConflict++;
  }

  private async persistNow(live: Live, force = false): Promise<void> {
    const p = live.player;
    await this.saveProgress(p);
    if (!p.persistDirty && !force) return;
    p.persistDirty = false;
    // Stage 8.8 P2R1：倒地中存檔（離線到期、伺服器關閉）→ 存成村莊出生點（和按「回村」相同；伺服器重新啟動後也不能從倒地處滿血復活）
    const vs = p.down && live.room.map !== "jytest" ? this.spawnPoint("village", null, null, 0) : null;
    const patch = vs ? { map: "village" as MapId, x: vs.x, z: vs.z, yaw: vs.yaw } : { map: live.room.map, x: p.x, z: p.z, yaw: p.yaw };
    let r = await this.store.savePosition(p.characterId, p.version, p.lockEpoch, patch, Date.now());
    if (!r.ok && r.reason === "conflict") {
      // 版本被本角色自己的其他寫入（外觀、裝備、經驗）推進：工作階段鎖仍是自己的 → 採用最新版本重試一次
      const cur = await this.store.get(p.characterId);
      if (cur && cur.lockEpoch === p.lockEpoch) {
        p.version = cur.version;
        r = await this.store.savePosition(p.characterId, p.version, p.lockEpoch, patch, Date.now());
      }
    }
    if (r.ok) {
      p.version = r.version;
      this.stats.persistOk++;
    } else {
      this.stats.persistConflict++;
      this.log(`persist rejected pid=${p.pid}: ${r.reason}`);
    }
  }

  private async persistAll(force: boolean): Promise<void> {
    for (const l of this.live.values()) await this.persist(l, force);
  }

  // ---------------- Stage 8.2：戰鬥、背包、掉落 ----------------
  /** 新角色的測試起始裝備：金幣＋練習短劍＋練習法杖（requestId 固定 → 重複登入不會重複發放） */
  private async ensureStarterKit(rec: CharacterRecord, lockEpoch: number): Promise<CharacterRecord> {
    const cid = rec.id;
    const g = await this.store.changeGold(cid, `starter-gold-${cid}`, STARTER_KIT_TEST.gold, "starter_kit_test");
    if (g.ok && !g.dup) this.stats.starterKits++;
    const granted: Record<string, string> = {};
    for (const it of STARTER_KIT_TEST.items) {
      const r = await this.store.grantItem(cid, `starter-${it}-${cid}`, it, 1);
      if (r.ok && r.item) granted[it] = r.item.uid;
    }
    if (!rec.equipment.weapon) {
      const want = rec.appearance.weapon === "staff" ? "test_novice_staff" : "test_novice_sword";
      const items = await this.store.listItems(cid);
      const uid = granted[want] ?? items.find((i) => i.defId === want && i.location === "bag")?.uid;
      if (uid) await this.store.equip(cid, lockEpoch, "weapon", uid);
    }
    return (await this.store.get(cid)) ?? rec;
  }

  private combatCmd(p: ServerPlayer, live: Live, k: "atk" | "sk", payload: unknown): { ok: boolean; data?: unknown; err?: string } {
    const cb = live.room.combat;
    if (!cb) return { ok: false, err: "no_combat_here" };
    const o = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
    const t = Number.isInteger(o.t) ? (o.t as number) : 0;
    if (k === "atk") {
      const r = cb.attack(p, t, live.room.clock);
      return r.ok ? { ok: true, data: { c: r.castId } } : { ok: false, err: r.err, ...("why" in r && r.why ? { data: { why: r.why } } : {}) };
    }
    const sid = typeof o.s === "string" && o.s.length <= 32 ? o.s : "";
    const y = Number.isInteger(o.y) && Math.abs(o.y as number) <= 3142 ? (o.y as number) : null;
    // Stage 8.6 指定目標：t＝怪物編號、tp＝玩家編號（兩者只能有一個；格式錯誤視為非法目標）
    const tp = o.tp === undefined ? 0 : Number.isInteger(o.tp) && (o.tp as number) > 0 && (o.tp as number) < 1e9 ? (o.tp as number) : -1;
    // A 規格的代碼：目標格式錯誤、同時指定怪物與玩家＝invalid_target（細部原因放 data.why）
    if (tp < 0) return { ok: false, err: "invalid_target", data: { why: "bad_target_format" } };
    if (tp && t) return { ok: false, err: "invalid_target", data: { why: "both_targets" } };
    cb.allowUntargetedSkills = this.opts.allowUntargetedSkills === true;
    const r = cb.skill(p, sid, { nid: t, pid: tp }, y, live.room.clock);
    if (r.ok) return { ok: true, data: { c: r.castId, hits: r.hits, dur: Math.round(r.duration * 1000) } };
    // Stage 8.7R2：skill_cooldown 帶冷卻結束的伺服器時間（ms，與 cast.st 同一個時鐘）
    const until = "cdUntil" in r && typeof r.cdUntil === "number" ? Math.round(Date.now() + (r.cdUntil - live.room.clock) * 1000) : undefined;
    const data = { ...(r.why ? { why: r.why } : {}), ...(until !== undefined ? { until, s: sid } : {}) };
    return { ok: false, err: r.err, ...(Object.keys(data).length ? { data } : {}) };
  }

  private asyncCmd(c: Conn, p: ServerPlayer, live: Live, id: string, k: string, payload: unknown): void {
    if (typeof id !== "string" || id.length > 64) return;
    const key = `${p.characterId}|${id}`;
    let pr = this.asyncLedger.get(key);
    const dup = !!pr;
    if (!pr) {
      pr = this.runAsyncCmd(p, live, id, k, payload).catch((e: unknown) => ({ ok: false, err: `error:${String(e)}` }));
      this.asyncLedger.set(key, pr);
      if (this.asyncLedger.size > 5000) this.asyncLedger.delete(this.asyncLedger.keys().next().value!);
    }
    const tr = pr.then((r) => {
      this.sendTo(c, { t: "res", id, ok: r.ok, ...(r.data !== undefined ? { data: r.data } : {}), ...(r.err ? { err: r.err } : {}), ...(dup ? { dup: 1 as const } : {}) });
    });
    const done = tr.then(() => {});
    this.inflight.add(done);
    void done.finally(() => this.inflight.delete(done));
  }

  private async runAsyncCmd(p: ServerPlayer, live: Live, id: string, k: string, payload: unknown): Promise<{ ok: boolean; data?: unknown; err?: string }> {
    const o = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
    if (k === "inv") {
      await this.sendInventory(p);
      return { ok: true };
    }
    // Stage 9.4c 補測：E2E 測試掛鉤（和 dev_down／dev_level 一樣只有 MP_E2E_HOOKS=1 且資料區是 test；正式伺服器回 unknown_cmd）。
    // 讓瀏覽器 E2E 測得到「鑑定／出售」「地上的裝備撿取」「裝備背包滿了」「打倒怪物掉裝備」，不必等 3% 的掉落率、也不必先賺金幣：
    //   gold  { n }            給金幣（冪等，帳目種類 e2e）——鑑定費用
    //   drop  { d, dx?, dz? }  在自己旁邊放一件裝備掉落物（歸自己；撿取走正常的 pick 指令）
    //   fill  { d, n }         直接放 n 件未鑑定裝備進背包（走 grantEquip；滿了就停）
    //   force {}               這個房間下一隻被打倒的怪物一定掉裝備（掉哪一件照舊用亂數）
    if (k === "dev_eq") {
      if (!this.opts.e2eHooks || this.store.realm !== "test") return { ok: false, err: "unknown_cmd" };
      const cfg = loadCombatData().equip;
      const op = o.op;
      if (op === "gold") {
        const n = Math.floor(Number(o.n));
        if (!(n >= 1 && n <= 100000)) return { ok: false, err: "bad_amount" };
        const g = await this.store.changeGold(p.characterId, `dev-eq-${id}`, n, "e2e");
        if (!g.ok) return { ok: false, err: g.err };
        p.cs.gold = g.balance;
        p.cs.statsDirty = true;
        await this.sendInventory(p);
        return { ok: true, data: { gold: g.balance } };
      }
      const defId = typeof o.d === "string" ? o.d : "";
      if (op === "drop") {
        if (!live.room.combat) return { ok: false, err: "no_combat_here" };
        if (!live.room.combat.equipDrops) return { ok: false, err: "equip_drops_off" };
        if (!findEquipDef(cfg, defId)) return { ok: false, err: "bad_def" };
        const off = (v: unknown, d: number): number => (Number.isFinite(Number(v)) ? Math.max(-5, Math.min(5, Number(v))) : d);
        return { ok: true, data: live.room.combat.e2eDropEquip(p, defId, off(o.dx, 2.2), off(o.dz, 0)) };
      }
      if (op === "fill") {
        if (!findEquipDef(cfg, defId)) return { ok: false, err: "bad_def" };
        const n = Math.floor(Number(o.n));
        if (!(n >= 1 && n <= cfg.bagSize)) return { ok: false, err: "bad_amount" };
        let granted = 0;
        let full = false;
        for (let i = 0; i < n; i++) {
          const g = await this.store.grantEquip(p.characterId, `dev-eq-${id}-${i}`, defId, cfg.bagSize, "e2e");
          if (!g.ok) {
            if (g.err !== "bag_full") return { ok: false, err: g.err };
            full = true;
            break;
          }
          granted++;
        }
        await this.sendInventory(p);
        return { ok: true, data: { granted, full } };
      }
      if (op === "force") {
        if (!live.room.combat) return { ok: false, err: "no_combat_here" };
        if (!live.room.combat.equipDrops) return { ok: false, err: "equip_drops_off" };
        live.room.combat.e2eForceEquipDrop = true;
        return { ok: true };
      }
      return { ok: false, err: "bad_op" };
    }
    if (k === "pick") {
      const cb = live.room.combat;
      if (!cb) return { ok: false, err: "no_combat_here" };
      if (typeof o.u !== "string" || o.u.length > 40) return { ok: false, err: "bad_request" };
      const r = await cb.pick(p, o.u);
      return r.ok ? { ok: true, data: { i: r.defId, n: r.qty, ...(r.gold !== undefined ? { gold: r.gold } : {}), ...(r.item ? { uid: r.item.uid } : {}) } } : { ok: false, err: r.err };
    }
    if (k === "move") {
      // 倉庫存取（測試）：只在星芽村
      if (live.room.map !== "village") return { ok: false, err: "storage_village_only" };
      if (typeof o.u !== "string" || (o.to !== "bag" && o.to !== "storage") || !Number.isInteger(o.v)) return { ok: false, err: "bad_request" };
      const cur = await this.store.get(p.characterId);
      if (cur && Object.values(cur.equipment).includes(o.u) && o.to === "storage") return { ok: false, err: "equipped" };
      const r = await this.store.moveItem(p.characterId, `mv-${id}`, o.u, o.to, o.v as number);
      await this.sendInventory(p);
      return r.ok ? { ok: true, data: { uid: o.u, to: o.to } } : { ok: false, err: r.err };
    }
    if (k === "equip") {
      const slot = typeof o.slot === "string" && (EQUIP_SLOTS as readonly string[]).includes(o.slot) ? o.slot : null;
      if (!slot) return { ok: false, err: "bad_slot" };
      const uid = typeof o.u === "string" ? o.u : null;
      if (p.down || p.cs.busyUntil > live.room.clock) return { ok: false, err: "busy" };
      let kind: "sword" | "staff" | null = null;
      if (uid) {
        const it = (await this.store.listItems(p.characterId)).find((i) => i.uid === uid);
        if (!it || it.location !== "bag") return { ok: false, err: "not_in_bag" };
        // Stage 9.4c：正式裝備只能用 eqwear 穿（那裡會檢查等級、武器種類、欄位）；這個舊指令只給測試武器用
        if (it.attrs?.eq === 1) return { ok: false, err: "use_eqwear" };
        if (slot === "weapon") {
          kind = WEAPON_ITEMS_TEST[it.defId] ?? null;
          if (!kind) return { ok: false, err: "not_weapon" };
        }
      }
      const ok = await this.store.equip(p.characterId, p.lockEpoch, slot, uid);
      if (!ok) return { ok: false, err: "equip_failed" };
      if (kind && kind !== p.appearance.weapon) {
        p.appearance = { ...p.appearance, weapon: kind };
        live.room.metaChanged(p);
        await this.store.saveAppearance(p.characterId, p.lockEpoch, p.appearance);
      }
      await this.sendInventory(p);
      return { ok: true, data: { slot, uid, weapon: p.appearance.weapon } };
    }
    if (k === "trade") return this.tradeCmd(p, live, o);
    // Stage 9.3：NPC 商店與藥水（見 shop.ts）
    if (k === "shop") return this.shop.catalog();
    if (k === "buy") {
      const r = await this.shop.buy(p, live.room.map, id, o);
      if (r.ok) await this.sendInventory(p);
      // Stage 9.6 第 4 段：任務「在星願商會買藥水」（重送的不再算）
      if (r.ok && !r.dup) this.pushQuest(p, this.quests.bought(p.characterId, Number((r.data as { n?: unknown } | undefined)?.n) || 0));
      return r;
    }
    if (k === "use") {
      const r = await this.shop.use(p, id, o, Date.now());
      if (r.ok) await this.sendInventory(p);
      return r;
    }
    // Stage 9.4c：裝備（見 equip.ts）。穿、脫在出手中不能做（和舊的 equip 指令相同）
    if (EQUIP_CMDS.has(k)) {
      const sv = this.equipSvc;
      if ((k === "eqwear" || k === "eqoff") && p.cs.busyUntil > live.room.clock) return { ok: false, err: "busy" };
      const r = k === "eqshop" ? await sv.catalog(p) : k === "eqbuy" ? await sv.buy(p, live.room.map, id, o) : k === "eqappr" ? await sv.appraise(p, live.room.map, id, o) : k === "eqsell" ? await sv.sell(p, live.room.map, id, o) : k === "eqwear" ? await sv.wear(p, o) : await sv.takeOff(p, o);
      // 穿、脫、鑑定之後：更新戰鬥用的加成與生命上限
      if (r.ok && (k === "eqwear" || k === "eqoff" || k === "eqappr")) applyEquipBonus(p.cs, sv.cachedBonus(p.characterId));
      if (r.ok && k !== "eqshop") await this.sendInventory(p);
      // Stage 9.6 第 4 段：任務「穿著 N 件裝備」
      if (r.ok && (k === "eqwear" || k === "eqoff")) this.pushQuest(p, this.quests.sync(p.characterId, this.questCtx(p, live.room.map)));
      return r;
    }
    // Stage 9.6 第 4 段：任務（見 quest.ts）
    if (QUEST_CMDS.has(k)) return this.questCmd(p, k, o);
    return { ok: false, err: "unknown_cmd" };
  }

  // ---------------- Stage 9.6 第 4 段：任務 ----------------
  /** 任務的狀態型目標要看的東西：等級、身上穿著幾件、所在地圖（都是伺服器自己的狀態） */
  private questCtx(p: ServerPlayer, map: MapId): QuestContext {
    return { level: p.cs.level, worn: this.equipSvc.wornCount(p.characterId), map };
  }

  /** 把任務狀態送給本人（只送給 hello.cf 帶 quest 的前端；always＝沒有變化也送，進線與重連用） */
  private pushQuest(p: ServerPlayer, notes: readonly QuestNote[], always = false): void {
    if (!this.quests.enabled || !p.clientCaps.has("quest") || (!always && notes.length === 0)) return;
    p.send({ t: "quest", q: this.quests.wire(p.characterId), ...(notes.length ? { ev: [...notes] } : {}) });
  }

  private trackQuestSave(pr: Promise<void>): void {
    const done = pr.catch((e: unknown) => this.log(`quest save error: ${String(e)}`));
    this.inflight.add(done);
    void done.finally(() => this.inflight.delete(done));
  }

  private async questCmd(p: ServerPlayer, k: string, o: Record<string, unknown>): Promise<{ ok: boolean; data?: unknown; err?: string }> {
    const live = this.live.get(p.characterId);
    if (!live) return { ok: false, err: "offline" };
    if (k === "quest") return { ok: true, data: { on: this.quests.enabled ? 1 : 0, q: this.quests.wire(p.characterId) } };
    if (k === "qtalk") {
      const r = this.quests.talk(p, live.room.map, o);
      if (r.notes) this.pushQuest(p, r.notes);
      return { ok: r.ok, ...(r.data !== undefined ? { data: r.data } : {}), ...(r.err ? { err: r.err } : {}) };
    }
    // qclaim：測試場景（經驗不存檔的地圖）不能領——獎勵的經驗會存不進去
    if (!this.persistentMap(live.room.map)) return { ok: false, err: "not_here" };
    const r = await this.quests.claim(p, o, () => this.questCtx(p, this.live.get(p.characterId)?.room.map ?? live.room.map));
    const notes = [...(r.notes ?? [])];
    let data = r.data as Record<string, unknown> | undefined;
    if (r.ok && r.exp) {
      // 經驗：資料層成功之後才加（和打倒怪物時相同：升級 → 上限提升並回滿，倒地中只提升上限）
      const prog = { level: p.cs.level, exp: p.cs.exp };
      const ups = gainExp(prog, r.exp);
      p.cs.level = prog.level;
      p.cs.exp = prog.exp;
      if (ups > 0) applyLevelStats(p.cs, !p.down);
      p.cs.progressDirty = true;
      p.cs.statsDirty = true;
      const cur = this.live.get(p.characterId);
      // 村莊沒有戰鬥迴圈在看 progressDirty → 這裡直接存
      if (cur) void this.persist(cur, false, true);
      // 升級之後可能有新的任務可以接（等級門檻）
      notes.push(...this.quests.sync(p.characterId, this.questCtx(p, cur?.room.map ?? live.room.map)));
      data = { ...data, lv: p.cs.level, ups };
    }
    if (r.ok) {
      await this.sendInventory(p);
      this.pushQuest(p, notes, true);
    }
    return { ok: r.ok, ...(data !== undefined ? { data } : {}), ...(r.err ? { err: r.err } : {}) };
  }

  // ---------------- Stage 8.5 交易（伺服器資料介面；尚無正式交易畫面） ----------------
  private tradeCmd(p: ServerPlayer, live: Live, o: Record<string, unknown>): Promise<{ ok: boolean; data?: unknown; err?: string }> | { ok: boolean; data?: unknown; err?: string } {
    const op = o.op;
    if (op === "offer") {
      const to = Number.isInteger(o.to) ? live.room.get(o.to as number) : undefined;
      if (!to || to === p || !to.connected) return { ok: false, err: "no_target" };
      if (p.down || to.down) return { ok: false, err: "down" };
      if (Math.hypot(to.x - p.x, to.z - p.z) > TRADE_TEST.maxDistance) return { ok: false, err: "too_far" };
      const side = parseSide(o);
      if (!side) return { ok: false, err: "bad_request" };
      const { offer, replaced } = this.trades.offer({ fromCid: p.characterId, fromPid: p.pid, toCid: to.characterId, toPid: to.pid, room: live.room.key, give: { characterId: p.characterId, ...side } }, Date.now());
      if (replaced) this.tradeNotify(replaced, "cancel", "replaced");
      return this.store.listItems(p.characterId).then((items) => {
        const mine = new Map(items.map((i) => [i.uid, i]));
        to.send({ t: "trade", ev: "offer", tid: offer.tid, from: p.pid, name: p.name, gold: side.gold, items: side.items.map((x) => ({ uid: x.uid, defId: mine.get(x.uid)?.defId ?? "?", qty: mine.get(x.uid)?.qty ?? 0, version: x.version })) });
        return { ok: true, data: { tid: offer.tid } };
      });
    }
    const tid = typeof o.tid === "string" && o.tid.length <= 40 ? o.tid : "";
    if (op === "cancel") {
      const offer = this.trades.get(tid);
      if (!offer || (offer.fromCid !== p.characterId && offer.toCid !== p.characterId)) return { ok: false, err: "no_trade" };
      if (offer.settling) return { ok: false, err: "settling" };
      this.trades.remove(offer);
      this.trades.stats.cancelled++;
      this.tradeNotify(offer, "cancel", "cancelled");
      return { ok: true };
    }
    if (op === "accept") {
      const offer = this.trades.get(tid);
      if (!offer) {
        const fin = this.trades.finished(tid);
        if (fin) return fin.ok ? { ok: true, data: { tid, moved: fin.moved, dup: 1 } } : { ok: false, err: fin.err };
        return { ok: false, err: "no_trade" };
      }
      if (offer.toCid !== p.characterId) return { ok: false, err: "not_your_trade" };
      const from = this.live.get(offer.fromCid)?.player;
      if (!from || !from.connected || this.live.get(offer.fromCid)?.room !== live.room) return { ok: false, err: "partner_gone" };
      if (p.down || from.down) return { ok: false, err: "down" };
      if (Math.hypot(from.x - p.x, from.z - p.z) > TRADE_TEST.maxDistance) return { ok: false, err: "too_far" };
      const side = parseSide(o);
      if (!side) return { ok: false, err: "bad_request" };
      return this.trades.accept(offer, { characterId: p.characterId, ...side }).then(async (r) => {
        if (!r.dupAccept) {
          await Promise.all([this.sendInventory(p), this.sendInventory(from)]);
          this.tradeNotify(offer, r.ok ? "done" : "cancel", r.ok ? undefined : r.err);
        }
        return r.ok ? { ok: true, data: { tid, moved: r.moved, ...(r.dup ? { dup: 1 } : {}) } } : { ok: false, err: r.err };
      });
    }
    return { ok: false, err: "bad_request" };
  }

  private tradeNotify(o: TradeOffer, ev: "done" | "cancel", reason?: string): void {
    for (const cid of [o.fromCid, o.toCid]) this.live.get(cid)?.player.send({ t: "trade", ev, tid: o.tid, from: o.fromPid, ...(reason ? { reason } : {}) });
  }

  /** 斷線、換地圖：取消牽涉到這個角色、還沒成交的邀請 */
  private cancelTrades(cid: string, reason: string): void {
    for (const o of this.trades.involving(cid)) {
      this.trades.remove(o);
      this.trades.stats.cancelled++;
      this.tradeNotify(o, "cancel", reason);
    }
  }

  async sendInventory(p: ServerPlayer): Promise<void> {
    const [items, rec] = await Promise.all([this.store.listItems(p.characterId), this.store.get(p.characterId)]);
    if (rec) p.cs.gold = rec.gold;
    const msg: InvMsg = { t: "inv", items: items.map((i) => ({ uid: i.uid, defId: i.defId, qty: i.qty, location: i.location, version: i.version, ...(i.attrs?.eq === 1 ? { eq: 1 as const, ...(i.attrs.affix ? { a: { ...i.attrs.affix } } : {}) } : {}) })), gold: rec?.gold ?? p.cs.gold, equipment: { ...(rec?.equipment ?? {}) } };
    p.cs.statsDirty = true;
    p.send(msg);
  }

  // 測試用
  roomOf(characterId: string): Room | undefined {
    return this.live.get(characterId)?.room;
  }
  playerOf(characterId: string): ServerPlayer | undefined {
    return this.live.get(characterId)?.player;
  }
}

export function optionsFromEnv(env: NodeJS.ProcessEnv, store?: CharacterStore): ServerOptions {
  const cert = env.MP_TLS_CERT;
  const key = env.MP_TLS_KEY;
  return {
    port: Number(env.PORT ?? 2567),
    // Render 等主機會設定 PORT 並要求監聽 0.0.0.0
    host: env.HOST ?? (env.RENDER ? "0.0.0.0" : "127.0.0.1"),
    store,
    tls: cert && key ? { cert: readFileSync(cert, "utf8"), key: readFileSync(key, "utf8") } : undefined,
    dev: env.MP_DEV === "1",
    // Stage 8.7：星廢垃圾場測試場景（壓力測試用；Render 正式環境不設定）
    junkyardTest: env.MP_JUNKYARD_TEST === "1",
    junkyardMap: env.MP_JUNKYARD_MAP === "official" ? "official" : "test",
    junkyardOpen: env.MP_JUNKYARD_OPEN === "1",
    e2eHooks: env.MP_E2E_HOOKS === "1",
    // Stage 9.4c：怪物掉裝備。前端（鐵匠鋪、裝備背包）已接上 → 預設開啟；MP_EQUIP_DROPS=0 可以關掉
    equipDrops: env.MP_EQUIP_DROPS !== "0",
    elementRules: env.MP_ELEMENT_RULES === "test" ? "test" : "neutral",
    graceMs: Number(env.MP_GRACE_MS ?? RECONNECT_GRACE_MS),
    afterGraceMs: Number(env.MP_AFTER_GRACE_MS ?? 30 * 60 * 1000),
    roomCapacity: Number(env.MP_ROOM_CAPACITY ?? ROOM_CAPACITY),
    maxPlayers: Number(env.MP_MAX_PLAYERS ?? 200),
    allowedOrigins: (env.MP_ALLOWED_ORIGINS ?? "https://scottlien2002-sys.github.io").split(",").map((s) => s.trim()).filter(Boolean),
    log: (m) => console.log(`[${new Date().toISOString()}] ${m}`),
    allowGuest: env.MP_ALLOW_GUEST !== "0",
    trustProxy: !!env.RENDER || env.MP_TRUST_PROXY === "1",
  };
}

/** Stage 8.8 Final R1：前端能不能進入這張地圖（垃圾場需要前端宣告 "junkyard"；其他地圖不限） */
function clientCanEnter(caps: ReadonlySet<string>, map: MapId): boolean {
  return map !== "junkyard" || caps.has("junkyard");
}
