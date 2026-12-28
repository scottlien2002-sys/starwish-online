/**
 * Stage 9.6 第 4 段 任務伺服器權威（真正的伺服器＋NetClient 機器人）。
 * 服務本身的細部案例在 tests/unit/stage96-quest-service.test.ts；資料層在 quest-store-contract.ts（記憶體版與 PostgreSQL 版同一份）。
 * 重點：指令真的接上（quest／qtalk／qclaim）、進度只由伺服器的事件增加（說話、打倒怪物、買藥水）、同時送兩次領獎只發一次、
 * 保留時間過後重新進線讀得到、功能旗標 quest、沒有帶 quest 的前端（舊前端）不會收到 quest 訊息。
 * ⚠ 任務內容與獎勵是製作端設計的測試設定（src/config/quests.json 的 test 區塊）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { NetEvent } from "../client/NetClient.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { QuestMsg } from "../shared/protocol.ts";
import { SHOP_RULES } from "../server/shop.ts";

const CF = ["junkyard", "quest"];
const sp = (srv: GameServer, b: Bot) => srv.playerOf(b.c.characterId)!;
const questMsgs = (b: Bot): QuestMsg[] => b.events.filter((e): e is Extract<NetEvent, { type: "quest" }> => e.type === "quest").map((e) => e.msg);
const potions = (b: Bot, id = "hp_potion_s"): number => (b.c.inventory?.items ?? []).filter((i) => i.defId === id).reduce((a, i) => a + i.qty, 0);
function toGuild(srv: GameServer, b: Bot): void {
  const p = sp(srv, b);
  p.state.x = Math.round((SHOP_RULES.npc.x + 0.5) * 100) / 100;
  p.state.z = Math.round(SHOP_RULES.npc.z * 100) / 100;
}

test("Stage 9.6：星芽村和商會掌櫃說話 → 伺服器記進度 → 領獎（藥水進背包、經驗、接下一個）；太遠不能說話；同時送兩次領獎只發一次；重連沿用；舊前端不會收到 quest 訊息", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "任務甲", clientFeatures: CF });
  const old = new Bot(srv, { name: "舊前端", clientFeatures: ["junkyard"] });
  try {
    await a.online();
    await old.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    assert.ok(srv.build.features.includes("quest"), "build.features 列出 quest");
    assert.ok(a.c.serverBuild?.features.includes("quest"), "welcome 帶 quest 功能");
    await a.until(() => a.c.quests !== null, 3000, "quest state after welcome");
    assert.deepEqual(a.c.quests, { active: { m01: [0] }, done: [] }, "新角色自動接下第一個主線");
    assert.deepEqual(questMsgs(a)[0]!.ev, [{ k: "acc", q: "m01" }]);
    // 讀狀態的指令（不管前端有沒有帶 quest 都可以用）
    const st = await old.c.request("quest");
    assert.deepEqual([st.ok, st.data], [true, { on: 1, q: { active: { m01: [0] }, done: [] } }]);
    // 出生在星願之泉，離商會掌櫃很遠
    const far = await a.c.request("qtalk", { npc: "guild" });
    assert.deepEqual([far.ok, far.err], [false, "too_far"]);
    const early = await a.c.request("qclaim", { q: "m01" });
    assert.deepEqual([early.ok, early.err], [false, "not_complete"], "還沒說話不能領");
    // 客戶端沒有「回報進度」的指令
    const fake = await a.c.request("qprog", { q: "m01", n: 1 });
    assert.deepEqual([fake.ok, fake.err], [false, "unknown_cmd"]);
    toGuild(srv, a);
    const n0 = questMsgs(a).length;
    const talk = await a.c.request("qtalk", { npc: "guild" });
    assert.deepEqual([talk.ok, talk.data], [true, { npc: "guild", n: 1 }]);
    await a.until(() => questMsgs(a).length > n0, 3000, "quest progress message");
    assert.deepEqual(questMsgs(a).at(-1), { t: "quest", q: { active: { m01: [1] }, done: [] }, ev: [{ k: "prog", q: "m01", o: 0, n: 1, need: 1, c: 1 }] });
    // 進度立刻寫回資料層
    const t0 = Date.now();
    let saved: unknown = null;
    while (Date.now() - t0 < 3000) {
      saved = await srv.store.getQuests(a.c.characterId);
      if (JSON.stringify(saved) === JSON.stringify({ active: { m01: [1] }, done: [] })) break;
      await sleep(20);
    }
    assert.deepEqual(saved, { active: { m01: [1] }, done: [] });
    // 同時送兩次領獎（不同的請求代號）：只發一次
    const [x, y] = await Promise.all([a.c.request("qclaim", { q: "m01" }), a.c.request("qclaim", { q: "m01" })]);
    assert.deepEqual([x, y].map((r) => r.ok).sort(), [false, true], "只成功一次");
    assert.equal([x, y].find((r) => !r.ok)!.err, "not_active");
    assert.deepEqual([x, y].find((r) => r.ok)!.data, { q: "m01", gold: 100, got: { exp: 20, gold: 0, items: [{ i: "hp_potion_s", n: 3 }], equip: [] }, lv: 1, ups: 0 });
    await a.until(() => potions(a) === 3 && a.c.quests?.done.includes("m01") === true, 3000, "3 potions in inventory, m01 done");
    assert.deepEqual(a.c.quests, { active: { m02: [0] }, done: ["m01"] });
    const p = sp(srv, a);
    assert.deepEqual([p.cs.level, p.cs.exp], [1, 20], "經驗加在伺服器的角色上");
    await a.until(() => srv.stats.progressSaved >= 1, 3000, "exp saved");
    assert.deepEqual([(await srv.store.get(a.c.characterId))!.exp, await srv.store.getQuests(a.c.characterId)], [20, { active: { m02: [0] }, done: ["m01"] }]);
    assert.deepEqual([srv.quests.stats.claims, srv.quests.stats.claimDups], [1, 0]);
    // 舊前端（hello.cf 沒有 quest）：伺服器照樣記任務，但不送 quest 訊息
    await sleep(200);
    assert.deepEqual([questMsgs(old).length, old.c.quests], [0, null]);
    // 斷線重連（保留時間內）：沿用線上的任務狀態，重連後再送一次
    const token = a.c.token!;
    const cid = a.c.characterId;
    a.stop();
    const b = new Bot(srv, { resumeToken: token, clientFeatures: CF });
    try {
      await b.online();
      assert.equal(b.c.characterId, cid);
      await b.until(() => b.c.quests !== null, 3000, "quest state after resume");
      assert.deepEqual([b.c.quests, questMsgs(b)[0]!.ev], [{ active: { m02: [0] }, done: ["m01"] }, undefined]);
    } finally {
      b.stop();
    }
  } finally {
    a.stop();
    old.stop();
    await srv.stop();
  }
});

test("Stage 9.6：保留時間過後重新進線（任務狀態從資料層讀回）→ 原野打倒 5 隻星露啵啵，每一隻伺服器加一次進度 → 在原野直接領獎（金幣 30）→ 回星芽村買藥水完成下一個任務", async () => {
  const srv = await startServer({ graceMs: 300 });
  const a = new Bot(srv, { name: "任務乙", clientFeatures: CF });
  let b: Bot | null = null;
  let c: Bot | null = null;
  try {
    await a.online();
    await a.until(() => a.c.quests !== null && (a.c.inventory?.items.length ?? 0) >= 2, 5000, "quest state");
    const cid = a.c.characterId;
    const token = a.c.token!;
    toGuild(srv, a);
    assert.equal((await a.c.request("qtalk", { npc: "guild" })).ok, true);
    assert.equal((await a.c.request("qclaim", { q: "m01" })).ok, true);
    a.stop();
    // 保留時間到：角色離開、任務狀態從記憶體拿掉
    const t0 = Date.now();
    while ((srv.playerOf(cid) || srv.quests.loaded(cid)) && Date.now() - t0 < 5000) await sleep(20);
    assert.deepEqual([!!srv.playerOf(cid), srv.quests.loaded(cid)], [false, false]);
    await sleep(100);
    b = new Bot(srv, { resumeToken: token, clientFeatures: CF, devMap: "starsprout" } as never);
    await b.online();
    await b.until(() => b!.c.quests !== null, 3000, "quest state after re-login");
    assert.deepEqual(b.c.quests, { active: { m02: [0] }, done: ["m01"] }, "重新進線讀到的是資料層的狀態");
    assert.equal(srv.roomOf(cid)!.map, "starsprout");
    const p = srv.playerOf(cid)!;
    const cb = srv.roomOf(cid)!.combat!;
    const bobos = cb.monsters.filter((x) => x.ctl.instance.definition.monsterId === "star_dew_bobo");
    assert.ok(bobos.length >= 5, `原野有 ${bobos.length} 隻星露啵啵`);
    // 別的怪不算
    const other = cb.monsters.find((x) => x.ctl.instance.definition.monsterId === "moss_horn_beast")!;
    const kill = async (m: (typeof bobos)[number]): Promise<void> => {
      const inst = m.ctl.instance;
      inst.currentHp = 1;
      const t = Date.now();
      // 打到倒下為止（有 5% 未命中）
      while (inst.isAlive && Date.now() - t < 15000) {
        p.state.x = Math.round((inst.currentPosition.x + 1.0) * 100) / 100;
        p.state.z = Math.round(inst.currentPosition.z * 100) / 100;
        p.cs.hp = p.cs.maxHp;
        await b!.c.request("atk", { t: m.nid });
        await sleep(350);
      }
      assert.equal(inst.isAlive, false, "怪物倒下");
    };
    await kill(other);
    await sleep(100);
    assert.deepEqual(b.c.quests, { active: { m02: [0] }, done: ["m01"] }, "打倒苔角獸不算星露啵啵的進度");
    for (let i = 1; i <= 5; i++) {
      await kill(bobos[i - 1]!);
      await b.until(() => b!.c.quests?.active.m02?.[0] === i, 3000, `m02 progress ${i}/5`);
    }
    assert.deepEqual(questMsgs(b).at(-1)!.ev, [{ k: "prog", q: "m02", o: 0, n: 5, need: 5, c: 1 }]);
    // 站遠一點（不會自動撿到地上的金幣），在原野直接領獎
    p.state.x = Math.round((p.state.x + 40) * 100) / 100;
    await sleep(300);
    const gold0 = (await srv.store.get(cid))!.gold;
    const lv0 = p.cs.level;
    const [x, y] = await Promise.all([b.c.request("qclaim", { q: "m02" }), b.c.request("qclaim", { q: "m02" })]);
    assert.deepEqual([x, y].map((r) => r.ok).sort(), [false, true], "同時送兩次只成功一次");
    const ok = [x, y].find((r) => r.ok)!.data as { gold: number; got: { exp: number; gold: number }; lv: number };
    assert.deepEqual([ok.gold, ok.got.exp, ok.got.gold], [gold0 + 30, 40, 30]);
    assert.ok(ok.lv >= lv0);
    assert.equal((await srv.store.get(cid))!.gold, gold0 + 30, "金幣只加一次");
    await b.until(() => b!.c.quests?.done.includes("m02") === true && b!.c.inventory?.gold === gold0 + 30, 3000, "m02 done, gold in inventory message");
    assert.deepEqual(b.c.quests, { active: { m03: [0] }, done: ["m01", "m02"] });
    b.stop();
    // 再等保留時間過去，回星芽村：買 1 瓶藥水 → m03 完成（重送同一個購買不會多算）
    const t1 = Date.now();
    while ((srv.playerOf(cid) || srv.quests.loaded(cid)) && Date.now() - t1 < 5000) await sleep(20);
    await sleep(100);
    c = new Bot(srv, { resumeToken: token, clientFeatures: CF, devMap: "village" } as never);
    await c.online();
    await c.until(() => c!.c.quests !== null, 3000, "quest state in village");
    assert.equal(srv.roomOf(cid)!.map, "village");
    toGuild(srv, c);
    const buy = await c.c.request("buy", { o: "shop:hp_potion_s", n: 1 });
    assert.equal(buy.ok, true, JSON.stringify(buy));
    await c.until(() => c!.c.quests?.active.m03?.[0] === 1, 3000, "m03 progress");
    assert.deepEqual(questMsgs(c).at(-1)!.ev, [{ k: "prog", q: "m03", o: 0, n: 1, need: 1, c: 1 }]);
    const c3 = await c.c.request("qclaim", { q: "m03" });
    assert.equal(c3.ok, true, JSON.stringify(c3));
    await c.until(() => potions(c!, "mp_potion_s") === 2, 3000, "2 mana potions from m03");
    assert.deepEqual([srv.quests.stats.claims, srv.quests.stats.claimDups, srv.quests.stats.saveFailed], [3, 0, 0]);
  } finally {
    a.stop();
    b?.stop();
    c?.stop();
    await srv.stop();
  }
});

test("Stage 9.6 補測：E2E 測試掛鉤 dev_quest——正式設定回 unknown_cmd；測試設定只能改進行中任務的進度（不能直接完成），改完推送任務狀態", async () => {
  const off = await startServer();
  const a = new Bot(off, { name: "掛鉤關", clientFeatures: CF });
  try {
    await a.online();
    await a.until(() => a.c.quests !== null, 3000, "quest state");
    const r = await a.c.request("dev_quest", { q: "m01", o: 0, n: 0 });
    assert.deepEqual([r.ok, r.err], [false, "unknown_cmd"], "沒有開 MP_E2E_HOOKS 的伺服器沒有 dev_quest");
  } finally {
    a.stop();
    await off.stop();
  }
  const on = await startServer({ e2eHooks: true });
  const b = new Bot(on, { name: "掛鉤開", clientFeatures: CF });
  try {
    await b.online();
    await b.until(() => b.c.quests !== null && (b.c.inventory?.items.length ?? 0) >= 2, 5000, "quest state");
    assert.equal((await b.c.request("dev_quest", { q: "m01", o: 0, n: 1 })).err, "bad_amount", "不能直接設成完成");
    assert.equal((await b.c.request("dev_quest", { q: "m02", o: 0, n: 4 })).err, "not_active", "還沒接的任務不能改");
    toGuild(on, b);
    assert.equal((await b.c.request("qtalk", { npc: "guild" })).ok, true);
    assert.equal((await b.c.request("qclaim", { q: "m01" })).ok, true);
    await b.until(() => b.c.quests?.active.m02?.[0] === 0, 3000, "m02 accepted");
    const n0 = questMsgs(b).length;
    const r = await b.c.request("dev_quest", { q: "m02", o: 0, n: 4 });
    assert.deepEqual([r.ok, r.data], [true, { q: "m02", o: 0, n: 4, need: 5 }]);
    await b.until(() => questMsgs(b).length > n0, 3000, "quest message after dev_quest");
    assert.deepEqual(questMsgs(b).at(-1), { t: "quest", q: { active: { m02: [4] }, done: ["m01"] } }, "推送新的狀態，沒有進度事件（不會跳提示）");
    assert.equal((await b.c.request("qclaim", { q: "m02" })).err, "not_complete", "4/5 還不能領");
  } finally {
    b.stop();
    await on.stop();
  }
});
