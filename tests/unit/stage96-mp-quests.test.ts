import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryStore } from "../../multiplayer/server/persistence/Store.ts";
import { QuestService, type QuestNote, type QuestPlayer } from "../../multiplayer/server/quest.ts";
import { MpQuests, MP_QUEST_FAIL_TEXT, type MpQuestPort } from "../../src/quests/mpQuests.ts";
import type { QuestNotice } from "../../src/quests/localQuests.ts";
import { QUEST_FAIL_TEXT, resolveQuests, type QuestContext, type RawQuestConfig } from "../../src/quests/questRules.ts";
import { NPC_SPOTS } from "../../src/maps/village/layout.ts";
import { CLIENT_FEATURES } from "../../multiplayer/client/NetClient.ts";

/**
 * Stage 9.6 第 5 段：多人模式前端的任務（MpQuests）。這裡把真正的伺服器任務服務（QuestService＋記憶體資料層）接在它後面，
 * 不經過網路——檢查兩邊的指令、通知、任務狀態對得起來。真正的伺服器＋瀏覽器在三地圖多人 E2E（CI）。
 */
const raw = JSON.parse(readFileSync(new URL("../../src/config/quests.json", import.meta.url), "utf8")) as RawQuestConfig;
const CFG = resolveQuests("test", raw);
const GUILD = NPC_SPOTS.find((n) => n.id === "guild")!;
const NAMES: Record<string, string> = { hp_potion_s: "小治療藥水", mp_potion_s: "小魔力藥水", t1_clothes: "見習上衣" };
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

async function setup(o: { supported?: boolean; maxStack?: number } = {}) {
  const store = new MemoryStore("test");
  const { character } = await store.createGuest("多人任務", "male", { hair: "hair01", hairColor: null, weapon: "sword" }, 0);
  const cid = character.id;
  const p: QuestPlayer = { characterId: cid, lockEpoch: await store.acquireLock(cid), x: GUILD.x + 0.5, z: GUILD.z, down: false, cs: { gold: 0, statsDirty: false } };
  const ctx: QuestContext = { level: 1, worn: 0, map: "village" };
  const svc = new QuestService(store, CFG, { maxStack: o.maxStack ?? 99, bagMax: 40 });
  await svc.load(cid);
  let state: unknown = null;
  const sent: { kind: string; payload: unknown; id?: string }[] = [];
  const notices: QuestNotice[] = [];
  const net = { delay: null as Promise<void> | null };
  const push = (ev: readonly QuestNote[]): void => {
    state = svc.wire(cid);
    mq.onServer({ q: state, ...(ev.length ? { ev } : {}) });
  };
  const port: MpQuestPort = {
    supported: o.supported !== false,
    state: () => state,
    level: () => ctx.level,
    itemName: (id) => NAMES[id] ?? id,
    equipName: (id) => NAMES[id] ?? id,
    request: async (kind, payload, id) => {
      sent.push({ kind, payload, ...(id ? { id } : {}) });
      if (net.delay) await net.delay;
      const o2 = payload as Record<string, unknown>;
      if (kind === "qtalk") {
        const r = svc.talk(p, ctx.map, o2);
        if (r.notes?.length) push(r.notes);
        return { ok: r.ok, ...(r.data !== undefined ? { data: r.data } : {}), ...(r.err ? { err: r.err } : {}) };
      }
      const r = await svc.claim(p, o2, () => ctx);
      if (r.ok) push(r.notes ?? []);
      return { ok: r.ok, ...(r.data !== undefined ? { data: r.data } : {}), ...(r.err ? { err: r.err } : {}) };
    },
  };
  const mq = new MpQuests(CFG, port);
  mq.on((n) => notices.push(n));
  return { store, cid, p, ctx, svc, mq, sent, notices, push, net, login: () => push(svc.sync(cid, ctx)) };
}

test("前端宣告支援 quest（hello.cf）；伺服器沒有任務功能（舊伺服器）→ 多人模式沒有任務、不送任何指令", async () => {
  assert.ok(CLIENT_FEATURES.includes("quest") && CLIENT_FEATURES.includes("junkyard"));
  const { mq, sent, notices, login } = await setup({ supported: false });
  login();
  mq.talk("guild");
  const r = mq.claim("m01");
  assert.deepEqual([mq.enabled, r.ok, !r.ok && r.fail, sent.length, notices.length], [false, false, "quest_off", 0, 0]);
});

test("進線收到任務狀態 → 追蹤、面板、NPC 記號和單機相同；和 NPC 說話送 qtalk（沒有任務要找的 NPC 不送）；進度通知來自伺服器", async () => {
  const { mq, sent, notices, login } = await setup();
  assert.deepEqual([mq.enabled, mq.view().active.length, mq.tracker(), mq.claimable], [true, 0, [], 0], "還沒收到狀態：空的");
  login();
  assert.deepEqual(notices, [{ kind: "accepted", id: "m01", title: "星願商會的招呼" }]);
  assert.deepEqual(mq.tracker(1), [{ id: "m01", line: "main", title: "星願商會的招呼", text: "和商會掌櫃說話", claimable: false }]);
  assert.deepEqual([mq.npcMarks(), mq.view().total, mq.view().active[0]!.reward], [["guild"], 17, "經驗 20、小治療藥水 ×3"]);
  // 這三個在多人模式不做事（進度由伺服器記）
  mq.kill("star_dew_bobo");
  mq.bought(3);
  mq.sync();
  mq.talk("smith");
  assert.equal(sent.length, 0, "沒有任務要找鐵匠 → 不送");
  const sig0 = mq.signature();
  mq.talk("guild");
  await tick();
  assert.deepEqual(sent, [{ kind: "qtalk", payload: { npc: "guild" } }]);
  assert.deepEqual(notices.at(-1), { kind: "progress", id: "m01", title: "星願商會的招呼", text: "和商會掌櫃說話（完成）", completed: true });
  assert.deepEqual([mq.claimable, mq.npcMarks(), mq.tracker(1)[0]!.claimable, mq.signature() !== sig0], [1, [], true, true]);
  mq.talk("guild");
  await tick();
  assert.equal(sent.length, 1, "已經說過話 → 不再送");
});

test("領獎：先回「領取中」、那個任務暫時不能再按；伺服器回覆後發 claimed 通知、狀態換成下一個任務；重複按不會送第二次", async () => {
  const { mq, sent, notices, login, net, store, cid } = await setup();
  login();
  mq.talk("guild");
  await tick();
  assert.deepEqual([mq.claim("zzz"), mq.claim("m02")].map((r) => !r.ok && r.fail), ["unknown_quest", "not_active"]);
  let release!: () => void;
  net.delay = new Promise<void>((r) => (release = r));
  const r1 = mq.claim("m01");
  assert.deepEqual(r1, { ok: false, fail: "pending", message: MP_QUEST_FAIL_TEXT.pending });
  assert.deepEqual([mq.claimable, mq.view().active[0]!.claimable, mq.tracker(1)[0]!.text, mq.debug().pending], [0, false, "領取中…", ["m01"]]);
  const r2 = mq.claim("m01");
  assert.deepEqual([!r2.ok && r2.fail, sent.filter((s) => s.kind === "qclaim").length], ["pending", 1], "等回覆的時候再按不會送第二次");
  release();
  net.delay = null;
  await tick();
  await tick();
  assert.deepEqual(notices.slice(-2), [{ kind: "accepted", id: "m02", title: "第一場戰鬥" }, { kind: "claimed", id: "m01", title: "星願商會的招呼", reward: "經驗 20、小治療藥水 ×3" }]);
  assert.deepEqual([mq.debug().pending, mq.view().done, mq.view().active.map((a) => a.id), mq.tracker(1)[0]!.text], [[], 1, ["m02"], "星露啵啵 0/5"]);
  assert.equal((await store.listItems(cid)).filter((i) => i.defId === "hp_potion_s").reduce((a, i) => a + i.qty, 0), 3, "伺服器真的發了藥水");
  assert.deepEqual([mq.stats.claimsSent, mq.stats.claimed, mq.stats.claimFails], [1, 1, 0]);
  // 目標沒完成：本機就擋掉，不送
  const early = mq.claim("m02");
  assert.deepEqual([!early.ok && early.fail, !early.ok && early.message, sent.filter((s) => s.kind === "qclaim").length], ["not_complete", QUEST_FAIL_TEXT.not_complete, 1]);
});

test("伺服器拒絕（藥水到持有上限）→ failed 通知帶原因、任務回到可以領取；騰出空位之後領得到", async () => {
  const { mq, notices, login, store, cid } = await setup({ maxStack: 4 });
  login();
  mq.talk("guild");
  await tick();
  await store.buyItem(cid, "seed-potion-01", "hp_potion_s", 2, 0, 99);
  mq.claim("m01");
  await tick();
  await tick();
  assert.deepEqual(notices.at(-1), { kind: "failed", id: "m01", title: "星願商會的招呼", message: QUEST_FAIL_TEXT.stack_full });
  assert.deepEqual([mq.claimable, mq.stats.claimFails, mq.debug().pending], [1, 1, []]);
  await store.useItem(cid, "seed-use-0001", "hp_potion_s");
  mq.claim("m01");
  await tick();
  await tick();
  assert.equal(notices.at(-1)!.kind, "claimed");
});

test("逾時：用同一個請求編號再送一次；伺服器送來不認識的任務代號不會顯示；同一份狀態只整理一次", async () => {
  let state: unknown = { active: { m01: [1], zz_unknown: [3] }, done: ["nope"] };
  const calls: { kind: string; id?: string }[] = [];
  const notices: QuestNotice[] = [];
  const mq = new MpQuests(CFG, {
    supported: true,
    state: () => state,
    level: () => 1,
    itemName: (id) => id,
    equipName: (id) => id,
    request: async (kind, _p, id) => {
      calls.push({ kind, ...(id ? { id } : {}) });
      return calls.length === 1 ? { ok: false, err: "timeout", id: "req-0001" } : { ok: false, err: "weird_reason" };
    },
  });
  mq.on((n) => notices.push(n));
  assert.deepEqual([mq.view().active.map((a) => a.id), mq.view().done, mq.claimable], [["m01"], 0, 1]);
  assert.equal(mq.state, mq.state, "同一份訊息回同一個整理結果");
  mq.claim("m01");
  await tick();
  await tick();
  assert.deepEqual(calls, [{ kind: "qclaim" }, { kind: "qclaim", id: "req-0001" }]);
  assert.deepEqual(notices, [{ kind: "failed", id: "m01", title: "星願商會的招呼", message: "領取失敗（weird_reason）" }]);
  state = { active: { m02: [2] }, done: ["m01"] };
  assert.deepEqual([mq.view().active.map((a) => a.id), mq.tracker(1)[0]!.text], [["m02"], "星露啵啵 2/5"]);
  // 通知裡不認識的任務、不存在的目標：略過
  mq.onServer({ q: state, ev: [{ k: "acc", q: "zz_unknown" }, { k: "prog", q: "m02", o: 9, n: 1, need: 1 }, { k: "prog", q: "m02", o: 0, n: 3, need: 5 }] });
  assert.deepEqual(notices.at(-1), { kind: "progress", id: "m02", title: "第一場戰鬥", text: "星露啵啵 3/5", completed: false });
  assert.equal(notices.length, 2);
});
