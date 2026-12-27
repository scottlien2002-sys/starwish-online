/**
 * Stage 9.6 第 4 段 任務資料層的共用檢查：記憶體版（tests/unit/stage96-quest-store.test.ts，本機可跑）
 * 與 PostgreSQL 版（multiplayer/tests/pg.test.ts，CI）跑同一份，兩邊行為必須相同。
 */
import assert from "node:assert/strict";
import type { CharacterStore } from "../server/persistence/Store.ts";

export async function runQuestStoreContract(s: CharacterStore, tag: string): Promise<Record<string, unknown>> {
  const rid = (n: string): string => `qs${tag}-${n}`.padEnd(8, "0");
  const { character } = await s.createGuest(`任務${tag}`.slice(0, 12), "male", { hair: "hair01", hairColor: null, weapon: "sword" }, 0);
  const cid = character.id;
  const lock = await s.acquireLock(cid);
  const gold = async (): Promise<number> => (await s.get(cid))!.gold;
  const qty = async (defId: string): Promise<number> => (await s.listItems(cid)).filter((i) => i.defId === defId).reduce((a, i) => a + i.qty, 0);
  const equips = async () => (await s.listItems(cid)).filter((i) => i.attrs?.eq === 1);
  // 任務狀態用物件比對（PostgreSQL 的 jsonb 不保留欄位順序）
  const snapshot = async () => [await gold(), await qty("hp_potion_s"), (await equips()).length, await s.getQuests(cid)];
  const LIM = { maxStack: 99, bagMax: 40 };

  // ---- 任務狀態：沒存過是 {}；存檔要帶工作階段鎖；找不到角色是 null ----
  assert.deepEqual(await s.getQuests(cid), {});
  assert.equal(await s.getQuests("00000000-0000-4000-8000-000000000000"), null);
  const Q0 = { active: { m01: [0] }, done: [] };
  assert.equal(await s.saveQuests(cid, lock, Q0), true);
  assert.deepEqual(await s.getQuests(cid), Q0);
  assert.equal(await s.saveQuests(cid, lock - 1, { active: {}, done: ["m01"] }), false, "舊連線（工作階段鎖不符）不能存");
  assert.equal(await s.saveQuests(cid, lock, null), false, "不是物件的內容不存");
  assert.deepEqual(await s.getQuests(cid), Q0, "被拒絕的存檔沒有改資料");

  // ---- 領獎：金幣＋藥水＋未鑑定的裝備＋任務狀態，一次寫入 ----
  const Q1 = { active: { m02: [0] }, done: ["m01"] };
  const c1 = await s.claimQuestReward(cid, lock, rid("claim-01"), { gold: 30, items: [{ defId: "hp_potion_s", qty: 3 }], equip: ["t1_clothes"] }, Q1, LIM, "quest:m01");
  assert.ok(c1.ok && c1.balance === 30 && !c1.dup && c1.equip.length === 1 && !("logs" in c1));
  assert.deepEqual(c1.ok && [c1.equip[0]!.defId, c1.equip[0]!.qty, c1.equip[0]!.attrs], ["t1_clothes", 1, { eq: 1, src: "quest:m01" }]);
  assert.deepEqual(await snapshot(), [30, 3, 1, Q1]);
  assert.deepEqual((await s.listEquipLog(cid, "drop")).map((e) => [e.defId, e.detail]), [["t1_clothes", "quest:m01"]], "裝備寫一筆掉落紀錄，來源是任務");

  // ---- 同一個 requestId 重送：回第一次的結果，不再發、不改任務狀態（即使這一次帶的內容不同） ----
  const c1dup = await s.claimQuestReward(cid, lock, rid("claim-01"), { gold: 999, items: [{ defId: "hp_potion_s", qty: 9 }], equip: ["t1_shoes", "t1_pants"] }, { active: {}, done: ["m01", "m02"] }, LIM, "quest:m01");
  assert.ok(c1dup.ok && c1dup.dup === true && c1dup.balance === 30 && c1.ok && c1dup.equip.length === 1 && c1dup.equip[0]!.uid === c1.equip[0]!.uid && !("logs" in c1dup));
  assert.deepEqual(await snapshot(), [30, 3, 1, Q1], "重送沒有再給金幣、藥水、裝備，任務狀態也沒有被蓋掉");
  // 舊連線重送成功過的請求：仍然回第一次的結果（只是讀帳）
  const c1old = await s.claimQuestReward(cid, lock - 1, rid("claim-01"), { gold: 30, items: [], equip: [] }, Q1, LIM, "quest:m01");
  assert.ok(c1old.ok && c1old.dup === true);

  // ---- 失敗都不改資料、不記帳：之後同一個 requestId 可以再領 ----
  const Q2 = { active: { m03: [0] }, done: ["m01", "m02"] };
  const grant2 = { gold: 50, items: [{ defId: "hp_potion_s", qty: 2 }], equip: ["t1_shoes"] };
  const before = await snapshot();
  const stale = await s.claimQuestReward(cid, lock - 1, rid("claim-02"), grant2, Q2, LIM, "quest:m02");
  const stack = await s.claimQuestReward(cid, lock, rid("claim-02"), grant2, Q2, { maxStack: 4, bagMax: 40 }, "quest:m02");
  const bag = await s.claimQuestReward(cid, lock, rid("claim-02"), grant2, Q2, { maxStack: 99, bagMax: 1 }, "quest:m02");
  // 同一種藥水寫兩筆 → 合起來算（3 + 2 + 2 > 6）
  const merged = await s.claimQuestReward(cid, lock, rid("claim-02"), { gold: 0, items: [{ defId: "hp_potion_s", qty: 2 }, { defId: "hp_potion_s", qty: 2 }], equip: [] }, Q2, { maxStack: 6, bagMax: 40 }, "quest:m02");
  const bads = [
    await s.claimQuestReward(cid, lock, rid("claim-02"), { gold: -1, items: [], equip: [] }, Q2, LIM, "quest:m02"),
    await s.claimQuestReward(cid, lock, rid("claim-02"), { gold: 1.5, items: [], equip: [] }, Q2, LIM, "quest:m02"),
    await s.claimQuestReward(cid, lock, rid("claim-02"), { gold: 0, items: [{ defId: "hp_potion_s", qty: 0 }], equip: [] }, Q2, LIM, "quest:m02"),
    await s.claimQuestReward(cid, lock, rid("claim-02"), { gold: 0, items: [], equip: [""] }, Q2, LIM, "quest:m02"),
    await s.claimQuestReward(cid, lock, rid("claim-02"), { gold: 0, items: [], equip: [] }, null, LIM, "quest:m02"),
    await s.claimQuestReward("00000000-0000-4000-8000-000000000000", lock, rid("claim-02"), grant2, Q2, LIM, "quest:m02"),
  ];
  assert.deepEqual([stale, stack, bag, merged, ...bads].map((r) => (r.ok ? "ok" : r.err)), ["stale_lock", "stack_full", "bag_full", "stack_full", "bad_request", "bad_request", "bad_request", "bad_request", "bad_request", "bad_request"]);
  assert.deepEqual(await snapshot(), before, "失敗的領取什麼都沒有改（金幣、藥水、裝備、任務狀態）");
  // 穿在身上的不佔裝備背包：穿上那一件之後 bagMax 1 就放得下
  assert.equal(await s.equip(cid, lock, "clothes", c1.ok ? c1.equip[0]!.uid : ""), true);
  const c2 = await s.claimQuestReward(cid, lock, rid("claim-02"), grant2, Q2, { maxStack: 5, bagMax: 1 }, "quest:m02");
  assert.ok(c2.ok && !c2.dup && c2.balance === 80, "前面失敗的那幾次沒有記帳 → 同一個 requestId 領得到");
  assert.deepEqual(await snapshot(), [80, 5, 2, Q2]);

  // ---- 只有經驗的任務（沒有金幣、道具、裝備）：只寫任務狀態 ----
  const Q3 = { active: {}, done: ["m01", "m02", "m03"] };
  const c3 = await s.claimQuestReward(cid, lock, rid("claim-03"), { gold: 0, items: [], equip: [] }, Q3, LIM, "quest:m03");
  assert.ok(c3.ok && c3.balance === 80 && c3.equip.length === 0);
  assert.deepEqual(await snapshot(), [80, 5, 2, Q3]);

  // ---- 同時送兩次（同一個 requestId）：只發一次 ----
  const Q4 = { active: {}, done: ["m01", "m02", "m03", "m04"] };
  const pair = await Promise.all([0, 1].map(() => s.claimQuestReward(cid, lock, rid("claim-04"), { gold: 20, items: [{ defId: "mp_potion_s", qty: 2 }], equip: [] }, Q4, LIM, "quest:m04")));
  assert.deepEqual(pair.map((r) => r.ok), [true, true]);
  assert.equal(pair.filter((r) => r.ok && r.dup).length, 1, "其中一次是重送");
  assert.deepEqual([await gold(), await qty("mp_potion_s")], [100, 2]);

  // ---- 之後的進度存檔照常；金幣異動照常（領獎沒有弄壞角色資料） ----
  assert.equal(await s.saveQuests(cid, lock, { ...Q4, active: { m05: [0] } }), true);
  const g = await s.changeGold(cid, rid("gold-0001"), -100, "test");
  assert.ok(g.ok && g.balance === 0);
  return { gold: await gold(), hp: await qty("hp_potion_s"), mp: await qty("mp_potion_s"), equips: (await equips()).length, drops: (await s.listEquipLog(cid, "drop")).length, quests: await s.getQuests(cid) };
}
