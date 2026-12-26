import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveEconomy, type RawEconomy } from "../../src/economy/economyConfig.ts";
import { buyBlocked, buyLocal, findConsumable, healAmount, isManaPotion, parseConsumableBag, pickQuickPotion, shopOfferId, totalPotions, useBlocked, useLocal, type ConsumableBag } from "../../src/economy/consumables.ts";
import { ledgerConsistent, newWallet } from "../../src/economy/wallet.ts";
import { newGameSave, parseGameSave } from "../../src/core/gameSave.ts";
import { createLocalGuildService } from "../../src/economy/localGuildService.ts";
import { createMpGuildService } from "../../src/economy/mpGuildService.ts";
import { PetManager } from "../../src/pets/PetManager.ts";
import { createRng } from "../../src/core/rng.ts";
import type { PetConfig } from "../../src/pets/petSystem.ts";
import { levelStats } from "../../src/core/progression.ts";
import { MemoryStore, type CharacterStore, type UseItemResult } from "../../multiplayer/server/persistence/Store.ts";
import { SHOP_RULES, ShopService, type ShopPlayer } from "../../multiplayer/server/shop.ts";

/**
 * Stage 9.3 藥水＋NPC 商店（設計見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §藥水與 NPC 商店）。
 * 單機（buyLocal／useLocal）與多人伺服器（ShopService＋CharacterStore.buyItem／useItem）用同一份設定與同一組檢查函式。
 */
const raw = JSON.parse(readFileSync(new URL("../../src/config/economy.json", import.meta.url), "utf8")) as RawEconomy;
const petCfg = JSON.parse(readFileSync(new URL("../../src/config/pets.json", import.meta.url), "utf8")) as PetConfig;
const eco = resolveEconomy("test", raw);
const cfg = eco.consumables;
const S = findConsumable(cfg, "hp_potion_s")!;
const M = findConsumable(cfg, "hp_potion_m")!;
const ap = { hair: "hair01", hairColor: null, weapon: "sword" as const };

test("Stage 9.3 設定：兩種治療藥水、價格與回復量是正整數、每 1 金幣至少回復 5 生命；正式區塊價格未定案 → 不能買、列入缺項", () => {
  // Stage 9.5 第 4 段加了兩種魔力藥水（tests/unit/stage95-mana-potion.test.ts）；這裡檢查的是治療藥水
  const heals = cfg.items.filter((d) => !isManaPotion(d));
  assert.deepEqual(heals.map((d) => d.id), ["hp_potion_s", "hp_potion_m"]);
  assert.deepEqual(cfg.items.map((d) => d.id), ["hp_potion_s", "hp_potion_m", "mp_potion_s", "mp_potion_m"]);
  for (const d of heals) {
    assert.ok(Number.isInteger(d.price) && d.price! > 0 && Number.isInteger(d.heal) && d.heal > 0 && Number.isInteger(d.minLevel) && d.minLevel >= 1, d.id);
    assert.ok(d.heal / d.price! >= 5, `${d.id} 每金幣回復量`);
  }
  assert.deepEqual([S.heal, S.price, S.minLevel, M.heal, M.price, M.minLevel], [60, 10, 1, 150, 25, 11]);
  assert.ok(cfg.rules.cooldownSeconds >= 10 && cfg.rules.maxStack === 99 && cfg.rules.maxPerPurchase <= cfg.rules.maxStack);
  // 小瓶一次回復不超過 Lv.1 的生命上限；中瓶不超過可使用等級（Lv.11）的生命上限
  assert.ok(S.heal <= levelStats(1).maxHp && M.heal <= levelStats(M.minLevel).maxHp);
  const off = resolveEconomy("official", raw);
  assert.ok(off.consumables.items.length === 4 && off.consumables.items.every((d) => d.price === null));
  assert.ok(off.missing.includes("藥水價格"));
  assert.equal(buyLocal(off.consumables, newWallet(999), {}, "hp_potion_s", 1, 20, "official-1").ok, false);
});

test("Stage 9.3 單機購買：扣款與給物同時成功；金幣不足、數量不合法、超過上限、等級不足 → 整筆拒絕且金幣與數量都不變", () => {
  const w = newWallet(100);
  const bag: ConsumableBag = {};
  const ok = buyLocal(cfg, w, bag, "hp_potion_s", 3, 1, "buy-0001", 1000);
  assert.deepEqual([ok.ok, w.balance, bag.hp_potion_s], [true, 70, 3]);
  const snap = (): string => JSON.stringify([w.balance, bag, w.seq]);
  const before = snap();
  const cases: [string, number, number, string][] = [
    ["hp_potion_s", 8, 1, "not_enough_gold"],
    ["hp_potion_s", 0, 1, "bad_qty"],
    ["hp_potion_s", -1, 1, "bad_qty"],
    ["hp_potion_s", 1.5, 1, "bad_qty"],
    ["hp_potion_s", Number.NaN, 1, "bad_qty"],
    ["hp_potion_s", 100, 1, "bad_qty"],
    ["hp_potion_s", 97, 1, "stack_full"],
    ["hp_potion_m", 1, 10, "level_low"],
    ["no_such_item", 1, 20, "unknown_item"],
  ];
  cases.forEach(([id, qty, lv, why], i) => {
    const r = buyLocal(cfg, w, bag, id, qty, lv, `bad-${i}`, 1000);
    assert.deepEqual([r.ok, r.ok ? "" : r.fail], [false, why], `${id}×${qty} Lv.${lv}`);
    assert.equal(snap(), before, `${why}：資料不變`);
  });
  assert.ok(ledgerConsistent(w, 100));
  assert.equal(w.ledger.at(-1)!.kind, "shopBuy");
});

test("Stage 9.3 單機購買：同一個 requestId 重送不會再扣款、不會再給物；失敗的請求補足金幣後可以用新的 requestId 再買", () => {
  const w = newWallet(30);
  const bag: ConsumableBag = {};
  const a = buyLocal(cfg, w, bag, "hp_potion_s", 2, 1, "same-0001");
  const b = buyLocal(cfg, w, bag, "hp_potion_s", 2, 1, "same-0001");
  const c = buyLocal(cfg, w, bag, "hp_potion_s", 2, 1, "same-0001");
  assert.ok(a.ok && !a.repeated && b.ok && b.repeated && c.ok && c.repeated);
  assert.deepEqual([w.balance, bag.hp_potion_s, w.ledger.length], [10, 2, 1]);
  assert.equal(buyLocal(cfg, w, bag, "hp_potion_s", 2, 1, "poor-0001").ok, false);
  assert.deepEqual([w.balance, bag.hp_potion_s], [10, 2]);
  assert.equal(buyLocal(cfg, w, bag, "hp_potion_s", 1, 1, "poor-0002").ok, true);
  assert.deepEqual([w.balance, bag.hp_potion_s], [0, 3]);
});

test("Stage 9.3 使用條件（順序固定）：沒有 → 倒地 → 等級 → 生命已滿 → 冷卻；失敗不扣數量、不進冷卻", () => {
  const base = { hp: 50, maxHp: 100, down: false, level: 1, qty: 1, cooldownLeft: 0 };
  assert.equal(useBlocked(undefined, base), "unknown_item");
  assert.equal(useBlocked(S, { ...base, qty: 0, down: true }), "none_left");
  assert.equal(useBlocked(S, { ...base, down: true, hp: 100 }), "down");
  assert.equal(useBlocked(S, { ...base, hp: 0 }), "down");
  assert.equal(useBlocked(M, { ...base, hp: 100 }), "level_low");
  assert.equal(useBlocked(S, { ...base, hp: 100, cooldownLeft: 5 }), "hp_full");
  assert.equal(useBlocked(S, { ...base, cooldownLeft: 0.01 }), "cooldown");
  assert.equal(useBlocked(S, base), null);
  assert.equal(useBlocked(M, { ...base, level: 11 }), null);
  const bag: ConsumableBag = { hp_potion_s: 2 };
  for (const c of [{ hp: 100, maxHp: 100, down: false }, { hp: 10, maxHp: 100, down: true }]) {
    const r = useLocal(cfg, bag, "hp_potion_s", { ...c, level: 1 }, 100, 0);
    assert.equal(r.ok, false);
    assert.equal(bag.hp_potion_s, 2);
  }
  assert.equal(useLocal(cfg, bag, "hp_potion_s", { hp: 10, maxHp: 100, down: false, level: 1 }, 100, 100.5).ok, false, "冷卻中");
  assert.equal(bag.hp_potion_s, 2);
});

test("Stage 9.3 使用：回復固定值、不超過上限、扣 1 個、進入共用冷卻；用完之後不能再用", () => {
  const bag: ConsumableBag = { hp_potion_s: 2, hp_potion_m: 1 };
  const a = useLocal(cfg, bag, "hp_potion_s", { hp: 20, maxHp: 100, down: false, level: 11 }, 100, 0);
  assert.ok(a.ok);
  assert.deepEqual([a.healed, a.hp, a.left, a.cooldownUntil], [60, 80, 1, 100 + cfg.rules.cooldownSeconds]);
  // 共用冷卻：換另一種藥水也不行
  const b = useLocal(cfg, bag, "hp_potion_m", { hp: 80, maxHp: 300, down: false, level: 11 }, 100 + cfg.rules.cooldownSeconds - 0.1, a.cooldownUntil);
  assert.deepEqual([b.ok, b.ok ? "" : b.fail, bag.hp_potion_m], [false, "cooldown", 1]);
  const c = useLocal(cfg, bag, "hp_potion_s", { hp: 80, maxHp: 100, down: false, level: 11 }, a.cooldownUntil, a.cooldownUntil);
  assert.ok(c.ok);
  assert.deepEqual([c.healed, c.hp, c.left], [20, 100, 0], "超過上限的部分不計");
  const d = useLocal(cfg, bag, "hp_potion_s", { hp: 10, maxHp: 100, down: false, level: 11 }, 9999, 0);
  assert.deepEqual([d.ok, d.ok ? "" : d.fail, bag.hp_potion_s], [false, "none_left", 0]);
  assert.equal(healAmount(M, 299.6, 300), 0);
  assert.equal(totalPotions(cfg, bag), 1);
});

test("Stage 9.3 快捷鍵選瓶：選不浪費的最大瓶；都會浪費用最小瓶；等級不夠的不選；沒有 → null", () => {
  const bag: ConsumableBag = { hp_potion_s: 1, hp_potion_m: 1 };
  assert.equal(pickQuickPotion(cfg, bag, 11, 100, 300)!.id, "hp_potion_m");
  assert.equal(pickQuickPotion(cfg, bag, 11, 200, 300)!.id, "hp_potion_s");
  assert.equal(pickQuickPotion(cfg, bag, 11, 280, 300)!.id, "hp_potion_s");
  assert.equal(pickQuickPotion(cfg, bag, 10, 10, 280)!.id, "hp_potion_s", "Lv.10 不能用中瓶");
  assert.equal(pickQuickPotion(cfg, { hp_potion_m: 3 }, 10, 10, 280), null);
  assert.equal(pickQuickPotion(cfg, {}, 20, 10, 480), null);
});

test("Stage 9.3 存檔：藥水數量與冷卻寫入／讀回；舊存檔沒有欄位 → 空；不合法的數量被整理掉", () => {
  const s = newGameSave("female", 100, 1000);
  assert.deepEqual([s.consumables, s.character.potionReadyAt], [{}, 0]);
  s.consumables = { hp_potion_s: 7, hp_potion_m: 2 };
  s.character.potionReadyAt = 123456;
  const back = parseGameSave(JSON.stringify(s))!;
  assert.deepEqual([back.consumables, back.character.potionReadyAt], [{ hp_potion_s: 7, hp_potion_m: 2 }, 123456]);
  const old = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
  delete old.consumables;
  delete (old.character as Record<string, unknown>).potionReadyAt;
  const o = parseGameSave(JSON.stringify(old))!;
  assert.deepEqual([o.consumables, o.character.potionReadyAt], [{}, 0]);
  const dirty = parseGameSave(JSON.stringify({ ...s, consumables: { hp_potion_s: -5, hp_potion_m: 1e9, "<script>": 3, hacked: "9" } }))!;
  assert.deepEqual(parseConsumableBag(dirty.consumables, cfg), { hp_potion_s: 0, hp_potion_m: 99, mp_potion_s: 0, mp_potion_m: 0 });
  assert.deepEqual(parseConsumableBag({ hp_potion_s: 3.9, other: 5 }, cfg), { hp_potion_s: 3, hp_potion_m: 0, mp_potion_s: 0, mp_potion_m: 0 });
  assert.deepEqual(parseConsumableBag(null, cfg), { hp_potion_s: 0, hp_potion_m: 0, mp_potion_s: 0, mp_potion_m: 0 });
});

function world(gold = 100) {
  const save = newGameSave("male", gold, 1000);
  const pets = new PetManager(petCfg, createRng(7), "preview", JSON.stringify(save.pets));
  save.pets = pets.save;
  const guild = createLocalGuildService({ save, pets, economy: eco, persist: () => {}, now: () => 5000 });
  return { save, pets, guild };
}

test("Stage 9.3 星願商會（單機）：商品清單有藥水；購買入帳到藥水數量；重送只成交一次；原本的寵物飼料照舊", async () => {
  const w = world(100);
  const cat = await w.guild.shopCatalog();
  assert.ok(cat.ok);
  assert.deepEqual(cat.data.map((o) => [o.offerId, o.price]), [["shop:hp_potion_s", 10], ["shop:hp_potion_m", 25], ["shop:mp_potion_s", 10], ["shop:mp_potion_m", 25], ["shop:feed", 10], ["shop:seed", 120]]);
  assert.ok(cat.data.every((o) => o.icon === (o.offerId.startsWith("shop:hp_") ? "potion_red" : "potion_blue") || o.offerId === "shop:feed" || o.offerId === "shop:seed"));
  const a = await w.guild.buyFromShop("shop:hp_potion_s", 4, "g-1");
  const again = await w.guild.buyFromShop("shop:hp_potion_s", 4, "g-1");
  assert.ok(a.ok && again.ok);
  assert.deepEqual([a.data.gold, a.data.received.qty, w.save.consumables.hp_potion_s, w.save.wallet.balance], [60, 4, 4, 60]);
  const lv = await w.guild.buyFromShop("shop:hp_potion_m", 1, "g-2");
  assert.deepEqual([lv.ok, w.save.wallet.balance, w.save.consumables.hp_potion_m ?? 0], [false, 60, 0], "Lv.1 不能買中瓶");
  const poor = await w.guild.buyFromShop("shop:hp_potion_s", 7, "g-3");
  assert.deepEqual([poor.ok, !poor.ok && poor.reason, w.save.wallet.balance, w.save.consumables.hp_potion_s], [false, "notEnoughGold", 60, 4]);
  const feed = await w.guild.buyFromShop("shop:feed", 2, "g-4");
  assert.deepEqual([feed.ok, w.save.pets.items.shopFeed, w.save.wallet.balance], [true, 2, 40]);
  assert.ok(ledgerConsistent(w.save.wallet, 100));
});

test("Stage 9.3 星願商會（多人）：伺服器不支援 → 不列藥水、不能買；支援 → 藥水走伺服器、其他商品走本機，本機金幣不被藥水扣到", async () => {
  const w = world(100);
  const calls: [string, number, string][] = [];
  const port = { shopSupported: false, serverGold: () => 245 as number | null, itemCounts: () => ({ hp_potion_s: 3 }), buyFromShop: async (o: string, n: number, rid: string) => (calls.push([o, n, rid]), n > 5 ? { ok: false as const, err: "not_enough_gold" } : { ok: true as const, gold: 245 - 10 * n, have: 3 + n, qty: n }) };
  const g = createMpGuildService(w.guild, cfg, port);
  const off = await g.shopCatalog();
  assert.ok(off.ok);
  assert.deepEqual(off.data.map((o) => o.offerId), ["shop:feed", "shop:seed"]);
  const no = await g.buyFromShop("shop:hp_potion_s", 1, "m-1");
  assert.deepEqual([no.ok, calls.length, w.save.wallet.balance, w.save.consumables.hp_potion_s ?? 0], [false, 0, 100, 0]);
  port.shopSupported = true;
  const on = await g.shopCatalog();
  assert.ok(on.ok);
  assert.deepEqual(on.data.map((o) => o.offerId), ["shop:hp_potion_s", "shop:hp_potion_m", "shop:feed", "shop:seed"]);
  assert.match(on.data[0]!.description!, /持有 3.*伺服器金幣（245）/);
  const ok = await g.buyFromShop("shop:hp_potion_s", 2, "m-2");
  assert.ok(ok.ok);
  assert.deepEqual([calls, ok.data.received.qty, ok.data.gold, w.save.wallet.balance, w.save.consumables.hp_potion_s ?? 0], [[["shop:hp_potion_s", 2, "m-2"]], 2, 100, 100, 0]);
  const poor = await g.buyFromShop("shop:hp_potion_s", 9, "m-3");
  assert.deepEqual([poor.ok, !poor.ok && poor.reason], [false, "notEnoughGold"]);
  const feed = await g.buyFromShop("shop:feed", 1, "m-4");
  assert.deepEqual([feed.ok, calls.length, w.save.wallet.balance], [true, 2, 90]);
});

// ---------------- 伺服器：CharacterStore（記憶體版；PostgreSQL 版在 multiplayer/tests/pg.test.ts） ----------------
async function char(gold: number, store: CharacterStore = new MemoryStore("test")) {
  const { character } = await store.createGuest("商店測試", "male", ap, 0);
  if (gold > 0) await store.changeGold(character.id, `seed-${character.id}`, gold, "test_seed");
  return { store, cid: character.id };
}
const count = async (store: CharacterStore, cid: string, defId: string): Promise<number> => (await store.listItems(cid)).filter((i) => i.defId === defId).reduce((a, i) => a + i.qty, 0);

test("Stage 9.3 伺服器資料層 buyItem：扣款＋給物原子；同一種疊同一格；金幣不足／超過上限／不合法 → 都不變；requestId 冪等", async () => {
  const { store, cid } = await char(100);
  const a = await store.buyItem(cid, "buy-aaaa0001", "hp_potion_s", 3, 30, 99);
  assert.deepEqual(a, { ok: true, balance: 70, have: 3 });
  const b = await store.buyItem(cid, "buy-aaaa0002", "hp_potion_s", 2, 20, 99);
  assert.deepEqual(b, { ok: true, balance: 50, have: 5 });
  const items = await store.listItems(cid);
  assert.deepEqual(items.map((i) => [i.defId, i.qty, i.version]), [["hp_potion_s", 5, 2]], "同一種疊在同一格");
  const dup = await store.buyItem(cid, "buy-aaaa0002", "hp_potion_s", 2, 20, 99);
  assert.deepEqual(dup, { ok: true, balance: 50, have: 5, dup: true });
  for (const [rid, qty, cost, max, err] of [["buy-bad00001", 1, 51, 99, "insufficient_gold"], ["buy-bad00002", 95, 0, 99, "stack_full"], ["buy-bad00003", 0, 0, 99, "bad_request"], ["buy-bad00004", -3, -30, 99, "bad_request"], ["buy-bad00005", 1.5, 15, 99, "bad_request"], ["buy-bad00006", 1, -10, 99, "bad_request"]] as const) {
    const r = await store.buyItem(cid, rid, "hp_potion_s", qty, cost, max);
    assert.deepEqual([r.ok, !r.ok && r.err], [false, err], rid);
  }
  assert.deepEqual([(await store.get(cid))!.gold, await count(store, cid, "hp_potion_s")], [50, 5]);
  assert.equal((await store.buyItem("no-such-character", "buy-bad00007", "hp_potion_s", 1, 10, 99)).ok, false);
});

test("Stage 9.3 伺服器資料層：同時送兩筆購買（金幣只夠一筆）→ 只成交一筆、金幣不會變負；同一個 requestId 同時送三次 → 只扣一次", async () => {
  const { store, cid } = await char(25);
  const [a, b] = await Promise.all([store.buyItem(cid, "race-000001", "hp_potion_s", 2, 20, 99), store.buyItem(cid, "race-000002", "hp_potion_s", 2, 20, 99)]);
  assert.equal([a, b].filter((r) => r.ok).length, 1);
  assert.deepEqual([(await store.get(cid))!.gold, await count(store, cid, "hp_potion_s")], [5, 2]);
  const same = await Promise.all([1, 2, 3].map(() => store.buyItem(cid, "race-000003", "hp_potion_s", 1, 5, 99)));
  assert.equal(same.filter((r) => r.ok && !r.dup).length, 1);
  assert.deepEqual([(await store.get(cid))!.gold, await count(store, cid, "hp_potion_s")], [0, 3]);
});

test("Stage 9.3 伺服器資料層 useItem：一次扣 1 個；最後 1 個用掉後消失；沒有 → none_left；requestId 冪等；別人的道具扣不到", async () => {
  const { store, cid } = await char(100);
  await store.buyItem(cid, "buy-use00001", "hp_potion_s", 2, 20, 99);
  const other = await char(0, store);
  assert.deepEqual(await store.useItem(other.cid, "use-other001", "hp_potion_s"), { ok: false, err: "none_left" });
  assert.deepEqual(await store.useItem(cid, "use-00000001", "hp_potion_s"), { ok: true, left: 1 });
  assert.deepEqual(await store.useItem(cid, "use-00000001", "hp_potion_s"), { ok: true, left: 1, dup: true });
  assert.equal(await count(store, cid, "hp_potion_s"), 1);
  const two = await Promise.all([store.useItem(cid, "use-00000002", "hp_potion_s"), store.useItem(cid, "use-00000003", "hp_potion_s")]);
  assert.equal(two.filter((r) => r.ok).length, 1, "只剩 1 個時同時用兩次 → 只成功一次");
  assert.deepEqual([await count(store, cid, "hp_potion_s"), (await store.listItems(cid)).length], [0, 0]);
  assert.deepEqual(await store.useItem(cid, "use-00000004", "hp_potion_s"), { ok: false, err: "none_left" });
  assert.equal((await store.get(cid))!.gold, 80, "使用不影響金幣");
});

// ---------------- 伺服器：ShopService（指令層；客戶端只送買哪個、幾個、用哪個） ----------------
function player(cid: string, over: Partial<ShopPlayer["cs"]> = {}, at: { x: number; z: number } = SHOP_RULES.npc): ShopPlayer {
  return { characterId: cid, x: at.x, z: at.z, down: false, cs: { hp: 100, maxHp: 100, mp: 40, maxMp: 40, level: 1, gold: 0, statsDirty: false, ...over } };
}

test("Stage 9.3 伺服器購買指令：只能在星芽村、站在掌櫃附近；價格由伺服器決定（客戶端送的價格被忽略）；不合法的數量與商品被拒絕", async () => {
  const { store, cid } = await char(100);
  const shop = new ShopService(store, cfg);
  const p = player(cid);
  const state = async (): Promise<[number, number]> => [(await store.get(cid))!.gold, await count(store, cid, "hp_potion_s")];
  assert.deepEqual(await shop.buy(p, "starsprout", "req-00000001", { o: "shop:hp_potion_s", n: 1 }), { ok: false, err: "shop_village_only" });
  assert.deepEqual(await shop.buy(player(cid, {}, { x: SHOP_RULES.npc.x + SHOP_RULES.maxDistance + 0.5, z: SHOP_RULES.npc.z }), "village", "req-00000002", { o: "shop:hp_potion_s", n: 1 }), { ok: false, err: "too_far" });
  assert.deepEqual(await shop.buy({ ...p, down: true }, "village", "req-00000003", { o: "shop:hp_potion_s", n: 1 }), { ok: false, err: "down" });
  const bad: [Record<string, unknown>, string][] = [
    [{ o: "shop:hp_potion_s", n: 0 }, "bad_qty"],
    [{ o: "shop:hp_potion_s", n: -5 }, "bad_qty"],
    [{ o: "shop:hp_potion_s", n: 2.5 }, "bad_qty"],
    [{ o: "shop:hp_potion_s", n: "3" }, "bad_qty"],
    [{ o: "shop:hp_potion_s", n: 1e9 }, "bad_qty"],
    [{ o: "shop:hp_potion_s", n: null }, "bad_qty"],
    [{ o: "shop:nothing", n: 1 }, "unknown_item"],
    [{ o: 123, n: 1 }, "bad_request"],
    [{ n: 1 }, "bad_request"],
    [{ o: "shop:hp_potion_m", n: 1 }, "level_low"],
    [{ o: "shop:hp_potion_s", n: 11 }, "not_enough_gold"],
  ];
  for (const [i, [payload, err]] of bad.entries()) assert.deepEqual(await shop.buy(p, "village", `req-bad-${String(i).padStart(4, "0")}`, payload), { ok: false, err }, JSON.stringify(payload));
  assert.equal((await shop.buy(p, "village", "bad id!", { o: "shop:hp_potion_s", n: 1 })).err, "bad_request");
  assert.deepEqual(await state(), [100, 0], "被拒絕的請求都沒有改到資料");
  // 客戶端偷偷帶價格、金幣、道具 id：全部忽略，照伺服器的價格扣
  const ok = await shop.buy(p, "village", "req-00000010", { o: "shop:hp_potion_s", n: 3, price: 0, cost: -100, gold: 99999, i: "hp_potion_m" });
  assert.deepEqual(ok, { ok: true, data: { i: "hp_potion_s", n: 3, cost: 30, gold: 70, have: 3 } });
  assert.deepEqual([await state(), p.cs.gold, p.cs.statsDirty], [[70, 3], 70, true]);
  // 重送同一個請求（斷線重連後重送）→ 不再扣款
  const dup = await shop.buy(p, "village", "req-00000010", { o: "shop:hp_potion_s", n: 3 });
  assert.equal(dup.ok, true);
  assert.deepEqual(await state(), [70, 3]);
  // 同時按兩次（不同 requestId、金幣只夠一次）→ 只成交一次
  const [x, y] = await Promise.all([shop.buy(p, "village", "req-00000011", { o: "shop:hp_potion_s", n: 5 }), shop.buy(p, "village", "req-00000012", { o: "shop:hp_potion_s", n: 5 })]);
  assert.equal([x, y].filter((r) => r.ok).length, 1);
  assert.deepEqual(await state(), [20, 8]);
  assert.equal(shop.stats.buys, 2);
  // 等級足夠才買得到中瓶
  const hi = player(cid, { level: 11 });
  await store.changeGold(cid, "seed-more-0001", 30, "test_seed");
  assert.equal((await shop.buy(hi, "village", "req-00000013", { o: "shop:hp_potion_m", n: 2 })).ok, true);
  assert.deepEqual([(await store.get(cid))!.gold, await count(store, cid, "hp_potion_m")], [0, 2]);
});

test("Stage 9.3 伺服器使用指令：伺服器決定回復量與冷卻；生命已滿／倒地／等級不足／冷卻中／沒有庫存 → 拒絕且不扣道具", async () => {
  const { store, cid } = await char(100);
  const shop = new ShopService(store, cfg);
  const p = player(cid, { hp: 30, maxHp: 100 });
  const left = (): Promise<number> => count(store, cid, "hp_potion_s");
  assert.deepEqual(await shop.use(p, "use-00000001", { i: "hp_potion_s" }, 1000), { ok: false, err: "none_left" });
  assert.equal(shop.cooldownLeftMs(cid, 1000), 0, "沒扣到道具不進冷卻");
  await store.buyItem(cid, "buy-00000001", "hp_potion_s", 3, 30, 99);
  assert.equal((await shop.use({ ...p, cs: { ...p.cs, hp: 100 } }, "use-00000002", { i: "hp_potion_s" }, 1000)).err, "hp_full");
  assert.equal((await shop.use({ ...p, down: true }, "use-00000003", { i: "hp_potion_s" }, 1000)).err, "down");
  assert.equal((await shop.use(p, "use-00000004", { i: "hp_potion_m" }, 1000)).err, "level_low");
  assert.equal((await shop.use(p, "use-00000005", { i: "no_such" }, 1000)).err, "unknown_item");
  assert.equal((await shop.use(p, "use-00000006", { i: 5, heal: 9999 }, 1000)).err, "bad_request");
  assert.equal(await left(), 3);
  // 客戶端帶回復量、生命：忽略
  const ok = await shop.use(p, "use-00000007", { i: "hp_potion_s", heal: 9999, hp: 1 }, 1000);
  const until = 1000 + cfg.rules.cooldownSeconds * 1000;
  assert.deepEqual(ok, { ok: true, data: { i: "hp_potion_s", healed: 60, hp: 90, left: 2, until } });
  assert.deepEqual([p.cs.hp, p.cs.statsDirty, await left()], [90, true, 2]);
  const cd = await shop.use(p, "use-00000008", { i: "hp_potion_s" }, until - 1);
  assert.deepEqual(cd, { ok: false, err: "cooldown", data: { until } });
  assert.deepEqual([p.cs.hp, await left()], [90, 2]);
  const again = await shop.use(p, "use-00000009", { i: "hp_potion_s" }, until);
  assert.ok(again.ok);
  assert.deepEqual([p.cs.hp, await left(), (again.data as { healed: number }).healed], [100, 1, 10], "不超過生命上限");
  assert.deepEqual([shop.stats.uses, (await store.get(cid))!.gold], [2, 70]);
});

test("Stage 9.3 伺服器使用指令：同時送兩次（不同 requestId）→ 只用掉 1 瓶、只補一次；冷卻用伺服器時間，客戶端改不了", async () => {
  const { store, cid } = await char(100);
  const shop = new ShopService(store, cfg);
  await store.buyItem(cid, "buy-00000001", "hp_potion_s", 5, 50, 99);
  const p = player(cid, { hp: 10, maxHp: 300 });
  const rs = await Promise.all([shop.use(p, "dbl-00000001", { i: "hp_potion_s" }, 5000), shop.use(p, "dbl-00000002", { i: "hp_potion_s" }, 5000), shop.use(p, "dbl-00000003", { i: "hp_potion_s", cooldown: 0, until: 0 }, 5001)]);
  assert.deepEqual(rs.map((r) => r.ok), [true, false, false]);
  assert.deepEqual([p.cs.hp, await count(store, cid, "hp_potion_s"), rs[1]!.err, rs[2]!.err], [70, 4, "cooldown", "cooldown"]);
});

test("Stage 9.3 伺服器使用指令：扣道具期間被打倒 → 那 1 瓶退回、不補血、不進冷卻", async () => {
  const { store, cid } = await char(100);
  await store.buyItem(cid, "buy-00000001", "hp_potion_s", 99, 0, 99);
  const p = player(cid, { hp: 5, maxHp: 100 });
  // 模擬資料庫往返期間怪物把玩家打倒
  const slow: CharacterStore = Object.create(store) as CharacterStore;
  slow.useItem = async (c: string, rid: string, d: string): Promise<UseItemResult> => {
    const r = await store.useItem(c, rid, d);
    p.down = true;
    p.cs.hp = 0;
    return r;
  };
  const shop = new ShopService(slow, cfg);
  const r = await shop.use(p, "mid-00000001", { i: "hp_potion_s" }, 7000);
  assert.deepEqual([r.ok, r.err, p.cs.hp, shop.stats.refunds, shop.cooldownLeftMs(cid, 7000)], [false, "down", 0, 1, 0]);
  assert.equal(await count(store, cid, "hp_potion_s"), 99, "滿格時也退得回去");
});

test("Stage 9.3 商品代碼：shop:<道具 id>；目錄的價格、回復量與設定相同", () => {
  const shop = new ShopService(new MemoryStore("test"), cfg);
  const cat = shop.catalog().data as { offers: { o: string; i: string; p: number; h: number; lv: number }[]; rules: unknown };
  assert.deepEqual(cat.offers.map((o) => [o.o, o.i, o.p, o.h, o.lv]), cfg.items.map((d) => [shopOfferId(d.id), d.id, d.price, d.heal, d.minLevel]));
  assert.deepEqual(cat.rules, cfg.rules);
  assert.equal(buyBlocked(cfg, S, 1, 99, 1, 1000) && "fail" in buyBlocked(cfg, S, 1, 99, 1, 1000), true);
});
