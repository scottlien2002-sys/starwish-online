import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryStore } from "../../multiplayer/server/persistence/Store.ts";
import { EQUIP_SHOP_RULES, EquipService, type EquipPlayer } from "../../multiplayer/server/equip.ts";
import { resolveEquipment, applyEquipment, type EquipCfg, type RawEquipmentConfig } from "../../src/economy/equipment.ts";
import type { AffixConfig } from "../../src/config/validate.ts";
import { combatRates } from "../../src/core/combatRules.ts";
import { baseStatsForLevel } from "../../src/game/fieldRules.ts";

/**
 * Stage 9.4c（第 2 段，指令的規則層）：伺服器的裝備服務——用記憶體版資料層測試。
 * 這一段還沒有接到 GameServer 的指令分派；真正的伺服器＋機器人測試在接上之後（multiplayer/tests，CI）。
 */
const read = (p: string): unknown => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const cfg: EquipCfg = resolveEquipment("test", read("../../src/config/equipment.json") as RawEquipmentConfig, read("../../src/config/affixes.json") as AffixConfig);

async function setup(gold: number, level = 5, rand: () => number = () => 0) {
  const store = new MemoryStore("test");
  const { character } = await store.createGuest("裝備服務", "male", { hair: "hair01", hairColor: null, weapon: "sword" }, 0);
  if (gold > 0) await store.changeGold(character.id, "seed-gold-0001", gold, "test_seed");
  const lockEpoch = await store.acquireLock(character.id);
  const p: EquipPlayer = { characterId: character.id, lockEpoch, x: EQUIP_SHOP_RULES.npc.x + 1, z: EQUIP_SHOP_RULES.npc.z, down: false, appearance: { weapon: "sword" }, cs: { level, gold, statsDirty: false } };
  return { store, p, svc: new EquipService(store, cfg, rand) };
}
const err = (r: { ok: boolean; err?: string }): string => (r.ok ? "ok" : r.err!);
type Data = Record<string, never> & { u: string; v: number; gold: number; a?: { stat: string; value: number }; items: { u: string; d: string; v: number; a?: unknown; w?: string }[]; offers: { d: string; p: number }[] };
const data = (r: { data?: unknown }): Data => r.data as Data;

test("目錄：價格來自設定；只列自己武器種類的武器（劍）＋6 種防具 × 4 階＝28 種", async () => {
  const { svc, p } = await setup(0);
  const c = data(await svc.catalog(p));
  assert.equal(c.offers.length, 28);
  assert.ok(c.offers.some((o) => o.d === "t1_weapon_sword" && o.p === 150) && !c.offers.some((o) => o.d.endsWith("_staff")));
  assert.deepEqual(c.items, []);
});

test("購買：必須在星芽村、鐵匠附近、沒有倒地；價格由伺服器決定（客戶端送的金額被忽略）；重送只成交一次", async () => {
  const { svc, p, store } = await setup(400);
  assert.equal(err(await svc.buy(p, "starsprout", "buy-0001", { d: "t1_weapon_sword" })), "shop_village_only");
  assert.equal(err(await svc.buy({ ...p, x: p.x + EQUIP_SHOP_RULES.maxDistance + 1 }, "village", "buy-0002", { d: "t1_weapon_sword" })), "too_far");
  assert.equal(err(await svc.buy({ ...p, down: true }, "village", "buy-0003", { d: "t1_weapon_sword" })), "down");
  assert.equal(err(await svc.buy(p, "village", "buy-0004", { d: "no_such" })), "unknown_item");
  assert.equal(err(await svc.buy(p, "village", "x", { d: "t1_weapon_sword" })), "bad_request");
  assert.equal((await store.get(p.characterId))!.gold, 400);
  const r = await svc.buy(p, "village", "buy-0005", { d: "t1_weapon_sword", cost: 1, p: 1, gold: 999999 });
  assert.ok(r.ok && data(r).gold === 250 && p.cs.gold === 250 && p.cs.statsDirty);
  const again = await svc.buy(p, "village", "buy-0005", { d: "t1_weapon_sword" });
  assert.ok(again.ok && data(again).u === data(r).u && data(again).gold === 250);
  assert.equal(svc.stats.buys, 1);
  assert.equal(err(await svc.buy(p, "village", "buy-0006", { d: "t2_weapon_sword" })), "not_enough_gold"); // 400 金幣的劍
  assert.equal((await store.listItems(p.characterId)).length, 1);
});

test("鑑定：詞條由伺服器擲、只能一次、扣鑑定費；重送回同一條；客戶端不能指定詞條", async () => {
  let n = 0;
  const seq = [0.99, 0.99, 0.0, 0.0]; // 第一次：最後一種詞條的最高值；之後（重送時擲的）不會被採用
  const { svc, p, store } = await setup(400, 5, () => seq[Math.min(n++, seq.length - 1)]!);
  const b = data(await svc.buy(p, "village", "buy-0001", { d: "t1_weapon_sword" }));
  const a = await svc.appraise(p, "village", "appr-0001", { u: b.u, a: { stat: "attack", value: 9999 } });
  assert.ok(a.ok);
  assert.deepEqual(data(a).a, { stat: "critRate", value: 20 }); // 武器第 4 種詞條（暴擊）、最高值
  assert.equal(data(a).gold, 400 - 150 - 20);
  const dup = await svc.appraise(p, "village", "appr-0001", { u: b.u });
  assert.deepEqual([data(dup).a, data(dup).gold], [{ stat: "critRate", value: 20 }, 230]);
  assert.equal(err(await svc.appraise(p, "village", "appr-0002", { u: b.u })), "already_appraised");
  assert.equal(err(await svc.appraise(p, "starsprout", "appr-0003", { u: b.u })), "shop_village_only");
  assert.equal(err(await svc.appraise(p, "village", "appr-0004", { u: "not-mine" })), "unknown_item");
  assert.equal((await store.get(p.characterId))!.gold, 230);
  assert.equal(svc.stats.appraisals, 1);
  assert.equal((await store.listEquipLog(p.characterId, "appraise")).length, 1);
});

test("穿、脫：等級不足與武器種類不同不能穿；穿上後加成進戰鬥能力與命中／暴擊／格擋；一進一出", async () => {
  let n = 0;
  const { svc, p } = await setup(2000, 4, () => [0.99, 0.99][n++ % 2]!); // 都擲到最後一種詞條的最高值：武器＝暴擊 +20、防具＝攻速 +10
  const sword = data(await svc.buy(p, "village", "buy-0001", { d: "t1_weapon_sword" }));
  const staffBuy = await svc.buy(p, "village", "buy-0002", { d: "t1_weapon_staff" });
  const shoes = data(await svc.buy(p, "village", "buy-0003", { d: "t1_shoes" }));
  await svc.appraise(p, "village", "appr-0001", { u: sword.u });
  assert.equal(err(await svc.wear(p, { u: sword.u })), "level_low");
  p.cs.level = 5;
  assert.equal(err(await svc.wear(p, { u: data(staffBuy).u })), "wrong_weapon");
  assert.equal(err(await svc.wear({ ...p, down: true }, { u: sword.u })), "down");
  assert.equal(err(await svc.wear({ ...p, lockEpoch: p.lockEpoch - 1 }, { u: sword.u })), "equip_failed"); // 被新連線取代的舊連線不能改裝備
  assert.deepEqual((await svc.bonus(p.characterId)).attack, 0);
  const w = await svc.wear(p, { u: sword.u });
  assert.deepEqual(w.data, { s: "weapon", u: sword.u });
  assert.ok((await svc.wear(p, { u: sword.u })).ok, "已經穿著再送一次＝成功、不變");
  assert.ok((await svc.wear(p, { u: shoes.u })).ok);
  const bonus = svc.cachedBonus(p.characterId)!;
  assert.deepEqual([bonus.attack, bonus.defense, bonus.critRate], [12, 2, 20]);
  const stats = applyEquipment(baseStatsForLevel(5), bonus);
  assert.equal(stats.attack, baseStatsForLevel(5).attack + 12);
  assert.ok(Math.abs(combatRates(bonus).crit - 0.3) < 1e-9);
  // 穿在身上的鑑定後，加成馬上更新（鞋子：攻速 +10）
  await svc.appraise(p, "village", "appr-0002", { u: shoes.u });
  assert.equal(svc.cachedBonus(p.characterId)!.attackSpeed, 10);
  // 目錄標出穿在哪一格
  const items = data(await svc.catalog(p)).items;
  assert.deepEqual(items.map((i) => [i.d, i.w ?? null]).sort(), [["t1_shoes", "shoes"], ["t1_weapon_staff", null], ["t1_weapon_sword", "weapon"]]);
  // 穿在身上的不能賣；脫下後可以
  assert.equal(err(await svc.sell(p, "village", "sell-0001", { u: sword.u })), "worn");
  assert.equal(err(await svc.takeOff(p, { s: "ring" })), "bad_request");
  assert.equal(err(await svc.takeOff(p, { s: "back" })), "unknown_item");
  assert.ok((await svc.takeOff(p, { s: "weapon" })).ok);
  assert.equal(svc.cachedBonus(p.characterId)!.attack, 0);
  const gold0 = p.cs.gold;
  const s = await svc.sell(p, "village", "sell-0002", { u: sword.u });
  assert.ok(s.ok && p.cs.gold === gold0 + 45); // 150 × 0.3
  assert.ok((await svc.sell(p, "village", "sell-0002", { u: sword.u })).ok, "重送回同一個結果");
  assert.equal(p.cs.gold, gold0 + 45);
  assert.equal(err(await svc.sell(p, "village", "sell-0003", { u: sword.u })), "unknown_item");
});

test("裝備背包上限 40：滿了不能買；脫下時背包滿了不能脫（穿著的不佔格）", async () => {
  const { svc, p, store } = await setup(100000);
  const first = data(await svc.buy(p, "village", "buy-first", { d: "t1_shoes" }));
  assert.ok((await svc.wear(p, { u: first.u })).ok);
  for (let i = 0; i < cfg.bagSize; i++) assert.ok((await svc.buy(p, "village", `buy-${String(i).padStart(4, "0")}`, { d: "t1_pants" })).ok, `第 ${i + 1} 件`);
  assert.equal(err(await svc.buy(p, "village", "buy-over", { d: "t1_pants" })), "bag_full");
  assert.equal(err(await svc.takeOff(p, { s: "shoes" })), "bag_full");
  assert.equal((await store.listItems(p.characterId)).length, cfg.bagSize + 1);
});

test("資料庫裡不合法的詞條（這種裝備不允許的種類或數值）不會變成能力", async () => {
  const { svc, p, store } = await setup(1000);
  const b = data(await svc.buy(p, "village", "buy-0001", { d: "t1_shoes" }));
  // 直接寫一條「攻擊 +9999%」到鞋子上（防具沒有這種詞條）
  await store.appraiseEquip(p.characterId, "forged-0001", b.u, 1, 0, { stat: "attack", value: 9999 });
  assert.ok((await svc.wear(p, { u: b.u })).ok);
  const bonus = svc.cachedBonus(p.characterId)!;
  assert.deepEqual([bonus.attackPct, bonus.defense], [0, 2]);
  assert.equal(data(await svc.catalog(p)).items[0]!.a, undefined);
});
