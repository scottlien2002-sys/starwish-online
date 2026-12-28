import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { claimQuest, findQuest, newQuestState, objectiveNeed, objectiveText, parseQuestState, questComplete, questEvent, questNpcMarks, questProgressToast, questTracker, resolveQuests, rewardText, syncQuests, validateQuests, type QuestContext, type RawQuestConfig } from "../../src/quests/questRules.ts";
import { resolveEconomy, type RawEconomy } from "../../src/economy/economyConfig.ts";
import { resolveEquipment, type RawEquipmentConfig } from "../../src/economy/equipment.ts";
import type { AffixConfig } from "../../src/config/validate.ts";
import { EXP_TABLE, MAX_LEVEL } from "../../src/core/progression.ts";
import { MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";
import { NPC_SPOTS } from "../../src/maps/village/layout.ts";

/**
 * Stage 9.6 任務系統：規則層（設計見 docs/autonomous/PLAN_9_6_QUESTS.md）。
 * 任務內容是製作端設計（quests.json 的 test 區塊）；這裡檢查規則，以及內容和現有資料（怪物、NPC、道具、裝備、經驗表）對得上。
 */
const load = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../src/config/${f}`, import.meta.url), "utf8")) as T;
const raw = load<RawQuestConfig>("quests.json");
const cfg = resolveQuests("test", raw);
const eco = resolveEconomy("test", load<RawEconomy>("economy.json"));
const equip = resolveEquipment("test", load<RawEquipmentConfig>("equipment.json"), load<AffixConfig>("affixes.json"));
// 垃圾場怪物的等級（已定案：M008～M014）；原野的在 MONSTER_DEFINITIONS
const JY_LEVEL: Record<string, number> = { junk_slime: 11, tin_soldier: 13, scrap_hound: 15, recycle_drone: 16, junk_giant: 17, scrap_mantis: 19, scrap_mech_king: 20 };
const monsterLevel = (id: string): number | undefined => MONSTER_DEFINITIONS.find((m) => m.monsterId === id)?.level ?? JY_LEVEL[id];
const known = { monsters: Object.keys(eco.goldDrops), npcs: NPC_SPOTS.map((n) => n.id), maps: ["village", "starsprout", "junkyard"], items: eco.consumables.items.map((d) => d.id), equips: equip.defs.map((d) => d.id), maxLevel: MAX_LEVEL };
const ctx = (level = 1, worn = 0, map = "village"): QuestContext => ({ level, worn, map });
const names = { monster: (id: string) => MONSTER_DEFINITIONS.find((m) => m.monsterId === id)?.name ?? id, npc: (id: string) => NPC_SPOTS.find((n) => n.id === id)?.name ?? id, map: (id: string) => (id === "junkyard" ? "星廢垃圾場" : id) };

test("設定檔：正式區塊沒有任務（未定案）；測試區塊 17 個主線，內容和現有的怪物、NPC、道具、裝備對得上", () => {
  assert.equal(resolveQuests("official", raw).quests.length, 0);
  assert.equal(cfg.quests.length, 17);
  assert.deepEqual(validateQuests(cfg, known), []);
  assert.ok(cfg.quests.every((q) => q.line === "main"));
  assert.deepEqual(cfg.quests.map((q) => q.chapter), [...Array(10).fill(1), ...Array(7).fill(2)]);
  // 改壞的設定會被抓到
  const bad = resolveQuests("test", raw);
  bad.quests[1]!.objectives = [{ type: "kill", monster: "no_such", count: 5 }];
  bad.quests[2]!.reward = { items: [{ id: "no_item", n: 1 }] };
  bad.quests[3]!.minLevel = 0;
  bad.quests[4]!.id = bad.quests[0]!.id;
  const errs = validateQuests(bad, known);
  assert.ok(errs.some((e) => e.includes("no_such")) && errs.some((e) => e.includes("no_item")) && errs.some((e) => e.includes("等級門檻")) && errs.some((e) => e.includes("重複")), errs.join("｜"));
  // resolveQuests 回傳的是複本：上面的修改沒有動到原始設定
  assert.deepEqual(validateQuests(resolveQuests("test", raw), known), []);
});

test("內容：打怪任務的等級門檻不高於怪物等級；每一種怪物（M001～M014）都有任務；目標數量 1～10", () => {
  const seen = new Set<string>();
  for (const q of cfg.quests) {
    for (const o of q.objectives) {
      if (o.type !== "kill") continue;
      const lv = monsterLevel(o.monster);
      assert.ok(lv !== undefined, `${q.id} ${o.monster} 沒有等級資料`);
      assert.ok(q.minLevel <= lv!, `${q.id}：門檻 Lv.${q.minLevel} 高於 ${o.monster} Lv.${lv}`);
      assert.ok(q.minLevel >= lv! - 2, `${q.id}：門檻 Lv.${q.minLevel} 比 ${o.monster} Lv.${lv} 低太多`);
      assert.ok(o.count >= 1 && o.count <= 10);
      seen.add(o.monster);
    }
  }
  assert.equal(seen.size, 14);
});

test("獎勵份量：任務經驗占升級所需的 25～35%（第一章 Lv.1→10、第二章 Lv.10→20）；金幣比只打怪多 25～40%", () => {
  const sum = (ch: number, k: "exp" | "gold"): number => cfg.quests.filter((q) => q.chapter === ch).reduce((s, q) => s + (q.reward[k] ?? 0), 0);
  const need1 = EXP_TABLE.slice(0, 9).reduce((a, b) => a + b, 0);
  const need2 = EXP_TABLE.slice(9).reduce((a, b) => a + b, 0);
  assert.deepEqual([need1, need2], [4170, 29050]);
  assert.deepEqual([sum(1, "exp"), sum(2, "exp")], [1240, 8500]);
  for (const [got, need] of [[sum(1, "exp"), need1], [sum(2, "exp"), need2]] as const) assert.ok(got / need >= 0.25 && got / need <= 0.35, `${got}/${need}`);
  // 只打同級怪的金幣收入（GDD §金幣的模擬）：Lv.1→10 約 2,200、Lv.10→20 約 7,600
  assert.deepEqual([sum(1, "gold"), sum(2, "gold")], [770, 2350]);
  for (const [got, income] of [[770, 2200], [2350, 7600]] as const) assert.ok(got / income >= 0.25 && got / income <= 0.4);
  // 獎勵的裝備等級不高於領獎時最低可能的等級太多：m05 給 Lv.5 上衣（門檻 5）、m10 給 Lv.10 披風（門檻 9，打完 Boss 接近 Lv.10）
  assert.equal(equip.defs.find((d) => d.id === "t1_clothes")?.level, 5);
  assert.equal(equip.defs.find((d) => d.id === "t2_back")?.level, 10);
});

test("主線照順序開放：一開始只有 m01；沒有進行中的任務不累積進度；領獎之後才接下一個", () => {
  const st = newQuestState();
  assert.deepEqual(syncQuests(cfg, st, ctx()).accepted, ["m01"]);
  assert.deepEqual(Object.keys(st.active), ["m01"]);
  // m02 還沒開放：先打的星露啵啵不算
  assert.deepEqual(questEvent(cfg, st, { type: "kill", monster: "star_dew_bobo" }), []);
  // 和別的 NPC 說話不算
  assert.deepEqual(questEvent(cfg, st, { type: "talk", npc: "smith" }), []);
  assert.deepEqual(questNpcMarks(cfg, st), ["guild"]);
  assert.equal(claimQuest(cfg, st, "m01", ctx()).ok, false);
  const ch = questEvent(cfg, st, { type: "talk", npc: "guild" });
  assert.deepEqual(ch, [{ quest: "m01", objective: 0, now: 1, need: 1, completed: true }]);
  assert.deepEqual(questNpcMarks(cfg, st), []);
  // 再說一次不會重複
  assert.deepEqual(questEvent(cfg, st, { type: "talk", npc: "guild" }), []);
  // 目標完成但還沒領：下一個還不會開放
  assert.deepEqual(syncQuests(cfg, st, ctx()).accepted, []);
  assert.equal(questTracker(cfg, st, names)[0]?.claimable, true);
  const r = claimQuest(cfg, st, "m01", ctx());
  assert.ok(r.ok);
  assert.deepEqual([r.reward.exp, r.reward.items, r.accepted], [20, [{ id: "hp_potion_s", n: 3 }], ["m02"]]);
  assert.deepEqual([st.done, Object.keys(st.active)], [["m01"], ["m02"]]);
  // 領過的不能再領
  const again = claimQuest(cfg, st, "m01", ctx());
  assert.deepEqual([again.ok, !again.ok && again.fail], [false, "not_active"]);
  assert.equal((claimQuest(cfg, st, "nope", ctx()) as { fail: string }).fail, "unknown_quest");
});

test("打怪目標：只算指定的怪物、滿了不再增加；沒完成不能領；等級門檻沒到不會接下一個", () => {
  const st = parseQuestState({ done: ["m01"], active: { m02: [0] } }, cfg);
  assert.deepEqual(questEvent(cfg, st, { type: "kill", monster: "moss_horn_beast" }), []);
  for (let i = 1; i <= 4; i++) assert.deepEqual(questEvent(cfg, st, { type: "kill", monster: "star_dew_bobo" }), [{ quest: "m02", objective: 0, now: i, need: 5, completed: false }]);
  assert.equal((claimQuest(cfg, st, "m02", ctx()) as { fail: string }).fail, "not_complete");
  assert.equal(questTracker(cfg, st, names)[0]?.text, "星露啵啵 4/5");
  assert.equal(questEvent(cfg, st, { type: "kill", monster: "star_dew_bobo" })[0]?.completed, true);
  assert.deepEqual(questEvent(cfg, st, { type: "kill", monster: "star_dew_bobo" }), []);
  assert.deepEqual(st.active.m02, [5]);
  assert.ok(claimQuest(cfg, st, "m02", ctx()).ok);
  // m03：買藥水（一次買 3 瓶也只算到 1）
  assert.deepEqual(questEvent(cfg, st, { type: "buy", count: 3 }), [{ quest: "m03", objective: 0, now: 1, need: 1, completed: true }]);
  const r3 = claimQuest(cfg, st, "m03", ctx(1));
  assert.ok(r3.ok);
  // m04 的門檻是 Lv.2：Lv.1 領完 m03 不會接；升到 Lv.2 之後同步才接
  assert.deepEqual([r3.accepted, Object.keys(st.active)], [[], []]);
  assert.deepEqual(questTracker(cfg, st, names), []);
  assert.deepEqual(syncQuests(cfg, st, ctx(2)).accepted, ["m04"]);
});

test("狀態型目標：穿著件數脫掉會退回（領獎時以現在為準）；到達地圖到過一次就算；等級目標", () => {
  const st = parseQuestState({ done: ["m01", "m02", "m03", "m04", "m05"] }, cfg);
  assert.deepEqual(syncQuests(cfg, st, ctx(5, 0)).accepted, ["m06"]);
  assert.deepEqual(st.active.m06, [0]);
  const up = syncQuests(cfg, st, ctx(5, 2));
  assert.deepEqual(up.changes, [{ quest: "m06", objective: 0, now: 1, need: 1, completed: true }]);
  // 脫掉 → 退回 → 不能領
  assert.deepEqual(syncQuests(cfg, st, ctx(5, 0)).changes, [{ quest: "m06", objective: 0, now: 0, need: 1, completed: false }]);
  // 存檔裡的進度是 1，但領獎當下身上沒有裝備 → 不能領
  st.active.m06 = [1];
  assert.equal((claimQuest(cfg, st, "m06", ctx(5, 0)) as { fail: string }).fail, "not_complete");
  assert.ok(claimQuest(cfg, st, "m06", ctx(5, 1)).ok);
  // 到達地圖：m11
  const st2 = parseQuestState({ done: cfg.quests.slice(0, 10).map((q) => q.id) }, cfg);
  assert.deepEqual(syncQuests(cfg, st2, ctx(9, 0, "starsprout")).accepted, [], "Lv.9 還不能接 m11（門檻 10）");
  assert.deepEqual(syncQuests(cfg, st2, ctx(10, 0, "starsprout")).accepted, ["m11"]);
  assert.deepEqual(st2.active.m11, [0]);
  assert.equal(syncQuests(cfg, st2, ctx(10, 0, "junkyard")).changes[0]?.completed, true);
  // 回村之後還是算到過
  assert.deepEqual(syncQuests(cfg, st2, ctx(10, 0, "village")).changes, []);
  assert.deepEqual(st2.active.m11, [1]);
  // 等級目標（目前的主線沒有用到；支線會用）
  const side = resolveQuests("test", { schemaVersion: 1, quests: [], test: { quests: [{ id: "s01", line: "side", chapter: 1, title: "成長", text: "升到 Lv.3", minLevel: 1, objectives: [{ type: "level", level: 3 }], reward: { gold: 10 } }, { id: "s02", line: "side", chapter: 1, title: "之後", text: "s01 之後", minLevel: 1, requires: "s01", objectives: [{ type: "buy", count: 2 }], reward: { gold: 10 } }] } });
  const st3 = newQuestState();
  assert.deepEqual(syncQuests(side, st3, ctx(2)).accepted, ["s01"]);
  assert.deepEqual(st3.active.s01, [2]);
  assert.equal(questComplete(findQuest(side, "s01")!, st3.active.s01), false);
  assert.equal(syncQuests(side, st3, ctx(7)).changes[0]?.completed, true);
  assert.deepEqual(st3.active.s01, [3], "不會超過需要的數量");
  const rs = claimQuest(side, st3, "s01", ctx(7));
  assert.ok(rs.ok);
  assert.deepEqual(rs.accepted, ["s02"], "支線：requires 領完才接");
  assert.deepEqual(questEvent(side, st3, { type: "buy", count: 5 }), [{ quest: "s02", objective: 0, now: 2, need: 2, completed: true }]);
});

test("兩個目標的任務（m08）：都完成才能領；追蹤文字只列還沒完成的", () => {
  const st = parseQuestState({ done: cfg.quests.slice(0, 7).map((q) => q.id) }, cfg);
  syncQuests(cfg, st, ctx(7));
  assert.deepEqual(Object.keys(st.active), ["m08"]);
  for (let i = 0; i < 6; i++) questEvent(cfg, st, { type: "kill", monster: "windfeather_fox" });
  assert.equal(questComplete(findQuest(cfg, "m08")!, st.active.m08), false);
  assert.equal(questTracker(cfg, st, names)[0]?.text, "星雲咩咩 0/6");
  let last = false;
  for (let i = 0; i < 6; i++) last = questEvent(cfg, st, { type: "kill", monster: "nebula_sheep" })[0]!.completed;
  assert.equal(last, true);
  assert.equal(questTracker(cfg, st, names)[0]?.text, "可以領取獎勵");
});

test("領獎放不下（裝備背包滿、藥水到上限）→ 不能領，任務留在可領取；放得下之後可以領", () => {
  const st = parseQuestState({ done: ["m01", "m02", "m03", "m04"], active: { m05: [1] } }, cfg);
  const full = claimQuest(cfg, st, "m05", ctx(5), (r) => (r.equip?.length ? "bag_full" : null));
  assert.deepEqual([full.ok, !full.ok && full.fail, !full.ok && full.message], [false, "bag_full", "裝備背包滿了，先清出空位再領取獎勵。"]);
  assert.deepEqual([st.active.m05, st.done.includes("m05")], [[1], false]);
  const ok = claimQuest(cfg, st, "m05", ctx(5), () => null);
  assert.ok(ok.ok);
  assert.deepEqual([ok.reward.equip, ok.accepted], [["t1_clothes"], ["m06"]]);
});

test("讀檔整理：不認識的任務、主線跳號、已完成又在進行中、進度超出範圍、型別不對 → 整理成合法的狀態", () => {
  assert.deepEqual(parseQuestState(null, cfg), { active: {}, done: [] });
  assert.deepEqual(parseQuestState("x", cfg), { active: {}, done: [] });
  const st = parseQuestState({ done: ["m01", "zzz", "m01", 5, "m03"], active: { m02: [99], m01: [1], m07: [3], zzz: [1] } }, cfg);
  // m03 跳過了 m02 → 不算；m01 已完成 → 不在進行中；m07 的前面還沒完成 → 不保留；m02 的進度 99 → 5
  assert.deepEqual(st, { active: { m02: [5] }, done: ["m01"] });
  const st2 = parseQuestState({ done: ["m01"], active: { m02: ["abc"] } }, cfg);
  assert.deepEqual(st2.active.m02, [0]);
  const st3 = parseQuestState({ done: ["m01"], active: { m02: [-4, 7, 7] } }, cfg);
  assert.deepEqual(st3.active.m02, [0], "負數 → 0；多出來的欄位不要");
  // 存檔 → 讀回一樣
  const again = parseQuestState(JSON.parse(JSON.stringify(st)), cfg);
  assert.deepEqual(again, st);
});

test("整條主線走一遍：17 個任務照順序完成，中途沒有卡住；全部領完之後沒有進行中的任務", () => {
  const st = newQuestState();
  const c = ctx(1, 0, "village");
  const order: string[] = [];
  let exp = 0;
  for (let guard = 0; guard < 100; guard++) {
    syncQuests(cfg, st, c);
    const id = Object.keys(st.active)[0];
    if (!id) {
      // 等級門檻沒到 → 模擬打怪升一級
      if (st.done.length === cfg.quests.length || c.level >= MAX_LEVEL) break;
      c.level++;
      continue;
    }
    const def = findQuest(cfg, id)!;
    for (const o of def.objectives) {
      for (let k = 0; k < objectiveNeed(o); k++) {
        if (o.type === "kill") questEvent(cfg, st, { type: "kill", monster: o.monster });
        else if (o.type === "talk") questEvent(cfg, st, { type: "talk", npc: o.npc });
        else if (o.type === "buy") questEvent(cfg, st, { type: "buy", count: 1 });
      }
      if (o.type === "wear") c.worn = o.count;
      if (o.type === "reach") c.map = o.map;
    }
    const r = claimQuest(cfg, st, id, c);
    assert.ok(r.ok, `${id} 領不到：${!r.ok && r.fail}`);
    exp += r.reward.exp ?? 0;
    order.push(id);
  }
  assert.deepEqual(order, cfg.quests.map((q) => q.id));
  assert.deepEqual([Object.keys(st.active).length, st.done.length, exp], [0, 17, 9740]);
});

test("顯示文字：目標與獎勵", () => {
  assert.equal(objectiveText({ type: "kill", monster: "star_dew_bobo", count: 5 }, 9, names), "星露啵啵 5/5");
  assert.equal(objectiveText({ type: "talk", npc: "guild" }, 0, names), "和商會掌櫃說話");
  assert.equal(objectiveText({ type: "reach", map: "junkyard" }, 0, names), "前往星廢垃圾場");
  assert.equal(objectiveText({ type: "wear", count: 1 }, 0, names), "穿上裝備 0/1");
  assert.equal(objectiveText({ type: "buy", count: 1 }, 1, names), "在星願商會買藥水 1/1");
  assert.equal(objectiveText({ type: "level", level: 5 }, 3, names), "等級 3/5");
  const item = (id: string): string => eco.consumables.items.find((d) => d.id === id)?.name ?? id;
  const eq = (id: string): string => equip.defs.find((d) => d.id === id)?.name ?? id;
  assert.equal(rewardText(findQuest(cfg, "m08")!.reward, item, eq), "經驗 250、金幣 120、小治療藥水 ×5");
  assert.match(rewardText(findQuest(cfg, "m05")!.reward, item, eq), /^經驗 40、.+上衣（未鑑定）$/);
  // 追蹤最多 2 行、主線在前
  assert.ok(questTracker(cfg, parseQuestState({ active: { m01: [0] } }, cfg), names, 2).length <= 2);
});

// ---------------------------------------------------------------- 第 2 段：單機（存檔、獎勵、商會、裝備）
import { LocalQuests, JUNKYARD_MONSTER_NAME, QUEST_NAMES, giveQuestRewardToSave, questRewardRoom, type QuestNotice } from "../../src/quests/localQuests.ts";
import { newGameSave, parseGameSave, type GameSave } from "../../src/core/gameSave.ts";
import { parseEquipState } from "../../src/economy/equipment.ts";
import { LocalEquipment } from "../../src/economy/localEquipment.ts";
import { createLocalGuildService } from "../../src/economy/localGuildService.ts";
import { PetManager } from "../../src/pets/PetManager.ts";
import { createRng } from "../../src/core/rng.ts";
import type { PetConfig } from "../../src/pets/petSystem.ts";
import { gainExp } from "../../src/core/progression.ts";
import { SPAWNS as JY_SPAWNS } from "../../src/maps/junkyard/layout.ts";

/** 和 WorldSession 相同的接法（WorldSession 需要瀏覽器，這裡用同樣的零件組起來） */
function session(save: GameSave = newGameSave("male", 100)) {
  save.equip = parseEquipState(save.equip, equip);
  save.quests = parseQuestState(save.quests, cfg);
  const notices: QuestNotice[] = [];
  const levelUps: number[] = [];
  const eq: LocalEquipment = new LocalEquipment(equip, save.equip, save.wallet, { level: () => save.character.level, weapon: () => save.character.appearance.weapon, rand: () => 0.5, changed: () => quests.sync() });
  const quests: LocalQuests = new LocalQuests(cfg, save.quests, {
    level: () => save.character.level,
    worn: () => Object.values(eq.wornDefs()).filter((x) => !!x).length,
    map: () => save.character.map,
    room: (r) => questRewardRoom(r, equip.bagSize - eq.bagCount, save.consumables, eco.consumables.rules.maxStack),
    give: (r, id) => {
      const ups = giveQuestRewardToSave(r, id, { wallet: save.wallet, consumables: save.consumables, character: save.character, addEquip: (def, source) => void eq.pickUp(def, source) });
      if (ups > 0) levelUps.push(ups);
    },
    changed: () => {},
    itemName: (id) => eco.consumables.items.find((d) => d.id === id)?.name ?? id,
    equipName: (id) => equip.defs.find((d) => d.id === id)?.name ?? id,
  });
  quests.on((n) => notices.push(n));
  const pets = new PetManager(load<PetConfig>("pets.json"), createRng(1), "preview", JSON.stringify(save.pets));
  const guild = createLocalGuildService({ save, pets, economy: eco, persist: () => {}, onPotionBought: (n) => quests.bought(n) });
  quests.sync();
  return { save, quests, eq, guild, notices, levelUps };
}

test("單機：新角色一進遊戲就接到 m01；和商會掌櫃說話 → 可領取 → 領到 3 瓶小治療藥水與經驗；接著接到 m02", () => {
  const s = session();
  assert.deepEqual(s.notices, [{ kind: "accepted", id: "m01", title: "星願商會的招呼" }]);
  assert.deepEqual(s.quests.npcMarks(), ["guild"]);
  assert.deepEqual(s.quests.tracker(), [{ id: "m01", line: "main", title: "星願商會的招呼", text: "和商會掌櫃說話", claimable: false }]);
  s.quests.talk("smith");
  assert.equal(s.quests.claimable, 0);
  s.quests.talk("guild");
  assert.deepEqual(s.notices.at(-1), { kind: "progress", id: "m01", title: "星願商會的招呼", text: "和商會掌櫃說話（完成）", completed: true });
  assert.equal(s.quests.claimable, 1);
  const v = s.quests.view();
  assert.deepEqual([v.active.length, v.active[0]!.claimable, v.active[0]!.reward, v.done, v.total], [1, true, "經驗 20、小治療藥水 ×3", 0, 17]);
  const r = s.quests.claim("m01");
  assert.deepEqual(r, { ok: true, title: "星願商會的招呼", reward: "經驗 20、小治療藥水 ×3" });
  assert.deepEqual([s.save.consumables.hp_potion_s, s.save.character.exp, s.save.character.level, s.save.wallet.balance], [3, 20, 1, 100]);
  assert.deepEqual(s.notices.slice(-2).map((n) => [n.kind, n.id]), [["claimed", "m01"], ["accepted", "m02"]]);
  assert.deepEqual(s.save.quests, { active: { m02: [0] }, done: ["m01"] }, "寫進存檔的就是這一份");
  assert.equal(s.quests.claim("m01").ok, false);
});

test("單機：打怪進度、金幣獎勵（金幣紀錄是任務獎勵、只入帳一次）；商會買藥水算進度（同一個請求重送不重複算）；等級門檻", async () => {
  const s = session();
  s.quests.talk("guild");
  s.quests.claim("m01");
  for (let i = 0; i < 5; i++) s.quests.kill("star_dew_bobo");
  assert.deepEqual(s.save.quests.active.m02, [5]);
  assert.ok(s.quests.claim("m02").ok);
  assert.equal(s.save.wallet.balance, 130);
  const led = s.save.wallet.ledger.at(-1)!;
  assert.deepEqual([led.kind, led.amount, led.requestId], ["questReward", 30, "quest:m02"]);
  // 同一個任務的金幣不會入帳兩次（錢包的 requestId）
  giveQuestRewardToSave({ gold: 30 }, "m02", { wallet: s.save.wallet, consumables: s.save.consumables, character: s.save.character, addEquip: () => {} });
  assert.equal(s.save.wallet.balance, 130);
  // m03：在商會買藥水（真正的本機商會服務）
  assert.deepEqual(Object.keys(s.save.quests.active), ["m03"]);
  const b1 = await s.guild.buyFromShop("shop:mp_potion_s", 1, "rid-quest-buy-1");
  assert.ok(b1.ok);
  assert.deepEqual(s.save.quests.active.m03, [1]);
  const n0 = s.quests.stats.progress;
  await s.guild.buyFromShop("shop:mp_potion_s", 1, "rid-quest-buy-1");
  assert.equal(s.quests.stats.progress, n0, "重送同一個請求：沒有新的進度");
  // 買寵物飼料不算
  assert.ok(s.quests.claim("m03").ok);
  assert.deepEqual([s.save.consumables.mp_potion_s, s.save.character.exp], [3, 80]);
  // Lv.1：m04（門檻 Lv.2）還沒開放；面板顯示下一個主線的門檻
  assert.deepEqual([Object.keys(s.save.quests.active), s.quests.view().next], [[], { title: "苔角獸出沒", minLevel: 2 }]);
  gainExp(s.save.character, 20);
  s.quests.sync();
  assert.deepEqual([s.save.character.level, Object.keys(s.save.quests.active)], [2, ["m04"]]);
});

test("單機：任務經驗讓角色升級 → 通知畫面、魔力回滿，並且用新的等級接下一個任務", () => {
  const save = newGameSave("male", 100);
  save.quests = { active: { m03: [1] }, done: ["m01", "m02"] };
  save.character.exp = 95;
  save.character.mp = 7;
  const s = session(save);
  const r = s.quests.claim("m03");
  assert.ok(r.ok);
  assert.deepEqual([s.save.character.level, s.save.character.exp, s.save.character.mp, s.levelUps], [2, 15, null, [1]]);
  assert.deepEqual(Object.keys(s.save.quests.active), ["m04"], "領獎前是 Lv.1，升到 Lv.2 之後 m04 馬上接到");
});

test("單機：裝備獎勵——背包滿了不能領（任務留在可領取）；清出空位後領到未鑑定的上衣；穿上算 m06 的進度、脫掉退回", () => {
  const save = newGameSave("male", 100);
  save.character.level = 5;
  save.quests = { active: { m05: [0] }, done: ["m01", "m02", "m03", "m04"] };
  const s = session(save);
  for (let i = 0; i < equip.bagSize; i++) assert.ok(s.eq.pickUp("t1_shoes", "test"));
  s.quests.talk("smith");
  const full = s.quests.claim("m05");
  assert.deepEqual([full.ok, !full.ok && full.fail], [false, "bag_full"]);
  assert.deepEqual([s.save.quests.active.m05, s.save.character.exp], [[1], 0], "沒有領到任何東西");
  s.save.equip.bag.pop();
  const ok = s.quests.claim("m05");
  assert.ok(ok.ok);
  const got = s.save.equip.bag.at(-1)!;
  assert.deepEqual([got.def, got.affix, s.save.equip.dropLog.at(-1)?.source, s.save.character.exp], ["t1_clothes", null, "quest:m05", 40]);
  assert.deepEqual(s.save.quests.active.m06, [0]);
  assert.ok(s.eq.wear(got.uid).ok);
  assert.deepEqual(s.save.quests.active.m06, [1], "穿上 → LocalEquipment 的 changed → 任務同步");
  assert.equal(s.quests.claimable, 1);
  assert.ok(s.eq.takeOff("clothes").ok);
  assert.deepEqual([s.save.quests.active.m06, s.quests.claimable], [[0], 0]);
  assert.equal(s.quests.claim("m06").ok, false);
  assert.ok(s.eq.wear(got.uid).ok);
  assert.ok(s.quests.claim("m06").ok);
  assert.equal(s.save.wallet.balance, 140);
});

test("單機：藥水到持有上限 → 不能領；存檔寫出去再讀回，進度還在；舊存檔沒有任務欄位 → 從 m01 開始", () => {
  const save = newGameSave("male", 100);
  save.consumables.hp_potion_s = 98;
  const s = session(save);
  s.quests.talk("guild");
  const r = s.quests.claim("m01");
  assert.deepEqual([r.ok, !r.ok && r.fail], [false, "stack_full"]);
  s.save.consumables.hp_potion_s = 96;
  assert.ok(s.quests.claim("m01").ok);
  assert.equal(s.save.consumables.hp_potion_s, 99);
  s.quests.kill("star_dew_bobo");
  s.quests.kill("star_dew_bobo");
  const back = parseGameSave(JSON.stringify(s.save))!;
  const s2 = session(back);
  assert.deepEqual(s2.save.quests, { active: { m02: [2] }, done: ["m01"] });
  assert.deepEqual(s2.notices, [], "讀回來沒有重新接任務");
  const old = JSON.parse(JSON.stringify(newGameSave("male", 100))) as Record<string, unknown>;
  delete old.quests;
  const s3 = session(parseGameSave(JSON.stringify(old))!);
  assert.deepEqual(s3.save.quests, { active: { m01: [0] }, done: [] });
});

test("單機：到達地圖（m11）——存檔的地圖是垃圾場時，一進遊戲的同步就完成；名稱表和垃圾場的地圖資料一致", () => {
  const save = newGameSave("male", 100);
  save.character.level = 10;
  save.character.map = "junkyard";
  save.quests = { active: {}, done: cfg.quests.slice(0, 10).map((q) => q.id) };
  const s = session(save);
  assert.deepEqual(s.save.quests.active.m11, [1]);
  assert.equal(s.quests.claimable, 1);
  assert.deepEqual(s.quests.debug().tracker, [{ id: "m11", line: "main", title: "前往星廢垃圾場", text: "可以領取獎勵", claimable: true }]);
  const jyNames = new Set(JY_SPAWNS.map((x) => x.name));
  for (const n of Object.values(JUNKYARD_MONSTER_NAME)) assert.ok(jyNames.has(n), `垃圾場的地圖資料沒有「${n}」`);
  assert.equal(Object.keys(JUNKYARD_MONSTER_NAME).length, 7);
  // 任務裡用到的每一種怪物、NPC、地圖都有中文名稱（不會把代號顯示給玩家）
  for (const q of cfg.quests) for (const o of q.objectives) assert.doesNotMatch(objectiveText(o, 0, QUEST_NAMES), /[a-z_]{3,}/, `${q.id}：${objectiveText(o, 0, QUEST_NAMES)}`);
  assert.equal(QUEST_NAMES.npc("smith"), "鐵匠");
});

test("任務進度的提示文字：整個任務完成時只出現一次「完成」（說話、到達地圖的目標文字結尾本來就有「（完成）」）", () => {
  const talk = cfg.quests.find((q) => q.objectives.some((o) => o.type === "talk"))!.objectives.find((o) => o.type === "talk")!;
  const reach = cfg.quests.find((q) => q.objectives.some((o) => o.type === "reach"))!.objectives.find((o) => o.type === "reach")!;
  const kill = cfg.quests.find((q) => q.objectives.some((o) => o.type === "kill"))!.objectives.find((o) => o.type === "kill")!;
  assert.equal(questProgressToast(objectiveText(talk, 1, QUEST_NAMES), true), "任務 和商會掌櫃說話（完成！打開選單領取獎勵）");
  assert.equal(questProgressToast(objectiveText(reach, 1, QUEST_NAMES), true), "任務 前往星廢垃圾場（完成！打開選單領取獎勵）");
  // 打怪的目標：文字不變，只在後面接上完成提示
  assert.equal(questProgressToast(objectiveText(kill, 5, QUEST_NAMES), true), "任務 星露啵啵 5/5（完成！打開選單領取獎勵）");
  assert.equal(questProgressToast(objectiveText(kill, 2, QUEST_NAMES), false), "任務 星露啵啵 2/5");
  // 有好幾個目標的任務：其中一個說話的目標完成、整個任務還沒完成 → 保留「（完成）」
  assert.equal(questProgressToast(objectiveText(talk, 1, QUEST_NAMES), false), "任務 和商會掌櫃說話（完成）");
  // 每一個任務的每一個目標：完成提示裡「完成」只出現一次
  for (const q of cfg.quests) for (const o of q.objectives) {
    const t = questProgressToast(objectiveText(o, objectiveNeed(o), QUEST_NAMES), true);
    assert.equal(t.split("完成").length - 1, 1, `${q.id}：${t}`);
  }
});
