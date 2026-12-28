import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryStore } from "../../multiplayer/server/persistence/Store.ts";
import { QuestService, QUEST_TALK_MARGIN, type QuestPlayer } from "../../multiplayer/server/quest.ts";
import { resolveQuests, type QuestContext, type RawQuestConfig } from "../../src/quests/questRules.ts";
import { NPC_SPOTS } from "../../src/maps/village/layout.ts";

/**
 * Stage 9.6 第 4 段：伺服器的任務服務（QuestService）＋記憶體資料層，不開伺服器。
 * 真正的伺服器＋機器人在 multiplayer/tests/quest.test.ts（CI）；資料層的共用檢查在 stage96-quest-store.test.ts。
 */
const raw = JSON.parse(readFileSync(new URL("../../src/config/quests.json", import.meta.url), "utf8")) as RawQuestConfig;
const CFG = resolveQuests("test", raw);
const GUILD = NPC_SPOTS.find((n) => n.id === "guild")!;
const SMITH = NPC_SPOTS.find((n) => n.id === "smith")!;
const LIM = { maxStack: 99, bagMax: 40 };

async function setup(limits = LIM) {
  const store = new MemoryStore("test");
  const { character } = await store.createGuest("任務服務", "male", { hair: "hair01", hairColor: null, weapon: "sword" }, 0);
  const lockEpoch = await store.acquireLock(character.id);
  const p: QuestPlayer = { characterId: character.id, lockEpoch, x: GUILD.x + 0.5, z: GUILD.z, down: false, cs: { gold: 0, statsDirty: false } };
  const ctx: QuestContext = { level: 1, worn: 0, map: "village" };
  const svc = new QuestService(store, CFG, limits);
  await svc.load(p.characterId);
  return { store, p, ctx, svc, cid: character.id };
}
const potions = async (s: MemoryStore, cid: string, id = "hp_potion_s"): Promise<number> => (await s.listItems(cid)).filter((i) => i.defId === id).reduce((a, i) => a + i.qty, 0);

test("新角色：進線接下第一個主線；和 NPC 說話要在星芽村、站在旁邊、沒有倒地；進度只在任務進行中才累積", async () => {
  const { svc, p, ctx, cid } = await setup();
  assert.deepEqual(svc.wire(cid), { active: {}, done: [] });
  assert.deepEqual(svc.sync(cid, ctx), [{ k: "acc", q: "m01" }]);
  assert.deepEqual(svc.sync(cid, ctx), [], "再同步一次沒有變化");
  assert.deepEqual(svc.wire(cid), { active: { m01: [0] }, done: [] });
  // 還沒開放的任務：先打的怪、先買的藥水都不算
  assert.deepEqual(svc.kill(cid, "star_dew_bobo"), []);
  assert.deepEqual(svc.bought(cid, 3), []);
  const far = { ...p, x: GUILD.x + GUILD.interactR + QUEST_TALK_MARGIN + 0.5 };
  assert.deepEqual([
    svc.talk(p, "starsprout", { npc: "guild" }).err,
    svc.talk(far, "village", { npc: "guild" }).err,
    svc.talk({ ...p, down: true }, "village", { npc: "guild" }).err,
    svc.talk(p, "village", { npc: "nobody" }).err,
    svc.talk(p, "village", {}).err,
    svc.talk(p, "village", { npc: "x".repeat(40) }).err,
  ], ["village_only", "too_far", "down", "unknown_npc", "bad_request", "bad_request"]);
  assert.deepEqual(svc.wire(cid).active, { m01: [0] }, "被拒絕的都沒有進度");
  // 站在鐵匠旁邊說話：沒有任務要找他 → ok、沒有進度
  const smith = svc.talk({ ...p, x: SMITH.x, z: SMITH.z }, "village", { npc: "smith" });
  assert.deepEqual([smith.ok, smith.data, smith.notes], [true, { npc: "smith", n: 0 }, []]);
  const ok = svc.talk({ ...p, x: GUILD.x + GUILD.interactR + QUEST_TALK_MARGIN - 0.2 }, "village", { npc: "guild" });
  assert.deepEqual([ok.ok, ok.data, ok.notes], [true, { npc: "guild", n: 1 }, [{ k: "prog", q: "m01", o: 0, n: 1, need: 1, c: 1 }]]);
  assert.deepEqual(svc.talk(p, "village", { npc: "guild" }).notes, [], "已經完成的目標不再增加");
  assert.equal(svc.isDirty(cid), true);
});

test("領獎：金幣、藥水、裝備由資料層一次寫入；經驗回給呼叫端；藥水滿了／裝備背包滿了不能領、之後可以再領；沒完成／不在進行中／不認識的任務被拒絕", async () => {
  const { svc, p, ctx, cid, store } = await setup({ maxStack: 5, bagMax: 1 });
  svc.sync(cid, ctx);
  const get = () => ctx;
  assert.deepEqual([(await svc.claim(p, { q: "m01" }, get)).err, (await svc.claim(p, { q: "m02" }, get)).err, (await svc.claim(p, { q: "zzz" }, get)).err, (await svc.claim(p, {}, get)).err], ["not_complete", "not_active", "unknown_quest", "bad_request"]);
  svc.talk(p, "village", { npc: "guild" });
  // 已經有 3 瓶，上限 5，獎勵 3 瓶 → 放不下
  await store.buyItem(cid, "seed-potion-01", "hp_potion_s", 3, 0, 99);
  const full = await svc.claim(p, { q: "m01" }, get);
  assert.deepEqual([full.ok, full.err], [false, "stack_full"]);
  assert.deepEqual([svc.wire(cid), await potions(store, cid)], [{ active: { m01: [1] }, done: [] }, 3], "任務留在可領取，藥水沒有增加");
  await store.useItem(cid, "seed-use-0001", "hp_potion_s");
  const c1 = await svc.claim(p, { q: "m01" }, get);
  assert.deepEqual([c1.ok, c1.exp, c1.data], [true, 20, { q: "m01", gold: 0, got: { exp: 20, gold: 0, items: [{ i: "hp_potion_s", n: 3 }], equip: [] } }]);
  assert.deepEqual(c1.notes, [{ k: "acc", q: "m02" }], "領完自動接下一個");
  assert.equal(await potions(store, cid), 5);
  assert.deepEqual(await store.getQuests(cid), { active: { m02: [0] }, done: ["m01"] }, "任務狀態和獎勵一起寫進資料層");
  assert.equal((await svc.claim(p, { q: "m01" }, get)).err, "not_active", "不能再領一次");
  // m02：5 隻星露啵啵（別的怪不算）→ 金幣 30
  assert.deepEqual(svc.kill(cid, "moss_horn_beast"), []);
  for (let i = 1; i <= 5; i++) assert.deepEqual(svc.kill(cid, "star_dew_bobo"), [{ k: "prog", q: "m02", o: 0, n: i, need: 5, ...(i === 5 ? { c: 1 } : {}) }]);
  assert.deepEqual(svc.kill(cid, "star_dew_bobo"), [], "滿了不再增加");
  const c2 = await svc.claim(p, { q: "m02" }, get);
  assert.deepEqual([c2.ok, c2.exp, p.cs.gold, (await store.get(cid))!.gold, p.cs.statsDirty], [true, 40, 30, 30, true]);
  // m03：買 1 瓶藥水；m04 要 Lv.2（等級由呼叫端的狀態決定）
  assert.deepEqual(svc.bought(cid, 2), [{ k: "prog", q: "m03", o: 0, n: 1, need: 1, c: 1 }]);
  const c3 = await svc.claim(p, { q: "m03" }, get);
  assert.deepEqual([c3.ok, c3.notes], [true, []], "Lv.1 還接不到 m04");
  ctx.level = 5;
  assert.deepEqual(svc.sync(cid, ctx), [{ k: "acc", q: "m04" }]);
  for (let i = 0; i < 6; i++) svc.kill(cid, "moss_horn_beast");
  const c4 = await svc.claim(p, { q: "m04" }, get);
  assert.deepEqual([c4.ok, c4.notes, p.cs.gold], [true, [{ k: "acc", q: "m05" }], 80]);
  // m05：和鐵匠說話 → Lv.5 上衣（未鑑定）。裝備背包（上限 1）已經有 1 件 → 不能領；穿上之後（不佔背包）可以
  svc.talk({ ...p, x: SMITH.x, z: SMITH.z }, "village", { npc: "smith" });
  const held = await store.grantEquip(cid, "seed-equip-01", "t1_shoes", 40, "test");
  const bag = await svc.claim(p, { q: "m05" }, get);
  assert.deepEqual([bag.ok, bag.err, (await store.listItems(cid)).filter((i) => i.attrs?.eq === 1).length], [false, "bag_full", 1]);
  assert.equal(await store.equip(cid, p.lockEpoch, "shoes", held.ok ? held.item!.uid : ""), true);
  const c5 = await svc.claim(p, { q: "m05" }, get);
  const got5 = (c5.data as { got: { equip: { u: string; d: string }[] } }).got.equip;
  assert.deepEqual([c5.ok, got5.map((e) => e.d)], [true, ["t1_clothes"]]);
  const cloth = (await store.listItems(cid)).find((i) => i.uid === got5[0]!.u)!;
  assert.deepEqual(cloth.attrs, { eq: 1, src: "quest:m05" }, "未鑑定、來源是任務");
  assert.deepEqual((await store.listEquipLog(cid, "drop")).map((e) => e.detail), ["test", "quest:m05"]);
  // m06：身上穿著 1 件。領獎當下又脫掉了 → 不能領（狀態型目標以現在為準）
  ctx.worn = 1;
  assert.deepEqual(svc.sync(cid, ctx), [{ k: "prog", q: "m06", o: 0, n: 1, need: 1, c: 1 }]);
  ctx.worn = 0;
  assert.equal((await svc.claim(p, { q: "m06" }, get)).err, "not_complete");
  ctx.worn = 1;
  assert.equal((await svc.claim(p, { q: "m06" }, get)).ok, true);
  assert.deepEqual([svc.stats.claims, svc.stats.claimDups], [6, 0]);
});

test("到達地圖：換到星廢垃圾場時完成（m11）；等級不到不會先接", async () => {
  const { svc, ctx, cid, store, p } = await setup();
  // 直接放一份「m01～m10 都領完」的存檔（伺服器重啟後讀到的樣子）
  const done = CFG.quests.slice(0, 10).map((q) => q.id);
  await store.saveQuests(cid, p.lockEpoch, { active: {}, done });
  const svc2 = new QuestService(store, CFG, LIM);
  await svc2.load(cid);
  ctx.level = 9;
  assert.deepEqual(svc2.sync(cid, ctx), [], "m11 要 Lv.10");
  ctx.level = 10;
  assert.deepEqual(svc2.sync(cid, ctx), [{ k: "acc", q: "m11" }]);
  ctx.map = "starsprout";
  assert.deepEqual(svc2.sync(cid, ctx), []);
  ctx.map = "junkyard";
  assert.deepEqual(svc2.sync(cid, ctx), [{ k: "prog", q: "m11", o: 0, n: 1, need: 1, c: 1 }]);
  ctx.map = "village";
  assert.deepEqual(svc2.sync(cid, ctx), [], "到過一次就算，離開不會退回");
  assert.equal((await svc2.claim(p, { q: "m11" }, () => ctx)).exp, 100);
  void svc;
});

test("存檔：有變化才寫、帶工作階段鎖；舊連線的鎖寫不進去；離線後重新進線讀得到；存檔和領獎依序執行（舊的存檔不會蓋掉領獎結果）", async () => {
  const { svc, p, ctx, cid, store } = await setup();
  await svc.flush(p);
  assert.equal(svc.stats.saves, 0, "沒有變化不寫");
  svc.sync(cid, ctx);
  svc.talk(p, "village", { npc: "guild" });
  await svc.flush(p);
  assert.deepEqual([svc.stats.saves, svc.isDirty(cid), await store.getQuests(cid)], [1, false, { active: { m01: [1] }, done: [] }]);
  // 舊連線（別的地方登入之後工作階段鎖變了）
  const newer = await store.acquireLock(cid);
  svc.kill(cid, "star_dew_bobo");
  const c0 = await svc.claim(p, { q: "m01" }, () => ctx);
  assert.deepEqual([c0.ok, c0.err], [false, "stale_lock"], "舊連線不能領獎");
  svc.sync(cid, { ...ctx, map: "starsprout" });
  // 讓狀態變成 dirty 再存：用舊的鎖寫不進去
  (svc as unknown as { states: Map<string, { dirty: boolean }> }).states.get(cid)!.dirty = true;
  await svc.flush(p);
  assert.deepEqual([svc.stats.saveFailed, await store.getQuests(cid)], [1, { active: { m01: [1] }, done: [] }]);
  // 換成新的鎖：存檔和領獎同時送出 → 依序執行，最後資料層是領獎之後的狀態
  p.lockEpoch = newer;
  (svc as unknown as { states: Map<string, { dirty: boolean }> }).states.get(cid)!.dirty = true;
  const [, c1] = await Promise.all([svc.flush(p), svc.claim(p, { q: "m01" }, () => ctx)]);
  assert.equal(c1.ok, true);
  assert.deepEqual(await store.getQuests(cid), { active: { m02: [0] }, done: ["m01"] });
  svc.kill(cid, "star_dew_bobo");
  // 離線：寫回去並從記憶體拿掉；重新進線讀到同一份
  await svc.release(p);
  assert.deepEqual([svc.loaded(cid), svc.wire(cid)], [false, { active: {}, done: [] }]);
  assert.deepEqual(svc.kill(cid, "star_dew_bobo"), [], "不在線上的角色沒有進度");
  await svc.load(cid);
  assert.deepEqual(svc.wire(cid), { active: { m02: [1] }, done: ["m01"] });
});

test("獎勵只發一次：任務狀態被舊資料蓋回去（可以再領的樣子）時，再領一次只把狀態補成已完成——不再給金幣、藥水、經驗", async () => {
  const { svc, p, ctx, cid, store } = await setup();
  svc.sync(cid, ctx);
  svc.talk(p, "village", { npc: "guild" });
  assert.equal((await svc.claim(p, { q: "m01" }, () => ctx)).ok, true);
  for (let i = 0; i < 5; i++) svc.kill(cid, "star_dew_bobo");
  const c2 = await svc.claim(p, { q: "m02" }, () => ctx);
  assert.deepEqual([c2.ok, c2.exp, p.cs.gold, await potions(store, cid)], [true, 40, 30, 3]);
  await svc.release(p);
  // 模擬資料庫裡的任務狀態回到領 m02 之前
  await store.saveQuests(cid, p.lockEpoch, { active: { m02: [5] }, done: ["m01"] });
  const svc2 = new QuestService(store, CFG, LIM);
  await svc2.load(cid);
  svc2.sync(cid, ctx);
  const again = await svc2.claim(p, { q: "m02" }, () => ctx);
  assert.deepEqual([again.ok, again.exp, again.data], [true, undefined, { q: "m02", dup: 1, gold: 30 }]);
  assert.deepEqual([(await store.get(cid))!.gold, await potions(store, cid), svc2.stats.claims, svc2.stats.claimDups], [30, 3, 0, 1]);
  assert.deepEqual(svc2.wire(cid), { active: { m03: [0] }, done: ["m01", "m02"] });
});

test("正式設定（沒有任務內容）：服務是關閉的——不讀、不接任務、指令回 quest_off", async () => {
  const store = new MemoryStore("test");
  const { character } = await store.createGuest("正式", "female", { hair: "hair01", hairColor: null, weapon: "staff" }, 0);
  const svc = new QuestService(store, resolveQuests("official", raw), LIM);
  await svc.load(character.id);
  assert.deepEqual([svc.enabled, svc.loaded(character.id), svc.sync(character.id, { level: 20, worn: 6, map: "village" }), svc.wire(character.id)], [false, false, [], { active: {}, done: [] }]);
  const p: QuestPlayer = { characterId: character.id, lockEpoch: 1, x: 0, z: 0, down: false, cs: { gold: 0, statsDirty: false } };
  assert.equal((await svc.claim(p, { q: "m01" }, () => ({ level: 1, worn: 0, map: "village" }))).err, "quest_off");
});

test("E2E 測試掛鉤 devSetProgress：只能改進行中任務的進度、不能直接設成完成；完成要靠真正的事件", async () => {
  const { svc, ctx, cid, p } = await setup();
  // 還沒接任何任務
  assert.deepEqual(svc.devSetProgress(cid, { q: "m02", o: 0, n: 4 }), { ok: false, err: "not_active" });
  svc.sync(cid, ctx);
  // m01（說話，需要量 1）：只能設 0，設 1＝直接完成 → 拒絕
  assert.deepEqual(svc.devSetProgress(cid, { q: "m01", o: 0, n: 1 }), { ok: false, err: "bad_amount" });
  assert.equal(svc.talk(p, "village", { npc: "guild" }).ok, true);
  assert.equal((await svc.claim(p, { q: "m01" }, () => ctx)).ok, true);
  assert.deepEqual(svc.wire(cid), { active: { m02: [0] }, done: ["m01"] });
  for (const bad of [{ q: "m02", o: 0, n: 5 }, { q: "m02", o: 0, n: -1 }, { q: "m02", o: 0, n: 1.5 }, { q: "m02", o: 0, n: "x" }, { q: "m02", o: 0 }]) assert.equal(svc.devSetProgress(cid, bad).err, "bad_amount", JSON.stringify(bad));
  for (const bad of [{ q: "m02", o: 1, n: 1 }, { q: "m02", o: -1, n: 1 }, { q: "m02", o: 0.5, n: 1 }]) assert.equal(svc.devSetProgress(cid, bad).err, "bad_objective", JSON.stringify(bad));
  for (const bad of [{ q: "m01", o: 0, n: 0 }, { q: "m03", o: 0, n: 0 }, { q: "nope", o: 0, n: 0 }, { o: 0, n: 0 }]) assert.equal(svc.devSetProgress(cid, bad).err, "not_active", JSON.stringify(bad));
  assert.deepEqual(svc.wire(cid), { active: { m02: [0] }, done: ["m01"] }, "被拒絕的都沒有改到狀態");
  await svc.flush(p);
  assert.equal(svc.isDirty(cid), false);
  assert.deepEqual(svc.devSetProgress(cid, { q: "m02", n: 4 }), { ok: true, data: { q: "m02", o: 0, n: 4, need: 5 } });
  assert.equal(svc.isDirty(cid), true, "會寫回資料層");
  assert.deepEqual(svc.wire(cid), { active: { m02: [4] }, done: ["m01"] });
  // 還不能領（4/5）；真的打倒一隻之後才完成
  assert.equal((await svc.claim(p, { q: "m02" }, () => ctx)).err, "not_complete");
  assert.deepEqual(svc.kill(cid, "star_dew_bobo"), [{ k: "prog", q: "m02", o: 0, n: 5, need: 5, c: 1 }]);
  assert.equal((await svc.claim(p, { q: "m02" }, () => ctx)).ok, true);
});
