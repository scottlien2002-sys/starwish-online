/**
 * Stage 8.7R3：伺服器權威的攻擊高度與場景阻隔——在 B 的正式垃圾場（junkyard）上用真實伺服器驗證。
 * - 高架步道 W1（高 10 m）上的玩家打不到旁邊地面（高 6 m）的怪物；地面的怪物也打不到步道上的玩家
 * - 金屬階梯 S1（約 27°）上相距 1.7 m、高低差 0.85 m 仍然可以打（同一層）
 * - 輸送帶 cv1（碰撞矩形）兩側：遠程魔法彈被擋住
 * - 地圖活動區域：Boss 不能離開戰鬥場（B 的 arena）
 * - 怪物 AI 數值來自怪物資料（不是 B 表的每區 leash／aggro）；個別覆寫可以生效
 * 沒有 B 的檔案時整份 skip（CI 會把 skip 當失敗）。
 * ⚠ 怪物數值、高度容許值都是測試參數。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { NetEvent } from "../client/NetClient.ts";
import type { CombatEvent } from "../shared/protocol.ts";
import type { ServerMonster } from "../server/combat/FieldCombat.ts";
import { officialJunkyardDir } from "../server/junkyard/officialMap.ts";
import { jyBehaviorOf, JY_TEST_PARAMS } from "../server/junkyard/junkyardTest.ts";
import { reach } from "../shared/reach.ts";

const dir = officialJunkyardDir();
const have = existsSync(dir + "/authority.ts") || existsSync(dir + "authority.ts");
const skip = have ? false : `沒有 B 的正式垃圾場程式（${dir}）；請設定 MP_JUNKYARD_SRC`;
const results: Record<string, unknown> = {};
process.on("exit", () => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/height-combat.json", import.meta.url), JSON.stringify(results, null, 2));
});

type CmdRes = Extract<NetEvent, { type: "cmd" }>;
class JBot extends Bot {
  readonly ev: CombatEvent[] = [];
  constructor(srv: GameServer, name: string) {
    super(srv, { name, devMap: "junkyard", onCombat: (e: CombatEvent) => this.ev.push(e) } as never);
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
const cb = (srv: GameServer, b: Bot) => srv.roomOf(b.c.characterId)!.combat!;
function place(srv: GameServer, b: Bot, x: number, z: number): void {
  const p = sp(srv, b);
  p.state.x = x;
  p.state.z = z;
  p.state.speed = 0;
}
/** 怪物放到指定位置並固定在那裡（出生點也改過去，避免走回去；暫停 AI 移動） */
function pin(m: ServerMonster, x: number, z: number): void {
  const inst = m.ctl.instance as unknown as { currentPosition: { x: number; z: number }; spawnPosition: { x: number; y: number; z: number }; definition: { moveSpeed: number } };
  inst.currentPosition.x = x;
  inst.currentPosition.z = z;
  inst.spawnPosition = { ...inst.spawnPosition, x, z };
}
function tank(srv: GameServer, b: Bot): void {
  const p = sp(srv, b);
  p.cs.maxHp = 100000;
  p.cs.hp = 100000;
}
const errWhy = (r: CmdRes) => ({ err: r.err, why: (r.data as { why?: string } | undefined)?.why });

test("Stage 8.7R3 高度與視線（伺服器權威、B 的正式垃圾場）", { skip }, async () => {
  const srv = await startServer({ junkyardTest: true, junkyardMap: "official" });
  const a = new JBot(srv, "hcA");
  try {
    await a.online();
    tank(srv, a);
    const combat = cb(srv, a);
    const world = { ground: (x: number, z: number) => srv.roomOf(a.c.characterId)!.ground(x, z), occluders: srv.roomOf(a.c.characterId)!.occluders() };
    const monsters = combat.monsters.filter((m) => m.code === "M008");
    const [m1, m2] = monsters;
    assert.ok(m1 && m2, "有 M008");

    // ---- 1. 高架步道上 vs 旁邊地面 ----
    const top = { x: -101.5, z: -19 };
    const below = { x: -100.0, z: -19 };
    assert.ok(world.ground(top.x, top.z) - world.ground(below.x, below.z) > 3.5, "步道比旁邊地面高 4 m");
    place(srv, a, top.x, top.z);
    pin(m1!, below.x, below.z);
    await sleep(150);
    const r1 = await cmd(a, "atk", { t: m1!.nid });
    assert.deepEqual(errWhy(r1), { err: "out_of_range", why: "height_blocked" }, "步道上普通攻擊打不到下面的怪物");
    const r1b = await cmd(a, "sk", { s: "leap_slam", t: m1!.nid });
    assert.deepEqual(errWhy(r1b), { err: "out_of_range", why: "height_blocked" }, "跳斬也不能跨 4 m 高差（容許 2.2 m）");
    // 怪物也打不到步道上的玩家（等 4 秒，這隻怪物沒有造成傷害）
    const hp0 = sp(srv, a).cs.hp;
    const mh0 = a.ev.filter((e) => e.k === "mh" && e.p === a.c.pid && e.m === m1!.nid).length;
    for (let i = 0; i < 40; i++) {
      pin(m1!, below.x, below.z);
      place(srv, a, top.x, top.z);
      await sleep(100);
    }
    const mh1 = a.ev.filter((e) => e.k === "mh" && e.p === a.c.pid && e.m === m1!.nid).length;
    assert.equal(mh1 - mh0, 0, "地面的怪物沒有打到步道上的玩家");
    const blockedAfterBridge = { ...(combat.counters.reachBlocked ?? {}) };
    assert.ok((blockedAfterBridge["casts:height"] ?? 0) >= 2);
    assert.ok((blockedAfterBridge["acquire:height"] ?? 0) + (blockedAfterBridge["monster:height"] ?? 0) > 0, "怪物選目標或攻擊時被高度擋下");
    // 怪物放到步道上（同一層）→ 可以打
    pin(m1!, top.x - 1.3, top.z);
    await sleep(150);
    const r1c = await cmd(a, "atk", { t: m1!.nid });
    assert.equal(r1c.ok, true, `同一層可以打：${JSON.stringify(errWhy(r1c))}`);
    results.bridge = { dh: +(world.ground(top.x, top.z) - world.ground(below.x, below.z)).toFixed(2), attack: errWhy(r1), leapSlam: errWhy(r1b), monsterHits: mh1 - mh0, hpBefore: hp0, sameFloorAttack: r1c.ok, counters: blockedAfterBridge };

    // ---- 2. 階梯（同一層，高低差 0.85 m 超過近戰容許 0.8 m 仍可打）----
    await sleep(1200); // 等普通攻擊的間隔
    const s1 = { x: -103, z: -44 };
    const s2 = { x: -103, z: -42.3 };
    const st = reach(world, s1, s2, "melee");
    assert.equal(st.ok && st.sameFloor, true, "階梯是同一層");
    place(srv, a, s1.x, s1.z);
    pin(m2!, s2.x, s2.z);
    await sleep(150);
    const r2 = await cmd(a, "atk", { t: m2!.nid });
    assert.equal(r2.ok, true, `階梯上可以打：${JSON.stringify(errWhy(r2))}`);
    const c2 = (r2.data as { c: number }).c;
    await a.until(() => a.ev.some((e) => e.k === "hit" && e.c === c2), 3000, "stairs hit");
    const h2 = a.ev.find((e): e is Extract<CombatEvent, { k: "hit" }> => e.k === "hit" && e.c === c2)!;
    assert.equal(h2.bl, undefined, "命中沒有被高度或視線擋下");
    results.stairs = { dh: +st.dh.toFixed(2), sameFloor: st.sameFloor, hit: { d: h2.d, ms: h2.ms, mr: h2.mr ?? null } };

    // ---- 3. 碰撞視線：輸送帶 cv1 兩側，遠程魔法彈被擋 ----
    sp(srv, a).appearance.weapon = "staff"; // 測試：直接在伺服器換法杖
    const wa = { x: -51.208, z: -47.291 };
    const wb = { x: -50.792, z: -42.709 };
    const rw = reach(world, wa, wb, "ranged");
    assert.equal(rw.ok === false && rw.why, "los_wall");
    place(srv, a, wa.x, wa.z);
    pin(m2!, wb.x, wb.z);
    await sleep(1200);
    const r3 = await cmd(a, "sk", { s: "staff_cast", t: m2!.nid });
    assert.deepEqual(errWhy(r3), { err: "out_of_range", why: "los_blocked" }, "牆後的怪物：施放時就被擋下（不扣魔力、不進冷卻）");
    assert.equal(sp(srv, a).cs.cds.has("staff_cast"), false, "被擋下的施放不進冷卻");
    // 繞到同一側 → 可以打
    pin(m2!, wa.x + 3, wa.z - 0.3);
    await sleep(150);
    const r3b = await cmd(a, "sk", { s: "staff_cast", t: m2!.nid });
    assert.equal(r3b.ok, true, `同一側可以打：${JSON.stringify(errWhy(r3b))}`);
    results.wall = { by: rw.ok === false ? rw.by : null, blocked: errWhy(r3), sameSide: r3b.ok };

    // ---- 4. 施放後目標移到牆後：命中時再判斷 → 打不到（mr=3、bl=2） ----
    let r4 = await cmd(a, "sk", { s: "staff_cast", t: m2!.nid });
    for (let i = 0; i < 20 && !r4.ok && (r4.err === "busy" || r4.err === "skill_cooldown"); i++) {
      await sleep(200);
      pin(m2!, wa.x + 3, wa.z - 0.3);
      r4 = await cmd(a, "sk", { s: "staff_cast", t: m2!.nid });
    }
    assert.equal(r4.ok, true, `第二次魔法彈要能施放：${JSON.stringify(errWhy(r4))}`);
    {
      const c4 = (r4.data as { c: number }).c;
      pin(m2!, wb.x, wb.z); // 投射物飛行中，目標移到牆後
      await a.until(() => a.ev.some((e) => e.k === "hit" && e.c === c4), 4000, "bolt resolve");
      const h4 = a.ev.find((e): e is Extract<CombatEvent, { k: "hit" }> => e.k === "hit" && e.c === c4)!;
      assert.equal(h4.d, 0);
      assert.equal(h4.mr, 3);
      assert.equal(h4.bl, 2, "命中時被牆擋住");
      results.wallAtHit = { mr: h4.mr, bl: h4.bl };
    }

    // ---- 5. 地圖活動區域：Boss 不能離開戰鬥場 ----
    const boss = combat.monsters.find((m) => m.code === "M014")!;
    assert.ok(boss.area && boss.area.why === "boss_arena", "Boss 有地圖的活動區域");
    const bp = boss.ctl.instance.currentPosition;
    bp.x = boss.area!.x + boss.area!.r + 10;
    bp.z = boss.area!.z;
    await sleep(200);
    const dist = Math.hypot(bp.x - boss.area!.x, bp.z - boss.area!.z);
    assert.ok(dist <= boss.area!.r + 0.01, `Boss 被拉回戰鬥場（距中心 ${dist.toFixed(2)} m）`);
    assert.ok((combat.counters.areaClamped ?? 0) > 0);
    // 一般怪物沒有地圖活動區域限制（B 沒有另外劃定）
    assert.equal(m1!.area, undefined);
    results.area = { boss: boss.area, distAfter: +dist.toFixed(2), clamped: combat.counters.areaClamped };

    // ---- 6. AI 數值來自怪物資料（不是 B 表的每區 leash／aggro）----
    const bdef = boss.ctl.instance.definition;
    assert.equal(bdef.aggroRange, JY_TEST_PARAMS.M014!.aggroRange, "Boss 偵測距離＝怪物資料（B 表 S14 aggroR 18 不採用）");
    const bb = jyBehaviorOf("M014");
    assert.equal(bb.values.leashRange, JY_TEST_PARAMS.M014!.aggroRange * 2.5, "追擊距離＝A 框架預設（aggro × 2.5），不是 B 表 S14 leash 23");
    assert.deepEqual(bb.source, { aggroRange: "monster", attackRange: "monster", aggressive: "monster", leashRange: "default", patrolRadius: "default" });
    results.behavior = { M014: bb, M008: jyBehaviorOf("M008") };
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 8.7R3 特殊怪物／Boss 的個別覆寫可以生效（測試用覆寫；正式覆寫目前沒有）", { skip }, async () => {
  const srv = await startServer({ junkyardTest: true, junkyardMap: "official", jyOverrides: { M014: { leashRange: 20 }, M008: { aggressive: false } } });
  const a = new JBot(srv, "hcOv");
  try {
    await a.online();
    const combat = cb(srv, a);
    const boss = combat.monsters.find((m) => m.code === "M014")!;
    assert.equal(boss.ctl.instance.definition.leashRange, 20);
    assert.equal(boss.ctl.instance.definition.aggroRange, JY_TEST_PARAMS.M014!.aggroRange, "沒有覆寫的欄位照怪物資料");
    const slime = combat.monsters.find((m) => m.code === "M008")!;
    assert.equal(slime.ctl.instance.definition.aggressive, false);
    const b = jyBehaviorOf("M014", { M014: { leashRange: 20 } });
    assert.equal(b.source.leashRange, "override");
    results.overrides = { bossLeash: boss.ctl.instance.definition.leashRange, slimeAggressive: slime.ctl.instance.definition.aggressive };
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 8.7R3 Boss 範圍技能也看高度：Boss 放在高架步道上施放重拳，步道上的玩家被打到、正下方地面（2D 在範圍內）的玩家不會", { skip }, async () => {
  const srv = await startServer({ junkyardTest: true, junkyardMap: "official" });
  const on = new JBot(srv, "hcBossOn");
  const below = new JBot(srv, "hcBossBelow");
  try {
    await on.online();
    await below.online();
    tank(srv, on);
    tank(srv, below);
    const combat = cb(srv, on);
    const boss = combat.monsters.find((m) => m.code === "M014")!;
    // 測試：暫時移除 Boss 的戰鬥場限制，放到步道 W1（高 10 m）上——正式地圖上戰鬥場四周是懸崖，沒有可以站的正下方
    boss.area = undefined;
    pin(boss, -103, -19);
    place(srv, on, -103, -22.5);
    place(srv, below, -100, -19.5);
    combat.forceBossSkill = "M014_Slam";
    const n0 = on.ev.filter((e) => e.k === "boss").length;
    const t0 = Date.now();
    while (on.ev.filter((e) => e.k === "boss").length === n0) {
      if (Date.now() - t0 > 15000) throw new Error("boss did not start");
      place(srv, below, -100, -19.5);
      await sleep(50);
    }
    const e = on.ev.filter((x): x is Extract<CombatEvent, { k: "boss" }> => x.k === "boss").at(-1)!;
    const c = { x: e.cx / 100, z: e.cz / 100 };
    const R = e.rad / 100;
    // 步道上的玩家站到圓心；地面的玩家站在 2D 圓內、但低 4 m
    const lowSpot = { x: -100.0, z: c.z };
    assert.ok(Math.hypot(lowSpot.x - c.x, lowSpot.z - c.z) < R - 0.4, "地面玩家在 2D 範圍內");
    const t1 = Date.now();
    while (!on.ev.some((x) => x.k === "bhit" && x.bc === e.bc)) {
      if (Date.now() - t1 > 5000) throw new Error("no bhit");
      place(srv, on, c.x, c.z);
      place(srv, below, lowSpot.x, lowSpot.z);
      await sleep(20);
    }
    await sleep(200);
    const hitOn = on.ev.filter((x) => x.k === "mh" && x.p === on.c.pid && x.bc === e.bc).length;
    const hitBelow = below.ev.filter((x) => x.k === "mh" && x.p === below.c.pid && x.bc === e.bc).length;
    assert.equal(hitOn, 1, "步道上的玩家被重拳打到");
    assert.equal(hitBelow, 0, "下面的玩家（高低差 4 m）沒有被打到");
    assert.ok((combat.counters.reachBlocked?.["boss:height"] ?? 0) >= 1);
    results.boss = { centre: c, radius: R, hitOn, hitBelow, blocked: combat.counters.reachBlocked?.["boss:height"] };
  } finally {
    on.stop();
    below.stop();
    await srv.stop();
  }
});

test("Stage 8.8 輔助技能也看高度與地圖：步道上補不到下面的隊友；階梯上可以補；不同地圖的隊友補不到", { skip }, async () => {
  const srv = await startServer({ junkyardTest: true, junkyardMap: "official" });
  const a = new JBot(srv, "hcHealA");
  const b = new JBot(srv, "hcHealB");
  const c = new Bot(srv, { name: "hcHealField", devMap: "starsprout" } as never);
  try {
    await a.online();
    await b.online();
    await c.online();
    for (const x of [a, b]) tank(srv, x);
    sp(srv, b).cs.hp = 50000; // 受傷，補血才有效果
    // 1. 步道 W1（高 10 m）上補旁邊地面（6 m）的隊友 → height_blocked，不進冷卻
    place(srv, a, -101.5, -19);
    place(srv, b, -100.0, -19);
    await sleep(150);
    const r1 = await cmd(a, "sk", { s: "test_heal", tp: b.c.pid });
    assert.deepEqual(errWhy(r1), { err: "out_of_range", why: "height_blocked" });
    assert.equal(sp(srv, a).cs.cds.has("test_heal"), false, "被擋下不進冷卻");
    // 2. 階梯 S1（同一層，高低差 0.85 m）→ 可以補
    place(srv, a, -103, -44);
    place(srv, b, -103, -42.3);
    await sleep(150);
    const hp0 = sp(srv, b).cs.hp;
    const r2 = await cmd(a, "sk", { s: "test_heal", tp: b.c.pid });
    assert.equal(r2.ok, true, `階梯上可以補：${JSON.stringify(errWhy(r2))}`);
    await a.until(() => sp(srv, b).cs.hp > hp0, 4000, "healed on stairs");
    // 3. 不同地圖（c 在原野）→ 補不到（伺服器找不到同一張地圖的這個玩家）
    await sleep(3200); // test_heal 冷卻 3 秒
    const r3 = await cmd(a, "sk", { s: "test_heal", tp: c.c.pid });
    assert.deepEqual(errWhy(r3), { err: "target_dead", why: "player_not_here" });
    // 4. 守護（只能對自己）不受高度影響
    const r4 = await cmd(a, "sk", { s: "test_guard" });
    assert.equal(r4.ok, true, `守護 ${r4.err}`);
    results.support = { bridge: errWhy(r1), stairs: r2.ok, healed: sp(srv, b).cs.hp - hp0, otherMap: errWhy(r3), guard: r4.ok, counters: cb(srv, a).counters.reachBlocked };
  } finally {
    a.stop();
    b.stop();
    c.stop();
    await srv.stop();
  }
});
