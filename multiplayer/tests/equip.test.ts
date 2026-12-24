/**
 * Stage 9.4c 裝備指令（真正的伺服器＋NetClient 機器人；規則層的細部案例在 tests/unit/stage94c-equip-service.test.ts）。
 * 重點：指令真的接上（eqshop／eqbuy／eqappr／eqsell／eqwear／eqoff）、背包訊息帶裝備與詞條、重送只成交一次、
 * 戰鬥地圖不能買、舊的 equip 指令不能繞過等級檢查、裝備不能交易。
 * 第 3 段：戰鬥套用裝備（每下傷害、受傷倍率、生命上限、命中／暴擊／格擋詞條）。
 * ⚠ 還沒有功能旗標（build.features 沒有 equip）：掉落與前端還沒做。價格、鑑定費用與機率是製作端設計的測試設定。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { GameServer } from "../server/GameServer.ts";
import { EQUIP_SHOP_RULES } from "../server/equip.ts";
import type { CombatEvent } from "../shared/protocol.ts";
import { baseStatsForLevel, combatTuningFromStats } from "../../src/game/fieldRules.ts";
import { COMBAT_TEST_RULES } from "../server/combat/rules.ts";
import { createRng } from "../../src/core/rng.ts";

const sp = (srv: GameServer, b: Bot) => srv.playerOf(b.c.characterId)!;
const equips = (b: Bot) => (b.c.inventory?.items ?? []).filter((i) => i.eq === 1);
function toSmith(srv: GameServer, b: Bot): void {
  const p = sp(srv, b);
  p.state.x = Math.round((EQUIP_SHOP_RULES.npc.x + 0.5) * 100) / 100;
  p.state.z = Math.round(EQUIP_SHOP_RULES.npc.z * 100) / 100;
}
async function seedGold(srv: GameServer, b: Bot, amount: number, rid: string): Promise<void> {
  assert.equal((await srv.store.changeGold(b.c.characterId, rid, amount, "test_seed")).ok, true);
  await b.c.request("inv");
}

test("Stage 9.4c：鐵匠鋪買裝備 → 伺服器扣金幣、背包多一件未鑑定；太遠與戰鬥地圖不能買；重送只成交一次；還沒有 equip 功能旗標", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "買裝備" });
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    assert.equal(srv.build.features.includes("equip"), false, "掉落與前端還沒接：不發 equip 旗標");
    await seedGold(srv, a, 400, "eqtest-seed-0001");
    await a.until(() => a.c.inventory!.gold === 500, 3000, "500 gold");
    const cat = await a.c.request("eqshop");
    const cd = cat.data as { bagSize: number; offers: { d: string; p: number }[]; items: unknown[] };
    assert.deepEqual([cat.ok, cd.bagSize, cd.offers.length, cd.items.length], [true, 40, 28, 0]);
    assert.ok(cd.offers.some((o) => o.d === "t1_weapon_sword" && o.p === 150));
    // 出生在星願之泉，離鐵匠很遠
    const far = await a.c.request("eqbuy", { d: "t1_weapon_sword" });
    assert.deepEqual([far.ok, far.err], [false, "too_far"]);
    toSmith(srv, a);
    const rid = "eqtest_buy_0001";
    const ok = await a.c.request("eqbuy", { d: "t1_weapon_sword", cost: 0, p: 0 }, rid);
    const od = ok.data as { u: string; d: string; cost: number; gold: number };
    assert.deepEqual([ok.ok, od.d, od.cost, od.gold], [true, "t1_weapon_sword", 150, 350]);
    await a.until(() => equips(a).length === 1 && a.c.inventory!.gold === 350, 3000, "inventory shows the sword / 350 gold");
    assert.deepEqual([equips(a)[0]!.uid, equips(a)[0]!.defId, equips(a)[0]!.a], [od.u, "t1_weapon_sword", undefined], "未鑑定");
    const again = await a.c.request("eqbuy", { d: "t1_weapon_sword" }, rid);
    assert.equal(again.ok, true, "重送回第一次的結果");
    await sleep(200);
    assert.deepEqual([equips(a).length, (await srv.store.get(a.c.characterId))!.gold], [1, 350], "沒有再扣款、沒有多一件");
    const poor = await a.c.request("eqbuy", { d: "t2_weapon_sword" });
    assert.deepEqual([poor.ok, poor.err], [false, "not_enough_gold"]);
    const unknown = await a.c.request("eqbuy", { d: "t9_nothing" });
    assert.deepEqual([unknown.ok, unknown.err], [false, "unknown_item"]);
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 9.4c：鑑定（伺服器擲詞條、只能一次）→ 穿上（等級不足被拒）→ 脫下 → 出售；舊的 equip 指令不能穿正式裝備", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "鑑定穿脫" });
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    await seedGold(srv, a, 400, "eqtest-seed-0002");
    toSmith(srv, a);
    const buy = await a.c.request("eqbuy", { d: "t1_clothes" });
    const uid = (buy.data as { u: string }).u;
    await a.until(() => equips(a).length === 1, 3000, "clothes in inventory");
    const gold0 = (await srv.store.get(a.c.characterId))!.gold; // 500 − 80
    assert.equal(gold0, 420);
    const ap = await a.c.request("eqappr", { u: uid, a: { stat: "defense", value: 9999 } }, "eqtest_appr_0001");
    const ad = ap.data as { a: { stat: string; value: number }; cost: number; gold: number };
    assert.deepEqual([ap.ok, ad.cost, ad.gold], [true, 20, 400]);
    const allowed: Record<string, number[]> = { defense: [5, 10, 15, 20], maxHp: [25, 50, 75, 100], blockRate: [2, 4, 6, 8], attackSpeed: [4, 6, 8, 10] };
    assert.ok(allowed[ad.a.stat]?.includes(ad.a.value), `詞條在已定案的防具表內：${JSON.stringify(ad.a)}`);
    await a.until(() => equips(a)[0]?.a?.stat === ad.a.stat && a.c.inventory!.gold === 400, 3000, "inventory shows the affix");
    const dup = await a.c.request("eqappr", { u: uid }, "eqtest_appr_0001");
    assert.deepEqual([dup.ok, (dup.data as { a: unknown }).a], [true, ad.a], "重送回同一條詞條");
    const twice = await a.c.request("eqappr", { u: uid });
    assert.deepEqual([twice.ok, twice.err, (await srv.store.get(a.c.characterId))!.gold], [false, "already_appraised", 400]);
    // Lv.1 穿不上 Lv.5 的衣服；舊的 equip 指令也不行
    const low = await a.c.request("eqwear", { u: uid });
    assert.deepEqual([low.ok, low.err], [false, "level_low"]);
    const old = await a.c.request("equip", { slot: "clothes", u: uid });
    assert.deepEqual([old.ok, old.err], [false, "use_eqwear"]);
    assert.equal((await srv.store.get(a.c.characterId))!.equipment.clothes, undefined);
    sp(srv, a).cs.level = 5;
    const wear = await a.c.request("eqwear", { u: uid });
    assert.deepEqual([wear.ok, wear.data], [true, { s: "clothes", u: uid }]);
    await a.until(() => a.c.inventory!.equipment.clothes === uid, 3000, "inventory shows clothes worn");
    assert.equal(srv.equipSvc.cachedBonus(a.c.characterId)!.defense, 4);
    // 穿在身上的不能賣；脫下後賣 80 × 0.3 = 24
    const sellWorn = await a.c.request("eqsell", { u: uid });
    assert.deepEqual([sellWorn.ok, sellWorn.err], [false, "worn"]);
    const off = await a.c.request("eqoff", { s: "clothes" });
    assert.equal(off.ok, true);
    await a.until(() => a.c.inventory!.equipment.clothes === undefined, 3000, "clothes taken off");
    const sell = await a.c.request("eqsell", { u: uid }, "eqtest_sell_0001");
    assert.deepEqual([sell.ok, (sell.data as { price: number; gold: number }).price, (sell.data as { gold: number }).gold], [true, 24, 424]);
    await a.until(() => equips(a).length === 0 && a.c.inventory!.gold === 424, 3000, "sold");
    const sellAgain = await a.c.request("eqsell", { u: uid }, "eqtest_sell_0001");
    assert.equal(sellAgain.ok, true, "重送回第一次的結果");
    assert.equal((await srv.store.get(a.c.characterId))!.gold, 424);
    assert.deepEqual([(await srv.store.listEquipLog(a.c.characterId, "appraise")).length, (await srv.store.listEquipLog(a.c.characterId, "drop")).length], [1, 0]);
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 9.4c：戰鬥地圖不能買、鑑定、賣（可以穿脫）；裝備不能交易", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "原野裝備", devMap: "starsprout" } as never);
  const b = new Bot(srv, { name: "交易對象", devMap: "starsprout" } as never);
  try {
    await a.online();
    await b.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    const r = await a.c.request("eqbuy", { d: "t1_shoes" });
    assert.deepEqual([r.ok, r.err], [false, "shop_village_only"]);
    // 直接由資料層放一件（等同之前在村莊買好或撿到）
    const g = await srv.store.grantEquip(a.c.characterId, "eqtest-grant-0001", "t1_shoes", 40, "test");
    assert.ok(g.ok && g.item);
    const uid = g.item!.uid;
    await a.c.request("inv");
    await a.until(() => equips(a).length === 1, 3000, "shoes in inventory");
    for (const k of ["eqappr", "eqsell"]) {
      const x = await a.c.request(k, { u: uid });
      assert.deepEqual([x.ok, x.err], [false, "shop_village_only"], k);
    }
    sp(srv, a).cs.level = 5;
    assert.equal((await a.c.request("eqwear", { u: uid })).ok, true);
    assert.equal((await a.c.request("eqoff", { s: "shoes" })).ok, true);
    // 交易：A 把鞋子交給 B → 成交時被拒絕，道具還在 A 身上
    const pa = sp(srv, a), pb = sp(srv, b);
    pb.state.x = pa.state.x + 1;
    pb.state.z = pa.state.z;
    const ver = equips(a)[0]!.version;
    const offer = await a.c.request("trade", { op: "offer", to: b.c.pid, items: [{ u: uid, v: ver }], gold: 0 });
    assert.equal(offer.ok, true);
    const acc = await b.c.request("trade", { op: "accept", tid: (offer.data as { tid: string }).tid });
    assert.deepEqual([acc.ok, acc.err], [false, "equip_not_tradable"]);
    const mine = (await srv.store.listItems(a.c.characterId)).filter((i) => i.attrs?.eq === 1);
    assert.deepEqual([mine.length, mine[0]?.uid], [1, uid]);
    assert.equal((await srv.store.listItems(b.c.characterId)).filter((i) => i.attrs?.eq === 1).length, 0);
  } finally {
    a.stop();
    b.stop();
    await srv.stop();
  }
});

test("Stage 9.4c：戰鬥套用裝備——每下傷害、受傷倍率、生命上限、命中／暴擊／格擋；脫下還原；重新登入還在；沒有裝備時和原本相同", async () => {
  const srv = await startServer({ graceMs: 300 });
  const ev: CombatEvent[] = [];
  const a = new Bot(srv, { name: "裝備戰鬥", devMap: "starsprout", onCombat: (e: CombatEvent) => ev.push(e) } as never);
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    const cid = a.c.characterId;
    const p = sp(srv, a);
    const cb = srv.roomOf(cid)!.combat!;
    p.cs.level = 5;
    const base = combatTuningFromStats(baseStatsForLevel(5));
    // 沒有裝備：和原本的固定規則完全相同
    assert.deepEqual(cb.rates(p), { hit: COMBAT_TEST_RULES.hitRate, crit: COMBAT_TEST_RULES.critRate, block: COMBAT_TEST_RULES.playerBlockRate });
    assert.deepEqual([cb.tuning(p).attackDamage, cb.tuning(p).maxHp, cb.tuning(p).damageTakenMul], [base.attackDamage, base.maxHp, base.damageTakenMul]);
    // 由資料層放三件並寫好詞條（等同在村莊買好、鑑定好）：劍＝暴擊 +20、上衣＝生命 +100、鞋子＝格擋 +8
    const give = async (def: string, affix: { stat: string; value: number }, n: number): Promise<string> => {
      const g = await srv.store.grantEquip(cid, `eqcombat-grant-${n}`, def, 40, "test");
      assert.ok(g.ok && g.item);
      assert.equal((await srv.store.appraiseEquip(cid, `eqcombat-appr-${n}`, g.item!.uid, 1, 0, affix)).ok, true);
      return g.item!.uid;
    };
    const sword = await give("t1_weapon_sword", { stat: "critRate", value: 20 }, 1);
    const clothes = await give("t1_clothes", { stat: "maxHp", value: 100 }, 2);
    const shoes = await give("t1_shoes", { stat: "blockRate", value: 8 }, 3);
    await a.c.request("inv");
    p.cs.hp = 90; // 生命 180 的一半
    p.cs.maxHp = 180;
    for (const u of [sword, clothes, shoes]) assert.equal((await a.c.request("eqwear", { u })).ok, true);
    const t = cb.tuning(p);
    const st = baseStatsForLevel(5);
    assert.equal(t.attackDamage, Math.max(1, Math.round((20 * (st.attack + 12)) / 100)), "每下傷害含武器的攻擊 +12");
    assert.ok(Math.abs(t.damageTakenMul - 50 / (st.defense + 4 + 2)) < 1e-9, "受傷倍率含上衣 +4、鞋子 +2 防禦");
    assert.deepEqual([p.cs.maxHp, t.maxHp], [280, 280], "生命上限 180 ＋ 100");
    assert.equal(p.cs.hp, 140, "目前生命依比例調整（90／180 → 140／280），不會憑空回滿");
    const r = cb.rates(p);
    assert.ok(Math.abs(r.crit - 0.3) < 1e-9 && Math.abs(r.block - 0.08) < 1e-9 && r.hit === 0.95, JSON.stringify(r));
    await a.until(() => a.c.self?.maxHp === 280 && a.c.self?.hp === 140, 3000, "client sees maxHp 280 / hp 140");
    // 實際打一下：傷害是伺服器算的（一般命中、暴擊 ×1.5 或未命中）
    const m = cb.monsters.find((x) => x.ctl.instance.definition.monsterId === "crown_hammer_rabbit")!;
    const q = m.ctl.instance.currentPosition;
    p.state.x = Math.round((q.x + 1.0 + (m.ctl.instance.definition.bodyRadius ?? 0)) * 100) / 100;
    p.state.z = Math.round(q.z * 100) / 100;
    assert.equal((await a.c.request("atk", { t: m.nid })).ok, true);
    await a.until(() => ev.some((e) => e.k === "hit" && e.t === m.nid), 3000, "hit event");
    const hit = ev.find((e): e is Extract<CombatEvent, { k: "hit" }> => e.k === "hit" && e.t === m.nid)!;
    const expect = hit.ms ? 0 : hit.cr ? Math.max(1, Math.round(t.attackDamage * 1.5)) : t.attackDamage;
    assert.equal(hit.d, expect, `傷害 ${hit.d}（未命中 ${hit.ms}、暴擊 ${hit.cr}）`);
    // 脫下上衣：生命上限回到 180，目前生命依比例
    // 出手中不能穿脫（busy）；等這一下打完，並離開怪物（不要在比對生命時被打）
    p.state.x += 40;
    await sleep(900);
    const clock = srv.roomOf(cid)!.clock;
    p.cs.busyUntil = clock + 30; // 固定成「出手中」（不靠時間差）
    const busy = await a.c.request("eqoff", { s: "clothes" });
    assert.deepEqual([busy.ok, busy.err], [false, "busy"], "出手中不能脫");
    p.cs.busyUntil = 0;
    const hpBefore = p.cs.hp;
    const off = await a.c.request("eqoff", { s: "clothes" });
    assert.deepEqual([off.ok, off.err], [true, undefined]);
    assert.deepEqual([p.cs.maxHp, p.cs.hp], [180, Math.max(1, Math.round((hpBefore * 180) / 280))]);
    // 重新登入：裝備與加成還在（從資料庫算）
    const token = a.c.token!;
    a.stop();
    // 等保留時間過去（角色離開房間）→ 之後是全新進場，加成從資料庫重新算
    const tGone = Date.now();
    while (srv.playerOf(cid) && Date.now() - tGone < 5000) await sleep(50);
    assert.equal(srv.playerOf(cid), undefined, "保留時間過後角色已離開");
    const b = new Bot(srv, { name: "裝備戰鬥", devMap: "starsprout", resumeToken: token } as never);
    try {
      await b.online();
      const p2 = sp(srv, b);
      assert.equal(b.c.characterId, cid);
      assert.deepEqual([p2.cs.equip?.attack, p2.cs.equip?.critRate, p2.cs.equip?.blockRate, p2.cs.equip?.maxHp], [12, 20, 8, 0]);
    } finally {
      b.stop();
    }
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 9.4c：裝備掉落（預設關閉；開啟後依掉落表）→ 走近撿起進裝備背包、寫掉落紀錄；背包滿了留在地上，騰出空位後撿得起來", async () => {
  // 預設：不掉裝備（前端還沒做）
  const off = await startServer();
  try {
    assert.equal(off.opts.equipDrops ?? false, false);
  } finally {
    await off.stop();
  }
  // 找一個「第一隻怪就掉裝備」的戰鬥種子（裝備掉落用獨立亂數＝種子 ^ 0x9e3779b9；一般怪 3%）
  let seed = 1;
  while (!(createRng((seed ^ 0x9e3779b9) >>> 0).next() < 0.03)) seed++;
  const srv = await startServer({ equipDrops: true, combatSeed: seed });
  const ev: CombatEvent[] = [];
  const a = new Bot(srv, { name: "掉落裝備", devMap: "starsprout", onCombat: (e: CombatEvent) => ev.push(e) } as never);
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    const cid = a.c.characterId;
    const p = sp(srv, a);
    const cb = srv.roomOf(cid)!.combat!;
    assert.equal(cb.equipDrops, true);
    const m = cb.monsters.find((x) => x.ctl.instance.definition.monsterId === "star_dew_bobo")!;
    const inst = m.ctl.instance;
    const near = (): void => {
      p.state.x = Math.round((inst.currentPosition.x + 1.0) * 100) / 100;
      p.state.z = Math.round(inst.currentPosition.z * 100) / 100;
    };
    inst.currentHp = 1;
    // 打到倒下為止（有 5% 未命中）
    const t0 = Date.now();
    while (inst.isAlive && Date.now() - t0 < 15000) {
      near();
      p.cs.hp = p.cs.maxHp;
      await a.c.request("atk", { t: m.nid });
      await sleep(350);
    }
    assert.equal(inst.isAlive, false, "怪物倒下");
    await a.until(() => ev.some((e) => e.k === "loot" && e.eq === 1), 3000, "equipment loot event");
    const drop = ev.find((e): e is Extract<CombatEvent, { k: "loot" }> => e.k === "loot" && e.eq === 1)!;
    assert.ok(/^t1_/.test(drop.i), `Lv.1 的怪掉第 1 階（Lv.5）裝備：${drop.i}`);
    assert.equal(cb.counters.equipDropped, 1);
    // 太遠撿不到；走近撿起（未鑑定）
    p.state.x = drop.x / 100 + 30;
    const far = await a.c.request("pick", { u: drop.u });
    assert.deepEqual([far.ok, far.err], [false, "out_of_range"]);
    p.state.x = drop.x / 100;
    p.state.z = drop.z / 100;
    const got = await a.c.request("pick", { u: drop.u });
    assert.deepEqual([got.ok, (got.data as { i: string }).i], [true, drop.i]);
    await a.until(() => equips(a).length === 1, 3000, "equipment in inventory");
    assert.deepEqual([equips(a)[0]!.defId, equips(a)[0]!.a], [drop.i, undefined]);
    assert.deepEqual((await srv.store.listEquipLog(cid, "drop")).map((d) => [d.defId, d.detail]), [[drop.i, "monster:star_dew_bobo"]]);
    const again = await a.c.request("pick", { u: drop.u });
    assert.deepEqual([again.ok, again.err], [false, "gone"], "同一件只能撿一次");
    // 裝備背包塞滿（已有 1 件，再放 39 件）→ 地上的裝備撿不起來、留在地上
    for (let i = 0; i < 39; i++) assert.equal((await srv.store.grantEquip(cid, `eqdrop-fill-${String(i).padStart(3, "0")}`, "t1_pants", 40, "test")).ok, true);
    const loot = (cb as unknown as { loot: Map<string, Record<string, unknown>> }).loot;
    const uid2 = "00000000-0000-4000-8000-0000000000aa";
    loot.set(uid2, { uid: uid2, defId: "t1_shoes", qty: 1, x: p.state.x, z: p.state.z, ownerPid: p.pid, ownerChar: cid, ownerUntil: Date.now() + 30000, expiresAt: Date.now() + 90000, claimed: false, eq: true, src: "monster:test" });
    const full = await a.c.request("pick", { u: uid2 });
    assert.deepEqual([full.ok, full.err, loot.has(uid2)], [false, "bag_full", true]);
    assert.equal((await srv.store.listItems(cid)).filter((i) => i.attrs?.eq === 1).length, 40);
    // 賣掉一件（資料層）→ 再撿就成功
    const one = (await srv.store.listItems(cid)).find((i) => i.defId === "t1_pants")!;
    assert.equal((await srv.store.sellEquip(cid, "eqdrop-sell-0001", one.uid, one.version, 1)).ok, true);
    const ok2 = await a.c.request("pick", { u: uid2 });
    assert.deepEqual([ok2.ok, loot.has(uid2)], [true, false]);
    assert.equal((await srv.store.listEquipLog(cid, "drop")).length, 41, "掉落紀錄：第一件＋測試放的 39 件＋最後這一件");
  } finally {
    a.stop();
    await srv.stop();
  }
});
