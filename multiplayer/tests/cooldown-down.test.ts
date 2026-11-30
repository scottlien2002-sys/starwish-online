/**
 * Stage 8.8 Final R1（Claude D）：調查 A 的多人三地圖 E2E「施放蓄力爆發後讀不到伺服器冷卻（until＝null）」。
 *
 * A 的 E2E（run 46342368753，Chromium 約 1 FPS）：
 *   api.skill("charge_burst") 回 ok（前端「已送出」），等施放結束＋600 ms 後讀 NetClient.cooldownUntil.get("charge_burst") → null，
 *   之後 A 被 M008 打倒、回村；cdAfter 也是 null。
 *
 * 這裡逐項確認伺服器與 NetClient：
 * 1. 施放被接受 → 自己的 cast 事件帶 cd → cooldownUntil 有值（A 前端不呼叫 skillCooldowns()，過期項目不會被刪，
 *    所以「被接受但過期」會讀到一個過去的時間，不會是 null）。
 * 2. 施放後立刻倒地 → 冷卻保留；倒地中、respawn 回村（map.cds）、回村後重新整理（welcome.cds）都還是同一個結束時間。
 * 3. 施放中（動作還沒結束）被打倒 → 冷卻已經在接受施放時記下，同樣保留。
 * 4. 施放後立刻走進傳送門換地圖（A 的 R1 文件 §一-5）→ map.cds 帶同一個結束時間。
 * 5. 被伺服器拒絕（距離、高度、視線、施放中…）→ 沒有冷卻，cooldownUntil 是 null；NetClient.skillLog 記下拒絕原因。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import { NetClient, type NetEvent } from "../client/NetClient.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { CombatEvent, ServerMsg } from "../shared/protocol.ts";
import type { ServerMonster } from "../server/combat/FieldCombat.ts";
import { getMap } from "../shared/maps.ts";

const results: Record<string, unknown> = {};
test.after(() => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/cooldown-down.json", import.meta.url), JSON.stringify(results, null, 2));
});

type CmdRes = Extract<NetEvent, { type: "cmd" }>;
class CBot extends Bot {
  readonly ev: CombatEvent[] = [];
  readonly raw: ServerMsg[] = [];
  constructor(srv: GameServer, name: string, extra: Record<string, unknown> = {}) {
    super(srv, { name, onCombat: (e: CombatEvent) => this.ev.push(e), ...extra } as never);
    const o = this.c as unknown as { onMessage: (m: ServerMsg) => void };
    const orig = o.onMessage.bind(this.c);
    o.onMessage = (m: ServerMsg) => {
      if (m.t === "welcome" || m.t === "map") this.raw.push(m);
      orig(m);
    };
  }
}
async function cmd(b: Bot, k: string, p?: unknown): Promise<CmdRes> {
  const rid = b.c.command(k, p);
  const t0 = Date.now();
  for (;;) {
    const e = b.events.find((x): x is CmdRes => x.type === "cmd" && x.id === rid);
    if (e) return e;
    if (Date.now() - t0 > 5000) throw new Error(`no result for ${k}`);
    await sleep(5);
  }
}
async function untilT(pred: () => boolean, ms: number, what: string): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
    await sleep(10);
  }
}
const sp = (srv: GameServer, b: Bot) => srv.playerOf(b.c.characterId)!;
const roomOf = (srv: GameServer, b: Bot) => srv.roomOf(b.c.characterId)!;
function place(srv: GameServer, b: Bot, x: number, z: number): void {
  const p = sp(srv, b);
  p.state.x = x;
  p.state.z = z;
  p.state.speed = 0;
}
const TOL = 80;
const SK = "charge_burst";

/** 讓玩家站到怪物旁邊（伺服器位置），對它施放蓄力爆發，直到伺服器接受 */
async function castAtMonster(srv: GameServer, b: CBot): Promise<{ res: CmdRes; m: ServerMonster }> {
  const mons = roomOf(srv, b).combat!.monsters.filter((m) => m.ctl.instance.isAlive);
  for (const m of mons.slice(0, 12)) {
    const q = m.ctl.instance.currentPosition;
    place(srv, b, q.x - 1.2, q.z);
    await sleep(120);
    const res = await cmd(b, "sk", { s: SK, t: m.nid });
    if (res.ok) return { res, m };
  }
  throw new Error("沒有一隻怪物可以施放（測試前提失敗）");
}

test("施放後倒地：冷卻保留（倒地中、respawn 回村的 map.cds、回村後重新整理的 welcome.cds 都是同一個結束時間）", async () => {
  const srv = await startServer({ e2eHooks: true, graceMs: 20000 });
  const a = new CBot(srv, "冷卻倒地", { devMap: "starsprout" });
  let c2: NetClient | null = null;
  let tick: ReturnType<typeof setInterval> | null = null;
  try {
    await a.online();
    const { m } = await castAtMonster(srv, a);
    await untilT(() => a.ev.some((e) => e.k === "cast" && e.p === a.c.pid && e.s === SK), 2000, "own cast event");
    const cast = a.ev.find((e): e is Extract<CombatEvent, { k: "cast" }> => e.k === "cast" && e.p === a.c.pid && e.s === SK)!;
    const end = cast.st + cast.cd!;
    assert.ok((cast.cd ?? 0) > 0, "cast 事件帶冷卻長度");
    assert.ok(Math.abs(a.c.cooldownUntil.get(SK)! - end) <= 1, "施放後 NetClient.cooldownUntil 有值");
    assert.ok(a.c.skillLog.some((x) => x.kind === "res" && x.s === SK && x.ok === true), "skillLog 記下伺服器接受");
    assert.ok(a.c.skillLog.some((x) => x.kind === "cast" && x.s === SK && Math.abs(x.until! - end) <= 1), "skillLog 記下施放事件與冷卻結束時間");

    // 施放動作還在進行時就被打倒（A 的 E2E：施放後不久被 M008 打倒）
    const busyAtDown = sp(srv, a).cs.busyUntil > roomOf(srv, a).clock;
    const d = await cmd(a, "dev_down");
    assert.equal(d.ok, true, `dev_down ${d.err}`);
    await untilT(() => a.c.self?.down === true, 3000, "client sees down");
    const whileDown = a.c.cooldownUntil.get(SK);
    assert.ok(whileDown !== undefined && Math.abs(whileDown - end) <= 1, `倒地中 NetClient 仍有冷卻（${whileDown}）`);
    assert.ok(sp(srv, a).cs.cds.has(SK), "伺服器倒地時沒有清掉冷卻");

    // respawn → 村莊（換房間：時鐘不同，結束時間要換算後不變）
    const r = await cmd(a, "respawn");
    assert.equal(r.ok, true, `respawn ${r.err}`);
    await untilT(() => a.c.stats.map === "village", 5000, "client in village");
    const mapMsg = a.raw.filter((x) => x.t === "map").at(-1) as Extract<ServerMsg, { t: "map" }>;
    const viaMap = mapMsg.cds?.[SK];
    assert.ok(typeof viaMap === "number" && Math.abs(viaMap - end) <= TOL, `respawn 回村的 map.cds（${viaMap} vs ${end}）`);
    const afterRespawn = a.c.cooldownUntil.get(SK);
    assert.ok(afterRespawn !== undefined && Math.abs(afterRespawn - end) <= TOL, "回村後 NetClient 仍有冷卻");

    // 回村後整頁重新整理（新的 NetClient）
    const token = a.c.token!;
    a.stop();
    const raw2: ServerMsg[] = [];
    c2 = new NetClient({ url: `ws://127.0.0.1:${srv.port}/ws`, name: "冷卻倒地", resumeToken: token } as never);
    const o = c2 as unknown as { onMessage: (m: ServerMsg) => void };
    const orig = o.onMessage.bind(c2);
    o.onMessage = (mm: ServerMsg) => {
      if (mm.t === "welcome") raw2.push(mm);
      orig(mm);
    };
    tick = setInterval(() => c2!.update(1 / 60, 0, 0), 16);
    c2.connect();
    await untilT(() => c2!.state === "online", 8000, "reload online");
    const w = raw2.at(-1) as Extract<ServerMsg, { t: "welcome" }>;
    const remaining = end - Date.now();
    const viaWelcome = w.cds?.[SK];
    if (remaining > 200) assert.ok(typeof viaWelcome === "number" && Math.abs(viaWelcome - end) <= TOL, `重新整理 welcome.cds（${viaWelcome} vs ${end}）`);
    results.castThenDown = { monster: m.code, cd: cast.cd, busyAtDown, whileDownDiff: whileDown! - end, mapCdsDiff: viaMap! - end, welcomeCdsDiff: typeof viaWelcome === "number" ? viaWelcome - end : null, remainingAtReload: remaining, skillLog: a.c.skillLog };
  } finally {
    if (tick) clearInterval(tick);
    c2?.close();
    a.stop();
    await srv.stop();
  }
});

test("施放後立刻換地圖（原野營地傳送門 → 村莊；施放動作結束就走進去，冷卻還在）：map.cds 與新 NetClient 的冷卻都是同一個結束時間", async () => {
  const srv = await startServer({ graceMs: 20000 });
  const a = new CBot(srv, "冷卻換地圖", { devMap: "starsprout" });
  try {
    await a.online();
    await castAtMonster(srv, a);
    await untilT(() => a.ev.some((e) => e.k === "cast" && e.p === a.c.pid && e.s === SK), 2000, "own cast event");
    const cast = a.ev.find((e): e is Extract<CombatEvent, { k: "cast" }> => e.k === "cast" && e.p === a.c.pid && e.s === SK)!;
    const end = cast.st + cast.cd!;
    // 施放動作還在進行（busy）時，直接站進原野營地傳送門 → 下一個 tick 換到村莊
    const camp = getMap("starsprout").portals.find((r) => r.id === "field-camp")!;
    const busyAtTransfer = sp(srv, a).cs.busyUntil > roomOf(srv, a).clock;
    // 傳送門只在移動時判定：放到門前 3.5 m（村莊南門的抵達點，原野營地傳送門的觸發範圍外），往門走
    // 蓄力爆發有位移（施放中伺服器控制位置）：等施放動作結束再放到門前
    await untilT(() => sp(srv, a).cs.busyUntil <= roomOf(srv, a).clock && !sp(srv, a).disp, 6000, "cast finished");
    place(srv, a, camp.x, camp.z + 3.5);
    const t0 = Date.now();
    while (roomOf(srv, a).map !== "village") {
      if (Date.now() - t0 > 10000) throw new Error(`沒有走進原野營地傳送門（${sp(srv, a).x.toFixed(1)}, ${sp(srv, a).z.toFixed(1)}；施放中不能移動）`);
      const p = sp(srv, a);
      const d = Math.hypot(camp.x - p.x, camp.z - p.z) || 1;
      a.dir = { x: (camp.x - p.x) / d, z: (camp.z - p.z) / d };
      await sleep(30);
    }
    a.dir = { x: 0, z: 0 };
    const transferAt = Date.now();
    await untilT(() => a.c.stats.map === "village", 5000, "client in village");
    const mapMsg = a.raw.filter((x) => x.t === "map").at(-1) as Extract<ServerMsg, { t: "map" }>;
    const viaMap = mapMsg.cds?.[SK];
    assert.ok(end - transferAt > 300, `換地圖時冷卻還沒結束（剩 ${end - transferAt} ms；測試本身的前提）`);
    assert.ok(typeof viaMap === "number" && Math.abs(viaMap - end) <= TOL, `換地圖的 map.cds（${viaMap} vs ${end}）`);
    const client = a.c.cooldownUntil.get(SK);
    assert.ok(client !== undefined && Math.abs(client - end) <= TOL, `換地圖後 NetClient 仍有冷卻（${client}）`);
    results.castThenTransfer = { busyRightAfterCast: busyAtTransfer, remainingAtTransferMs: end - transferAt, mapCdsDiff: viaMap! - end, clientDiff: client! - end, fromMap: a.c.cooldownStats.fromMap };
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("被伺服器拒絕的施放沒有冷卻；skillLog 記下原因（前端 skill() 回 ok 只代表已送出）", async () => {
  const srv = await startServer();
  const a = new CBot(srv, "被拒絕", { devMap: "starsprout" });
  try {
    await a.online();
    const m = roomOf(srv, a).combat!.monsters.find((x) => x.ctl.instance.isAlive)!;
    const q = m.ctl.instance.currentPosition;
    place(srv, a, q.x + 15, q.z);
    await sleep(150);
    const res = await cmd(a, "sk", { s: SK, t: m.nid });
    assert.equal(res.ok, false);
    await sleep(300);
    assert.equal(a.c.cooldownUntil.get(SK), undefined, "被拒絕：沒有冷卻（讀到 null／undefined）");
    const log = a.c.skillLog.at(-1)!;
    assert.equal(log.kind, "res");
    assert.equal(log.ok, false);
    assert.equal(log.err, res.err);
    results.rejected = { err: res.err, data: res.data, log };
  } finally {
    a.stop();
    await srv.stop();
  }
});
