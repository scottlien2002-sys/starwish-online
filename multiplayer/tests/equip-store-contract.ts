/**
 * Stage 9.4c 裝備資料層的共用檢查：記憶體版（tests/unit/stage94c-equip-store.test.ts，本機可跑）
 * 與 PostgreSQL 版（multiplayer/tests/pg.test.ts，CI）跑同一份，兩邊行為必須相同。
 */
import assert from "node:assert/strict";
import type { CharacterStore } from "../server/persistence/Store.ts";

export async function runEquipStoreContract(s: CharacterStore, tag: string): Promise<Record<string, unknown>> {
  const rid = (n: string): string => `eq${tag}-${n}`.padEnd(8, "0");
  const { character } = await s.createGuest(`裝備${tag}`.slice(0, 12), "male", { hair: "hair01", hairColor: null, weapon: "sword" }, 0);
  const cid = character.id;
  const gold = async (): Promise<number> => (await s.get(cid))!.gold;
  const equips = async () => (await s.listItems(cid)).filter((i) => i.attrs?.eq === 1);
  await s.changeGold(cid, rid("seed-0001"), 500, "test_seed");

  // ---- 購買：扣款＋給 1 件未鑑定；重送不重複 ----
  const b1 = await s.buyEquip(cid, rid("buy-0001"), "t1_weapon_sword", 150, 3);
  assert.ok(b1.ok && b1.balance === 350 && b1.item.defId === "t1_weapon_sword" && b1.item.qty === 1 && b1.item.version === 1);
  assert.deepEqual(b1.ok && b1.item.attrs, { eq: 1, src: "shop" });
  const b1dup = await s.buyEquip(cid, rid("buy-0001"), "t1_weapon_sword", 150, 3);
  assert.ok(b1dup.ok && b1dup.dup === true && b1dup.balance === 350 && b1.ok && b1dup.item.uid === b1.item.uid);
  assert.deepEqual([(await equips()).length, await gold()], [1, 350], "重送沒有再扣款、沒有多一件");
  // 同一種再買一件：不堆疊，是另一件
  const b2 = await s.buyEquip(cid, rid("buy-0002"), "t1_weapon_sword", 150, 3);
  assert.ok(b2.ok && b1.ok && b2.item.uid !== b1.item.uid && b2.balance === 200);
  const poor = await s.buyEquip(cid, rid("buy-0003"), "t1_clothes", 201, 3);
  const bad = await s.buyEquip(cid, rid("buy-0004"), "t1_clothes", -1, 3);
  assert.deepEqual([poor, bad].map((r) => (r.ok ? "ok" : r.err)), ["insufficient_gold", "bad_request"]);
  assert.deepEqual([(await equips()).length, await gold()], [2, 200], "失敗的購買不改資料");
  // 一般道具（藥水）不算在裝備背包裡，也沒有 attrs
  await s.buyItem(cid, rid("pot-0001"), "hp_potion_s", 2, 0, 99);
  const potion = (await s.listItems(cid)).find((i) => i.defId === "hp_potion_s")!;
  assert.equal(potion.attrs, undefined);

  // ---- 掉落撿取：寫掉落紀錄；背包滿了不給、不記帳（之後還能再撿） ----
  const g1 = await s.grantEquip(cid, rid("drop-0001"), "t1_shoes", 3, "monster:star_dew_bobo");
  assert.ok(g1.ok && g1.item?.attrs?.src === "monster:star_dew_bobo" && !("log" in g1));
  const g1dup = await s.grantEquip(cid, rid("drop-0001"), "t1_shoes", 3, "monster:star_dew_bobo");
  assert.ok(g1dup.ok && g1dup.dup === true && g1.ok && g1dup.item?.uid === g1.item?.uid && !("log" in g1dup));
  assert.equal((await equips()).length, 3);
  const full = await s.grantEquip(cid, rid("drop-0002"), "t1_pants", 3, "monster:star_dew_bobo");
  const fullBuy = await s.buyEquip(cid, rid("buy-0005"), "t1_pants", 10, 3);
  assert.deepEqual([full, fullBuy].map((r) => (r.ok ? "ok" : r.err)), ["bag_full", "bag_full"]);
  assert.deepEqual([(await equips()).length, await gold()], [3, 200]);

  // ---- 穿在身上的不佔裝備背包 ----
  const lock = await s.acquireLock(cid);
  assert.equal(await s.equip(cid, lock, "weapon", b1.ok ? b1.item.uid : ""), true);
  const again = await s.grantEquip(cid, rid("drop-0002"), "t1_pants", 3, "monster:star_dew_bobo");
  assert.ok(again.ok && !again.dup, "背包滿的那一次沒有記帳 → 騰出空位後同一個掉落物撿得起來");
  assert.equal((await equips()).length, 4);

  // ---- 鑑定：只能一次、扣款、版本檢查、冪等；穿在身上的也可以鑑定 ----
  const wornUid = b1.ok ? b1.item.uid : "";
  const a1 = await s.appraiseEquip(cid, rid("appr-0001"), wornUid, 1, 20, { stat: "critRate", value: 20 });
  assert.ok(a1.ok && a1.balance === 180 && a1.item.version === 2 && !("log" in a1));
  assert.deepEqual(a1.ok && a1.item.attrs, { eq: 1, affix: { stat: "critRate", value: 20 }, src: "shop" });
  const a1dup = await s.appraiseEquip(cid, rid("appr-0001"), wornUid, 1, 20, { stat: "attack", value: 15 });
  assert.ok(a1dup.ok && a1dup.dup === true && a1dup.balance === 180 && a1dup.item.attrs?.affix?.stat === "critRate" && !("log" in a1dup));
  const twice = await s.appraiseEquip(cid, rid("appr-0002"), wornUid, 2, 20, { stat: "attack", value: 15 });
  const stale = await s.appraiseEquip(cid, rid("appr-0003"), b2.ok ? b2.item.uid : "", 9, 20, { stat: "attack", value: 15 });
  const notMine = await s.appraiseEquip(cid, rid("appr-0004"), potion.uid, potion.version, 20, { stat: "attack", value: 15 });
  const noGold = await s.appraiseEquip(cid, rid("appr-0005"), b2.ok ? b2.item.uid : "", 1, 181, { stat: "attack", value: 15 });
  assert.deepEqual([twice, stale, notMine, noGold].map((r) => (r.ok ? "ok" : r.err)), ["already_appraised", "version_conflict", "not_owner", "insufficient_gold"]);
  assert.equal(await gold(), 180, "失敗的鑑定不扣款");
  assert.deepEqual((await equips()).find((i) => i.uid === wornUid)?.attrs?.affix, { stat: "critRate", value: 20 }, "詞條永久固定");

  // ---- 出售：道具消失、入帳；穿在身上的不能賣；重送不重複入帳 ----
  const sellWorn = await s.sellEquip(cid, rid("sell-0001"), wornUid, 2, 45);
  const s1 = await s.sellEquip(cid, rid("sell-0002"), b2.ok ? b2.item.uid : "", 1, 45);
  const s1dup = await s.sellEquip(cid, rid("sell-0002"), b2.ok ? b2.item.uid : "", 1, 45);
  const gone = await s.sellEquip(cid, rid("sell-0003"), b2.ok ? b2.item.uid : "", 2, 45);
  const sellPotion = await s.sellEquip(cid, rid("sell-0004"), potion.uid, potion.version, 45);
  assert.deepEqual([sellWorn.ok ? "ok" : sellWorn.err, s1, s1dup, gone.ok ? "ok" : gone.err, sellPotion.ok ? "ok" : sellPotion.err], ["equipped", { ok: true, balance: 225 }, { ok: true, balance: 225, dup: true }, "not_owner", "not_owner"]);
  assert.deepEqual([(await equips()).length, await gold()], [3, 225]);

  // ---- 紀錄分開：掉落 2 筆、鑑定 1 筆 ----
  const drops = await s.listEquipLog(cid, "drop");
  const apprs = await s.listEquipLog(cid, "appraise");
  assert.deepEqual(drops.map((d) => [d.kind, d.defId, d.detail]), [["drop", "t1_shoes", "monster:star_dew_bobo"], ["drop", "t1_pants", "monster:star_dew_bobo"]]);
  assert.deepEqual(apprs.map((d) => [d.kind, d.uid, d.defId, d.detail]), [["appraise", wornUid, "t1_weapon_sword", "critRate:20"]]);
  return { gold: await gold(), equips: (await equips()).length, drops: drops.length, appraisals: apprs.length };
}
