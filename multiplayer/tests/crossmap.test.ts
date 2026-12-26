/**
 * Stage 8.8：三張地圖（星芽村 ↔ 星芽原野 ↔ 星廢垃圾場）的多人跨地圖測試（伺服器權威）。
 * 傳送門資料：村莊南門／原野營地＝A 的 worldPortals.ts；原野北端／垃圾場入口＝B 的 junkyardPortals.ts（B 的原始資料 open:false，
 * 伺服器在 MP_JUNKYARD_OPEN 時才放進地圖）。垃圾場地形與怪物出生點＝B 的 authority.ts（沒有時整份 skip，CI 把 skip 當失敗）。
 *
 * 涵蓋：兩人同時傳送、分頭前往不同地圖、重新會合、合作打怪（經驗各一次）、死亡回村、斷線重連、重新登入（從存檔恢復）、
 * 跨地圖狀態保留（等級／經驗／HP／MP／金幣／背包／裝備／冷卻）、離開後原地圖看不到、抵達後同步怪物、
 * 跨地圖攻擊與撿取無效、原野 ↔ 垃圾場往返 10 次不重複結算。
 * ⚠ 怪物數值、高度容許值都是測試參數；HP／MP 在重新登入時回滿是既有的測試規則（正式規則未定）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import { NetClient, type NetEvent } from "../client/NetClient.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { CombatEvent, MapId, ServerMsg } from "../shared/protocol.ts";
import type { ServerMonster } from "../server/combat/FieldCombat.ts";
import { getMap } from "../shared/maps.ts";
import { MemoryStore } from "../server/persistence/Store.ts";
import { officialJunkyardDir } from "../server/junkyard/officialMap.ts";

const dir = officialJunkyardDir();
const have = existsSync(dir + "/authority.ts") || existsSync(dir + "authority.ts");
const skip = have ? false : `沒有 B 的正式垃圾場程式（${dir}）；請設定 MP_JUNKYARD_SRC`;
const results: Record<string, unknown> = {};
process.on("exit", () => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/crossmap.json", import.meta.url), JSON.stringify(results, null, 2));
});

type CmdRes = Extract<NetEvent, { type: "cmd" }>;
class MBot extends Bot {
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
const mapOf = (srv: GameServer, b: Bot): MapId => roomOf(srv, b).map;
function place(srv: GameServer, b: Bot, x: number, z: number): void {
  const p = sp(srv, b);
  p.state.x = x;
  p.state.z = z;
  p.state.speed = 0;
}
/**
 * 每座傳送門的走入起點＝反方向傳送門的抵達點（一定可走、在觸發半徑外）。
 * Stage 8.8：直接讀伺服器地圖上反方向傳送門的 to，不寫死座標（B 238013a 把原野北端抵達點改成 (5.5, 80.5)）
 */
const REVERSE: Record<string, [MapId, string]> = {
  "village-south": ["starsprout", "field-camp"],
  "field-camp": ["village", "village-south"],
  "field-north": ["junkyard", "junkyard-entry"],
  "junkyard-entry": ["starsprout", "field-north"],
};
const APPROACH = new Proxy({} as Record<string, { map: MapId; x: number; z: number }>, {
  get(_t, id: string) {
    const [m, rid] = REVERSE[id]!;
    const to = getMap(m).portals.find((r) => r.id === rid)!.to;
    return { map: to.map, x: to.x, z: to.z };
  },
});
/** 走進傳送門（伺服器的傳送門判定，不是直接換房間）；回傳新地圖 */
async function through(srv: GameServer, bots: Bot[], portalId: string): Promise<void> {
  const a = APPROACH[portalId]!;
  const rule = getMap(a.map).portals.find((r) => r.id === portalId);
  assert.ok(rule, `${a.map} 有傳送門 ${portalId}`);
  const n0 = bots.map((b) => b.c.stats.map);
  for (const [i, b] of bots.entries()) {
    assert.equal(mapOf(srv, b), a.map, `${b.c.name} 在 ${a.map}`);
    place(srv, b, a.x + (i - (bots.length - 1) / 2) * 0.6, a.z);
  }
  await sleep(150);
  const t0 = Date.now();
  while (bots.some((b) => mapOf(srv, b) === a.map)) {
    if (Date.now() - t0 > 10000) throw new Error(`沒有經由 ${portalId} 傳送`);
    for (const b of bots) {
      if (mapOf(srv, b) !== a.map) {
        b.dir = { x: 0, z: 0 };
        continue;
      }
      const p = sp(srv, b);
      const dx = rule!.x - p.x;
      const dz = rule!.z - p.z;
      const d = Math.hypot(dx, dz) || 1;
      b.dir = { x: dx / d, z: dz / d };
    }
    await sleep(30);
  }
  for (const b of bots) b.dir = { x: 0, z: 0 };
  // 客戶端也收到 map 訊息
  await untilT(() => bots.every((b, i) => b.c.stats.map !== n0[i] && b.c.state === "online"), 5000, `clients arrived via ${portalId}`);
  assert.ok(bots.every((b) => mapOf(srv, b) === rule!.to.map), `經由 ${portalId} 到 ${rule!.to.map}`);
}
type Snap = { level: number; exp: number; hp: number; maxHp: number; mp: number; maxMp: number; gold: number; items: string[]; equipment: Record<string, string>; cds: Record<string, number> };
async function snap(srv: GameServer, b: Bot, store: MemoryStore): Promise<Snap> {
  const p = sp(srv, b);
  const rec = await store.get(p.characterId);
  const items = (await store.listItems(p.characterId)).map((i) => `${i.uid}:${i.defId}:${i.qty}:${i.location}`).sort();
  const nowMs = Date.now();
  const clock = roomOf(srv, b).clock;
  const cds: Record<string, number> = {};
  for (const [k, v] of p.cs.cds) if (v > clock) cds[k] = Math.round((nowMs + (v - clock) * 1000) / 100) * 100;
  return { level: p.cs.level, exp: p.cs.exp, hp: p.cs.hp, maxHp: p.cs.maxHp, mp: p.cs.mp, maxMp: p.cs.maxMp, gold: p.cs.gold, items, equipment: { ...(rec?.equipment ?? {}) }, cds };
}
const sees = (b: Bot, other: Bot) => b.c.remotes().some((r) => r.id === other.c.pid);
const monsters = (srv: GameServer, b: Bot): ServerMonster[] => roomOf(srv, b).combat?.monsters ?? [];

test("Stage 8.8 三地圖跨地圖（B 的傳送門、兩人同時傳送、分頭、會合、合作、死亡回村、重連、重新登入、往返 10 次）", { skip }, async () => {
  const store = new MemoryStore();
  const srv = await startServer({ store, junkyardOpen: true, junkyardMap: "official", graceMs: 1500 });
  const A = new MBot(srv, "跨圖A");
  const B = new MBot(srv, "跨圖B");
  try {
    await A.online();
    await B.online();
    assert.equal(mapOf(srv, A), "village");
    assert.ok(srv.build.features.includes("junkyard"), "build.features 列出 junkyard（整合環境開放）");
    assert.ok(getMap("starsprout").portals.some((r) => r.id === "field-north"), "原野有北端傳送門");
    for (const b of [A, B]) {
      sp(srv, b).cs.maxHp = 100000;
      sp(srv, b).cs.hp = 100000;
    }

    // ---- 1. 兩人同時：村莊 → 原野 → 垃圾場 ----
    await through(srv, [A, B], "village-south");
    await untilT(() => sees(A, B) && sees(B, A), 3000, "field: see each other");
    const before = { A: await snap(srv, A, store), B: await snap(srv, B, store) };
    // 原野放一個技能冷卻，帶到垃圾場
    const g = await cmd(A, "sk", { s: "test_guard" });
    assert.equal(g.ok, true, `guard ${g.err}`);
    const cdBefore = (await snap(srv, A, store)).cds;
    await through(srv, [A, B], "field-north");
    assert.equal(mapOf(srv, A), "junkyard");
    await untilT(() => sees(A, B) && sees(B, A), 3000, "junkyard: see each other");
    // 抵達：怪物＝垃圾場的 60 隻（不是原野的）；沒有原野的掉落物
    await untilT(() => A.c.monsters().length === 60, 5000, "junkyard monsters synced");
    assert.ok(A.c.monsters().every((m) => (monsters(srv, A).find((x) => x.nid === m.nid)?.code ?? "").startsWith("M0")), "客戶端怪物＝垃圾場怪物");
    assert.equal(A.c.loot.size, 0);
    const mapMsg = A.raw.filter((m) => m.t === "map").at(-1) as Extract<ServerMsg, { t: "map" }>;
    assert.ok(mapMsg.cds?.test_guard && Math.abs(mapMsg.cds.test_guard - cdBefore.test_guard!) <= 150, "冷卻跟著到垃圾場（map.cds）");
    const atJunk = { A: await snap(srv, A, store), B: await snap(srv, B, store) };
    for (const k of ["A", "B"] as const) {
      const x = before[k];
      const y = atJunk[k];
      assert.deepEqual([y.level, y.exp, y.gold, y.maxHp, y.items, y.equipment], [x.level, x.exp, x.gold, x.maxHp, x.items, x.equipment], `${k} 等級／經驗／金幣／背包／裝備不變`);
      assert.equal(y.hp, x.hp, `${k} HP 不變`);
    }
    results.simultaneous = { arrived: [mapOf(srv, A), mapOf(srv, B)], monsters: A.c.monsters().length, cdCarried: !!mapMsg.cds?.test_guard, mpAfterGuard: atJunk.A.mp };

    // ---- 2. 分頭：A 留在垃圾場、B 回原野再回村莊；看不到對方 ----
    await through(srv, [B], "junkyard-entry");
    assert.equal(mapOf(srv, B), "starsprout");
    await untilT(() => !sees(A, B), 2000, "A no longer sees B");
    assert.equal(sees(B, A), false, "B 在原野看不到垃圾場的 A");
    await through(srv, [B], "field-camp");
    assert.equal(mapOf(srv, B), "village");
    // ---- 3. 跨地圖攻擊、撿取無效 ----
    // B 回原野，打倒一隻星露啵啵產生掉落；A（垃圾場）拿那個掉落編號撿取 → 失敗；B 的掉落還在
    await through(srv, [B], "village-south");
    const fieldCb = roomOf(srv, B).combat!;
    const bobo = fieldCb.monsters.find((m) => m.ctl.instance.definition.monsterId === "star_dew_bobo" && m.ctl.instance.isAlive)!;
    const bq = bobo.ctl.instance.currentPosition;
    place(srv, B, bq.x - 0.8, bq.z);
    await sleep(150);
    for (let i = 0; i < 40 && bobo.ctl.instance.isAlive; i++) {
      const q = bobo.ctl.instance.currentPosition;
      place(srv, B, q.x - 0.8, q.z);
      await cmd(B, "atk", { t: bobo.nid });
      await sleep(450);
    }
    assert.equal(bobo.ctl.instance.isAlive, false, "B 打倒了原野的怪物");
    await untilT(() => fieldCb.loot.size > 0, 3000, "field loot");
    const uid = [...fieldCb.loot.keys()][0]!;
    const pickJ = await cmd(A, "pick", { u: uid });
    assert.equal(pickJ.ok, false, "垃圾場的 A 不能撿原野的掉落");
    assert.ok(fieldCb.loot.has(uid), "原野的掉落還在");
    // A 在垃圾場用原野怪物的編號攻擊：只作用在垃圾場自己的怪物（同編號）或被拒絕；原野那隻怪物不受影响
    const fieldTarget = fieldCb.monsters.find((m) => m.ctl.instance.isAlive && m.nid !== bobo.nid)!;
    const hp0 = fieldTarget.ctl.instance.currentHp;
    await cmd(A, "atk", { t: fieldTarget.nid });
    await sleep(900);
    assert.equal(fieldTarget.ctl.instance.currentHp, hp0, "原野怪物沒有受到垃圾場玩家的傷害");
    assert.equal(B.ev.filter((e) => e.k === "hit" && e.p === A.c.pid).length, 0, "原野的 B 沒有收到 A 的命中事件");
    results.crossMap = { pickFromJunkyard: pickJ.err, fieldLootKept: fieldCb.loot.has(uid), fieldMonsterHpUnchanged: fieldTarget.ctl.instance.currentHp === hp0 };

    // ---- 4. 會合：B 到垃圾場；兩人合作打同一隻 M008，經驗各一次 ----
    const sB = await cmd(B, "pick", { u: uid }); // B 撿起自己的掉落（只入帳一次）
    assert.equal(sB.ok, true, `B 撿取 ${sB.err}`);
    await through(srv, [B], "field-north");
    await untilT(() => sees(A, B) && sees(B, A), 3000, "regroup in junkyard");
    const jcb = roomOf(srv, A).combat!;
    const slime = jcb.monsters.find((m) => m.code === "M008" && m.ctl.instance.isAlive)!;
    const sq = slime.ctl.instance.currentPosition;
    const expA0 = sp(srv, A).cs.exp;
    const expB0 = sp(srv, B).cs.exp;
    const expCount = (b: MBot) => b.ev.filter((e) => e.k === "exp" && e.p === b.c.pid && e.sm === slime.nid).length;
    const e0 = { A: expCount(A), B: expCount(B) };
    for (let i = 0; i < 60 && slime.ctl.instance.isAlive; i++) {
      const q = slime.ctl.instance.currentPosition;
      place(srv, A, q.x - 0.8, q.z);
      place(srv, B, q.x + 0.8, q.z);
      await Promise.all([cmd(A, "atk", { t: slime.nid }), cmd(B, "atk", { t: slime.nid })]);
      await sleep(450);
    }
    assert.equal(slime.ctl.instance.isAlive, false, "合作打倒 M008");
    await sleep(500);
    assert.equal(expCount(A) - e0.A, 1, "A 經驗一次（這隻 M008 這條命）");
    assert.equal(expCount(B) - e0.B, 1, "B 經驗一次");
    assert.ok(sp(srv, A).cs.exp > expA0 && sp(srv, B).cs.exp > expB0);
    assert.equal(jcb.counters.duplicateKillsBlocked, 0);
    void sq;
    // Stage 9.2b：正式垃圾場擊倒怪物掉金幣（只有金幣，不掉寵物道具；M008＝18～26，economy.json）；歸屬者撿起只入帳一次
    await untilT(() => [...jcb.loot.values()].some((l) => l.defId === "gold"), 3000, "junkyard gold loot");
    const jLoot = [...jcb.loot.values()];
    assert.ok(jLoot.every((l) => l.defId === "gold"), `垃圾場只掉金幣（${jLoot.map((l) => l.defId).join(",")}）`);
    assert.equal(jLoot.length, 1, "一隻怪物一份金幣");
    const gl = jLoot[0]!;
    assert.ok(Number.isInteger(gl.qty) && gl.qty >= 18 && gl.qty <= 26, `M008 金幣 ${gl.qty}（18～26）`);
    const ownerBot = gl.ownerPid === A.c.pid ? A : B;
    assert.ok(gl.ownerPid === A.c.pid || gl.ownerPid === B.c.pid, "歸屬＝有造成傷害的玩家");
    const goldBeforePick = sp(srv, ownerBot).cs.gold;
    place(srv, ownerBot, gl.x, gl.z);
    const pk1 = await cmd(ownerBot, "pick", { u: gl.uid });
    assert.equal(pk1.ok, true, `撿金幣 ${pk1.err}`);
    assert.equal(sp(srv, ownerBot).cs.gold, goldBeforePick + gl.qty, "金幣入帳");
    const pk2 = await cmd(ownerBot, "pick", { u: gl.uid });
    assert.equal(pk2.ok, false, "同一份金幣不能撿第二次");
    assert.equal(sp(srv, ownerBot).cs.gold, goldBeforePick + gl.qty, "沒有重複入帳");
    assert.equal((await store.get(ownerBot.c.characterId))?.gold, goldBeforePick + gl.qty, "存檔的金幣＝伺服器記憶體");
    results.junkyardGold = { qty: gl.qty, owner: ownerBot === A ? "A" : "B", secondPick: pk2.err };
    results.coop = { monster: "M008", expA: sp(srv, A).cs.exp - expA0, expB: sp(srv, B).cs.exp - expB0, killsSettled: jcb.counters.killsSettled };

    // ---- 5. 斷線重連（垃圾場）：同一位置、同一地圖；冷卻與狀態不變 ----
    const pA = sp(srv, A);
    const posA = { x: pA.x, z: pA.z };
    const sA0 = await snap(srv, A, store);
    const w0 = A.raw.filter((m) => m.t === "welcome").length;
    A.c.dropConnection();
    await untilT(() => A.raw.filter((m) => m.t === "welcome").length > w0 && A.c.state === "online", 8000, "A reconnect");
    const wA = A.raw.filter((m) => m.t === "welcome").at(-1) as Extract<ServerMsg, { t: "welcome" }>;
    assert.equal(wA.resumed, true);
    assert.equal(wA.map, "junkyard");
    assert.ok(Math.hypot(sp(srv, A).x - posA.x, sp(srv, A).z - posA.z) < 0.5, "重連後位置相同");
    const sA1 = await snap(srv, A, store);
    assert.deepEqual([sA1.level, sA1.exp, sA1.gold, sA1.items, sA1.equipment], [sA0.level, sA0.exp, sA0.gold, sA0.items, sA0.equipment]);
    await untilT(() => sees(B, A), 3000, "B sees A again");
    results.reconnect = { map: wA.map, resumed: wA.resumed, cds: wA.cds, build: wA.build?.features };

    // ---- 6. 重新登入（超過保留時間、從存檔恢復）：地圖＝垃圾場、位置、等級、經驗、金幣 ----
    const tokenA = (A.c as unknown as { token: string }).token;
    const nameA = A.c.name;
    const saved = { level: sp(srv, A).cs.level, exp: sp(srv, A).cs.exp, gold: sp(srv, A).cs.gold, x: sp(srv, A).x, z: sp(srv, A).z };
    A.stop();
    await untilT(() => !srv.playerOf(A.c.characterId), 6000, "A session expired after grace");
    const rec = await store.get(A.c.characterId);
    assert.equal(rec?.map, "junkyard", "存檔的地圖＝junkyard");
    const A2 = new MBot(srv, nameA, { resumeToken: tokenA });
    try {
      await A2.online();
      const w2 = A2.raw.filter((m) => m.t === "welcome").at(-1) as Extract<ServerMsg, { t: "welcome" }>;
      assert.equal(w2.resumed, false, "保留時間已過：從存檔重新建立");
      assert.equal(w2.map, "junkyard", "重新登入回到垃圾場");
      const p2 = sp(srv, A2);
      assert.ok(Math.hypot(p2.x - saved.x, p2.z - saved.z) < 0.6, `位置從存檔恢復（${p2.x.toFixed(2)}, ${p2.z.toFixed(2)}）`);
      assert.deepEqual([p2.cs.level, p2.cs.exp, p2.cs.gold], [saved.level, saved.exp, saved.gold], "等級、經驗、金幣從存檔恢復");
      results.relogin = { map: w2.map, resumed: w2.resumed, pos: [+p2.x.toFixed(2), +p2.z.toFixed(2)], level: p2.cs.level, exp: p2.cs.exp, gold: p2.cs.gold, hpRule: "重新登入時 HP 回滿（既有測試規則）" };

      // ---- 7. 死亡回村（垃圾場被打倒 → 伺服器 respawn → 星芽村） ----
      const jc = roomOf(srv, A2).combat!;
      const m8 = jc.monsters.find((m) => m.code === "M008" && m.ctl.instance.isAlive)!;
      const beforeDeath = await snap(srv, A2, store);
      (jc as unknown as { damagePlayer: (m: ServerMonster, p: unknown, base: number, blocked: boolean, nowS: number) => number }).damagePlayer(m8, p2, 1e9, false, roomOf(srv, A2).clock);
      assert.equal(p2.down, true, "A 倒地");
      const r = await cmd(A2, "respawn");
      assert.equal(r.ok, true, `respawn ${r.err}`);
      await untilT(() => mapOf(srv, A2) === "village" && A2.c.stats.map === "village", 5000, "respawn to village");
      const afterDeath = await snap(srv, A2, store);
      assert.deepEqual([afterDeath.level, afterDeath.exp, afterDeath.gold, afterDeath.items, afterDeath.equipment], [beforeDeath.level, beforeDeath.exp, beforeDeath.gold, beforeDeath.items, beforeDeath.equipment], "死亡回村：等級、經驗、金幣、背包、裝備不變（死亡懲罰未定）");
      assert.equal(afterDeath.hp, afterDeath.maxHp, "回村滿血");
      assert.equal((await store.get(A2.c.characterId))?.map, "village", "存檔地圖＝村莊");
      await untilT(() => !sees(B, A2), 2000, "B (junkyard) no longer sees A");
      results.death = { from: "junkyard", to: mapOf(srv, A2), hp: afterDeath.hp };

      // ---- 8. 原野 ↔ 垃圾場往返 10 次（A 的要求）：不重複結算、狀態不變、內部資料不累積 ----
      await through(srv, [A2], "village-south");
      const s0 = await snap(srv, A2, store);
      const tr0 = srv.stats.transfers;
      const expEvents0 = A2.ev.filter((e) => e.k === "exp").length;
      for (let i = 0; i < 10; i++) {
        await through(srv, [A2], "field-north");
        await through(srv, [A2], "junkyard-entry");
      }
      const s1 = await snap(srv, A2, store);
      assert.equal(srv.stats.transfers - tr0, 20, "20 次傳送");
      assert.deepEqual([s1.level, s1.exp, s1.gold, s1.hp, s1.items, s1.equipment], [s0.level, s0.exp, s0.gold, s0.hp, s0.items, s0.equipment], "往返 10 次後狀態不變");
      assert.equal(A2.ev.filter((e) => e.k === "exp").length, expEvents0, "沒有多出經驗事件");
      const internal = (srv.metrics() as { internal: { live: number; rooms: number } }).internal;
      results.roundTrip = { transfers: srv.stats.transfers - tr0, refused: srv.stats.transfersRefused, internal, rooms: [...(srv as unknown as { rooms: Map<string, unknown> }).rooms.keys()] };
      assert.ok(internal.rooms <= 3, `房間沒有一直增加（${internal.rooms}）`);
    } finally {
      A2.stop();
    }
  } finally {
    A.stop();
    B.stop();
    await srv.stop();
  }
  // 伺服器關閉後：北端傳送門移除（同一程序其他伺服器不受影響）
  assert.equal(getMap("starsprout").portals.some((r) => r.id === "field-north"), false);
});

test("Stage 8.8 垃圾場沒有開放時：沒有北端傳送門、存檔在垃圾場會回村莊、build 不列 junkyard", { skip }, async () => {
  const store = new MemoryStore();
  const srv = await startServer({ store, junkyardMap: "official" }); // 沒有 junkyardOpen、沒有 junkyardTest
  const a = new MBot(srv, "未開放");
  try {
    await a.online();
    assert.equal(getMap("starsprout").portals.some((r) => r.id === "field-north"), false, "原野沒有北端傳送門");
    assert.equal(srv.build.features.includes("junkyard"), false);
    assert.equal(srv.mapAvailable("junkyard"), false);
    // 存檔在垃圾場（例如整合環境玩過）→ 這台伺服器沒開放 → 村莊
    const cid = a.c.characterId;
    const tok = (a.c as unknown as { token: string }).token;
    a.stop();
    await untilT(() => !srv.playerOf(cid), 8000, "session expired");
    const rec = (await store.get(cid))!;
    const e = await store.acquireLock(cid);
    await store.savePosition(cid, rec.version, e, { map: "junkyard", x: 0, z: -124, yaw: 0 }, Date.now());
    const b = new MBot(srv, "未開放", { resumeToken: tok });
    try {
      await b.online();
      assert.equal(b.c.stats.map, "village", "沒有開放：回到村莊");
      results.closed = { map: b.c.stats.map, features: srv.build.features };
    } finally {
      b.stop();
    }
  } finally {
    await srv.stop();
  }
});

test("Stage 8.8 Final R1 舊前端相容（RC2 不送 hello.cf）：進不了垃圾場、存檔或接回時在垃圾場 → 村莊出生點；換地圖時不沿用垃圾場座標", { skip }, async () => {
  const store = new MemoryStore();
  const srv = await startServer({ store, junkyardOpen: true, junkyardMap: "official", graceMs: 1500 });
  const OLD = { clientFeatures: [] as string[] };
  const stats = () => srv.stats as unknown as { transfersRefusedClient: number; relocatedForClient: number };
  const bots: MBot[] = [];
  try {
    // 1. 舊前端走進原野北端傳送門：伺服器不傳送（新前端照常可以進，見主測試）
    const o = new MBot(srv, "舊前端", { devMap: "starsprout", ...OLD });
    bots.push(o);
    await o.online();
    assert.equal(mapOf(srv, o), "starsprout");
    const fn = getMap("starsprout").portals.find((r) => r.id === "field-north")!;
    place(srv, o, fn.x + 4, fn.z - 2);
    await sleep(150);
    const t0 = Date.now();
    while (Date.now() - t0 < 2500) {
      const p = sp(srv, o);
      const d = Math.hypot(fn.x - p.x, fn.z - p.z) || 1;
      o.dir = { x: (fn.x - p.x) / d, z: (fn.z - p.z) / d };
      await sleep(30);
    }
    o.dir = { x: 0, z: 0 };
    const inPortal = Math.hypot(sp(srv, o).x - fn.x, sp(srv, o).z - fn.z);
    assert.ok(inPortal < fn.triggerR, `舊前端站進了傳送門範圍（${inPortal.toFixed(2)} m）`);
    assert.equal(mapOf(srv, o), "starsprout", "舊前端不會被送進垃圾場");
    assert.ok(stats().transfersRefusedClient > 0, "伺服器記錄「前端不支援」的拒絕");
    o.stop();

    // 2. 新前端在垃圾場 → 舊前端在保留時間內接回同一個角色 → welcome 是村莊（先送回村莊再 welcome）
    const n = new MBot(srv, "新前端", { devMap: "junkyard" });
    bots.push(n);
    await n.online();
    assert.equal(mapOf(srv, n), "junkyard");
    const tok = n.c.token!;
    const cid = n.c.characterId!;
    const r0 = stats().relocatedForClient;
    n.stop();
    const o2 = new MBot(srv, "新前端", { resumeToken: tok, ...OLD });
    bots.push(o2);
    await o2.online();
    const w = o2.raw.filter((m) => m.t === "welcome").at(-1) as Extract<ServerMsg, { t: "welcome" }>;
    assert.equal(w.resumed, true);
    assert.equal(w.map, "village", "舊前端接回：welcome 是村莊");
    assert.equal(mapOf(srv, o2), "village", "伺服器也把角色放在村莊");
    assert.equal(stats().relocatedForClient, r0 + 1);
    o2.stop();
    await untilT(() => !srv.playerOf(cid), 8000, "session expired");

    // 3. 存檔在垃圾場、座標剛好在村莊也合法（0, −39）：舊前端重新登入 → 村莊出生點，不是 (0, −39)
    const rec = (await store.get(cid))!;
    const e = await store.acquireLock(cid);
    await store.savePosition(cid, rec.version, e, { map: "junkyard", x: 0, z: -39, yaw: 0 }, Date.now());
    const o3 = new MBot(srv, "新前端", { resumeToken: tok, ...OLD });
    bots.push(o3);
    await o3.online();
    const p3 = sp(srv, o3);
    assert.equal(mapOf(srv, o3), "village");
    assert.ok(Math.hypot(p3.x - 0, p3.z + 39) > 1, `沒有沿用垃圾場座標（${p3.x.toFixed(1)}, ${p3.z.toFixed(1)}）`);
    o3.stop();
    await untilT(() => !srv.playerOf(cid), 8000, "session expired 2");

    // 4. 存檔再放回垃圾場（舊前端那次登入已經把位置存成村莊），新前端重新登入 → 回到垃圾場
    const rec2 = (await store.get(cid))!;
    const e2 = await store.acquireLock(cid);
    await store.savePosition(cid, rec2.version, e2, { map: "junkyard", x: 0, z: -124, yaw: 0 }, Date.now());
    const n2 = new MBot(srv, "新前端", { resumeToken: tok });
    bots.push(n2);
    await n2.online();
    assert.equal(mapOf(srv, n2), "junkyard", "新前端：存檔在垃圾場就回垃圾場");
    n2.stop();
    results.oldFrontend = { refusedClient: stats().transfersRefusedClient, relocated: stats().relocatedForClient, relogin: [+p3.x.toFixed(1), +p3.z.toFixed(1)] };
  } finally {
    for (const b of bots) b.stop();
    await srv.stop();
  }
});

test("Stage 8.8 版本資訊：/health、/metrics、welcome 都有 build；沒有環境變數時 commit＝local；不含敏感資訊", async () => {
  const srv = await startServer();
  const a = new MBot(srv, "版本");
  try {
    await a.online();
    const h = (await (await fetch(`http://127.0.0.1:${srv.port}/health`)).json()) as { ok: boolean; proto: number; build: Record<string, unknown> };
    assert.equal(h.ok, true);
    assert.equal(h.proto, 3);
    assert.equal(h.build.proto, 3);
    assert.equal(h.build.minClientProto, 3);
    assert.ok(typeof h.build.commit === "string" && (h.build.commit === "local" || /^[0-9a-f]{7,40}$/.test(h.build.commit as string)));
    assert.ok(Array.isArray(h.build.features) && (h.build.features as string[]).includes("cds"));
    const w = a.raw.find((m) => m.t === "welcome") as Extract<ServerMsg, { t: "welcome" }>;
    assert.deepEqual(w.build, h.build, "welcome.build＝/health.build");
    assert.deepEqual(a.c.serverBuild, h.build, "NetClient.serverBuild");
    const m = srv.metrics() as { build: unknown };
    assert.deepEqual(m.build, h.build);
    const text = JSON.stringify(h);
    for (const bad of ["postgres://", "DATABASE_URL", "password", "127.0.0.1"]) assert.equal(text.includes(bad), false, `不含 ${bad}`);
    results.build = h.build;
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 8.8 版本資訊：Render 的 RENDER_GIT_COMMIT／BRANCH；格式不對時不輸出", async () => {
  const { buildInfo } = await import("../server/build.ts");
  const b = buildInfo({ RENDER_GIT_COMMIT: "302d528bdc3483041c18308be8ee08fc2548245a", RENDER_GIT_BRANCH: "integration/stage87-rc2" } as NodeJS.ProcessEnv, new Date(0));
  assert.equal(b.commit, "302d528bdc3483041c18308be8ee08fc2548245a");
  assert.equal(b.branch, "integration/stage87-rc2");
  assert.equal(b.startedAt, "1970-01-01T00:00:00.000Z");
  const bad = buildInfo({ RENDER_GIT_COMMIT: "x; rm -rf /", RENDER_GIT_BRANCH: "a b\nc" } as NodeJS.ProcessEnv);
  assert.deepEqual([bad.commit, bad.branch], ["local", "local"]);
  void NetClient;
});

test("Stage 8.8 E2E 倒地掛鉤：沒有 MP_E2E_HOOKS 時無效；開啟時立刻倒地，之後照一般流程（respawn）回村莊", async () => {
  const off = await startServer();
  const a = new MBot(off, "掛鉤關", { devMap: "starsprout" });
  try {
    await a.online();
    const r = await cmd(a, "dev_down");
    assert.deepEqual([r.ok, r.err], [false, "unknown_cmd"], "正式設定沒有這個指令");
    assert.equal(sp(off, a).down, false);
    // Stage 9.2：等級掛鉤也一樣，正式設定無效（等級不變）
    const rl = await cmd(a, "dev_level", { lv: 11 });
    assert.deepEqual([rl.ok, rl.err], [false, "unknown_cmd"], "正式設定沒有 dev_level");
    assert.equal(sp(off, a).cs.level, 1);
    // Stage 9.5：魔力掛鉤也一樣，正式設定無效（魔力不變）
    const rm = await cmd(a, "dev_mp", { mp: 0 });
    assert.deepEqual([rm.ok, rm.err], [false, "unknown_cmd"], "正式設定沒有 dev_mp");
    assert.equal(sp(off, a).cs.mp, sp(off, a).cs.maxMp);
    // Stage 9.3x：生命掛鉤也一樣，正式設定無效（生命不變）
    const rh = await cmd(a, "dev_hp", { hp: 1 });
    assert.deepEqual([rh.ok, rh.err], [false, "unknown_cmd"], "正式設定沒有 dev_hp");
    assert.equal(sp(off, a).cs.hp, sp(off, a).cs.maxHp);
  } finally {
    a.stop();
    await off.stop();
  }
  const on = await startServer({ e2eHooks: true });
  const b = new MBot(on, "掛鉤開", { devMap: "starsprout" });
  try {
    await b.online();
    // Stage 9.2：等級掛鉤（E2E 用符合地圖等級的角色）：等級、生命上限依成長表；超出範圍被拒絕
    for (const bad of [0, 21, "x"]) assert.equal((await cmd(b, "dev_level", { lv: bad })).err, "bad_level", `dev_level ${bad}`);
    const rl = await cmd(b, "dev_level", { lv: 11 });
    assert.equal(rl.ok, true, `dev_level ${rl.err}`);
    assert.deepEqual([sp(on, b).cs.level, sp(on, b).cs.exp, sp(on, b).cs.maxHp, sp(on, b).cs.hp], [11, 0, 300, 300], "Lv.11：生命 300、回滿、經驗 0");
    await untilT(() => b.c.self?.level === 11 && b.c.self?.maxHp === 300, 2000, "client sees Lv.11");
    // Stage 9.5：魔力掛鉤：設成 0 → 客戶端看得到；超出範圍被拒絕
    for (const bad of [-1, sp(on, b).cs.maxMp + 1, "x"]) assert.equal((await cmd(b, "dev_mp", { mp: bad })).err, "bad_amount", `dev_mp ${bad}`);
    const rm = await cmd(b, "dev_mp", { mp: 0 });
    assert.equal(rm.ok, true, `dev_mp ${rm.err}`);
    await untilT(() => (b.c.self?.mp ?? 99) <= 2, 2000, "client sees mp ~0");
    assert.ok(sp(on, b).cs.mp < 3, `設成 0 之後只有回復的量：${sp(on, b).cs.mp}`);
    // Stage 9.3x：生命掛鉤：設成比上限少 100 → 客戶端看得到；0、超過上限、不是整數被拒絕
    for (const bad of [0, -5, sp(on, b).cs.maxHp + 1, 1.5, "x"]) assert.equal((await cmd(b, "dev_hp", { hp: bad })).err, "bad_amount", `dev_hp ${bad}`);
    const rh = await cmd(b, "dev_hp", { hp: 200 });
    assert.deepEqual([rh.ok, (rh.data as { hp?: number } | undefined)?.hp], [true, 200], `dev_hp ${rh.err}`);
    assert.equal(sp(on, b).cs.hp, 200);
    await untilT(() => b.c.self?.hp === 200, 2000, "client sees hp 200");
    const r = await cmd(b, "dev_down");
    assert.equal(r.ok, true, `dev_down ${r.err}`);
    assert.equal(sp(on, b).down, true);
    await untilT(() => b.ev.some((e) => e.k === "down" && e.p === b.c.pid), 2000, "down event");
    // 倒地中不能用生命掛鉤（不是復活的方法）
    assert.equal((await cmd(b, "dev_hp", { hp: 50 })).err, "down", "倒地中 dev_hp 被拒絕");
    assert.equal(sp(on, b).down, true);
    // 遊戲畫面倒地 3 秒後送 respawn（與一般被怪物打倒相同的流程）；伺服器另外有 30 秒的自動復活
    await sleep(500);
    const rs = await cmd(b, "respawn");
    assert.equal(rs.ok, true, `respawn ${rs.err}`);
    await untilT(() => mapOf(on, b) === "village" && b.c.stats.map === "village", 5000, "respawn to village");
    assert.equal(sp(on, b).cs.hp, sp(on, b).cs.maxHp);
    assert.equal(on.stats.e2eForcedDowns, 1);
    results.e2eHook = { off: "unknown_cmd", onMap: mapOf(on, b) };
  } finally {
    b.stop();
    await on.stop();
  }
});
