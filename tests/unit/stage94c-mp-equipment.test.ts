/**
 * Stage 9.4c 前端的多人裝備層（src/economy/mpEquipment.ts）：伺服器背包訊息 → 畫面資料的整理規則（不需要伺服器）。
 * 接真正伺服器的流程在 multiplayer/tests/equip-client.test.ts。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveEquipment, type RawEquipmentConfig } from "../../src/economy/equipment.ts";
import type { AffixConfig } from "../../src/config/validate.ts";
import { MpEquipment, mpEquipRequestId, MP_EQUIP_FAIL_TEXT, type MpEquipInventory, type MpEquipPort } from "../../src/economy/mpEquipment.ts";
import { LocalEquipment } from "../../src/economy/localEquipment.ts";
import { newEquipState } from "../../src/economy/equipment.ts";
import { settle } from "../../src/economy/equipUi.ts";

const json = <T>(p: string): T => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), "utf8")) as T;
const cfg = resolveEquipment("test", json<RawEquipmentConfig>("src/config/equipment.json"), json<AffixConfig>("src/config/affixes.json"));

function make(inv: MpEquipInventory | null, o: Partial<MpEquipPort> & { sent?: unknown[] } = {}): { eq: MpEquipment; sent: { kind: string; payload: unknown; rid?: string }[]; set(i: MpEquipInventory | null): void } {
  const sent: { kind: string; payload: unknown; rid?: string }[] = [];
  let cur = inv;
  const eq = new MpEquipment(cfg, {
    supported: true,
    inventory: () => cur,
    level: () => 5,
    weapon: () => "sword",
    request: async (kind, payload, rid) => {
      sent.push({ kind, payload, rid });
      return { ok: true, data: {}, id: rid ?? "auto" };
    },
    ...o,
  });
  return { eq, sent, set: (i) => (cur = i) };
}
const item = (uid: string, defId: string, x: Partial<MpEquipInventory["items"][number]> = {}): MpEquipInventory["items"][number] => ({ uid, defId, location: "bag", version: 1, eq: 1, ...x });

test("伺服器背包 → 裝備畫面：只算背包裡認得的裝備；穿在對的欄位才算穿著；詞條不合法當成未鑑定", () => {
  const inv: MpEquipInventory = {
    gold: 300,
    equipment: { weapon: "w1", clothes: "c1", shoes: "c2", pants: "gone" },
    items: [
      item("w1", "t1_weapon_sword", { a: { stat: "critRate", value: 10 } }),
      item("c1", "t1_clothes", { a: { stat: "defense", value: 9999 } }), // 數值不在表內 → 未鑑定
      item("c2", "t1_clothes"), // 裝備欄 shoes 指到一件衣服 → 不算穿著，留在背包
      item("s1", "t1_shoes", { location: "storage" }), // 倉庫裡的不算
      item("x1", "t9_unknown"), // 不認得的種類
      { uid: "p1", defId: "potion_small", location: "bag", version: 1 }, // 一般道具
      { uid: "tw", defId: "test_sword", location: "bag", version: 1 }, // 起始的測試武器（不是裝備）
    ],
  };
  const { eq } = make(inv);
  assert.deepEqual(eq.bag().map((x) => x.uid), ["c2"]);
  assert.deepEqual(eq.worn().filter((w) => w.item).map((w) => [w.slot, w.item!.uid, w.item!.appraised]), [["weapon", "w1", true], ["clothes", "c1", false]]);
  assert.deepEqual([eq.bagCount, eq.bagFull], [1, false]);
  const b = eq.bonus();
  assert.deepEqual([b.critRate, b.defensePct, b.attack > 0, b.defense > 0], [10, 0, true, true], "暴擊詞條生效；不合法的防禦詞條沒有加成");
  // 同一份資料用單機的那一層整理，文字與加成相同（兩邊用同一組函式）
  const st = newEquipState();
  st.worn.weapon = { uid: "w1", def: "t1_weapon_sword", affix: { stat: "critRate", value: 10 }, plus: 0 };
  st.worn.clothes = { uid: "c1", def: "t1_clothes", affix: null, plus: 0 };
  st.bag.push({ uid: "c2", def: "t1_clothes", affix: null, plus: 0 });
  const local = new LocalEquipment(cfg, st, { balance: 300, seq: 0, ledger: [], done: {} } as never, { level: () => 5, weapon: () => "sword", rand: () => 0, changed: () => {} });
  assert.deepEqual(eq.bonus(), local.bonus());
  assert.deepEqual(eq.bag(), local.bag());
  assert.deepEqual(eq.worn(), local.worn());
});

test("還沒收到背包（剛連線）→ 空的；背包訊息換新才重算；摘要跟著金幣、等級、詞條改變", () => {
  const m = make(null);
  assert.deepEqual([m.eq.bagCount, m.eq.worn().every((w) => !w.item), m.eq.bonus().attack], [0, true, 0]);
  const inv1: MpEquipInventory = { gold: 100, equipment: {}, items: [item("a", "t1_shoes")] };
  m.set(inv1);
  assert.equal(m.eq.state(), m.eq.state(), "同一個背包訊息不重算");
  const s1 = JSON.stringify(m.eq.signature());
  m.set({ ...inv1, gold: 90 });
  const s2 = JSON.stringify(m.eq.signature());
  m.set({ gold: 90, equipment: {}, items: [item("a", "t1_shoes", { a: { stat: "defense", value: 5 } })] });
  const s3 = JSON.stringify(m.eq.signature());
  assert.equal(new Set([s1, s2, s3]).size, 3);
});

test("商品清單＝伺服器目錄的規則：有價格的、自己武器種類的武器＋防具；說明不帶「未鑑定」", () => {
  const sword = make(null).eq.offers();
  const staff = make(null, { weapon: () => "staff" }).eq.offers();
  assert.equal(sword.length, 28);
  assert.ok(sword.some((o) => o.def === "t1_weapon_sword") && !sword.some((o) => o.def.includes("staff")));
  assert.ok(staff.some((o) => o.def === "t1_weapon_staff") && !staff.some((o) => o.def.includes("sword")));
  assert.ok(sword.every((o) => o.price !== null && !o.text.includes("未鑑定")));
});

test("操作 → 伺服器指令：只送種類／uid／欄位；請求編號換成伺服器接受的格式；逾時用同一個編號再送一次", async () => {
  const m = make({ gold: 500, equipment: { shoes: "s" }, items: [item("a", "t1_clothes"), item("s", "t1_shoes")] });
  await m.eq.buy("t1_shoes", "smith:buy:lz3k:7");
  await m.eq.appraise("a", "smith:appraise:lz3k:8");
  await m.eq.sell("a", "smith:sell:lz3k:9");
  await m.eq.wear("a");
  await m.eq.takeOff("shoes");
  assert.deepEqual(m.sent.map((x) => [x.kind, x.payload]), [["eqbuy", { d: "t1_shoes" }], ["eqappr", { u: "a" }], ["eqsell", { u: "a" }], ["eqwear", { u: "a" }], ["eqoff", { s: "shoes" }]]);
  for (const x of m.sent.slice(0, 3)) assert.match(x.rid!, /^[A-Za-z0-9_-]{4,56}$/);
  assert.equal(mpEquipRequestId("smith:buy:lz3k:7"), m.sent[0]!.rid);
  assert.match(mpEquipRequestId(":"), /^[A-Za-z0-9_-]{8,56}$/);
  assert.match(mpEquipRequestId("x".repeat(200)), /^[A-Za-z0-9_-]{4,56}$/);
  // 逾時 → 同一個編號再送一次
  const calls: (string | undefined)[] = [];
  const t = make(null, {
    request: async (_k, _p, rid) => {
      calls.push(rid);
      return calls.length === 1 ? { ok: false, err: "timeout", id: rid } : { ok: true, data: { cost: 80 }, id: rid };
    },
  });
  assert.deepEqual(await t.eq.buy("t1_clothes", "smith:buy:z:1"), { ok: true, cost: 80 });
  assert.deepEqual([calls.length, calls[0], calls[0] === calls[1]], [2, mpEquipRequestId("smith:buy:z:1"), true]);
});

test("失敗：伺服器的原因 → 文字；等級不足與武器種類不同在前端先擋（不送指令）；伺服器沒有裝備功能不送指令", async () => {
  const m = make({ gold: 0, equipment: {}, items: [item("hi", "t2_clothes"), item("st", "t1_weapon_staff")] }, { request: async () => ({ ok: false, err: "not_enough_gold" }) });
  assert.deepEqual(await m.eq.buy("t1_shoes", "smith:buy:1"), { ok: false, fail: "not_enough_gold", message: "金幣不足。" });
  assert.deepEqual(await m.eq.wear("hi"), { ok: false, fail: "level_low", message: MP_EQUIP_FAIL_TEXT.level_low });
  assert.deepEqual(await m.eq.wear("st"), { ok: false, fail: "wrong_weapon", message: MP_EQUIP_FAIL_TEXT.wrong_weapon });
  const odd = make(null, { request: async () => ({ ok: false, err: "something_new" }) });
  assert.deepEqual(await odd.eq.sell("x", "smith:sell:1"), { ok: false, fail: "something_new", message: "操作失敗（something_new）。" });
  let n = 0;
  const old = make(null, { supported: false, request: async () => (n++, { ok: true }) });
  assert.deepEqual(await old.eq.buy("t1_shoes", "smith:buy:2"), { ok: false, fail: "unsupported", message: MP_EQUIP_FAIL_TEXT.unsupported });
  assert.equal(n, 0);
});

test("settle：立刻有的結果同步處理（單機的行為不變），Promise 等完再處理", async () => {
  let got = 0;
  assert.equal(settle(2, (v) => ((got = v), v * 2)), 4);
  assert.equal(got, 2);
  const p = settle(Promise.resolve(3), (v) => v * 2);
  assert.ok(p instanceof Promise);
  assert.equal(await p, 6);
});
