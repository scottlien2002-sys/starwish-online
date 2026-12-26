/**
 * Stage 9.3 NPC 商店與藥水（真正的伺服器＋NetClient 機器人；指令層的細部案例在 tests/unit/stage93-consumables.test.ts）。
 * 重點：指令真的接上（shop／buy／use）、背包訊息即時更新、重送只成交一次、伺服器版本資訊列出 shop 功能、戰鬥地圖不能購買。
 * ⚠ 價格、回復量、冷卻是製作端設計的測試設定（economy.json test.consumables）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { NetEvent } from "../client/NetClient.ts";
import type { GameServer } from "../server/GameServer.ts";
import { SHOP_RULES } from "../server/shop.ts";

type CmdRes = Extract<NetEvent, { type: "cmd" }>;
async function cmd(b: Bot, k: string, p?: unknown, rid?: string): Promise<CmdRes> {
  const from = b.events.length;
  const id = b.c.command(k, p, rid);
  const t0 = Date.now();
  for (;;) {
    const e = b.events.slice(from).find((x): x is CmdRes => x.type === "cmd" && x.id === id);
    if (e) return e;
    if (Date.now() - t0 > 5000) throw new Error(`no result for ${k}`);
    await sleep(5);
  }
}
const sp = (srv: GameServer, b: Bot) => srv.playerOf(b.c.characterId)!;
const potions = (b: Bot, id = "hp_potion_s"): number => (b.c.inventory?.items ?? []).filter((i) => i.defId === id).reduce((a, i) => a + i.qty, 0);
function toGuild(srv: GameServer, b: Bot): void {
  const p = sp(srv, b);
  p.state.x = Math.round((SHOP_RULES.npc.x + 0.5) * 100) / 100;
  p.state.z = Math.round(SHOP_RULES.npc.z * 100) / 100;
}

test("Stage 9.3：星芽村向掌櫃買藥水 → 伺服器扣金幣、背包多藥水；太遠不能買；重送同一個請求只成交一次", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "買藥水" });
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    assert.ok(srv.build.features.includes("shop"), "build.features 列出 shop");
    assert.ok(a.c.serverBuild?.features.includes("shop"), "welcome 帶 shop 功能");
    const gold0 = a.c.inventory!.gold;
    assert.equal(gold0, 100, "測試起始金幣");
    const cat = await cmd(a, "shop");
    assert.equal(cat.ok, true);
    assert.deepEqual((cat.data as { offers: { o: string; p: number }[] }).offers.map((o) => [o.o, o.p]), [["shop:hp_potion_s", 10], ["shop:hp_potion_m", 25], ["shop:mp_potion_s", 10], ["shop:mp_potion_m", 25]]);
    // 出生在星願之泉，離商會掌櫃很遠
    const far = await cmd(a, "buy", { o: "shop:hp_potion_s", n: 1 });
    assert.deepEqual([far.ok, far.err], [false, "too_far"]);
    toGuild(srv, a);
    const rid = "shoptest_buy_0001";
    const ok = await cmd(a, "buy", { o: "shop:hp_potion_s", n: 3, price: 0 }, rid);
    assert.deepEqual([ok.ok, ok.data], [true, { i: "hp_potion_s", n: 3, cost: 30, gold: 70, have: 3 }]);
    await a.until(() => potions(a) === 3 && a.c.inventory!.gold === 70, 3000, "inventory shows 3 potions / 70 gold");
    const again = await cmd(a, "buy", { o: "shop:hp_potion_s", n: 3 }, rid);
    assert.deepEqual([again.ok, again.dup], [true, true], "重送回第一次的結果");
    await sleep(200);
    assert.deepEqual([potions(a), (await srv.store.get(a.c.characterId))!.gold], [3, 70], "沒有再扣款、沒有再給物");
    const poor = await cmd(a, "buy", { o: "shop:hp_potion_s", n: 8 });
    assert.deepEqual([poor.ok, poor.err], [false, "not_enough_gold"]);
    const lv = await cmd(a, "buy", { o: "shop:hp_potion_m", n: 1 });
    assert.deepEqual([lv.ok, lv.err], [false, "level_low"]);
    // 同時按兩次（不同 requestId；金幣 70 只夠一次 5 瓶）
    const [x, y] = await Promise.all([cmd(a, "buy", { o: "shop:hp_potion_s", n: 5 }), cmd(a, "buy", { o: "shop:hp_potion_s", n: 5 })]);
    assert.equal([x, y].filter((r) => r.ok).length, 1, "只成交一次");
    await a.until(() => potions(a) === 8 && a.c.inventory!.gold === 20, 3000, "8 potions / 20 gold");
    assert.equal((await srv.store.get(a.c.characterId))!.gold, 20);
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 9.3：使用藥水 → 伺服器補血、扣 1 瓶、進入冷卻；生命已滿與冷卻中被拒絕；request() 取得結果", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "喝藥水" });
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    toGuild(srv, a);
    assert.equal((await cmd(a, "buy", { o: "shop:hp_potion_s", n: 4 })).ok, true);
    await a.until(() => potions(a) === 4, 3000, "4 potions");
    const p = sp(srv, a);
    const full = await a.c.request("use", { i: "hp_potion_s" });
    assert.deepEqual([full.ok, full.err], [false, "hp_full"]);
    p.cs.hp = 15;
    const t0 = Date.now();
    const ok = await a.c.request("use", { i: "hp_potion_s", heal: 9999 });
    const d = ok.data as { healed: number; hp: number; left: number; until: number };
    assert.deepEqual([ok.ok, d.healed, d.hp, d.left, p.cs.hp], [true, 60, 75, 3, 75]);
    assert.ok(d.until >= t0 + 19_000 && d.until <= Date.now() + 20_500, "冷卻約 20 秒（伺服器時間）");
    await a.until(() => potions(a) === 3, 3000, "inventory shows 3 potions");
    const cd = await a.c.request("use", { i: "hp_potion_s" });
    assert.deepEqual([cd.ok, cd.err, (cd.data as { until: number }).until], [false, "cooldown", d.until]);
    assert.deepEqual([p.cs.hp, potions(a)], [75, 3]);
    assert.deepEqual([srv.shop.stats.uses, srv.shop.stats.refunds], [1, 0]);
    // 倒地中不能用
    p.down = true;
    const down = await a.c.request("use", { i: "hp_potion_s" });
    assert.deepEqual([down.ok, down.err], [false, "down"]);
    p.down = false;
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 9.3：戰鬥地圖不能購買；買來的藥水換地圖後還在、可以在原野使用", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "原野商店", devMap: "starsprout" } as never);
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    assert.equal(srv.roomOf(a.c.characterId)!.map, "starsprout");
    const r = await cmd(a, "buy", { o: "shop:hp_potion_s", n: 1 });
    assert.deepEqual([r.ok, r.err], [false, "shop_village_only"]);
    // 直接由資料層放 2 瓶（等同之前在村莊買好）→ 在原野使用
    assert.equal((await srv.store.buyItem(a.c.characterId, "seed-potion-0001", "hp_potion_s", 2, 0, 99)).ok, true);
    const p = sp(srv, a);
    p.cs.hp = 30;
    const ok = await a.c.request("use", { i: "hp_potion_s" });
    assert.deepEqual([ok.ok, p.cs.hp], [true, 90]);
    await a.until(() => a.c.self?.hp === 90, 3000, "client sees hp 90");
    await a.until(() => potions(a) === 1, 3000, "1 potion left");
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 9.5 第 4 段：魔力藥水——向掌櫃買、使用 → 伺服器補魔力（不補生命）、客戶端看得到；魔力已滿被拒絕；和治療藥水共用冷卻；功能旗標 manaPotion", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "魔力藥水" });
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    assert.ok(srv.build.features.includes("manaPotion") && a.c.serverBuild?.features.includes("manaPotion"), "welcome 帶 manaPotion 功能");
    toGuild(srv, a);
    const buy = await cmd(a, "buy", { o: "shop:mp_potion_s", n: 2, price: 0 });
    assert.deepEqual([buy.ok, buy.data], [true, { i: "mp_potion_s", n: 2, cost: 20, gold: 80, have: 2 }]);
    assert.equal((await cmd(a, "buy", { o: "shop:hp_potion_s", n: 1 })).ok, true);
    assert.deepEqual([(await cmd(a, "buy", { o: "shop:mp_potion_m", n: 1 })).err], ["level_low"]);
    await a.until(() => potions(a, "mp_potion_s") === 2 && potions(a) === 1, 3000, "inventory shows potions");
    const p = sp(srv, a);
    assert.equal(p.cs.maxMp, 40);
    const full = await a.c.request("use", { i: "mp_potion_s" });
    assert.deepEqual([full.ok, full.err, potions(a, "mp_potion_s")], [false, "mp_full", 2]);
    // 魔力 3、生命 50：喝魔力藥水 → 魔力 +30（含這段時間的自然回復，每秒 2），生命不變
    p.cs.mp = 3;
    p.cs.hp = 50;
    const ok = await a.c.request("use", { i: "mp_potion_s", mana: 9999 });
    const d = ok.data as { healed: number; hp: number; restored: number; mp: number; left: number; until: number };
    assert.deepEqual([ok.ok, d.healed, d.hp, d.restored, d.left, p.cs.hp], [true, 0, 50, 30, 1, 50]);
    assert.ok(d.mp >= 33 && d.mp <= 35 && p.cs.mp >= 33 && p.cs.mp < 36, `魔力 ${d.mp}／${p.cs.mp}`);
    await a.until(() => (a.c.self?.mp ?? 0) >= 33 && potions(a, "mp_potion_s") === 1, 3000, "client sees mp and 1 left");
    // 共用冷卻：治療藥水（生命 50／100）也要等
    const cd = await a.c.request("use", { i: "hp_potion_s" });
    assert.deepEqual([cd.ok, cd.err, (cd.data as { until: number }).until, p.cs.hp, potions(a)], [false, "cooldown", d.until, 50, 1]);
    assert.deepEqual([srv.shop.stats.uses, srv.shop.stats.refunds], [1, 0]);
  } finally {
    a.stop();
    await srv.stop();
  }
});
