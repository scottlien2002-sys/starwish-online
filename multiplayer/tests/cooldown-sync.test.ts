/**
 * Stage 8.7R2：技能冷卻的伺服器權威同步（A 的需求：claude/Starwish_Stage8_7_RC2_Cooldown_Interface_Request_A_to_D.md）
 * 1. welcome（重連、重新整理）與 map（換地圖）帶 cds：{ 技能: 冷卻結束的伺服器時間 ms }，只列還在冷卻中的技能
 * 2. skill_cooldown 拒絕時 data.until＝冷卻結束的伺服器時間 ms（data.s＝技能）
 * 3. 時間和 cast.st＋cast.cd 是同一個時鐘
 * 4. 修正：換房間時冷卻、施放中的剩餘時間不變（以前會差「兩個房間時鐘的差距」）
 * ⚠ 冷卻長度是 C 的展示技能資料（旋風斬 2 秒），正式冷卻數值由 A 定案。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import { NetClient, type NetEvent } from "../client/NetClient.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { CombatEvent, ServerMsg } from "../shared/protocol.ts";

const results: Record<string, unknown> = {};
process.on("exit", () => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/cooldown-sync.json", import.meta.url), JSON.stringify(results, null, 2));
});

type CmdRes = Extract<NetEvent, { type: "cmd" }>;
type Cast = Extract<CombatEvent, { k: "cast" }>;
/** 記錄收到的 welcome／map 原始訊息與戰鬥事件 */
class CdBot extends Bot {
  readonly ev: CombatEvent[] = [];
  readonly raw: ServerMsg[] = [];
  constructor(srv: GameServer, name: string, devMap = "starsprout", extra: Record<string, unknown> = {}) {
    super(srv, { name, devMap, onCombat: (e: CombatEvent) => this.ev.push(e), ...extra } as never);
    tapRaw(this.c, this.raw);
  }
  casts(s: string): Cast[] {
    return this.ev.filter((e): e is Cast => e.k === "cast" && e.p === this.c.pid && e.s === s);
  }
}
function tapRaw(c: NetClient, out: ServerMsg[]): void {
  const o = c as unknown as { onMessage: (m: ServerMsg) => void };
  const orig = o.onMessage.bind(c);
  o.onMessage = (m: ServerMsg) => {
    if (m.t === "welcome" || m.t === "map") out.push(m);
    orig(m);
  };
}
async function cmd(b: Bot, k: string, p?: unknown): Promise<CmdRes> {
  const rid = b.c.command(k, p);
  const t0 = Date.now();
  for (;;) {
    const e = b.events.find((x): x is CmdRes => x.type === "cmd" && x.id === rid);
    if (e) return e;
    if (Date.now() - t0 > 4000) throw new Error(`no result for ${k}`);
    await sleep(5);
  }
}
/** 施放中（busy）時重試，直到伺服器回其他結果（冷卻檢查在施放中檢查之後） */
async function cmdPastBusy(b: Bot, k: string, p: unknown, ms = 4000): Promise<CmdRes> {
  const t0 = Date.now();
  for (;;) {
    const r = await cmd(b, k, p);
    if (r.err !== "busy" || Date.now() - t0 > ms) return r;
    await sleep(200); // 指令有速率限制（rate），不要太密
  }
}
async function untilT(pred: () => boolean, ms: number, what: string): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
    await sleep(10);
  }
}
const lastOf = <T extends ServerMsg["t"]>(raw: ServerMsg[], t: T) => raw.filter((m) => m.t === t).at(-1) as Extract<ServerMsg, { t: T }> | undefined;
/** 伺服器時鐘換算誤差：房間時鐘以 tick 前進（20 Hz），容許 1 tick＋少量排程延遲 */
const TOL_MS = 80;

test("Stage 8.7R2 冷卻被拒絕時帶權威結束時間；重連、重新整理後 welcome 帶仍在冷卻中的技能", async () => {
  const srv = await startServer();
  const a = new CdBot(srv, "cdA");
  try {
    await a.online();
    const w0 = lastOf(a.raw, "welcome")!;
    assert.deepEqual(w0.cds, {}, "新伺服器一律送 cds；剛進來沒有冷卻中的技能時是 {}");

    // 1. 施放 test_guard（測試用的自身技能，冷卻 6 秒；走輔助技能的路徑）→ cast.cd＝6000
    const SK = "test_guard";
    const r1 = await cmd(a, "sk", { s: SK });
    assert.equal(r1.ok, true, `${SK}: ${r1.err}`);
    await untilT(() => a.casts(SK).length === 1, 2000, "cast");
    const c1 = a.casts(SK)[0]!;
    assert.equal(c1.cd, 6000);
    const end = c1.st + c1.cd!;

    // 2. 冷卻中再施放 → skill_cooldown，data.until ＝ cast.st＋cd
    const r2 = await cmdPastBusy(a, "sk", { s: SK });
    assert.equal(r2.ok, false);
    assert.equal(r2.err, "skill_cooldown");
    const d2 = r2.data as { until: number; s: string };
    assert.equal(d2.s, SK);
    assert.ok(Math.abs(d2.until - end) <= TOL_MS, `until ${d2.until} vs st+cd ${end}（差 ${d2.until - end} ms）`);
    const cl = a.c.skillCooldowns().find((x) => x.skill === SK);
    assert.ok(cl && Math.abs(cl.until - d2.until) <= TOL_MS, "NetClient.skillCooldowns() 有這個技能");
    assert.equal(a.c.cooldownStats.fromReject, 1);

    // 3. 斷線重連（同一條 NetClient）→ welcome.cds 有旋風斬，時間相同
    const w = a.raw.filter((m) => m.t === "welcome").length;
    a.c.dropConnection();
    await untilT(() => a.raw.filter((m) => m.t === "welcome").length > w && a.c.state === "online", 8000, "reconnect");
    const w1 = lastOf(a.raw, "welcome")!;
    assert.equal(w1.resumed, true);
    const reconnectUntil = w1.cds?.[SK];
    assert.ok(typeof reconnectUntil === "number" && Math.abs(reconnectUntil - end) <= TOL_MS, `重連 welcome.cds ${reconnectUntil} vs ${end}`);
    assert.equal(a.c.cooldownStats.fromWelcome >= 2, true);

    // 4. 重新整理（新的 NetClient、同一個分頁憑證）→ 新連線的 welcome.cds 也有
    const token = (a.c as unknown as { token: string }).token;
    a.stop();
    const raw2: ServerMsg[] = [];
    const c2 = new NetClient({ url: `ws://127.0.0.1:${srv.port}/ws`, name: "cdA", resumeToken: token } as never);
    tapRaw(c2, raw2);
    const tick = setInterval(() => c2.update(1 / 60, 0, 0), 16);
    c2.connect();
    try {
      await untilT(() => c2.state === "online", 8000, "refresh online");
      const w2 = lastOf(raw2, "welcome")!;
      assert.equal(w2.resumed, true);
      const refreshUntil = w2.cds?.[SK];
      assert.ok(end - Date.now() > 500, "重新整理時冷卻還沒結束（測試本身的前提）");
      assert.ok(typeof refreshUntil === "number" && Math.abs(refreshUntil - end) <= TOL_MS, `重新整理 welcome.cds ${refreshUntil} vs ${end}`);
      // 重新整理後的新 NetClient 也直接有冷卻（不用等按下去被拒絕）
      assert.ok(c2.skillCooldowns().some((x) => x.skill === SK), "新 NetClient 從 welcome 取得冷卻");
      // 5. 冷卻結束後 skillCooldowns() 自動清掉；再重連時 cds 不再列出
      await sleep(Math.max(0, end - Date.now()) + 120);
      assert.equal(c2.skillCooldowns().length, 0);
      const n = raw2.filter((m) => m.t === "welcome").length;
      c2.dropConnection();
      await untilT(() => raw2.filter((m) => m.t === "welcome").length > n && c2.state === "online", 8000, "reconnect after cd");
      assert.deepEqual(lastOf(raw2, "welcome")!.cds, {}, "冷卻結束的技能不列出");
      results.rejectAndWelcome = { skill: SK, castSt: c1.st, cd: c1.cd, untilDiffMs: d2.until - end, reconnectDiffMs: reconnectUntil! - end, refreshDiffMs: refreshUntil! - end, clientStats: { ...c2.cooldownStats } };
    } finally {
      clearInterval(tick);
      c2.close();
    }
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 8.7R2 換房間（時鐘不同的兩個戰鬥房間）後冷卻剩餘時間不變；map 訊息帶 cds", async () => {
  const srv = await startServer({ junkyardTest: true });
  const a = new CdBot(srv, "cdMove", "starsprout");
  let b: CdBot | null = null;
  try {
    await a.online();
    // 原野房間先建立；4 秒後才建立 jytest 房間 → jytest 的時鐘比原野慢約 4 秒
    await sleep(4000);
    b = new CdBot(srv, "cdJy", "jytest");
    await b.online();
    const field = srv.roomOf(a.c.characterId)!;
    const jy = srv.roomOf(b.c.characterId)!;
    const gap = field.clock - jy.clock;
    assert.ok(gap > 3, `兩個房間時鐘要有差距（${gap.toFixed(2)} 秒）`);

    const r1 = await cmd(a, "sk", { s: "whirlwind" });
    assert.equal(r1.ok, true, `whirlwind: ${r1.err}`);
    await untilT(() => a.casts("whirlwind").length === 1, 2000, "cast");
    const c1 = a.casts("whirlwind")[0]!;
    const end = c1.st + c1.cd!;

    // 伺服器把 A 送到 jytest（和倒地復活、傳送門走同一個 transfer）
    const p = srv.playerOf(a.c.characterId)!;
    const nMap = a.raw.filter((m) => m.t === "map").length;
    (srv as unknown as { transfer: (p: unknown, from: unknown, to: unknown) => void }).transfer(p, field, { map: "jytest", x: NaN, z: NaN, yaw: 0 });
    await untilT(() => a.raw.filter((m) => m.t === "map").length > nMap, 3000, "map msg");
    const mm = lastOf(a.raw, "map")!;
    assert.equal(mm.map, "jytest");
    const mapUntil = mm.cds?.whirlwind;
    assert.ok(typeof mapUntil === "number" && Math.abs(mapUntil - end) <= TOL_MS, `map.cds.whirlwind ${mapUntil} vs ${end}`);
    assert.equal(a.c.cooldownStats.fromMap, 1);

    // 冷卻中：被拒絕，until 仍是原本的結束時間（不是延長 gap 秒）
    const r2 = await cmdPastBusy(a, "sk", { s: "whirlwind" });
    assert.equal(r2.err, "skill_cooldown");
    const until2 = (r2.data as { until: number }).until;
    assert.ok(Math.abs(until2 - end) <= TOL_MS, `換房間後 until ${until2} vs ${end}（差 ${until2 - end} ms；修正前會多 ${Math.round(gap * 1000)} ms）`);

    // 原本的冷卻結束後就能施放（修正前要再等 gap 秒）
    await sleep(Math.max(0, end - Date.now()) + 150);
    const r3 = await cmd(a, "sk", { s: "whirlwind" });
    assert.equal(r3.ok, true, `冷卻結束後應可施放：${r3.err} ${JSON.stringify(r3.data)}`);
    results.roomChange = { clockGapS: +gap.toFixed(3), mapDiffMs: mapUntil! - end, rejectDiffMs: until2 - end, castAfterEnd: r3.ok };
  } finally {
    a.stop();
    b?.stop();
    await srv.stop();
  }
});

test("Stage 8.7R2 舊客戶端相容：不讀新欄位也照常運作；拒絕回應仍有 err＝skill_cooldown", async () => {
  const srv = await startServer();
  const a = new CdBot(srv, "cdOld");
  try {
    await a.online();
    assert.equal((await cmd(a, "sk", { s: "whirlwind" })).ok, true);
    const r = await cmdPastBusy(a, "sk", { s: "whirlwind" });
    // 舊客戶端只看 ok／err：與 8.7R 相同
    assert.equal(r.ok, false);
    assert.equal(r.err, "skill_cooldown");
    // 新欄位都在 data 裡（選填）；沒有改動既有欄位
    assert.deepEqual(Object.keys(r.data as object).sort(), ["s", "until"]);
    results.compat = { err: r.err, dataKeys: Object.keys(r.data as object) };
  } finally {
    a.stop();
    await srv.stop();
  }
});
