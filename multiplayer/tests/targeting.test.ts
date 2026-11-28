/**
 * Stage 8.6：指定目標戰鬥的伺服器端驗證。
 * - 攻擊技能必須指定敵方目標；輔助技能必須指定符合條件的玩家；自身輔助可選自己
 * - 非法目標（沒指定、不存在、已死亡、別張地圖、離線、倒地、敵我錯誤、距離外、MP 不足）一律拒絕，不扣 MP、不進冷卻
 * - 範圍技能依技能設定的中心（星隕＝目標）打範圍內其他合法敵人
 * - 施放中目標失效：放出前取消；放出後單體消失、以目標為中心的範圍在最後位置落地；不換目標
 * - 星隕：實際傷害、命中時間與畫面落下時間一致、多人血量一致
 * - 多人同時施放同一目標、施放中斷線重連：不重複扣血
 * ⚠ 目標類型、MP、失效處理、輔助技能（test_heal／test_guard）都是測試設定，正式規格由 Claude A 決定。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { NetEvent } from "../client/NetClient.ts";
import type { CombatEvent } from "../shared/protocol.ts";
import type { ServerMonster } from "../server/combat/FieldCombat.ts";
import { COMBAT_TEST_RULES as RULES } from "../server/combat/rules.ts";
import { SUPPORT_SKILLS_TEST, TARGETING_TEST_NOTE } from "../server/combat/targeting.ts";

const results: Record<string, unknown> = { note: TARGETING_TEST_NOTE };
process.on("exit", () => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/targeting.json", import.meta.url), JSON.stringify(results, null, 2));
});

type CmdRes = Extract<NetEvent, { type: "cmd" }>;
type Hit = Extract<CombatEvent, { k: "hit" }>;
type Cast = Extract<CombatEvent, { k: "cast" }>;
class CombatBot extends Bot {
  readonly ev: CombatEvent[] = [];
  readonly evAt: number[] = [];
  constructor(srv: GameServer, name: string, devMap = "starsprout") {
    super(srv, { name, devMap, onCombat: (e: CombatEvent) => (this.ev.push(e), this.evAt.push(performance.now())) } as never);
  }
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
const sp = (srv: GameServer, b: Bot) => srv.playerOf(b.c.characterId)!;
const room = (srv: GameServer, b: Bot) => srv.roomOf(b.c.characterId)!;
async function untilT(pred: () => boolean, ms: number, what: string): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
    await sleep(10);
  }
}
/** 測試：把怪物（含出生點，避免走回去）放到指定位置 */
function putMonster(m: ServerMonster, x: number, z: number): void {
  const inst = m.ctl.instance as unknown as { currentPosition: { x: number; z: number }; spawnPosition: { x: number; y: number; z: number } };
  inst.currentPosition.x = x;
  inst.currentPosition.z = z;
  inst.spawnPosition = { ...inst.spawnPosition, x, z };
}
function bobos(srv: GameServer, b: Bot): ServerMonster[] {
  return room(srv, b).combat!.monsters.filter((m) => m.ctl.instance.definition.monsterId === "star_dew_bobo" && m.ctl.instance.isAlive);
}
/** 開闊、可站的地點（附近 12 m 內沒有碰撞物擋路的簡單選法：營地東北的草地） */
function openArea(srv: GameServer, b: Bot): { x: number; z: number } {
  const tq = room(srv, b).terrainQuery()!;
  const p = sp(srv, b);
  for (let r = 6; r < 60; r += 1) {
    for (let k = 0; k < 24; k++) {
      const x = Math.round((p.x + Math.cos((k / 24) * Math.PI * 2) * r) * 100) / 100;
      const z = Math.round((p.z + Math.sin((k / 24) * Math.PI * 2) * r) * 100) / 100;
      let ok = true;
      for (let dx = -11; dx <= 11 && ok; dx += 1) for (let dz = -3; dz <= 3 && ok; dz += 1) if (!tq.canStand(x + dx, z + dz, 0.4)) ok = false;
      if (ok) return { x, z };
    }
  }
  throw new Error("no open area");
}
const placePlayer = (srv: GameServer, b: Bot, x: number, z: number) => {
  const p = sp(srv, b);
  p.state.x = Math.round(x * 100) / 100;
  p.state.z = Math.round(z * 100) / 100;
};
async function useStaff(srv: GameServer, b: Bot): Promise<void> {
  sp(srv, b).appearance.weapon = "staff"; // 測試：直接在伺服器換法杖（正式流程是裝備指令）
}

test("攻擊技能：沒有指定、指定玩家、不存在、已死亡、距離外 → 拒絕；非法施放不扣 MP、不進冷卻；合法施放才進冷卻", async () => {
  const srv = await startServer();
  const a = new CombatBot(srv, "atkA");
  const b = new CombatBot(srv, "atkB");
  try {
    await a.online();
    await b.online();
    const p = sp(srv, a);
    const cb = room(srv, a).combat!;
    const [m1, m2] = bobos(srv, a);
    const q = m1!.ctl.instance.currentPosition;
    placePlayer(srv, a, q.x + 1.4, q.z);
    await sleep(150);
    const mp0 = p.cs.mp;
    const errs: Record<string, string | undefined> = {};
    errs.none = (await cmd(a, "sk", { s: "leap_slam", y: 0 })).err;
    errs.player = (await cmd(a, "sk", { s: "leap_slam", tp: b.c.pid })).err;
    errs.both = (await cmd(a, "sk", { s: "leap_slam", t: m1!.nid, tp: b.c.pid })).err;
    errs.missing = (await cmd(a, "sk", { s: "leap_slam", t: 9999 })).err;
    errs.far = (await cmd(a, "sk", { s: "leap_slam", t: m2!.nid })).err;
    m2!.ctl.instance.receiveDamage(m2!.ctl.instance.currentHp, room(srv, a).clock, "normal");
    errs.dead = (await cmd(a, "sk", { s: "leap_slam", t: m2!.nid })).err;
    errs.badTp = (await cmd(a, "sk", { s: "leap_slam", tp: -3 })).err;
    assert.deepEqual(errs, { none: "need_target", player: "wrong_target_type", both: "bad_target", missing: "bad_target", far: "out_of_range", dead: "bad_target", badTp: "bad_target" });
    assert.equal(p.cs.cds.has("leap_slam"), false, "非法施放不進冷卻");
    assert.equal(p.cs.mp, mp0, "非法施放不扣 MP");
    assert.equal(a.ev.filter((e) => e.k === "cast" && e.p === a.c.pid).length, 0, "沒有任何施放事件");
    const ok = await cmd(a, "sk", { s: "leap_slam", t: m1!.nid });
    assert.equal(ok.ok, true, String(ok.err));
    assert.ok(p.cs.cds.has("leap_slam"), "合法施放才進冷卻");
    const again = await cmd(a, "sk", { s: "leap_slam", t: m1!.nid });
    assert.ok(again.err === "busy" || again.err === "skill_cooldown");
    results.attackValidation = { errors: errs, rejectedCounters: cb.counters.attacksRejected };
  } finally {
    a.stop();
    b.stop();
    await srv.stop();
  }
});

test("輔助技能（測試替身）：治療只能指定玩家（含自己）、守護只能自己；別張地圖、離線、倒地、距離外、MP 不足都拒絕且不扣 MP、不進冷卻；效果由伺服器結算", async () => {
  const srv = await startServer();
  const a = new CombatBot(srv, "healer");
  const b = new CombatBot(srv, "ally");
  const c = new CombatBot(srv, "villager", "village");
  try {
    await a.online();
    await b.online();
    await c.online();
    const pa = sp(srv, a);
    const pb = sp(srv, b);
    const [m] = bobos(srv, a);
    const q = m!.ctl.instance.currentPosition;
    placePlayer(srv, a, q.x + 4, q.z);
    placePlayer(srv, b, q.x + 5, q.z);
    await sleep(150);
    pb.cs.hp = 50;
    const mp0 = pa.cs.mp;
    const errs: Record<string, string | undefined> = {};
    errs.monster = (await cmd(a, "sk", { s: "test_heal", t: m!.nid })).err;
    errs.none = (await cmd(a, "sk", { s: "test_heal" })).err;
    errs.otherMap = (await cmd(a, "sk", { s: "test_heal", tp: c.c.pid })).err;
    errs.missing = (await cmd(a, "sk", { s: "test_heal", tp: 4242 })).err;
    placePlayer(srv, b, q.x + 20, q.z);
    await sleep(80);
    errs.far = (await cmd(a, "sk", { s: "test_heal", tp: b.c.pid })).err;
    placePlayer(srv, b, q.x + 5, q.z);
    pb.down = true;
    errs.down = (await cmd(a, "sk", { s: "test_heal", tp: b.c.pid })).err;
    pb.down = false;
    errs.guardOther = (await cmd(a, "sk", { s: "test_guard", tp: b.c.pid })).err;
    const mpKeep = pa.cs.mp;
    pa.cs.mp = 3;
    errs.noMp = (await cmd(a, "sk", { s: "test_heal", tp: b.c.pid })).err;
    pa.cs.mp = mpKeep;
    assert.deepEqual(errs, { monster: "wrong_target_type", none: "need_target", otherMap: "target_not_here", missing: "target_not_here", far: "out_of_range", down: "target_dead", guardOther: "wrong_target_type", noMp: "no_mp" });
    assert.ok(pa.cs.mp >= mp0 - 0.01, "非法施放不扣 MP");
    assert.equal(pa.cs.cds.has("test_heal") || pa.cs.cds.has("test_guard"), false, "非法施放不進冷卻");
    // 合法治療（給隊友）
    const mpBefore = Math.floor(pa.cs.mp);
    const h = await cmd(a, "sk", { s: "test_heal", tp: b.c.pid });
    assert.equal(h.ok, true, String(h.err));
    await untilT(() => b.ev.some((e) => e.k === "heal"), 3000, "heal event");
    const heal = b.ev.find((e): e is Extract<CombatEvent, { k: "heal" }> => e.k === "heal")!;
    assert.equal(heal.t, b.c.pid);
    assert.equal(heal.n, SUPPORT_SKILLS_TEST.test_heal!.effect.kind === "heal" ? 30 : 0);
    assert.equal(pb.cs.hp, 80, "伺服器結算治療");
    assert.ok(Math.floor(pa.cs.mp) <= mpBefore - 8 + 1, "合法施放扣 MP（含回復誤差）");
    await untilT(() => b.c.self?.hp === 80, 2000, "b sees hp");
    // 自身守護：受到怪物傷害降低
    await untilT(() => !(pa.cs.busyUntil > room(srv, a).clock), 3000, "not busy");
    const g = await cmd(a, "sk", { s: "test_guard", tp: a.c.pid });
    assert.equal(g.ok, true, String(g.err));
    await untilT(() => pa.cs.buffs.has("guard"), 3000, "guard buff");
    // 讓怪物打 A：先打怪物（被動怪物被打才反擊）
    const hitA = () => a.ev.some((e) => e.k === "mh" && e.p === a.c.pid && e.b === 0);
    for (let k = 0; k < 12 && !hitA(); k++) {
      const mq = m!.ctl.instance.currentPosition;
      placePlayer(srv, a, mq.x + 1.2, mq.z);
      await sleep(100);
      if (k % 3 === 0) await cmd(a, "atk", { t: m!.nid }); // 被動怪物被打才反擊
      await sleep(900);
    }
    await untilT(hitA, 3000, "monster hits A");
    assert.ok(pa.cs.buffs.has("guard"), "守護仍在持續時間內");
    const mh = a.ev.find((e): e is Extract<CombatEvent, { k: "mh" }> => e.k === "mh" && e.p === a.c.pid && e.b === 0)!;
    const base = Math.max(1, Math.floor(m!.ctl.instance.definition.attack * room(srv, a).combat!.tuning(pa).damageTakenMul));
    const guarded = Math.max(1, Math.floor(m!.ctl.instance.definition.attack * room(srv, a).combat!.tuning(pa).damageTakenMul * 0.7));
    results.support = { errors: errs, heal, mhGuarded: mh.d, base, guarded };
    assert.equal(mh.d, guarded, "守護生效（伺服器計算）");
  } finally {
    a.stop();
    b.stop();
    c.stop();
    await srv.stop();
  }
});

test("星隕：以指定目標為中心造成實際傷害；範圍內其他怪物也受傷、施放者旁邊但離目標遠的怪物不受傷；命中時間＝放出＋落下時間；三方血量一致", async () => {
  const srv = await startServer();
  const a = new CombatBot(srv, "meteor");
  const w = new CombatBot(srv, "watchM");
  try {
    await a.online();
    await w.online();
    await useStaff(srv, a);
    const o = openArea(srv, a);
    const [T, N, F] = bobos(srv, a);
    putMonster(T!, o.x + 8, o.z);
    putMonster(N!, o.x + 9.2, o.z + 0.5); // 目標旁 1.3 m
    putMonster(F!, o.x - 1.2, o.z); // 施放者旁 1.2 m、離目標 9 m
    placePlayer(srv, a, o.x, o.z);
    await sleep(300);
    const hp0 = { T: T!.ctl.instance.currentHp, N: N!.ctl.instance.currentHp, F: F!.ctl.instance.currentHp };
    const n0 = a.ev.length;
    const r = await cmd(a, "sk", { s: "star_meteor", t: T!.nid });
    assert.equal(r.ok, true, String(r.err));
    const c = (r.data as { c: number }).c;
    await untilT(() => a.ev.slice(n0).some((e) => e.k === "end" && e.c === c), 6000, "end");
    const evs = a.ev.slice(n0);
    const at = a.evAt.slice(n0);
    const hits = evs.filter((e): e is Hit => e.k === "hit" && e.c === c);
    const castI = evs.findIndex((e) => e.k === "cast" && e.c === c);
    const hitI = evs.findIndex((e) => e.k === "hit" && e.c === c);
    const flightMs = at[hitI]! - at[castI]!;
    const expected = (0.72 + Math.hypot(2.2, 9, 1.5) / 16) * 1000; // 星隕釋放標記 0.72 秒＋落下 9.39 m／16 m/s
    const ids = hits.map((h) => h.t);
    const wh = w.ev.filter((e): e is Hit => e.k === "hit" && e.c === c);
    results.meteor = { hits: hits.map((h) => ({ t: h.t, d: h.d, ms: h.ms, cr: h.cr })), hp0, hp1: { T: T!.ctl.instance.currentHp, N: N!.ctl.instance.currentHp, F: F!.ctl.instance.currentHp }, flightMs: Math.round(flightMs), expectedMs: Math.round(expected), watcherSame: JSON.stringify(wh) === JSON.stringify(hits) };
    assert.ok(ids.includes(T!.nid), "目標被打到");
    assert.ok(ids.includes(N!.nid), "目標旁的怪物被打到（範圍中心＝目標）");
    assert.ok(!ids.includes(F!.nid), "施放者旁、離目標遠的怪物沒被打到");
    const tHit = hits.find((h) => h.t === T!.nid)!;
    if (!tHit.ms) assert.equal(T!.ctl.instance.currentHp, Math.max(0, hp0.T - tHit.d), "實際扣血＝傷害（不重複）");
    assert.equal(F!.ctl.instance.currentHp, hp0.F);
    assert.ok(Math.abs(flightMs - expected) < 250, `命中時間 ${flightMs} ms ≈ 畫面落下 ${expected} ms`);
    assert.equal(JSON.stringify(wh), JSON.stringify(hits), "旁觀者收到相同的命中");
  } finally {
    a.stop();
    w.stop();
    await srv.stop();
  }
});

test("目標失效：放出前死亡 → 取消（不換目標）；放出後死亡 → 魔法彈消失、星隕在最後位置落地；治療目標離線／倒地 → 取消", async () => {
  const srv = await startServer();
  const a = new CombatBot(srv, "loseA");
  const b = new CombatBot(srv, "loseB");
  try {
    await a.online();
    await b.online();
    await useStaff(srv, a);
    const cb = room(srv, a).combat!;
    const o = openArea(srv, a);
    const list = bobos(srv, a);
    // 伺服器內部：這次施放的投射物是否已放出（測試用來精準選擇「放出前／後」的時間點）
    const released = (c: number) => (cb as unknown as { locks: Map<number, { released: boolean }> }).locks.get(c)?.released === true;
    const kill = (m: ServerMonster) => m.ctl.instance.receiveDamage(m.ctl.instance.currentHp, room(srv, a).clock, "normal");
    const out: Record<string, unknown> = {};
    const waitIdle = () => untilT(() => !(sp(srv, a).cs.busyUntil > room(srv, a).clock) && !((sp(srv, a).cs.cds.get("star_meteor") ?? 0) > room(srv, a).clock) && !((sp(srv, a).cs.cds.get("staff_cast") ?? 0) > room(srv, a).clock), 6000, "idle");
    // 1) 星隕：放出前目標死亡 → 取消、旁邊的怪物不受傷
    {
      const [T, N] = [list[0]!, list[1]!];
      putMonster(T, o.x + 8, o.z);
      putMonster(N, o.x + 8.8, o.z);
      placePlayer(srv, a, o.x, o.z);
      await sleep(200);
      const hpN = N.ctl.instance.currentHp;
      const n0 = a.ev.length;
      const r = await cmd(a, "sk", { s: "star_meteor", t: T.nid });
      assert.equal(r.ok, true, String(r.err));
      const c = (r.data as { c: number }).c;
      assert.equal(released(c), false, "還沒放出");
      kill(T);
      await untilT(() => a.ev.slice(n0).some((e) => e.k === "end" && e.c === c), 6000, "end1");
      const evs = a.ev.slice(n0).filter((e) => "c" in e && e.c === c);
      out.beforeRelease = { kinds: evs.map((e) => e.k), cancel: evs.find((e) => e.k === "cancel") };
      assert.ok(evs.some((e) => e.k === "cancel" && e.why === "target_lost"), "取消事件");
      assert.equal(evs.filter((e) => e.k === "hit").length, 0, "沒有任何命中");
      assert.equal(N.ctl.instance.currentHp, hpN, "旁邊的怪物不受傷（不換目標）");
    }
    // 2) 魔法彈：放出後目標死亡 → 消失，不打旁邊的怪物
    await waitIdle();
    {
      const [T, N] = [list[2]!, list[3]!];
      putMonster(T, o.x + 8.5, o.z);
      putMonster(N, o.x + 8.9, o.z + 0.2);
      placePlayer(srv, a, o.x, o.z);
      await sleep(200);
      const hpN = N.ctl.instance.currentHp;
      const n0 = a.ev.length;
      const r = await cmd(a, "sk", { s: "staff_cast", t: T.nid });
      assert.equal(r.ok, true, String(r.err));
      const c = (r.data as { c: number }).c;
      await untilT(() => released(c), 4000, "bolt released"); // 放出之後、抵達（約 +0.77 s）之前
      const kr = kill(T);
      out.boltDbg = { T: T.nid, N: N.nid, kr, alive: T.ctl.instance.isAlive, castT: (a.ev.slice(n0).find((e) => e.k === "cast") as Cast | undefined)?.t };
      await untilT(() => a.ev.slice(n0).some((e) => e.k === "end" && e.c === c) && a.ev.slice(n0).some((e) => e.k === "hit" && e.c === c), 6000, "end2");
      const evs = a.ev.slice(n0).filter((e) => "c" in e && e.c === c);
      const hits = evs.filter((e): e is Hit => e.k === "hit");
      out.boltAfterRelease = { kinds: evs.map((e) => e.k), hits, fizzled: cb.counters.projectilesFizzled };
      results.targetLost = out;
      assert.ok(hits.length === 1 && hits[0]!.t === T.nid && hits[0]!.d === 0 && hits[0]!.ms === 1, "魔法彈消失（0 傷害）");
      assert.equal(N.ctl.instance.currentHp, hpN, "不改打旁邊的怪物");
    }
    // 3) 星隕：放出後目標死亡 → 在最後位置落地，範圍內其他怪物受傷
    await waitIdle();
    {
      const [T, N] = [list[4]!, list[5]!];
      putMonster(T, o.x + 8, o.z);
      putMonster(N, o.x + 9, o.z + 0.4);
      placePlayer(srv, a, o.x, o.z);
      await sleep(200);
      const n0 = a.ev.length;
      const r = await cmd(a, "sk", { s: "star_meteor", t: T.nid });
      assert.equal(r.ok, true, String(r.err));
      const c = (r.data as { c: number }).c;
      await untilT(() => released(c), 4000, "meteor released"); // 放出之後、落地（+0.59 s）之前
      kill(T);
      await untilT(() => a.ev.slice(n0).some((e) => e.k === "end" && e.c === c) && a.ev.slice(n0).some((e) => e.k === "hit" && e.c === c), 6000, "end3");
      const hits = a.ev.slice(n0).filter((e): e is Hit => e.k === "hit" && e.c === c);
      out.meteorAfterRelease = { hits };
      assert.ok(hits.some((h) => h.t === N.nid), "在目標最後位置落地，範圍內其他怪物受傷");
      assert.ok(!hits.some((h) => h.t === T.nid && h.d > 0), "已死亡的目標不再扣血");
    }
    // 4) 治療目標離線、倒地 → 取消
    await waitIdle();
    for (const how of ["offline", "down"] as const) {
      const pb = sp(srv, b);
      placePlayer(srv, a, o.x, o.z);
      placePlayer(srv, b, o.x + 3, o.z);
      pb.cs.hp = 40;
      await untilT(() => !((sp(srv, a).cs.cds.get("test_heal") ?? 0) > room(srv, a).clock) && !(sp(srv, a).cs.busyUntil > room(srv, a).clock), 6000, "heal cd");
      await untilT(() => b.c.state === "online", 8000, "b online");
      await sleep(200);
      const n0 = a.ev.length;
      const r = await cmd(a, "sk", { s: "test_heal", tp: b.c.pid });
      assert.equal(r.ok, true, String(r.err));
      const c = (r.data as { c: number }).c;
      await sleep(150);
      if (how === "offline") b.c.dropConnection();
      else pb.down = true;
      await untilT(() => a.ev.slice(n0).some((e) => e.k === "end" && e.c === c), 6000, "heal end");
      const evs = a.ev.slice(n0).filter((e) => "c" in e && e.c === c);
      out[`heal_${how}`] = evs.map((e) => (e.k === "cancel" ? `cancel:${e.why}` : e.k));
      assert.ok(evs.some((e) => e.k === "cancel"), `治療目標${how} → 取消`);
      assert.ok(!evs.some((e) => e.k === "heal"), "沒有治療");
      assert.equal(pb.cs.hp, 40, "血量不變");
      pb.down = false;
    }
    results.targetLost = out;
  } finally {
    a.stop();
    b.stop();
    await srv.stop();
  }
});

test("多人同時施放同一目標、施放中斷線重連：每下命中只結算一次、血量帳目正確、目標死亡後不換目標", async () => {
  const srv = await startServer({ graceMs: 6000 });
  const bots = [new CombatBot(srv, "multiA"), new CombatBot(srv, "multiB"), new CombatBot(srv, "multiC")];
  try {
    for (const b of bots) await b.online();
    for (const b of bots) await useStaff(srv, b);
    const o = openArea(srv, bots[0]!);
    const [T, N] = bobos(srv, bots[0]!);
    putMonster(T!, o.x + 7, o.z);
    putMonster(N!, o.x + 7.6, o.z + 0.3);
    bots.forEach((b, i) => placePlayer(srv, b, o.x, o.z + (i - 1) * 1.2));
    await sleep(300);
    // 三人同時施放：A 星隕、B 魔法彈、C 魔法彈；A 送出後立刻斷線（已送出的施放照常結算）
    const rs = await Promise.all([cmd(bots[0]!, "sk", { s: "star_meteor", t: T!.nid }), cmd(bots[1]!, "sk", { s: "staff_cast", t: T!.nid }), cmd(bots[2]!, "sk", { s: "staff_cast", t: T!.nid })]);
    assert.ok(rs.every((r) => r.ok), JSON.stringify(rs.map((r) => r.err)));
    bots[0]!.c.dropConnection();
    const casts = rs.map((r) => (r.data as { c: number }).c);
    const watcher = bots[2]!;
    await untilT(() => casts.every((c) => watcher.ev.some((e) => e.k === "end" && e.c === c)), 8000, "all end");
    await untilT(() => bots[0]!.c.state === "online", 8000, "A reconnected");
    const hits = watcher.ev.filter((e): e is Hit => e.k === "hit" && casts.includes(e.c));
    const keys = hits.map((h) => `${h.c}|${h.h}|${h.t}`);
    // 血量帳目（同一隻怪依事件順序）
    let ledgerBad = 0;
    const last = new Map<number, number>();
    const hp0 = new Map([[T!.nid, 60], [N!.nid, 60]]);
    for (const h of hits) {
      const prev = last.get(h.t) ?? hp0.get(h.t)!;
      if (!h.ms && h.hp !== Math.max(0, prev - h.d)) ledgerBad++;
      if (!h.ms) last.set(h.t, h.hp);
    }
    const killHits = hits.filter((h) => h.kl).length;
    const deaths = watcher.ev.filter((e) => e.k === "die" && (e.m === T!.nid || e.m === N!.nid)).length;
    results.multi = { casts, hits: hits.map((h) => ({ c: h.c, h: h.h, t: h.t, d: h.d, ms: h.ms, kl: h.kl, hp: h.hp })), ledgerBad, killHits, deaths, cancels: watcher.ev.filter((e) => e.k === "cancel").length, Thp: T!.ctl.instance.currentHp };
    assert.equal(new Set(keys).size, keys.length, "每下命中只結算一次");
    assert.equal(ledgerBad, 0, "血量帳目正確");
    assert.equal(killHits, deaths, "每次死亡只結算一次");
    // 只會打到目標或以目標為中心的範圍內怪物（魔法彈半徑 1.1 m、星隕 3 m，C 的技能設定），不會換成其他目標
    assert.ok(hits.every((h) => h.t === T!.nid || h.t === N!.nid), "沒有換目標");
    // A 重連後可以再次施放（冷卻照算）
    await sleep(3200);
    const again = await cmd(bots[0]!, "sk", { s: "star_meteor", t: T!.ctl.instance.isAlive ? T!.nid : N!.nid });
    assert.ok(again.ok || again.err === "bad_target" || again.err === "out_of_range", String(again.err));
  } finally {
    for (const b of bots) b.stop();
    await srv.stop();
  }
});

test("規則常數：伺服器寬限與指定目標設定可讀（給 Claude A 對照）", () => {
  results.rules = { latencySlack: RULES.latencySlack, impactSlack: RULES.impactSlack, cooldownSlack: RULES.cooldownSlack };
  assert.ok(RULES.latencySlack > 0);
});
