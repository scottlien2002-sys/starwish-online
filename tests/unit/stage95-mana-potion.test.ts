import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveEconomy, type RawEconomy } from "../../src/economy/economyConfig.ts";
import { buyLocal, findConsumable, isManaPotion, manaAmount, pickQuickPotion, potionEffectText, totalPotions, useBlocked, useLocal, withoutManaPotions, type ConsumableBag } from "../../src/economy/consumables.ts";
import { newWallet } from "../../src/economy/wallet.ts";
import { newGameSave, parseGameSave } from "../../src/core/gameSave.ts";
import { createLocalGuildService } from "../../src/economy/localGuildService.ts";
import { createMpGuildService } from "../../src/economy/mpGuildService.ts";
import { PetManager } from "../../src/pets/PetManager.ts";
import { createRng } from "../../src/core/rng.ts";
import type { PetConfig } from "../../src/pets/petSystem.ts";
import { levelStats } from "../../src/core/progression.ts";
import { MP_RULES, SKILL_MP_COST } from "../../src/core/skillRules.ts";
import { MemoryStore, type CharacterStore } from "../../multiplayer/server/persistence/Store.ts";
import { SHOP_RULES, ShopService, type ShopPlayer } from "../../multiplayer/server/shop.ts";
import { BASE_FEATURES } from "../../multiplayer/server/build.ts";

/**
 * Stage 9.5 第 4 段：魔力藥水（設計見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §技能與魔力、PLAN_9_5_SKILLS_MP.md）。
 * 沿用 9.3 的藥水系統：同一份設定、同一個共用冷卻、同一個 use 指令；一顆藥水鍵（先補生命，生命是滿的才補魔力）。
 * ⚠ 數值（小瓶 +30／10 金幣、中瓶 +80／25 金幣、Lv.11）是製作端設計。
 */
const raw = JSON.parse(readFileSync(new URL("../../src/config/economy.json", import.meta.url), "utf8")) as RawEconomy;
const petCfg = JSON.parse(readFileSync(new URL("../../src/config/pets.json", import.meta.url), "utf8")) as PetConfig;
const eco = resolveEconomy("test", raw);
const cfg = eco.consumables;
const HS = findConsumable(cfg, "hp_potion_s")!;
const MS = findConsumable(cfg, "mp_potion_s")!;
const MM = findConsumable(cfg, "mp_potion_m")!;
const ap = { hair: "hair01", hairColor: null, weapon: "sword" as const };

test("設定：兩種魔力藥水（小 +30／10 金幣、中 +80／25 金幣・Lv.11）；不回復生命；一次回復不超過可使用等級的魔力上限；正式區塊價格未定案", () => {
  const manas = cfg.items.filter(isManaPotion);
  assert.deepEqual(manas.map((d) => [d.id, d.mana, d.heal, d.price, d.minLevel, d.icon]), [["mp_potion_s", 30, 0, 10, 1, "potion_blue"], ["mp_potion_m", 80, 0, 25, 11, "potion_blue"]]);
  assert.equal(isManaPotion(HS), false);
  for (const d of manas) {
    assert.ok(d.mana! <= levelStats(d.minLevel).maxMp, `${d.id} 不超過 Lv.${d.minLevel} 的魔力上限 ${levelStats(d.minLevel).maxMp}`);
    assert.ok(d.mana! / d.price! >= 3, `${d.id} 每金幣回復量`);
    // 一瓶至少夠放一次最貴的技能
    assert.ok(d.mana! >= Math.max(...Object.values(SKILL_MP_COST)));
  }
  // 小瓶約等於 15 秒的自然回復
  assert.equal(MS.mana! / MP_RULES.regenPerSec, 15);
  assert.equal(potionEffectText(MS), "回復 30 魔力");
  assert.equal(potionEffectText(HS), "回復 60 生命");
  const off = resolveEconomy("official", raw);
  assert.ok(off.consumables.items.filter(isManaPotion).length === 2 && off.consumables.items.every((d) => d.price === null));
  assert.equal(buyLocal(off.consumables, newWallet(999), {}, "mp_potion_s", 1, 20, "official-mp-1").ok, false);
});

test("使用條件（順序固定）：沒有 → 倒地 → 等級 → 魔力已滿 → 冷卻；生命滿不滿不影響魔力藥水；沒有給魔力＝不能用", () => {
  const base = { hp: 100, maxHp: 100, mp: 10, maxMp: 40, down: false, level: 1, qty: 1, cooldownLeft: 0 };
  assert.equal(useBlocked(MS, { ...base, qty: 0, down: true }), "none_left");
  assert.equal(useBlocked(MS, { ...base, down: true, mp: 40 }), "down");
  assert.equal(useBlocked(MM, { ...base, mp: 40 }), "level_low");
  assert.equal(useBlocked(MS, { ...base, mp: 40, cooldownLeft: 5 }), "mp_full");
  assert.equal(useBlocked(MS, { ...base, cooldownLeft: 0.01 }), "cooldown");
  assert.equal(useBlocked(MS, base), null, "生命是滿的也可以喝魔力藥水");
  assert.equal(useBlocked(MS, { ...base, hp: 5 }), null);
  assert.equal(useBlocked(MS, { ...base, mp: 39.4 }), null, "魔力帶小數、還沒滿");
  assert.equal(useBlocked(MM, { ...base, level: 11, maxMp: 90 }), null);
  assert.equal(useBlocked(MS, { hp: 50, maxHp: 100, down: false, level: 1, qty: 1, cooldownLeft: 0 }), "mp_full", "沒有魔力資料 → 不能用（不會白白扣掉）");
  // 治療藥水的條件沒有變：魔力滿不滿不影響
  assert.equal(useBlocked(HS, { ...base, hp: 100 }), "hp_full");
  assert.equal(useBlocked(HS, { ...base, hp: 50, mp: 40 }), null);
});

test("單機使用：回復固定值、不超過上限、扣 1 個、進入共用冷卻（治療藥水也被擋）；失敗不扣、不進冷卻", () => {
  const bag: ConsumableBag = { mp_potion_s: 2, hp_potion_s: 1 };
  const full = useLocal(cfg, bag, "mp_potion_s", { hp: 50, maxHp: 100, mp: 40, maxMp: 40, down: false, level: 1 }, 100, 0);
  assert.deepEqual([full.ok, full.ok ? "" : full.fail, bag.mp_potion_s], [false, "mp_full", 2]);
  const a = useLocal(cfg, bag, "mp_potion_s", { hp: 50, maxHp: 100, mp: 4, maxMp: 40, down: false, level: 1 }, 100, 0);
  assert.ok(a.ok);
  assert.deepEqual([a.restored, a.mp, a.healed, a.hp, a.left, a.cooldownUntil], [30, 34, 0, 50, 1, 100 + cfg.rules.cooldownSeconds]);
  // 共用冷卻：剛喝完魔力藥水，治療藥水也要等
  const h = useLocal(cfg, bag, "hp_potion_s", { hp: 50, maxHp: 100, mp: 34, maxMp: 40, down: false, level: 1 }, 101, a.cooldownUntil);
  assert.deepEqual([h.ok, h.ok ? "" : h.fail, bag.hp_potion_s], [false, "cooldown", 1]);
  const b = useLocal(cfg, bag, "mp_potion_s", { hp: 50, maxHp: 100, mp: 34.5, maxMp: 40, down: false, level: 1 }, a.cooldownUntil, a.cooldownUntil);
  assert.ok(b.ok);
  assert.deepEqual([b.restored, b.mp, b.left], [5.5, 40, 0], "超過上限的部分不計");
  // 治療藥水的結果多了 restored＝0、mp 不變
  const c = useLocal(cfg, bag, "hp_potion_s", { hp: 50, maxHp: 100, mp: 12, maxMp: 40, down: false, level: 1 }, 9999, 0);
  assert.ok(c.ok);
  assert.deepEqual([c.healed, c.hp, c.restored, c.mp], [50, 100, 0, 12]);
  assert.equal(manaAmount(MM, 10, 135), 80);
  assert.equal(manaAmount(HS, 0, 40), 0);
});

test("快捷鍵（一顆藥水鍵）：缺的生命 ≥ 小瓶的一半先用治療藥水；否則魔力不滿用魔力藥水（不浪費的最大瓶）；沒有給魔力＝和 9.3 相同", () => {
  const both: ConsumableBag = { hp_potion_s: 1, hp_potion_m: 1, mp_potion_s: 1, mp_potion_m: 1 };
  assert.equal(pickQuickPotion(cfg, both, 11, 100, 300, 0, 90)!.id, "hp_potion_m", "生命、魔力都缺 → 先補生命");
  assert.equal(pickQuickPotion(cfg, both, 11, 270, 300, 0, 90)!.id, "hp_potion_s", "缺 30 生命（小瓶的一半）→ 還是先補生命");
  assert.equal(pickQuickPotion(cfg, both, 11, 271, 300, 0, 90)!.id, "mp_potion_m", "只缺 29 生命、魔力缺很多 → 補魔力");
  assert.equal(pickQuickPotion(cfg, both, 11, 299, 300, 90, 90)!.id, "hp_potion_s", "只缺一點生命、魔力是滿的 → 治療藥水（和 9.3 相同）");
  assert.equal(pickQuickPotion(cfg, both, 1, 50, 100, 0, 40)!.id, "hp_potion_s", "Lv.1 生命一半 → 先補生命");
  assert.equal(pickQuickPotion(cfg, both, 11, 300, 300, 5, 90)!.id, "mp_potion_m", "缺 85 → 中瓶");
  assert.equal(pickQuickPotion(cfg, both, 11, 300, 300, 50, 90)!.id, "mp_potion_s", "缺 40 → 小瓶");
  assert.equal(pickQuickPotion(cfg, both, 11, 300, 300, 80, 90)!.id, "mp_potion_s", "都會浪費 → 最小瓶");
  assert.equal(pickQuickPotion(cfg, both, 10, 100, 100, 0, 85)!.id, "mp_potion_s", "Lv.10 不能用中瓶");
  // 兩種都滿 → 回治療藥水（呼叫端顯示「生命已滿」，和 9.3 相同）
  assert.equal(pickQuickPotion(cfg, both, 11, 300, 300, 90, 90)!.id, "hp_potion_s");
  // 只有魔力藥水
  const onlyMp: ConsumableBag = { mp_potion_s: 2 };
  assert.equal(pickQuickPotion(cfg, onlyMp, 1, 100, 100, 10, 40)!.id, "mp_potion_s");
  assert.equal(pickQuickPotion(cfg, onlyMp, 1, 40, 100, 10, 40)!.id, "mp_potion_s", "生命不滿但沒有治療藥水 → 補魔力");
  assert.equal(pickQuickPotion(cfg, onlyMp, 1, 40, 100, 40, 40), null, "生命不滿、沒有治療藥水、魔力是滿的 → 沒有可用的");
  assert.equal(pickQuickPotion(cfg, onlyMp, 1, 100, 100, 40, 40)!.id, "mp_potion_s", "都滿 → 回魔力藥水（呼叫端顯示「魔力已滿」）");
  // 只有治療藥水、生命是滿的、魔力不滿 → 回治療藥水（「生命已滿」）
  assert.equal(pickQuickPotion(cfg, { hp_potion_s: 1 }, 1, 100, 100, 0, 40)!.id, "hp_potion_s");
  // 沒有給魔力：不考慮魔力藥水
  assert.equal(pickQuickPotion(cfg, both, 11, 300, 300)!.id, "hp_potion_s");
  assert.equal(pickQuickPotion(cfg, onlyMp, 1, 100, 100), null);
  assert.equal(totalPotions(cfg, both), 4);
});

test("舊伺服器用的設定：拿掉魔力藥水；治療藥水與規則不變", () => {
  const c = withoutManaPotions(cfg);
  assert.deepEqual(c.items.map((d) => d.id), ["hp_potion_s", "hp_potion_m"]);
  assert.deepEqual(c.rules, cfg.rules);
  assert.equal(totalPotions(c, { hp_potion_s: 2, mp_potion_s: 5 }), 2);
  assert.equal(pickQuickPotion(c, { mp_potion_s: 5 }, 1, 100, 100, 0, 40), null);
  assert.equal(cfg.items.length, 4, "原本的設定沒有被改到");
});

test("存檔：魔力藥水的數量寫入／讀回", () => {
  const s = newGameSave("male", 100, 1000);
  s.consumables = { hp_potion_s: 1, mp_potion_s: 6, mp_potion_m: 2 };
  const back = parseGameSave(JSON.stringify(s))!;
  assert.deepEqual(back.consumables, { hp_potion_s: 1, mp_potion_s: 6, mp_potion_m: 2 });
});

function world(gold = 100) {
  const save = newGameSave("male", gold, 1000);
  const pets = new PetManager(petCfg, createRng(7), "preview", JSON.stringify(save.pets));
  save.pets = pets.save;
  const guild = createLocalGuildService({ save, pets, economy: eco, persist: () => {}, now: () => 5000 });
  return { save, pets, guild };
}

test("星願商會（單機）：買得到魔力藥水、說明寫「回復 30 魔力」；Lv.1 不能買中瓶", async () => {
  const w = world(100);
  const cat = await w.guild.shopCatalog();
  assert.ok(cat.ok);
  const o = cat.data.find((x) => x.offerId === "shop:mp_potion_s")!;
  assert.deepEqual([o.name, o.icon, o.price], ["小魔力藥水", "potion_blue", 10]);
  assert.match(o.description!, /回復 30 魔力/);
  const a = await w.guild.buyFromShop("shop:mp_potion_s", 3, "gm-1");
  assert.ok(a.ok);
  assert.deepEqual([w.save.consumables.mp_potion_s, w.save.wallet.balance], [3, 70]);
  const m = await w.guild.buyFromShop("shop:mp_potion_m", 1, "gm-2");
  assert.deepEqual([m.ok, w.save.wallet.balance], [false, 70]);
});

test("星願商會（多人）：伺服器沒有 manaPotion（舊伺服器）→ 不列魔力藥水、不能買（不會送到伺服器）；有 → 列出並走伺服器", async () => {
  const w = world(100);
  const calls: [string, number][] = [];
  const port = { shopSupported: true, manaPotionSupported: false, serverGold: () => 100 as number | null, itemCounts: () => ({ mp_potion_s: 2 }), buyFromShop: async (o: string, n: number) => (calls.push([o, n]), { ok: true as const, gold: 100 - 10 * n, have: 2 + n, qty: n }) };
  const g = createMpGuildService(w.guild, cfg, port);
  const old = await g.shopCatalog();
  assert.ok(old.ok);
  assert.deepEqual(old.data.map((o) => o.offerId), ["shop:hp_potion_s", "shop:hp_potion_m", "shop:feed", "shop:seed"]);
  const no = await g.buyFromShop("shop:mp_potion_s", 1, "mm-1");
  assert.deepEqual([no.ok, !no.ok && no.reason, calls.length], [false, "unavailable", 0]);
  port.manaPotionSupported = true;
  const now = await g.shopCatalog();
  assert.ok(now.ok);
  assert.deepEqual(now.data.map((o) => o.offerId), ["shop:hp_potion_s", "shop:hp_potion_m", "shop:mp_potion_s", "shop:mp_potion_m", "shop:feed", "shop:seed"]);
  assert.match(now.data[2]!.description!, /回復 30 魔力.*持有 2.*伺服器金幣/);
  const ok = await g.buyFromShop("shop:mp_potion_s", 2, "mm-2");
  assert.ok(ok.ok);
  assert.deepEqual([calls, w.save.wallet.balance, w.save.consumables.mp_potion_s ?? 0], [[["shop:mp_potion_s", 2]], 100, 0], "本機金幣與本機藥水不變");
});

// ---------------- 伺服器 ----------------
async function char(gold: number, store: CharacterStore = new MemoryStore("test")) {
  const { character } = await store.createGuest("魔力藥水", "male", ap, 0);
  if (gold > 0) await store.changeGold(character.id, `seed-${character.id}`, gold, "test_seed");
  return { store, cid: character.id };
}
const count = async (store: CharacterStore, cid: string, defId: string): Promise<number> => (await store.listItems(cid)).filter((i) => i.defId === defId).reduce((a, i) => a + i.qty, 0);
function player(cid: string, over: Partial<ShopPlayer["cs"]> = {}): ShopPlayer {
  return { characterId: cid, x: SHOP_RULES.npc.x, z: SHOP_RULES.npc.z, down: false, cs: { hp: 100, maxHp: 100, mp: 40, maxMp: 40, level: 1, gold: 0, statsDirty: false, ...over } };
}

test("伺服器：功能旗標 manaPotion；目錄帶魔力回復量；在掌櫃旁邊買得到，價格由伺服器決定", async () => {
  assert.ok((BASE_FEATURES as readonly string[]).includes("manaPotion"));
  const { store, cid } = await char(100);
  const shop = new ShopService(store, cfg);
  const cat = shop.catalog().data as { offers: { i: string; h: number; m: number; p: number; lv: number }[] };
  assert.deepEqual(cat.offers.map((o) => [o.i, o.h, o.m, o.p, o.lv]), [["hp_potion_s", 60, 0, 10, 1], ["hp_potion_m", 150, 0, 25, 11], ["mp_potion_s", 0, 30, 10, 1], ["mp_potion_m", 0, 80, 25, 11]]);
  const p = player(cid);
  const b = await shop.buy(p, "village", "buy-mp-0001", { o: "shop:mp_potion_s", n: 4, price: 0 });
  assert.deepEqual([b.ok, (await store.get(cid))!.gold, await count(store, cid, "mp_potion_s"), p.cs.gold], [true, 60, 4, 60]);
  assert.equal((await shop.buy(p, "village", "buy-mp-0002", { o: "shop:mp_potion_m", n: 1 })).err, "level_low");
});

test("伺服器使用指令：魔力藥水補伺服器的魔力（不補生命）；魔力已滿／倒地／等級不足／冷卻中 → 拒絕且不扣道具；和治療藥水共用冷卻", async () => {
  const { store, cid } = await char(200);
  const shop = new ShopService(store, cfg);
  const p = player(cid, { hp: 30, maxHp: 100, mp: 4.6, maxMp: 40 });
  await store.buyItem(cid, "buy-00000001", "mp_potion_s", 3, 30, 99);
  await store.buyItem(cid, "buy-00000002", "hp_potion_s", 2, 20, 99);
  const left = (): Promise<number> => count(store, cid, "mp_potion_s");
  assert.equal((await shop.use({ ...p, cs: { ...p.cs, mp: 40 } }, "use-00000001", { i: "mp_potion_s" }, 1000)).err, "mp_full");
  assert.equal((await shop.use({ ...p, down: true }, "use-00000002", { i: "mp_potion_s" }, 1000)).err, "down");
  assert.equal((await shop.use(p, "use-00000003", { i: "mp_potion_m" }, 1000)).err, "level_low");
  assert.deepEqual([await left(), shop.cooldownLeftMs(cid, 1000)], [3, 0], "被拒絕不扣道具、不進冷卻");
  // 客戶端帶回復量、魔力：忽略
  const ok = await shop.use(p, "use-00000004", { i: "mp_potion_s", mana: 9999, mp: 0 }, 1000);
  const until = 1000 + cfg.rules.cooldownSeconds * 1000;
  assert.deepEqual(ok, { ok: true, data: { i: "mp_potion_s", healed: 0, hp: 30, restored: 30, mp: 34, left: 2, until } });
  assert.ok(Math.abs(p.cs.mp - 34.6) < 1e-9);
  assert.deepEqual([p.cs.hp, p.cs.statsDirty, await left()], [30, true, 2]);
  // 共用冷卻：治療藥水也被擋
  const cd = await shop.use(p, "use-00000005", { i: "hp_potion_s" }, until - 1);
  assert.deepEqual(cd, { ok: false, err: "cooldown", data: { until } });
  assert.deepEqual([p.cs.hp, await count(store, cid, "hp_potion_s")], [30, 2]);
  // 冷卻結束：再喝一瓶，不超過上限
  const again = await shop.use(p, "use-00000006", { i: "mp_potion_s" }, until);
  assert.ok(again.ok);
  assert.equal(p.cs.mp, 40);
  assert.ok(Math.abs((again.data as { restored: number }).restored - 5.4) < 1e-9);
  assert.equal(await left(), 1);
  // 治療藥水的回覆格式和 9.3 相同（沒有多的欄位）
  const heal = await shop.use(p, "use-00000007", { i: "hp_potion_s" }, until + cfg.rules.cooldownSeconds * 1000);
  assert.deepEqual(heal, { ok: true, data: { i: "hp_potion_s", healed: 60, hp: 90, left: 1, until: until + 2 * cfg.rules.cooldownSeconds * 1000 } });
  assert.equal(p.cs.mp, 40);
});

test("伺服器使用指令：同時送兩次魔力藥水（不同 requestId）→ 只用掉 1 瓶、只補一次", async () => {
  const { store, cid } = await char(100);
  const shop = new ShopService(store, cfg);
  const p = player(cid, { mp: 0, maxMp: 40 });
  await store.buyItem(cid, "buy-00000001", "mp_potion_s", 2, 20, 99);
  const [a, b] = await Promise.all([shop.use(p, "use-0000000a", { i: "mp_potion_s" }, 1000), shop.use(p, "use-0000000b", { i: "mp_potion_s" }, 1000)]);
  assert.deepEqual([a.ok, b.ok, b.err], [true, false, "cooldown"]);
  assert.deepEqual([p.cs.mp, await count(store, cid, "mp_potion_s")], [30, 1]);
});
