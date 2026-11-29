/**
 * Stage 8.7：星廢垃圾場（獨立測試場景 jytest）多人怪物與 Boss 戰鬥同步。
 * - M008～M014：生成、索敵、移動（不穿過岩石）、攻擊、受傷、死亡、重生；兩位玩家看到的一致
 * - 五種屬性的伺服器判定介面（預設倍率 1.0；測試相剋表只在 elementRules:"test"）
 * - M013 Lv19 暗屬性精英；M014 重拳震地（圓）、魔導核心噴射（扇形 3 段）；Boss 預警、命中、取消事件
 * - 多名玩家共同攻擊的血量與死亡一致性；晚加入、斷線重連看到進行中的 Boss 技能
 * ⚠ 戰鬥數值全部是測試參數（server/junkyard/junkyardTest.ts，testOnly／provisional）；動作時間是 C 交付的 GLB 資料。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { NetEvent } from "../client/NetClient.ts";
import type { CombatEvent } from "../shared/protocol.ts";
import type { ServerMonster } from "../server/combat/FieldCombat.ts";
import { JY_ANIM, JY_BOSS_TEST, JY_TEST_NOTE, JY_TEST_PARAMS, JY_ARENA } from "../server/junkyard/junkyardTest.ts";
import { NEUTRAL_ELEMENT_RULES, TEST_ELEMENT_RULES, ELEMENT_IDS, TEST_ELEMENT_CHART } from "../server/combat/elements.ts";
import { BOSS_SKILLS } from "../server/junkyard/bossDirector.ts";

const results: Record<string, unknown> = { note: JY_TEST_NOTE };
process.on("exit", () => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/junkyard.json", import.meta.url), JSON.stringify(results, null, 2));
});

type CmdRes = Extract<NetEvent, { type: "cmd" }>;
type Ev<K extends CombatEvent["k"]> = Extract<CombatEvent, { k: K }>;
class JyBot extends Bot {
  readonly ev: CombatEvent[] = [];
  readonly evAt: number[] = [];
  constructor(srv: GameServer, name: string, devMap = "jytest") {
    super(srv, { name, devMap, onCombat: (e: CombatEvent) => (this.ev.push(e), this.evAt.push(performance.now())) } as never);
  }
  of<K extends CombatEvent["k"]>(k: K, f: (e: Ev<K>) => boolean = () => true): Ev<K>[] {
    return this.ev.filter((e): e is Ev<K> => e.k === k && f(e as Ev<K>));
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
const cbOf = (srv: GameServer, b: Bot) => room(srv, b).combat!;
async function untilT(pred: () => boolean, ms: number, what: string): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
    await sleep(10);
  }
}
function place(srv: GameServer, b: Bot, x: number, z: number): void {
  const p = sp(srv, b);
  p.state.x = x;
  p.state.z = z;
  p.state.speed = 0;
}
function putMonster(m: ServerMonster, x: number, z: number): void {
  const inst = m.ctl.instance as unknown as { currentPosition: { x: number; z: number }; spawnPosition: { x: number; y: number; z: number } };
  inst.currentPosition.x = x;
  inst.currentPosition.z = z;
  inst.spawnPosition = { ...inst.spawnPosition, x, z };
}
const byCode = (srv: GameServer, b: Bot, code: string): ServerMonster[] => cbOf(srv, b).monsters.filter((m) => m.code === code);
/** 測試：把玩家變得很耐打（只改測試角色的生命，避免被打倒影響測試） */
function tank(srv: GameServer, b: Bot, hp = 100000): void {
  const p = sp(srv, b);
  p.cs.maxHp = hp;
  p.cs.hp = hp;
  p.cs.statsDirty = true;
}
async function online(...bots: Bot[]): Promise<void> {
  for (const b of bots) await b.until(() => b.c.state === "online" && !!b.c.self, 8000, "online");
}

test("測試場景與資料隔離：jytest 只在 junkyardTest＋dev 時可以進入；10 隻 M008～M014（測試參數）；怪物資料多送等級／屬性／階級；測試位置不寫入存檔", async () => {
  const off = await startServer();
  const a0 = new JyBot(off, "noJy");
  try {
    await online(a0);
    assert.notEqual(a0.c.stats.map, "jytest", "沒有開啟 junkyardTest 時不能進入測試場景");
  } finally {
    a0.stop();
    await off.stop();
  }
  const srv = await startServer({ junkyardTest: true });
  const a = new JyBot(srv, "jyA");
  try {
    await online(a);
    assert.equal(a.c.stats.map, "jytest");
    const cb = cbOf(srv, a);
    assert.equal(cb.plan, "junkyard_test");
    assert.equal(cb.monsters.length, 10);
    await untilT(() => a.c.monsters().length === 10, 3000, "client monsters");
    const mons = a.c.monsters();
    const meta = Object.fromEntries(JY_ANIM.map((x) => [x.code, mons.find((m) => m.monsterId === x.monsterId)!]));
    for (const x of JY_ANIM) {
      const m = meta[x.code]!;
      const t = JY_TEST_PARAMS[x.code]!;
      assert.equal(m.level, t.level, x.code);
      assert.equal(m.element, x.element, x.code);
      assert.equal(m.rank, t.rank, x.code);
      assert.equal(m.maxHp, t.maxHp, x.code);
    }
    assert.equal(meta.M013!.rank, "elite");
    assert.equal(meta.M013!.level, 19);
    assert.equal(meta.M013!.element, "dark");
    assert.equal(meta.M014!.rank, "boss");
    // 每隻怪物的定義都標示為測試資料
    for (const m of cb.monsters) assert.ok(m.ctl.instance.definition.testOnly && m.ctl.instance.definition.provisional, m.code ?? "?");
    // 測試位置不寫入存檔：移動後離線，存檔的地圖不是 jytest
    place(srv, a, 5, -25);
    await sleep(300);
    const cid = a.c.characterId;
    a.stop();
    await sleep(400);
    const rec = await (srv as unknown as { store: { get(id: string): Promise<{ map: string; x: number; z: number } | null> } }).store.get(cid);
    results.isolation = { map: a.c.stats.map, monsters: mons.map((m) => [m.monsterId, m.level, m.element, m.rank, m.maxHp]), savedMap: rec?.map, savedPos: rec ? [rec.x, rec.z] : null };
    assert.notEqual(rec?.map, "jytest", "測試場景的位置不寫入存檔");
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("M008～M014 生命週期：索敵 → 追擊 → 攻擊玩家 → 受傷 → 死亡（只結算一次）→ 重生回滿血；旁觀玩家看到的血量、狀態與伺服器一致", async () => {
  const srv = await startServer({ junkyardTest: true });
  const codes = JY_ANIM.map((x) => x.code);
  const bots = codes.map((c) => new JyBot(srv, `life${c}`));
  const w = new JyBot(srv, "lifeWatch");
  try {
    await online(...bots, w);
    for (const b of bots) tank(srv, b);
    tank(srv, w);
    place(srv, w, 0, -36); // 旁觀者在場景南端（離所有怪物的警戒範圍外）
    const out: Record<string, unknown> = {};
    const mon: Record<string, ServerMonster> = {};
    // 每位玩家站在一隻怪物的警戒範圍內（距離＝警戒範圍 − 2 m）
    codes.forEach((c, i) => {
      const m = byCode(srv, bots[i]!, c)[0]!;
      mon[c] = m;
      const q = m.ctl.instance.currentPosition;
      const t = JY_TEST_PARAMS[c]!;
      const dx = q.x < 0 ? 1 : -1;
      place(srv, bots[i]!, q.x + dx * (t.aggroRange - 2), q.z);
    });
    const d0 = Object.fromEntries(codes.map((c, i) => [c, Math.hypot(mon[c]!.ctl.instance.currentPosition.x - sp(srv, bots[i]!).x, mon[c]!.ctl.instance.currentPosition.z - sp(srv, bots[i]!).z)]));
    // 1) 索敵＋追擊：怪物往玩家靠近；2) 攻擊：房間內收到這隻怪物打玩家的 mh
    // 每隻怪物都對「某一位」玩家出手（怪物依仇恨／距離選目標，不一定是站在牠前面的那位）；旁觀者收到全部 mh
    const attacked = () => codes.filter((c) => w.of("mh", (e) => e.m === mon[c]!.nid).length === 0);
    await untilT(() => attacked().length === 0, 25000, "every monster attacked its player").catch((err) => {
      throw new Error(`${err.message}：${attacked().map((c) => `${c} state=${mon[c]!.ctl.instance.currentState} target=${mon[c]!.ctl.instance.currentTarget} d=${Math.hypot(mon[c]!.ctl.instance.currentPosition.x - sp(srv, bots[codes.indexOf(c)]!).x, mon[c]!.ctl.instance.currentPosition.z - sp(srv, bots[codes.indexOf(c)]!).z).toFixed(1)}`).join("; ")}`);
    });
    // 3) 受傷：玩家普通攻擊一下（不致死）→ 血量減少、受擊序號增加；旁觀者看到同樣的血量
    for (const [i, c] of codes.entries()) {
      const m = mon[c]!;
      const b = bots[i]!;
      const seq0 = m.ctl.instance.hitReactionSeq;
      const hp0 = m.ctl.instance.currentHp;
      // 站到怪物身邊再打（普通攻擊距離）
      const q = m.ctl.instance.currentPosition;
      place(srv, b, q.x + (m.ctl.instance.definition.bodyRadius ?? 0.5) + 0.6, q.z);
      await sleep(120);
      let r = await cmd(b, "atk", { t: m.nid });
      for (let k = 0; k < 6 && !r.ok; k++) {
        await sleep(400);
        const q2 = m.ctl.instance.currentPosition;
        place(srv, b, q2.x + (m.ctl.instance.definition.bodyRadius ?? 0.5) + 0.6, q2.z);
        r = await cmd(b, "atk", { t: m.nid });
      }
      assert.ok(r.ok, `${c} 普通攻擊被接受 ${r.err}`);
      await untilT(() => b.of("hit", (e) => e.t === m.nid && e.p === b.c.pid).length > 0, 3000, `${c} hit`);
      const h = b.of("hit", (e) => e.t === m.nid && e.p === b.c.pid)[0]!;
      out[c] = { approachFromM: +d0[c]!.toFixed(2), firstHit: { d: h.d, ms: h.ms, hp: h.hp }, hp0, seqUp: m.ctl.instance.hitReactionSeq - seq0 };
      if (!h.ms) assert.equal(h.hp, hp0 - h.d, `${c} 伺服器扣血＝傷害`);
    }
    await sleep(400);
    for (const c of codes) {
      const sv = mon[c]!.ctl.instance.currentHp;
      const seen = w.c.monsters().find((x) => x.nid === mon[c]!.nid)?.hp;
      assert.equal(seen, sv, `${c} 旁觀者看到的血量＝伺服器`);
    }
    // 4) 死亡：剩 1 血再打一下 → 只結算一次（die 只有一筆）
    for (const [i, c] of codes.entries()) {
      const m = mon[c]!;
      const inst = m.ctl.instance;
      if (inst.currentHp > 1) inst.receiveDamage(inst.currentHp - 1, room(srv, bots[i]!).clock, "normal");
    }
    for (const [i, c] of codes.entries()) {
      const m = mon[c]!;
      const b = bots[i]!;
      for (let k = 0; k < 12 && m.ctl.instance.isAlive; k++) {
        const q = m.ctl.instance.currentPosition;
        place(srv, b, q.x + (m.ctl.instance.definition.bodyRadius ?? 0.5) + 0.6, q.z);
        await sleep(80);
        await cmd(b, "atk", { t: m.nid });
        await sleep(700);
      }
      assert.ok(!m.ctl.instance.isAlive, `${c} 被打倒`);
    }
    await untilT(() => codes.every((c) => w.of("die", (e) => e.m === mon[c]!.nid).length === 1), 4000, "watcher sees every death once");
    // 5) 重生：死亡動畫＋停留＋淡出＋重生時間（測試值）後回到出生點、滿血
    await untilT(() => codes.every((c) => mon[c]!.ctl.instance.isAlive && mon[c]!.ctl.instance.currentHp === JY_TEST_PARAMS[c]!.maxHp), 60000, "all respawned");
    await sleep(400);
    for (const c of codes) {
      const seen = w.c.monsters().find((x) => x.nid === mon[c]!.nid)!;
      assert.equal(seen.hp, JY_TEST_PARAMS[c]!.maxHp, `${c} 旁觀者看到滿血`);
      assert.ok(seen.state === "idle" || seen.state === "move" || seen.state === "attack" || seen.state === "respawn", `${c} 重生後狀態 ${seen.state}`);
      const dies = w.of("die", (e) => e.m === mon[c]!.nid).length;
      (out[c] as Record<string, unknown>).dies = dies;
      assert.equal(dies, 1, `${c} 死亡只結算一次`);
    }
    const cb = cbOf(srv, w);
    out.counters = { killsSettled: cb.counters.killsSettled, duplicateKillsBlocked: cb.counters.duplicateKillsBlocked, monsterHits: cb.counters.monsterHits };
    results.lifecycle = out;
  } finally {
    for (const b of [...bots, w]) b.stop();
    await srv.stop();
  }
});

test("移動不穿過岩石與場景邊界：怪物追擊時被岩石擋住，伺服器位置一直在岩石外；客戶端看到的位置跟伺服器一致", async () => {
  const srv = await startServer({ junkyardTest: true });
  const a = new JyBot(srv, "rockA");
  try {
    await online(a);
    tank(srv, a);
    const rock = JY_ARENA.rocks[0]!; // (-6, 4) r 1.2
    const m = byCode(srv, a, "M010")[0]!; // 廢材獵犬（速度最快的測試怪之一）
    const br = Math.min(1, m.ctl.instance.definition.bodyRadius ?? 0.5);
    putMonster(m, rock.x - rock.r - br - 2.5, rock.z);
    place(srv, a, rock.x + rock.r + 1.5, rock.z);
    let minGap = Infinity;
    let maxClientErr = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 7000) {
      const q = m.ctl.instance.currentPosition;
      minGap = Math.min(minGap, Math.hypot(q.x - rock.x, q.z - rock.z) - rock.r - br);
      const lim = JY_ARENA.half - JY_ARENA.margin;
      assert.ok(Math.abs(q.x) <= lim + 1e-6 && Math.abs(q.z) <= lim + 1e-6, "在場景內");
      if (Date.now() - t0 > 800 && (m.ctl.instance.currentState === "attack" || m.ctl.instance.currentState === "idle")) {
        const seen = a.c.monsters().find((x) => x.nid === m.nid);
        if (seen) maxClientErr = Math.max(maxClientErr, Math.hypot(seen.x - q.x, seen.z - q.z));
      }
      await sleep(25);
    }
    results.rock = { minGapM: +minGap.toFixed(3), maxClientErrWhenStoppedM: +maxClientErr.toFixed(3) };
    assert.ok(minGap >= -0.02, `怪物沒有進入岩石（最小間距 ${minGap.toFixed(3)} m）`);
    assert.ok(maxClientErr < 0.6, `停下時客戶端位置≈伺服器（${maxClientErr.toFixed(2)} m；含 100 ms 插值）`);
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("屬性判定介面：預設規則倍率一律 1.0（不改變現有傷害、不送 el）；測試相剋表（elementRules:test）由伺服器套用並送出關係", async () => {
  // 單元：預設規則
  for (const x of ELEMENT_IDS) for (const y of ELEMENT_IDS) assert.deepEqual(NEUTRAL_ELEMENT_RULES.resolve(x, y), { mul: 1, rel: 0 });
  // 單元：測試相剋表
  const matrix: Record<string, string> = {};
  for (const x of ELEMENT_IDS) for (const y of ELEMENT_IDS) matrix[`${x}>${y}`] = `${TEST_ELEMENT_RULES.resolve(x, y).mul}`;
  assert.equal(TEST_ELEMENT_RULES.resolve("water", "fire").rel, 1);
  assert.equal(TEST_ELEMENT_RULES.resolve("fire", "water").rel, -1);
  assert.equal(TEST_ELEMENT_RULES.resolve("light", "dark").rel, 1);
  assert.equal(TEST_ELEMENT_RULES.resolve("dark", "light").rel, 1);
  assert.equal(TEST_ELEMENT_RULES.resolve("none", "fire").mul, 1);
  assert.equal(TEST_ELEMENT_RULES.test, true);
  // 整合：測試相剋表
  for (const mode of ["test", "neutral"] as const) {
    const srv = await startServer({ junkyardTest: true, elementRules: mode, combatSeed: 4242 });
    const a = new JyBot(srv, `el${mode}`);
    try {
      await online(a);
      tank(srv, a);
      const p = sp(srv, a);
      const cb = cbOf(srv, a);
      p.cs.element = "water"; // 測試：玩家水屬性（客戶端不能設定）
      const m = byCode(srv, a, "M009")[0]!; // 鐵罐機兵（火）
      // 玩家打怪：水 → 火
      let hit: Ev<"hit"> | undefined;
      for (let k = 0; k < 10 && !hit; k++) {
        const q = m.ctl.instance.currentPosition;
        place(srv, a, q.x + (m.ctl.instance.definition.bodyRadius ?? 0.5) + 0.6, q.z);
        await sleep(100);
        const r = await cmd(a, "atk", { t: m.nid });
        if (r.ok) await untilT(() => a.of("hit", (e) => e.t === m.nid && e.p === a.c.pid).length > 0, 3000, "hit");
        hit = a.of("hit", (e) => e.t === m.nid && e.p === a.c.pid && e.ms === 0)[0];
        if (!hit) await sleep(700);
      }
      assert.ok(hit, "有命中");
      const base = Math.max(1, Math.round(cb.tuning(p).attackDamage * (hit.cr ? 1.5 : 1)));
      // 怪物打玩家：火 → 玩家（改成木屬性：火剋木）
      p.cs.element = "wood";
      await untilT(() => a.of("mh", (e) => e.m === m.nid && e.b === 0 && e.d > 0).length > 0, 15000, "monster hits player");
      const mh = a.of("mh", (e) => e.m === m.nid && e.b === 0 && e.d > 0).at(-1)!;
      const mBase = Math.max(1, Math.floor(m.ctl.instance.definition.attack * cb.tuning(p).damageTakenMul));
      results[`element_${mode}`] = { playerHit: { d: hit.d, el: hit.el ?? 0, crit: hit.cr, base }, monsterHit: { d: mh.d, el: mh.el ?? 0, base: mBase }, rules: cb.elements.id };
      if (mode === "test") {
        assert.equal(hit.el, 1, "水剋火：el=1");
        assert.equal(hit.d, Math.max(1, Math.floor(base * TEST_ELEMENT_CHART.strong)), "伺服器套用 ×1.25");
        if (mh.el !== undefined) {
          assert.equal(mh.el, 1, "火剋木：el=1");
          assert.equal(mh.d, Math.max(1, Math.floor(mBase * TEST_ELEMENT_CHART.strong)));
        } else assert.fail("怪物命中沒有帶屬性關係");
      } else {
        assert.equal(hit.el, undefined, "預設規則不送 el");
        assert.equal(hit.d, base, "預設規則不改傷害");
        assert.equal(mh.el, undefined);
        assert.equal(mh.d, mBase);
      }
    } finally {
      a.stop();
      await srv.stop();
    }
  }
  results.elementMatrix = matrix;
});

test("M013 精英（Lv19 暗、測試參數）＋多人共同擊殺：三位玩家同時攻擊，每下命中只結算一次、血量帳目一致、死亡只結算一次、三人各得一次經驗", async () => {
  const srv = await startServer({ junkyardTest: true });
  const bots = [new JyBot(srv, "eliteA"), new JyBot(srv, "eliteB"), new JyBot(srv, "eliteC")];
  const w = new JyBot(srv, "eliteW");
  try {
    await online(...bots, w);
    for (const b of [...bots, w]) tank(srv, b);
    place(srv, w, -22, 2);
    const m = byCode(srv, bots[0]!, "M013")[0]!;
    assert.equal(m.rank, "elite");
    assert.equal(m.element, "dark");
    assert.equal(m.ctl.instance.definition.level, 19);
    const inst = m.ctl.instance;
    inst.receiveDamage(inst.currentHp - 120, room(srv, w).clock, "normal"); // 剩 120 血，幾下就倒
    const hp0 = inst.currentHp;
    const killsBefore = cbOf(srv, w).counters.killsSettled;
    const t0 = Date.now();
    while (inst.isAlive && Date.now() - t0 < 20000) {
      const q = inst.currentPosition;
      await Promise.all(
        bots.map(async (b, i) => {
          const a = (i / bots.length) * Math.PI * 2;
          place(srv, b, q.x + Math.cos(a) * ((inst.definition.bodyRadius ?? 0.85) + 0.6), q.z + Math.sin(a) * ((inst.definition.bodyRadius ?? 0.85) + 0.6));
          await sleep(40);
          return cmd(b, "atk", { t: m.nid });
        }),
      );
      await sleep(650);
    }
    assert.ok(!inst.isAlive, "精英被打倒");
    await sleep(600);
    const hits = w.of("hit", (e) => e.t === m.nid);
    const keys = hits.map((h) => `${h.c}|${h.h}|${h.t}`);
    let ledgerBad = 0;
    let last = hp0;
    for (const h of hits) {
      if (h.ms) continue;
      if (h.hp !== Math.max(0, last - h.d)) ledgerBad++;
      last = h.hp;
    }
    const dies = w.of("die", (e) => e.m === m.nid);
    const exps = bots.map((b) => w.of("exp", (e) => e.p === b.c.pid).length);
    const contributors = new Set(hits.filter((h) => h.d > 0).map((h) => h.p));
    const afterDeath = hits.filter((h, i) => i > hits.findIndex((x) => x.kl === 1) && h.d > 0).length;
    results.elite = { hits: hits.length, byPlayer: bots.map((b) => hits.filter((h) => h.p === b.c.pid && h.d > 0).length), ledgerBad, dies: dies.length, exps, contributors: contributors.size, afterDeath, killsSettled: cbOf(srv, w).counters.killsSettled - killsBefore };
    assert.equal(new Set(keys).size, keys.length, "每下命中只結算一次");
    assert.equal(ledgerBad, 0, "血量帳目正確（旁觀者看到的每一下）");
    assert.equal(dies.length, 1, "死亡只結算一次");
    assert.equal(cbOf(srv, w).counters.killsSettled - killsBefore, 1);
    assert.equal(afterDeath, 0, "死亡後沒有再扣血");
    for (const [i, b] of bots.entries()) if (contributors.has(b.c.pid)) assert.equal(exps[i], 1, `${b.c.pid} 經驗一次`);
    for (const b of [...bots, w]) assert.equal(b.c.monsters().find((x) => x.nid === m.nid)?.hp, 0, "每位玩家看到血量 0");
  } finally {
    for (const b of [...bots, w]) b.stop();
    await srv.stop();
  }
});

/** 等 Boss 開始一次指定的技能；回傳 boss 事件（在 watcher 收到時） */
async function bossStart(srv: GameServer, near: JyBot, skill: "M014_Slam" | "M014_CoreBlast", others: JyBot[] = []): Promise<Ev<"boss">> {
  const cb = cbOf(srv, near);
  const boss = byCode(srv, near, "M014")[0]!;
  cb.forceBossSkill = skill;
  const n0 = near.of("boss").length;
  const q = boss.ctl.instance.currentPosition;
  place(srv, near, q.x, q.z - 3.5);
  for (const o of others) place(srv, o, q.x + 6, q.z - 8);
  await untilT(() => near.of("boss").length > n0, 15000, "boss starts");
  return near.of("boss").at(-1)!;
}

test("M014 重拳震地（圓形）：攻擊開始就廣播預警（時間、中心、半徑＝C 的動作資料與建議範圍）；1.35 s 命中，只打範圍內的玩家；旁觀者收到相同事件", async () => {
  const srv = await startServer({ junkyardTest: true });
  const near = new JyBot(srv, "slamNear");
  const inb = new JyBot(srv, "slamIn");
  const outb = new JyBot(srv, "slamOut");
  const w = new JyBot(srv, "slamW");
  try {
    await online(near, inb, outb, w);
    for (const b of [near, inb, outb, w]) tank(srv, b);
    place(srv, w, 0, -30);
    const e = await bossStart(srv, near, "M014_Slam", [inb, outb]);
    const tRecv = near.evAt[near.ev.indexOf(e)]!;
    const c = { x: e.cx / 100, z: e.cz / 100 };
    const R = e.rad / 100;
    // 收到預警後：一位站進圓心、一位站在圓外 1 m、near 退到圓外（伺服器位置）
    place(srv, inb, c.x, c.z);
    place(srv, outb, c.x + R + 1.0 + 0.4, c.z);
    place(srv, near, c.x - R - 1.5, c.z);
    await untilT(() => near.of("bhit", (x) => x.bc === e.bc).length > 0, 4000, "bhit");
    await untilT(() => near.of("bend", (x) => x.bc === e.bc).length > 0 || near.of("bcancel", (x) => x.bc === e.bc).length > 0, 4000, "bend");
    const bh = near.of("bhit", (x) => x.bc === e.bc)[0]!;
    const tHit = near.evAt[near.ev.indexOf(bh)]!;
    const mhIn = inb.of("mh", (x) => x.bc === e.bc && x.p === inb.c.pid);
    const mhOut = outb.of("mh", (x) => x.bc === e.bc && x.p === outb.c.pid);
    const mhNear = near.of("mh", (x) => x.bc === e.bc && x.p === near.c.pid);
    const def = BOSS_SKILLS.M014_Slam;
    const strip = (x: Ev<"boss">) => JSON.stringify({ ...x, q: 0 });
    const watcherSame = w.of("boss", (x) => x.bc === e.bc).length === 1 && strip(w.of("boss", (x) => x.bc === e.bc)[0]!) === strip(e);
    results.slam = { event: e, hitAfterMs: Math.round(tHit - tRecv), mhIn: mhIn.map((x) => ({ d: x.d, hi: x.hi })), mhOut: mhOut.length, mhNear: mhNear.length, bhitN: bh.n, watcherSame, cancels: near.of("bcancel", (x) => x.bc === e.bc).length };
    assert.equal(e.s, "M014_Slam");
    assert.equal(e.sh, 1);
    assert.equal(e.rad, Math.round(def.radiusM * 100));
    assert.deepEqual([e.tf, e.tu, e.hs, e.dur], [150, 1350, [1350], 2600]);
    // 中心＝Boss 原點往前 0.83 m（C 的建議值）
    const yaw = e.y / 1000;
    assert.ok(Math.abs(e.cx - Math.round(e.x + Math.sin(yaw) * 83)) <= 1 && Math.abs(e.cz - Math.round(e.z + Math.cos(yaw) * 83)) <= 1, "中心在 Boss 前方 0.83 m");
    assert.ok(Math.abs(tHit - tRecv - 1350) < 150, `命中在開始後 1.35 s（實際 ${Math.round(tHit - tRecv)} ms）`);
    assert.equal(mhIn.length, 1, "圓內的玩家被打到一次");
    assert.equal(mhIn[0]!.d, Math.max(1, Math.floor(JY_BOSS_TEST.slam.damage * cbOf(srv, inb).tuning(sp(srv, inb)).damageTakenMul)), "傷害＝測試值");
    assert.equal(mhOut.length, 0, "圓外的玩家沒被打到");
    assert.equal(mhNear.length, 0, "退出圓外的玩家沒被打到");
    assert.equal(bh.n, 1);
    assert.ok(watcherSame, "旁觀者收到相同的預警事件");
    assert.equal(w.of("bhit", (x) => x.bc === e.bc).length, 1, "旁觀者收到同一段命中");
  } finally {
    for (const b of [near, inb, outb, w]) b.stop();
    await srv.stop();
  }
});

test("M014 魔導核心噴射（扇形 3 段）：扇形內的玩家 3 段都被打到；扇形外不受傷；第一段後離開扇形的玩家只被打一段；每段每人只結算一次", async () => {
  const srv = await startServer({ junkyardTest: true });
  const near = new JyBot(srv, "coneNear");
  const inb = new JyBot(srv, "coneIn");
  const side = new JyBot(srv, "coneSide");
  const leaver = new JyBot(srv, "coneLeave");
  try {
    await online(near, inb, side, leaver);
    for (const b of [near, inb, side, leaver]) tank(srv, b);
    const e = await bossStart(srv, near, "M014_CoreBlast", [inb, side, leaver]);
    const tRecv = near.evAt[near.ev.indexOf(e)]!;
    const yaw = e.y / 1000;
    const apex = { x: e.cx / 100, z: e.cz / 100 };
    const fwd = (d: number, ang = 0) => ({ x: apex.x + Math.sin(yaw + ang) * d, z: apex.z + Math.cos(yaw + ang) * d });
    const pIn = fwd(4);
    const pSide = fwd(4, (80 * Math.PI) / 180); // 扇形全角 50°：偏 80° 在外
    const pLeave = fwd(5, (-10 * Math.PI) / 180);
    place(srv, inb, pIn.x, pIn.z);
    place(srv, side, pSide.x, pSide.z);
    place(srv, leaver, pLeave.x, pLeave.z);
    const back = fwd(-3);
    place(srv, near, back.x, back.z);
    await untilT(() => near.of("bhit", (x) => x.bc === e.bc && x.i === 0).length > 0, 4000, "first hit");
    const out = fwd(5, Math.PI / 2);
    place(srv, leaver, out.x, out.z);
    await untilT(() => near.of("bend", (x) => x.bc === e.bc).length > 0 || near.of("bcancel", (x) => x.bc === e.bc).length > 0, 4000, "end");
    const hitsT = near.of("bhit", (x) => x.bc === e.bc).map((x) => Math.round(near.evAt[near.ev.indexOf(x)]! - tRecv));
    const inHits = inb.of("mh", (x) => x.bc === e.bc && x.p === inb.c.pid).map((x) => x.hi);
    const sideHits = side.of("mh", (x) => x.bc === e.bc && x.p === side.c.pid).length;
    const leaverHits = leaver.of("mh", (x) => x.bc === e.bc && x.p === leaver.c.pid).map((x) => x.hi);
    results.coreBlast = { event: e, hitsAfterMs: hitsT, inHits, sideHits, leaverHits, nearHits: near.of("mh", (x) => x.bc === e.bc && x.p === near.c.pid).length, bhitN: near.of("bhit", (x) => x.bc === e.bc).map((x) => x.n) };
    assert.equal(e.s, "M014_CoreBlast");
    assert.equal(e.sh, 2);
    assert.equal(e.ang, 50);
    assert.deepEqual([e.tf, e.tu, e.hs, e.dur], [200, 1600, [1650, 1900, 2150], 3000]);
    assert.deepEqual(inHits, [0, 1, 2], "扇形內 3 段都被打到、每段一次");
    assert.equal(sideHits, 0, "扇形外不受傷");
    assert.deepEqual(leaverHits, [0], "離開扇形後不再被打");
    assert.equal(near.of("mh", (x) => x.bc === e.bc && x.p === near.c.pid).length, 0, "Boss 背後不受傷");
    hitsT.forEach((t, i) => assert.ok(Math.abs(t - e.hs[i]!) < 150, `第 ${i + 1} 段在 ${e.hs[i]} ms（實際 ${t} ms）`));
  } finally {
    for (const b of [near, inb, side, leaver]) b.stop();
    await srv.stop();
  }
});

test("Boss 技能取消：預警中 Boss 死亡 → bcancel（dead），之後沒有任何命中；每次開始都只有一個結局（結束或取消）", async () => {
  const srv = await startServer({ junkyardTest: true });
  const near = new JyBot(srv, "cancelNear");
  const w = new JyBot(srv, "cancelW");
  try {
    await online(near, w);
    tank(srv, near);
    tank(srv, w);
    place(srv, w, 0, -30);
    const e = await bossStart(srv, near, "M014_CoreBlast");
    const boss = byCode(srv, near, "M014")[0]!;
    await sleep(300); // 預警中（0.2～1.6 s）
    boss.ctl.instance.receiveDamage(boss.ctl.instance.currentHp, room(srv, near).clock, "normal");
    await untilT(() => w.of("bcancel", (x) => x.bc === e.bc).length > 0, 3000, "bcancel");
    await sleep(2600); // 原本的命中時間都過了
    const c = w.of("bcancel", (x) => x.bc === e.bc);
    results.cancel = { why: c[0]!.why, bhit: w.of("bhit", (x) => x.bc === e.bc).length, mh: [...near.of("mh", (x) => x.bc === e.bc), ...w.of("mh", (x) => x.bc === e.bc)].length, bend: w.of("bend", (x) => x.bc === e.bc).length, log: cbOf(srv, w).boss.log };
    assert.equal(c.length, 1, "只取消一次");
    assert.equal(c[0]!.why, "dead");
    assert.equal(w.of("bhit", (x) => x.bc === e.bc).length, 0, "取消後沒有命中");
    assert.equal(near.of("mh", (x) => x.bc === e.bc && x.p === near.c.pid).length, 0);
    assert.equal(w.of("bend", (x) => x.bc === e.bc).length, 0, "取消後不會再送結束");
    assert.equal(near.c.bossCastsActive().length, 0, "客戶端不再顯示預警");
    for (const l of cbOf(srv, w).boss.log) assert.ok(l.ended !== null || cbOf(srv, w).boss.activeCasts().some((x) => x.b === l.b), "每次開始都有結局");
  } finally {
    near.stop();
    w.stop();
    await srv.stop();
  }
});

test("晚加入與斷線重連：Boss 技能進行中才進場的玩家、施放中斷線又重連的玩家，都收到同一個進行中的預警（同 bc、同開始時間，補上已經過的時間），之後收到命中與結束，命中不重複", async () => {
  const srv = await startServer({ junkyardTest: true, graceMs: 6000 });
  const near = new JyBot(srv, "lateNear");
  const rc = new JyBot(srv, "lateRc");
  let late: JyBot | null = null;
  try {
    await online(near, rc);
    tank(srv, near);
    tank(srv, rc);
    const e = await bossStart(srv, near, "M014_CoreBlast", [rc]);
    const t0 = performance.now();
    rc.c.dropConnection();
    await sleep(450); // 技能已經進行一段時間才進場
    late = new JyBot(srv, "lateJoin");
    await online(late);
    await untilT(() => late!.of("boss", (x) => x.bc === e.bc).length > 0, 3000, "late join gets boss");
    const lateView = late.c.bossCastsActive().find((x) => x.bc === e.bc);
    const elapsed = (performance.now() - t0) / 1000;
    await untilT(() => rc.c.state === "online" && rc.of("boss", (x) => x.bc === e.bc).length > 1, 8000, "reconnected gets boss again");
    const rcView = rc.c.bossCastsActive().find((x) => x.bc === e.bc);
    await untilT(() => [near, late!].every((b) => b.of("bend", (x) => x.bc === e.bc).length + b.of("bcancel", (x) => x.bc === e.bc).length > 0), 5000, "end");
    const lb = late.of("boss", (x) => x.bc === e.bc)[0]!;
    const rcKeys = rc.of("mh", (x) => x.bc === e.bc && x.p === rc.c.pid).map((x) => `${x.bc}|${x.hi}`);
    results.lateJoin = { lateStartedAgoS: lateView?.startedAgoS, elapsedS: +elapsed.toFixed(3), sameStart: lb.st === e.st, lateBhit: late.of("bhit", (x) => x.bc === e.bc).map((x) => x.i), lateEnd: late.of("bend", (x) => x.bc === e.bc).length, rcStarts: rc.of("boss", (x) => x.bc === e.bc).length, rcStartedAgoS: rcView?.startedAgoS ?? null, rcStats: rc.c.bossStats, rcMh: rcKeys };
    assert.ok(lateView, "晚加入的玩家看得到進行中的預警");
    assert.equal(lb.st, e.st, "同一個開始時間");
    assert.ok(lateView!.startedAgoS >= 0.4 && Math.abs(lateView!.startedAgoS - elapsed) < 0.3, `已經過的時間 ${lateView!.startedAgoS} s ≈ ${elapsed.toFixed(2)} s`);
    assert.equal(late.of("bend", (x) => x.bc === e.bc).length, 1, "晚加入的玩家也收到結束");
    assert.equal(rc.c.bossStats.startsNew >= 1, true);
    assert.equal(new Set(rcKeys).size, rcKeys.length, "重連的玩家命中不重複");
  } finally {
    near.stop();
    rc.stop();
    late?.stop();
    await srv.stop();
  }
});

test("多人共同擊殺 Boss：四位玩家同時攻擊 M014，血量帳目一致、死亡只結算一次、四人看到相同的血量與死亡", async () => {
  const srv = await startServer({ junkyardTest: true });
  const bots = [0, 1, 2, 3].map((i) => new JyBot(srv, `bossKill${i}`));
  try {
    await online(...bots);
    for (const b of bots) tank(srv, b);
    const boss = byCode(srv, bots[0]!, "M014")[0]!;
    const inst = boss.ctl.instance;
    inst.receiveDamage(inst.currentHp - 160, room(srv, bots[0]!).clock, "normal");
    const hp0 = inst.currentHp;
    const killsBefore = cbOf(srv, bots[0]!).counters.killsSettled;
    const t0 = Date.now();
    while (inst.isAlive && Date.now() - t0 < 25000) {
      const q = inst.currentPosition;
      await Promise.all(
        bots.map(async (b, i) => {
          const a = (i / bots.length) * Math.PI * 2;
          const r = (inst.definition.bodyRadius ?? 2) + 0.6;
          place(srv, b, q.x + Math.cos(a) * r, q.z + Math.sin(a) * r);
          await sleep(40);
          return cmd(b, "atk", { t: boss.nid });
        }),
      );
      await sleep(650);
    }
    assert.ok(!inst.isAlive, "Boss 被打倒");
    await sleep(600);
    const per = bots.map((b) => {
      const hits = b.of("hit", (e) => e.t === boss.nid);
      let bad = 0;
      let last = hp0;
      for (const h of hits) {
        if (h.ms) continue;
        if (h.hp !== Math.max(0, last - h.d)) bad++;
        last = h.hp;
      }
      return { hits: hits.length, bad, dies: b.of("die", (e) => e.m === boss.nid).length, hpSeen: b.c.monsters().find((x) => x.nid === boss.nid)?.hp };
    });
    results.bossKill = { per, killsSettled: cbOf(srv, bots[0]!).counters.killsSettled - killsBefore, bossLog: cbOf(srv, bots[0]!).boss.log.slice(-3) };
    for (const p of per) {
      assert.equal(p.bad, 0, "每位玩家看到的血量帳目一致");
      assert.equal(p.dies, 1, "每位玩家看到死亡一次");
      assert.equal(p.hpSeen, 0);
    }
    assert.ok(per.every((p) => p.hits === per[0]!.hits), "四人收到相同數量的命中事件");
    assert.equal(cbOf(srv, bots[0]!).counters.killsSettled - killsBefore, 1, "死亡只結算一次");
  } finally {
    for (const b of bots) b.stop();
    await srv.stop();
  }
});

test("Stage 8.7R Boss 混合測試（40 秒）：多人同時攻擊 M014，期間有人斷線重連、有人被打倒後原地復活重新加入、有人離開伺服器、有新玩家加入 → 每段命中每人只結算一次、在線玩家收到的 Boss 命中＝伺服器紀錄、每次施放只有一個結局、Boss 死亡與經驗只結算一次、結束後伺服器沒有殘留", async () => {
  const srv = await startServer({ junkyardTest: true, graceMs: 6000 });
  const bots: JyBot[] = [0, 1, 2, 3].map((i) => new JyBot(srv, `mix${i}`));
  const extra: JyBot[] = [];
  try {
    await online(...bots);
    for (const b of bots) tank(srv, b);
    const fragile = bots[3]!;
    sp(srv, fragile).cs.maxHp = 60;
    sp(srv, fragile).cs.hp = 60; // 會被 Boss 打倒的玩家
    const boss = byCode(srv, bots[0]!, "M014")[0]!;
    const inst = boss.ctl.instance;
    const cb = cbOf(srv, bots[0]!);
    cb.forceBossSkill = null; // 照測試輪替（重拳、重拳、噴射）
    const ops = { drops: 0, downs: 0, revives: 0, leaves: 0, joins: 0, attacks: 0 };
    const t0 = Date.now();
    let left: JyBot | null = null;
    let lowered = false;
    while (Date.now() - t0 < 40000 && inst.isAlive) {
      const el = Date.now() - t0;
      const q = inst.currentPosition;
      const all = [...bots, ...extra].filter((b) => b !== left);
      await Promise.all(
        all.map(async (b, i) => {
          if (b.c.state !== "online" || !sp(srv, b)) return;
          const p = sp(srv, b);
          if (p.down) return;
          const a = (i / Math.max(1, all.length)) * Math.PI * 2 + el / 4000;
          const r = (inst.definition.bodyRadius ?? 2) + 0.6;
          place(srv, b, q.x + Math.cos(a) * r, q.z + Math.sin(a) * r);
          await sleep(30);
          ops.attacks++;
          await cmd(b, "atk", { t: boss.nid }).catch(() => null);
        }),
      );
      // 混合事件
      if (el > 6000 && ops.drops < 3 && el > ops.drops * 9000 + 6000) {
        bots[1]!.c.dropConnection();
        ops.drops++;
      }
      if (sp(srv, fragile)?.down && fragile.c.state === "online") {
        ops.downs++;
        await sleep(800);
        const r = await cmd(fragile, "respawn").catch(() => null);
        if (r?.ok) {
          ops.revives++;
          sp(srv, fragile).cs.maxHp = 60;
          sp(srv, fragile).cs.hp = 60;
        }
      }
      if (el > 15000 && !left) {
        left = bots[2]!;
        left.stop(); // 離開伺服器（保留時間到後角色離開房間）
        ops.leaves++;
      }
      if (el > 20000 && extra.length === 0) {
        const nb = new JyBot(srv, "mixLate");
        extra.push(nb);
        await online(nb);
        tank(srv, nb);
        ops.joins++;
      }
      if (el > 30000 && !lowered) {
        lowered = true;
        inst.receiveDamage(Math.max(0, inst.currentHp - 120), room(srv, bots[0]!).clock, "normal");
      }
      await sleep(550);
    }
    await untilT(() => !inst.isAlive, 15000, "boss down");
    await sleep(3500); // 進行中的施放結束或取消
    const log = cb.boss.log;
    const present = [bots[0]!, bots[1]!, fragile, ...extra];
    // 1) 每段命中每人只結算一次
    const dupBoss = present.map((b) => {
      const ks = b.of("mh", (e) => e.bc !== undefined && e.p === b.c.pid).map((e) => `${e.bc}|${e.hi}`);
      return ks.length - new Set(ks).size;
    });
    // 2) 全程在線的 bots[0]：收到打到自己的 Boss 命中＝伺服器紀錄（同一施放、同一段）
    const b0 = bots[0]!;
    const srvHits0 = log.flatMap((l) => l.hits.filter((h) => h.pids.includes(b0.c.pid)).map((h) => `${l.b}|${h.i}`)).sort();
    const cliHits0 = b0.of("mh", (e) => e.bc !== undefined && e.p === b0.c.pid).map((e) => `${e.bc}|${e.hi}`).sort();
    // 3) 每次施放只有一個結局
    const endings = log.map((l) => ({ b: l.b, ended: l.ended, bend: b0.of("bend", (e) => e.bc === l.b).length, bcancel: b0.of("bcancel", (e) => e.bc === l.b).length }));
    // 4) 死亡與經驗只結算一次
    const dies = b0.of("die", (e) => e.m === boss.nid);
    const expBy = present.map((b) => b0.of("exp", (e) => e.p === b.c.pid && e.sm === boss.nid).length);
    // 5) 伺服器沒有殘留
    const internal = cb.internalSizes();
    results.mixed = { ops, bossCasts: log.map((l) => `${l.skill}:${l.ended}`), dupBoss, srvHits0: srvHits0.length, cliHits0: cliHits0.length, endings: endings.filter((e) => e.bend + e.bcancel !== 1), dies: dies.length, expBy, internal, counters: { killsSettled: cb.counters.killsSettled, duplicateKillsBlocked: cb.counters.duplicateKillsBlocked, duplicateHitsBlocked: cb.counters.duplicateHitsBlocked } };
    assert.ok(log.length >= 3, `至少 3 次 Boss 施放（${log.length}）`);
    assert.ok(ops.drops >= 2 && ops.leaves === 1 && ops.joins === 1, `混合事件都有發生 ${JSON.stringify(ops)}`);
    assert.deepEqual(dupBoss, present.map(() => 0), "每段命中每人只結算一次");
    assert.deepEqual(cliHits0, srvHits0, "全程在線的玩家收到的 Boss 命中＝伺服器紀錄");
    for (const e of endings) if (e.ended !== null) assert.equal(e.bend + e.bcancel, 1, `施放 ${e.b} 只有一個結局 ${JSON.stringify(e)}`);
    assert.equal(dies.length, 1, "Boss 死亡只結算一次");
    for (const n of expBy) assert.ok(n <= 1, "每人經驗最多一次");
    assert.equal(cb.counters.duplicateKillsBlocked, 0);
    assert.deepEqual({ pending: internal.pending, locks: internal.locks, resolvedCasts: internal.resolvedCasts }, { pending: 0, locks: 0, resolvedCasts: 0 }, "伺服器沒有殘留的待結算命中、鎖定、去重紀錄");
  } finally {
    for (const b of [...bots, ...extra]) b.stop();
    await srv.stop();
  }
});
