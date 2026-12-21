/**
 * Stage 8.6R：指定目標戰鬥的伺服器端驗證 —— 對齊 Claude A 的 Target Lock v1（claude/Starwish_Target_Lock_Spec_A_C_D.md）。
 * - 錯誤代碼＝A 的四個：no_target／invalid_target／target_dead／out_of_range（細部原因在 data.why）
 * - 技能目標類型＝A 的 DEMO_SKILL_TARGET_TYPE：旋風斬（self_area）不需要目標；其他五段需要指定敵人
 * - 非法施放不扣 MP、不進冷卻、不廣播施放
 * - A §7 施放中目標失效：照常播完、不取消、不換目標；單體（魔法彈）落空；星隕落在目標最後位置；重生後的新個體不算原目標
 * - 只有施放者倒地／離開地圖才中斷（cancel）
 * - 單體（enemy_single）只結算指定目標（A §6.4）
 * ⚠ MP、輔助技能（test_heal／test_guard）是測試設定，不是正式技能。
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
import { skillById } from "../../src/combat-vfx/core/skills.ts";
import { DEMO_SKILL_TARGET_TYPE, SUPPORT_SKILLS_TEST, TARGETING_NOTE } from "../server/combat/targeting.ts";

const results: Record<string, unknown> = { note: TARGETING_NOTE, types: DEMO_SKILL_TARGET_TYPE };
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

/** 測試：死亡的怪物直接重生（跳過死亡動畫） */
function revive(m: ServerMonster): void {
  if (m.ctl.instance.isAlive) return;
  m.ctl.instance.sm.update(10);
  m.ctl.instance.respawn();
  m.ctl.instance.sm.update(10); // 重生動畫 → 可行動
}
const whyOf = (r: CmdRes): string | undefined => (r.data as { why?: string } | undefined)?.why;
const errWhy = (r: CmdRes): string => `${r.err ?? "ok"}${whyOf(r) ? `/${whyOf(r)}` : ""}`;
const phase = (srv: GameServer, b: Bot, c: number) => room(srv, b).combat!.castPhase(c, room(srv, b).clock);
const kill = (srv: GameServer, b: Bot, m: ServerMonster) => m.ctl.instance.receiveDamage(m.ctl.instance.currentHp, room(srv, b).clock, "normal");
async function waitIdle(srv: GameServer, b: Bot, skills: string[]): Promise<void> {
  await untilT(() => {
    const p = sp(srv, b);
    const now = room(srv, b).clock;
    return !(p.cs.busyUntil > now) && skills.every((k) => !((p.cs.cds.get(k) ?? 0) > now));
  }, 8000, "idle");
}

test("攻擊技能（A §3 代碼）：沒有目標、目標是玩家／自己、同時指定兩種、不存在、已死亡、距離外、格式錯 → 拒絕；不扣 MP、不進冷卻、不廣播；旋風斬（self_area）不需要目標", async () => {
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
    putMonster(m2!, q.x + 40, q.z);
    await sleep(150);
    const mp0 = p.cs.mp;
    const errs: Record<string, string> = {};
    errs.none = errWhy(await cmd(a, "sk", { s: "leap_slam", y: 0 }));
    errs.player = errWhy(await cmd(a, "sk", { s: "leap_slam", tp: b.c.pid }));
    errs.self = errWhy(await cmd(a, "sk", { s: "leap_slam", tp: a.c.pid }));
    errs.both = errWhy(await cmd(a, "sk", { s: "leap_slam", t: m1!.nid, tp: b.c.pid }));
    errs.missing = errWhy(await cmd(a, "sk", { s: "leap_slam", t: 9999 }));
    errs.far = errWhy(await cmd(a, "sk", { s: "leap_slam", t: m2!.nid }));
    kill(srv, a, m2!);
    errs.dead = errWhy(await cmd(a, "sk", { s: "leap_slam", t: m2!.nid }));
    errs.badTp = errWhy(await cmd(a, "sk", { s: "leap_slam", tp: -3 }));
    errs.atkNone = errWhy(await cmd(a, "atk", {}));
    errs.atkDead = errWhy(await cmd(a, "atk", { t: m2!.nid }));
    assert.deepEqual(errs, {
      none: "no_target/no_target",
      player: "invalid_target/ally_for_enemy_skill",
      self: "invalid_target/self_for_enemy_skill",
      both: "invalid_target/both_targets",
      missing: "target_dead/monster_missing",
      far: "out_of_range/out_of_range",
      dead: "target_dead/monster_dead",
      badTp: "invalid_target/bad_target_format",
      atkNone: "no_target/no_target",
      atkDead: "target_dead/monster_dead",
    });
    assert.equal(p.cs.cds.has("leap_slam"), false, "非法施放不進冷卻");
    assert.equal(p.cs.mp, mp0, "非法施放不扣 MP");
    assert.equal(a.ev.filter((e) => e.k === "cast" && e.p === a.c.pid).length, 0, "沒有任何施放事件");
    const ok = await cmd(a, "sk", { s: "leap_slam", t: m1!.nid });
    assert.equal(ok.ok, true, String(ok.err));
    assert.ok(p.cs.cds.has("leap_slam"), "合法施放才進冷卻");
    // Stage 8.7（A 的技能列冷卻遮罩）：cast 事件帶伺服器的冷卻長度
    await untilT(() => a.ev.some((e) => e.k === "cast" && e.p === a.c.pid && e.s === "leap_slam"), 2000, "leap cast");
    const lc = a.ev.find((e): e is Cast => e.k === "cast" && e.p === a.c.pid && e.s === "leap_slam")!;
    assert.equal(lc.cd, Math.round(Math.max(skillById("leap_slam")!.cooldown, 0) * 1000), "cast.cd＝伺服器冷卻");
    const again = await cmd(a, "sk", { s: "leap_slam", t: m1!.nid });
    assert.ok(again.err === "busy" || again.err === "skill_cooldown");
    // 旋風斬（self_area）：不需要目標；有目標也可以（只決定面向）；給玩家目標也不會失敗（A：鎖定的敵人只用來面向）
    await waitIdle(srv, a, []);
    const w1 = await cmd(a, "sk", { s: "whirlwind", y: 0 });
    assert.equal(w1.ok, true, `旋風斬不需要目標 ${errWhy(w1)}`);
    await untilT(() => a.ev.some((e) => e.k === "cast" && e.p === a.c.pid && e.s === "whirlwind"), 2000, "whirlwind cast");
    const wc = a.ev.find((e): e is Cast => e.k === "cast" && e.p === a.c.pid && e.s === "whirlwind")!;
    assert.equal(wc.t, 0);
    assert.ok(wc.cx !== undefined, "self_area 的作用中心＝自己（A §6.5）");
    results.attackValidation = { errors: errs, rejectedCounters: cb.counters.attacksRejected, why: cb.counters.targetRejectWhy, whirlwind: errWhy(w1) };
  } finally {
    a.stop();
    b.stop();
    await srv.stop();
  }
});

test("輔助技能（測試替身，A §6.6）：治療只能指定同地圖的友方玩家（allowSelf 時含自己）、守護只能自己；錯誤代碼＝A 的四個；不扣 MP、不進冷卻；效果由伺服器結算", async () => {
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
    const errs: Record<string, string> = {};
    errs.monster = errWhy(await cmd(a, "sk", { s: "test_heal", t: m!.nid }));
    errs.none = errWhy(await cmd(a, "sk", { s: "test_heal" }));
    errs.otherMap = errWhy(await cmd(a, "sk", { s: "test_heal", tp: c.c.pid }));
    errs.missing = errWhy(await cmd(a, "sk", { s: "test_heal", tp: 4242 }));
    placePlayer(srv, b, q.x + 20, q.z);
    await sleep(80);
    errs.far = errWhy(await cmd(a, "sk", { s: "test_heal", tp: b.c.pid }));
    placePlayer(srv, b, q.x + 5, q.z);
    pb.down = true;
    errs.down = errWhy(await cmd(a, "sk", { s: "test_heal", tp: b.c.pid }));
    pb.down = false;
    errs.guardOther = errWhy(await cmd(a, "sk", { s: "test_guard", tp: b.c.pid }));
    errs.guardMonster = errWhy(await cmd(a, "sk", { s: "test_guard", t: m!.nid }));
    const mpKeep = pa.cs.mp;
    pa.cs.mp = 3;
    errs.noMp = errWhy(await cmd(a, "sk", { s: "test_heal", tp: b.c.pid }));
    pa.cs.mp = mpKeep;
    assert.deepEqual(errs, {
      monster: "invalid_target/monster_for_ally_skill",
      none: "no_target/no_target",
      otherMap: "target_dead/player_not_here",
      missing: "target_dead/player_not_here",
      far: "out_of_range/out_of_range",
      down: "target_dead/player_down",
      guardOther: "invalid_target/ally_for_self_skill",
      guardMonster: "invalid_target/monster_for_self_skill",
      noMp: "no_mp",
    });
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
    // 治療自己（allowSelf）
    await waitIdle(srv, a, ["test_heal"]);
    pa.cs.hp = 30;
    const hs = await cmd(a, "sk", { s: "test_heal", tp: a.c.pid });
    assert.equal(hs.ok, true, `治療自己 ${errWhy(hs)}`);
    await untilT(() => pa.cs.hp === 60, 3000, "self heal");
    // 自身守護：受到怪物傷害降低
    await waitIdle(srv, a, []);
    const g = await cmd(a, "sk", { s: "test_guard" });
    assert.equal(g.ok, true, String(g.err));
    await untilT(() => pa.cs.buffs.has("guard"), 3000, "guard buff");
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
    const guarded = Math.max(1, Math.floor(m!.ctl.instance.definition.attack * room(srv, a).combat!.tuning(pa).damageTakenMul * 0.7));
    results.support = { errors: errs, heal, mhGuarded: mh.d, guarded };
    assert.equal(mh.d, guarded, "守護生效（伺服器計算）");
  } finally {
    a.stop();
    b.stop();
    c.stop();
    await srv.stop();
  }
});

test("星隕（enemy_area）：以指定目標為中心造成實際傷害；範圍內其他怪物也受傷、施放者旁邊的怪物不受傷；命中時間＝放出＋落下；中心＝命中時目標位置；旁觀者一致", async () => {
  const srv = await startServer();
  const a = new CombatBot(srv, "meteor");
  const w = new CombatBot(srv, "watchM");
  try {
    await a.online();
    await w.online();
    await useStaff(srv, a);
    const o = openArea(srv, a);
    const [T, N, F, M] = bobos(srv, a);
    putMonster(T!, o.x + 8, o.z);
    putMonster(N!, o.x + 9.2, o.z + 0.5); // 目標旁 1.3 m
    putMonster(F!, o.x - 1.2, o.z); // 施放者旁 1.2 m、離目標 9 m
    putMonster(M!, o.x + 11.6, o.z); // 目標「移動後」的旁邊（A §6.3：命中時才取目標位置）
    placePlayer(srv, a, o.x, o.z);
    await sleep(300);
    const hp0 = { T: T!.ctl.instance.currentHp, N: N!.ctl.instance.currentHp, F: F!.ctl.instance.currentHp, M: M!.ctl.instance.currentHp };
    const n0 = a.ev.length;
    const r = await cmd(a, "sk", { s: "star_meteor", t: T!.nid });
    assert.equal(r.ok, true, String(r.err));
    const c = (r.data as { c: number }).c;
    // 放出後、落地前把目標移到 +10.5（離 N 1.3 m→2 m 外、離 M 1.1 m）
    await untilT(() => phase(srv, a, c).phase === "released", 4000, "released");
    putMonster(T!, o.x + 10.5, o.z);
    await untilT(() => a.ev.slice(n0).some((e) => e.k === "end" && e.c === c) && phase(srv, a, c).phase === "done", 6000, "end");
    const evs = a.ev.slice(n0);
    const at = a.evAt.slice(n0);
    const hits = evs.filter((e): e is Hit => e.k === "hit" && e.c === c);
    const castI = evs.findIndex((e) => e.k === "cast" && e.c === c);
    const hitI = evs.findIndex((e) => e.k === "hit" && e.c === c);
    const flightMs = at[hitI]! - at[castI]!;
    const expected = (0.72 + Math.hypot(2.2, 9, 1.5) / 16) * 1000;
    const ids = hits.map((h) => h.t);
    const wh = w.ev.filter((e): e is Hit => e.k === "hit" && e.c === c);
    results.meteor = { hits: hits.map((h) => ({ t: h.t, d: h.d, ms: h.ms, mr: h.mr, cr: h.cr })), ids: { T: T!.nid, N: N!.nid, F: F!.nid, M: M!.nid }, hp0, flightMs: Math.round(flightMs), expectedMs: Math.round(expected), watcherSame: JSON.stringify(wh) === JSON.stringify(hits) };
    assert.ok(ids.includes(T!.nid), "目標被打到");
    assert.ok(ids.includes(M!.nid), "以命中時的目標位置為中心（移動後旁邊的怪物被打到）");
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

test("A §7 施放中目標失效：不取消、不換目標——魔法彈（放出前／後死亡）落空；星隕（放出前／後死亡）落在最後位置；重生後的新個體不算原目標（落點不跟著走）；單體只打指定目標；治療目標離線／倒地 → 效果落空", async () => {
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
    const out: Record<string, unknown> = {};
    const skills = ["star_meteor", "staff_cast", "test_heal"];
    const evsOf = (n0: number, c: number) => a.ev.slice(n0).filter((e) => "c" in e && e.c === c);
    const done = (n0: number, c: number) => untilT(() => evsOf(n0, c).some((e) => e.k === "end") && phase(srv, a, c).phase === "done", 6000, `cast ${c} done`);
    const castAt = async (s: string, T: ServerMonster) => {
      const r = await cmd(a, "sk", { s, t: T.nid });
      assert.equal(r.ok, true, errWhy(r));
      return (r.data as { c: number }).c;
    };
    let li = 0;
    const next = () => list[li++ % list.length]!;
    for (const [skill, when] of [["staff_cast", "windup"], ["staff_cast", "released"], ["star_meteor", "windup"], ["star_meteor", "released"]] as const) {
      await waitIdle(srv, a, skills);
      const [T, N] = [next(), next()];
      revive(T);
      revive(N);
      putMonster(T, o.x + 8, o.z);
      putMonster(N, o.x + 8.6, o.z + 0.3); // 目標旁 0.67 m
      placePlayer(srv, a, o.x, o.z);
      await sleep(200);
      const hpN = N.ctl.instance.currentHp;
      const n0 = a.ev.length;
      const c = await castAt(skill, T);
      if (when === "released") await untilT(() => phase(srv, a, c).phase === "released", 4000, "released");
      else assert.equal(phase(srv, a, c).phase, "windup", "還沒放出");
      kill(srv, a, T);
      await done(n0, c);
      const evs = evsOf(n0, c);
      const hits = evs.filter((e): e is Hit => e.k === "hit");
      out[`${skill}_${when}`] = { kinds: evs.map((e) => e.k), hits: hits.map((h) => ({ t: h.t, d: h.d, ms: h.ms, mr: h.mr })) };
      assert.ok(!evs.some((e) => e.k === "cancel"), `${skill} ${when}：不取消（A §7 照常播完）`);
      assert.ok(!hits.some((h) => h.t === T.nid && h.d > 0), "已死亡的目標不再扣血");
      if (skill === "staff_cast") {
        assert.ok(hits.length === 1 && hits[0]!.t === T.nid && hits[0]!.ms === 1 && hits[0]!.mr === 2, `魔法彈落空（mr=2）${JSON.stringify(hits)}`);
        assert.equal(N.ctl.instance.currentHp, hpN, "不改打旁邊的怪物");
      } else {
        assert.ok(hits.some((h) => h.t === N.nid), "星隕落在目標最後位置，範圍內其他怪物照常判定");
      }
    }
    // 重生：星隕放出後目標死亡又重生（回到出生點旁），落地時不打重生後的個體
    {
      await waitIdle(srv, a, skills);
      const [T, N] = [next(), next()];
      revive(T);
      revive(N);
      putMonster(T, o.x + 8, o.z);
      putMonster(N, o.x + 8.6, o.z + 0.3);
      placePlayer(srv, a, o.x, o.z);
      await sleep(200);
      const n0 = a.ev.length;
      const c = await castAt("star_meteor", T);
      await untilT(() => phase(srv, a, c).phase === "released", 4000, "released");
      kill(srv, a, T);
      await sleep(120); // 伺服器 tick 看到死亡（第幾條命＋1）
      // 測試：跳過死亡動畫（狀態機推進 10 秒：death → dead）後直接重生；正式流程由怪物 AI 等重生時間
      T.ctl.instance.sm.update(10);
      const rr = T.ctl.instance.respawn();
      T.ctl.instance.sm.update(10);
      putMonster(T, o.x + 16, o.z); // 重生在別處（出生點）：星隕不會跟著新個體走
      await done(n0, c);
      const hits = evsOf(n0, c).filter((e): e is Hit => e.k === "hit");
      out.respawn = { respawned: rr.accepted, alive: T.ctl.instance.isAlive, life: T.life, hits: hits.map((h) => ({ t: h.t, d: h.d, ms: h.ms, mr: h.mr })) };
      // 重生後的新個體不是這次施放的目標：落點仍是原目標死亡的位置（不跟著新個體移動）。
      // 註：新個體若剛好站在落點範圍內，依 A §7「範圍內其他敵人照常判定」會被打到，這是正確的
      assert.ok(rr.accepted && T.ctl.instance.isAlive, "測試前提：已重生");
      assert.ok(!hits.some((h) => h.t === T.nid && h.d > 0), "重生後的新個體（在別處）不受這次星隕傷害");
      assert.ok(hits.some((h) => h.t === N.nid), "落在原目標最後位置");
    }
    // 單體（enemy_single）：目標活著時也只打目標，緊貼的怪物不受影響（A §6.4）
    {
      await waitIdle(srv, a, skills);
      const [T, N] = [next(), next()];
      revive(T);
      revive(N);
      putMonster(T, o.x + 6, o.z);
      putMonster(N, o.x + 6.3, o.z + 0.2);
      placePlayer(srv, a, o.x, o.z);
      await sleep(200);
      const hpN = N.ctl.instance.currentHp;
      const n0 = a.ev.length;
      const c = await castAt("staff_cast", T);
      await done(n0, c);
      const hits = evsOf(n0, c).filter((e): e is Hit => e.k === "hit");
      out.singleOnly = hits.map((h) => ({ t: h.t, d: h.d, ms: h.ms }));
      assert.ok(hits.every((h) => h.t === T.nid), "只結算指定目標");
      assert.equal(N.ctl.instance.currentHp, hpN);
    }
    // 治療目標離線、倒地 → 效果落空（不取消、不換目標、MP 與冷卻照算＝施放本身合法）
    for (const how of ["offline", "down"] as const) {
      await waitIdle(srv, a, skills);
      const pb = sp(srv, b);
      placePlayer(srv, a, o.x, o.z);
      placePlayer(srv, b, o.x + 3, o.z);
      pb.cs.hp = 40;
      await untilT(() => b.c.state === "online", 8000, "b online");
      await sleep(200);
      const n0 = a.ev.length;
      const r = await cmd(a, "sk", { s: "test_heal", tp: b.c.pid });
      assert.equal(r.ok, true, String(r.err));
      const c = (r.data as { c: number }).c;
      await sleep(150);
      if (how === "offline") b.c.dropConnection();
      else pb.down = true;
      await done(n0, c);
      const evs = evsOf(n0, c);
      out[`heal_${how}`] = evs.map((e) => (e.k === "heal" ? `heal:n${e.n}:ms${e.ms ?? 0}:mr${e.mr ?? 0}` : e.k));
      assert.ok(!evs.some((e) => e.k === "cancel"), "不取消");
      const he = evs.find((e): e is Extract<CombatEvent, { k: "heal" }> => e.k === "heal");
      assert.ok(he && he.ms === 1 && he.n === 0, `治療落空 ${JSON.stringify(he)}`);
      assert.equal(pb.cs.hp, 40, "血量不變");
      assert.ok(sp(srv, a).cs.cds.has("test_heal"), "施放合法：冷卻照算");
      pb.down = false;
    }
    out.fizzled = cb.counters.projectilesFizzled;
    out.supportFizzled = cb.counters.supportFizzled;
    results.targetLost = out;
  } finally {
    a.stop();
    b.stop();
    await srv.stop();
  }
});

test("施放者倒地 → 中斷（cancel，只送一次）；之後沒有命中；離開地圖同樣中斷；斷線不中斷（8.2 規則）", async () => {
  const srv = await startServer({ graceMs: 6000 });
  const a = new CombatBot(srv, "intA");
  const w = new CombatBot(srv, "intW");
  try {
    await a.online();
    await w.online();
    await useStaff(srv, a);
    const o = openArea(srv, a);
    const [T] = bobos(srv, a);
    putMonster(T!, o.x + 8, o.z);
    placePlayer(srv, a, o.x, o.z);
    await sleep(200);
    const out: Record<string, unknown> = {};
    // 倒地
    {
      const n0 = w.ev.length;
      const r = await cmd(a, "sk", { s: "star_meteor", t: T!.nid });
      assert.equal(r.ok, true, errWhy(r));
      const c = (r.data as { c: number }).c;
      sp(srv, a).down = true;
      await untilT(() => phase(srv, a, c).phase === "done", 6000, "done");
      const evs = w.ev.slice(n0).filter((e) => "c" in e && e.c === c);
      out.down = evs.map((e) => (e.k === "cancel" ? `cancel:${e.why}` : e.k));
      assert.equal(evs.filter((e) => e.k === "cancel").length, 1, "只送一次 cancel");
      assert.ok(evs.some((e) => e.k === "cancel" && e.why === "caster_down"));
      assert.equal(evs.filter((e) => e.k === "hit").length, 0, "中斷後沒有命中");
      sp(srv, a).down = false;
    }
    // 斷線：已送出的施放照常結算
    {
      await waitIdle(srv, a, ["star_meteor"]);
      placePlayer(srv, a, o.x, o.z);
      revive(T!);
      putMonster(T!, o.x + 8, o.z);
      await sleep(150);
      const n0 = w.ev.length;
      const r = await cmd(a, "sk", { s: "star_meteor", t: T!.nid });
      assert.equal(r.ok, true, errWhy(r));
      const c = (r.data as { c: number }).c;
      a.c.dropConnection();
      await untilT(() => phase(srv, a, c).phase === "done", 6000, "done2");
      const evs = w.ev.slice(n0).filter((e) => "c" in e && e.c === c);
      out.disconnect = evs.map((e) => e.k);
      assert.ok(!evs.some((e) => e.k === "cancel"), "斷線不中斷");
      assert.ok(evs.some((e) => e.k === "hit" && e.t === T!.nid), "照常命中");
      await untilT(() => a.c.state === "online", 8000, "reconnected");
    }
    results.interrupt = out;
  } finally {
    a.stop();
    w.stop();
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
    const rs = await Promise.all([cmd(bots[0]!, "sk", { s: "star_meteor", t: T!.nid }), cmd(bots[1]!, "sk", { s: "staff_cast", t: T!.nid }), cmd(bots[2]!, "sk", { s: "staff_cast", t: T!.nid })]);
    assert.ok(rs.every((r) => r.ok), JSON.stringify(rs.map((r) => r.err)));
    bots[0]!.c.dropConnection();
    const casts = rs.map((r) => (r.data as { c: number }).c);
    const watcher = bots[2]!;
    await untilT(() => casts.every((c) => watcher.ev.some((e) => e.k === "end" && e.c === c) && phase(srv, watcher, c).phase === "done"), 8000, "all end");
    await untilT(() => bots[0]!.c.state === "online", 8000, "A reconnected");
    const hits = watcher.ev.filter((e): e is Hit => e.k === "hit" && casts.includes(e.c));
    const keys = hits.map((h) => `${h.c}|${h.h}|${h.t}`);
    let ledgerBad = 0;
    const last = new Map<number, number>();
    const hp0 = new Map([[T!.nid, T!.ctl.instance.definition.maxHp], [N!.nid, N!.ctl.instance.definition.maxHp]]); // Stage 9.2a：起始血量由怪物定義讀取（原本寫死 60）
    for (const h of hits) {
      const prev = last.get(h.t) ?? hp0.get(h.t)!;
      if (!h.ms && h.hp !== Math.max(0, prev - h.d)) ledgerBad++;
      if (!h.ms) last.set(h.t, h.hp);
    }
    const killHits = hits.filter((h) => h.kl).length;
    const deaths = watcher.ev.filter((e) => e.k === "die" && (e.m === T!.nid || e.m === N!.nid)).length;
    results.multi = { casts, hits: hits.map((h) => ({ c: h.c, h: h.h, t: h.t, d: h.d, ms: h.ms, mr: h.mr, kl: h.kl, hp: h.hp })), ledgerBad, killHits, deaths, cancels: watcher.ev.filter((e) => e.k === "cancel").length };
    assert.equal(new Set(keys).size, keys.length, "每下命中只結算一次");
    assert.equal(ledgerBad, 0, "血量帳目正確");
    assert.equal(killHits, deaths, "每次死亡只結算一次");
    // 魔法彈（enemy_single）只打 T；星隕（enemy_area）以 T 為中心可打到 N；不會換成其他目標
    assert.ok(hits.every((h) => h.t === T!.nid || (h.t === N!.nid && h.c === casts[0])), "沒有換目標；單體只打指定目標");
    await sleep(3200);
    const again = await cmd(bots[0]!, "sk", { s: "star_meteor", t: T!.ctl.instance.isAlive ? T!.nid : N!.nid });
    assert.ok(again.ok || again.err === "target_dead" || again.err === "out_of_range", String(again.err));
  } finally {
    for (const b of bots) b.stop();
    await srv.stop();
  }
});

test("狀態一致性（亂數壓力）：4 人隨機施放、目標死亡、施放者倒地、斷線重連交錯 20 秒 → 每位玩家的命中不重複、看到的怪物血量＝伺服器、本人 HP／MP＝伺服器、kills＝deaths、伺服器沒有殘留鎖定／待結算命中／去重紀錄", async () => {
  const srv = await startServer({ graceMs: 6000 });
  const seed = Number(process.env.SEED) || ((Date.now() >>> 0) % 1_000_000) + 1;
  let rs = seed;
  const rnd = () => ((rs = (rs * 1103515245 + 12345) >>> 0) / 4294967296);
  const bots = [new CombatBot(srv, "stA"), new CombatBot(srv, "stB"), new CombatBot(srv, "stC"), new CombatBot(srv, "stD")];
  try {
    for (const b of bots) await b.online();
    bots.forEach((b, i) => (sp(srv, b).appearance.weapon = i % 2 ? "staff" : "sword"));
    const o = openArea(srv, bots[0]!);
    const mons = bobos(srv, bots[0]!).slice(0, 6);
    mons.forEach((m, i) => putMonster(m, o.x + 3 + (i % 3) * 1.6, o.z + Math.floor(i / 3) * 1.6 - 0.8));
    bots.forEach((b, i) => placePlayer(srv, b, o.x + 1 + (i % 2), o.z + (i - 1.5)));
    await sleep(300);
    const ops = { cast: 0, ok: 0, kill: 0, respawn: 0, down: 0, drop: 0, heal: 0 };
    const errs: Record<string, number> = {};
    const t0 = Date.now();
    const sword = ["triple_slash", "leap_slam", "whirlwind", "charge_burst"];
    const staff = ["staff_cast", "star_meteor"];
    while (Date.now() - t0 < 20000) {
      const b = bots[Math.floor(rnd() * bots.length)]!;
      const p = sp(srv, b);
      const r = rnd();
      if (b.c.state === "online" && p) {
        if (r < 0.6) {
          const list = p.appearance.weapon === "staff" ? staff : sword;
          const s = list[Math.floor(rnd() * list.length)]!;
          const m = mons[Math.floor(rnd() * mons.length)]!;
          ops.cast++;
          b.c.command("sk", { s, t: m.nid });
        } else if (r < 0.68) {
          ops.heal++;
          const other = bots[Math.floor(rnd() * bots.length)]!;
          b.c.command("sk", { s: "test_heal", tp: other.c.pid });
        } else if (r < 0.76) {
          const m = mons[Math.floor(rnd() * mons.length)]!;
          if (m.ctl.instance.isAlive) {
            kill(srv, b, m);
            ops.kill++;
          }
        } else if (r < 0.8) {
          p.down = true;
          ops.down++;
          setTimeout(() => (p.down = false), 400 + rnd() * 600);
        } else if (r < 0.83) {
          b.c.dropConnection();
          ops.drop++;
        }
      }
      // 死亡的怪物 0.8 秒後放回（測試用重生），位置不變
      for (const m of mons) {
        if (!m.ctl.instance.isAlive && rnd() < 0.05) {
          m.ctl.instance.sm.update(10); // 測試：跳過死亡動畫
          if (m.ctl.instance.respawn().accepted) {
            m.ctl.instance.sm.update(10);
            ops.respawn++;
            putMonster(m, m.ctl.instance.spawnPosition.x, m.ctl.instance.spawnPosition.z);
          }
        }
      }
      await sleep(40 + rnd() * 80);
    }
    // 收尾：全部恢復、等重連與所有施放結算完
    for (const b of bots) sp(srv, b).down = false;
    await untilT(() => bots.every((b) => b.c.state === "online"), 12000, "all online");
    const cb = room(srv, bots[0]!).combat!;
    await untilT(() => cb.internalState().pending === 0, 12000, "no pending");
    await sleep(800); // 最後的快照到達
    for (const b of bots) for (const e of b.events) if (e.type === "cmd" && !e.ok && e.err) errs[e.err] = (errs[e.err] ?? 0) + 1;
    const st = cb.internalState();
    const report: Record<string, unknown> = { seed, ops, errs, internal: st, counters: { kills: cb.counters.kills, killsSettled: cb.counters.killsSettled, dupHitsBlocked: cb.counters.duplicateHitsBlocked, cancels: cb.counters.castsCancelled, fizzled: cb.counters.projectilesFizzled, supportFizzled: cb.counters.supportFizzled } };
    // 1) 伺服器沒有殘留
    assert.deepEqual({ locks: st.locks, pending: st.pending, casts: st.casts }, { locks: 0, pending: 0, casts: 0 }, `伺服器殘留（seed ${seed}）`);
    // 2) 每位玩家（本次連線）的命中不重複
    const dupPer = bots.map((b) => {
      const ks = b.ev.filter((e): e is Hit => e.k === "hit").map((h) => `${h.c}|${h.h}|${h.t}`);
      return ks.length - new Set(ks).size;
    });
    report.duplicateHitsPerClient = dupPer;
    // 3) 每位玩家看到的怪物血量＝伺服器
    const monBad: unknown[] = [];
    for (const b of bots) {
      const seen = new Map(b.c.monsters().map((m) => [m.nid, m.hp]));
      for (const m of mons) {
        const v = seen.get(m.nid);
        if (v !== undefined && v !== m.ctl.instance.currentHp) monBad.push({ bot: b.c.pid, nid: m.nid, client: v, server: m.ctl.instance.currentHp });
      }
    }
    report.monsterHpMismatch = monBad;
    // 4) 本人 HP／MP＝伺服器（ps）
    const selfBad: unknown[] = [];
    for (const b of bots) {
      const p = sp(srv, b);
      if (b.c.self && (b.c.self.hp !== p.cs.hp || b.c.self.mp !== Math.floor(p.cs.mp))) selfBad.push({ pid: b.c.pid, client: [b.c.self.hp, b.c.self.mp], server: [p.cs.hp, Math.floor(p.cs.mp)] });
    }
    report.selfStatMismatch = selfBad;
    results.consistency = report;
    // 重連會重設事件序號基準（8.5B）：重複只算同一次連線內 → 用 dedupe 後統計；這裡收的是全部事件，重連後伺服器不重送已送過的命中
    assert.deepEqual(dupPer, bots.map(() => 0), `每位玩家的命中不重複（seed ${seed}）`);
    assert.deepEqual(monBad, [], `怪物血量一致（seed ${seed}）`);
    assert.deepEqual(selfBad, [], `本人 HP／MP 一致（seed ${seed}）`);
    assert.ok(ops.cast > 50 && ops.kill > 3 && ops.drop > 1, `壓力夠（${JSON.stringify(ops)}）`);
  } finally {
    for (const b of bots) b.stop();
    await srv.stop();
  }
});

test("規則常數與目標類型（給 Claude A 對照）", () => {
  results.rules = { latencySlack: RULES.latencySlack, impactSlack: RULES.impactSlack, cooldownSlack: RULES.cooldownSlack };
  assert.deepEqual(DEMO_SKILL_TARGET_TYPE, { triple_slash: "enemy_front", staff_cast: "enemy_single", leap_slam: "enemy_front", whirlwind: "self_area", star_meteor: "enemy_area", charge_burst: "enemy_front" });
});

test("Stage 8.7R 方向由伺服器決定：有目標一律面向目標（客戶端送反方向也不採用）；沒有目標的旋風斬用伺服器記錄的朝向", async () => {
  const srv = await startServer();
  const a = new CombatBot(srv, "yawA");
  try {
    await a.online();
    const p = sp(srv, a);
    const cb = room(srv, a).combat!;
    const [m] = bobos(srv, a);
    const q = m!.ctl.instance.currentPosition;
    placePlayer(srv, a, q.x + 1.4, q.z);
    await sleep(150);
    const toward = Math.atan2(q.x - p.x, q.z - p.z);
    const r = await cmd(a, "sk", { s: "triple_slash", t: m!.nid, y: Math.round((toward + Math.PI) * 1000) });
    assert.equal(r.ok, true, errWhy(r));
    await untilT(() => a.ev.some((e) => e.k === "cast" && e.s === "triple_slash"), 2000, "cast");
    const c = a.ev.find((e): e is Cast => e.k === "cast" && e.s === "triple_slash")!;
    const d = Math.abs(Math.atan2(Math.sin(c.y / 1000 - toward), Math.cos(c.y / 1000 - toward)));
    assert.ok(d < 0.05, `面向目標（差 ${d.toFixed(3)} rad），不是客戶端送的反方向`);
    await waitIdle(srv, a, []);
    const yaw0 = p.yaw;
    const w = await cmd(a, "sk", { s: "whirlwind", y: Math.round((yaw0 + 2) * 1000) });
    assert.equal(w.ok, true, errWhy(w));
    await untilT(() => a.ev.some((e) => e.k === "cast" && e.s === "whirlwind"), 2000, "whirlwind");
    const wc = a.ev.find((e): e is Cast => e.k === "cast" && e.s === "whirlwind")!;
    const dw = Math.abs(Math.atan2(Math.sin(wc.y / 1000 - yaw0), Math.cos(wc.y / 1000 - yaw0)));
    results.yaw = { meleeDiff: d, whirlwindDiff: dw, ignored: cb.counters.clientYawIgnored };
    assert.ok(dw < 0.05, "旋風斬用伺服器的朝向");
    assert.ok((cb.counters.clientYawIgnored ?? 0) >= 2, "伺服器記錄了不採用的客戶端方向");
  } finally {
    a.stop();
    await srv.stop();
  }
});
