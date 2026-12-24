/**
 * Stage 9.4c 前端的多人裝備層（src/economy/mpEquipment.ts：鐵匠鋪視窗與背包選單在多人模式用的那一層）接真正的伺服器。
 * 這裡沒有瀏覽器畫面：驗證的是「伺服器的背包訊息 → 畫面用的資料」與「畫面的操作 → 伺服器指令 → 結果與文字」。
 * 另外驗證功能旗標（equip、rest）與其他玩家看到坐下的人（玩家狀態的動畫代碼 ANIM.Sit）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { GameServer } from "../server/GameServer.ts";
import { EQUIP_SHOP_RULES } from "../server/equip.ts";
import { ANIM } from "../shared/protocol.ts";
import { loadCombatData } from "../server/combat/data.ts";
import { MpEquipment, MP_EQUIP_FAIL_TEXT } from "../../src/economy/mpEquipment.ts";
import { applyEquipment } from "../../src/economy/equipment.ts";
import { baseStatsForLevel } from "../../src/game/fieldRules.ts";

const sp = (srv: GameServer, b: Bot) => srv.playerOf(b.c.characterId)!;
function toSmith(srv: GameServer, b: Bot): void {
  const p = sp(srv, b);
  p.state.x = Math.round((EQUIP_SHOP_RULES.npc.x + 0.5) * 100) / 100;
  p.state.z = Math.round(EQUIP_SHOP_RULES.npc.z * 100) / 100;
}
/** 和 WorldSession.mpEquip 相同的接法 */
function layer(b: Bot, cfg: MpEquipment["cfg"]): MpEquipment {
  return new MpEquipment(cfg, {
    get supported() {
      return b.c.serverBuild?.features?.includes("equip") ?? false;
    },
    inventory: () => b.c.inventory,
    level: () => b.c.self?.level ?? 1,
    weapon: () => b.c.appearance.weapon,
    request: (kind, payload, rid) => b.c.request(kind, payload, rid),
  });
}

test("Stage 9.4c 前端裝備層接真正的伺服器：買 → 背包 → 鑑定 → 穿上 → 能力 → 脫下 → 賣；失敗原因的文字；重複的請求編號只成交一次", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "前端裝備" });
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2 && !!a.c.self, 5000, "starter kit");
    assert.deepEqual([srv.build.features.includes("equip"), srv.build.features.includes("rest")], [true, true], "功能旗標");
    assert.equal((await srv.store.changeGold(a.c.characterId, "eqcl-seed-0001", 400, "test_seed")).ok, true);
    await a.c.request("inv");
    const eq = layer(a, loadCombatData().equip);
    assert.deepEqual([eq.remote, eq.bagCount, eq.bagFull, eq.worn().every((w) => w.item === null)], [true, 0, false, true], "起始：沒有裝備（起始的測試武器不是裝備）");
    assert.ok(eq.offers().some((o) => o.def === "t1_weapon_sword" && o.price === 150) && eq.offers().every((o) => !o.def.includes("staff")), "商品＝自己武器種類的武器＋防具");
    // 太遠（出生在星願之泉）
    const far = await eq.buy("t1_clothes", "smith:buy:far:1");
    assert.deepEqual(far, { ok: false, fail: "too_far", message: MP_EQUIP_FAIL_TEXT.too_far });
    toSmith(srv, a);
    // 畫面的請求編號含冒號 → 換成伺服器接受的格式；同一個編號送兩次只成交一次
    const b1 = await eq.buy("t1_clothes", "smith:buy:abc:1");
    const b2 = await eq.buy("t1_clothes", "smith:buy:abc:1");
    assert.deepEqual([b1, b2], [{ ok: true, cost: 80 }, { ok: true, cost: 80 }]);
    await sleep(150);
    assert.deepEqual([eq.bagCount, (await srv.store.get(a.c.characterId))!.gold], [1, 420], "只買到一件、只扣一次");
    const it = eq.bag()[0]!;
    assert.deepEqual([it.def, it.appraised, it.worn, it.wearFail, it.appraiseCost, it.sellPrice], ["t1_clothes", false, false, "level_low", 20, 24], "背包畫面資料");
    assert.match(it.text, /Lv\.5　防禦 \+4　未鑑定$/);
    // 等級不足：前端先擋，原因和伺服器相同
    assert.deepEqual(await eq.wear(it.uid), { ok: false, fail: "level_low", message: MP_EQUIP_FAIL_TEXT.level_low });
    // 鑑定：詞條由伺服器決定；回來的文字和背包裡的一致
    const ap = await eq.appraise(it.uid, "smith:appraise:abc:2");
    assert.equal(ap.ok, true);
    const after = eq.bag()[0]!;
    assert.deepEqual([after.appraised, after.appraiseCost, ap.ok && ap.text === after.text, ap.ok && ap.cost], [true, null, true, 20]);
    const twice = await eq.appraise(it.uid, "smith:appraise:abc:3");
    assert.deepEqual([twice.ok, !twice.ok && twice.fail, !twice.ok && twice.message], [false, "already_appraised", MP_EQUIP_FAIL_TEXT.already_appraised]);
    // 升到 Lv.5 → 可以穿
    const p = sp(srv, a);
    p.cs.level = 5;
    p.cs.statsDirty = true;
    await a.until(() => a.c.self?.level === 5, 3000, "client sees Lv.5");
    assert.equal(eq.bag()[0]!.wearFail, null);
    const sigBefore = JSON.stringify(eq.signature());
    assert.deepEqual(await eq.wear(it.uid), { ok: true });
    await a.until(() => eq.bagCount === 0, 3000, "worn item leaves the bag view");
    const worn = eq.worn().find((w) => w.slot === "clothes")!;
    assert.deepEqual([worn.item?.uid, worn.item?.worn, worn.item?.sellPrice, worn.label], [it.uid, true, null, "衣服"]);
    assert.notEqual(JSON.stringify(eq.signature()), sigBefore, "穿上後摘要改變（背包選單會重畫）");
    // 前端算的加成＝伺服器戰鬥用的加成
    assert.deepEqual(eq.bonus(), srv.equipSvc.cachedBonus(a.c.characterId));
    const mine = applyEquipment(baseStatsForLevel(5), eq.bonus());
    await a.until(() => a.c.self?.maxHp === mine.maxHp, 3000, "server max HP matches the front-end stats");
    // 穿在身上的不能賣（伺服器擋）；脫下後賣出
    const sw = await eq.sell(it.uid, "smith:sell:abc:4");
    assert.deepEqual(sw, { ok: false, fail: "worn", message: MP_EQUIP_FAIL_TEXT.worn });
    assert.deepEqual(await eq.takeOff("clothes"), { ok: true });
    await a.until(() => eq.bagCount === 1, 3000, "back in the bag");
    const gold0 = (await srv.store.get(a.c.characterId))!.gold;
    assert.deepEqual(await eq.sell(it.uid, "smith:sell:abc:5"), { ok: true, paid: 24 });
    await a.until(() => eq.bagCount === 0, 3000, "sold");
    assert.equal((await srv.store.get(a.c.characterId))!.gold, gold0 + 24);
    const none = await eq.takeOff("clothes");
    assert.deepEqual([none.ok, !none.ok && none.fail], [false, "unknown_item"]);
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("Stage 9.4c 坐下休息：其他玩家從玩家狀態看到坐下（ANIM.Sit）；站起來、移動之後不是 Sit", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "坐下的人" });
  const b = new Bot(srv, { name: "旁邊的人" });
  try {
    await a.online();
    await b.online();
    await b.until(() => !!b.remote(a.c.pid), 5000, "B sees A");
    assert.equal(b.remote(a.c.pid)!.anim, ANIM.Idle);
    assert.equal((await a.c.request("rest", { on: true })).ok, true);
    await b.until(() => b.remote(a.c.pid)?.anim === ANIM.Sit, 3000, "B sees A sitting");
    assert.equal(a.c.self?.rest, true);
    assert.equal((await a.c.request("rest", { on: false })).ok, true);
    await b.until(() => b.remote(a.c.pid)?.anim === ANIM.Idle, 3000, "B sees A standing");
    // 坐下後移動 → 伺服器讓角色站起來，其他人看到的也不是 Sit
    assert.equal((await a.c.request("rest", { on: true })).ok, true);
    await b.until(() => b.remote(a.c.pid)?.anim === ANIM.Sit, 3000, "B sees A sitting again");
    a.dir = { x: 1, z: 0 };
    await b.until(() => b.remote(a.c.pid)?.anim === ANIM.Run, 3000, "B sees A running");
    a.dir = { x: 0, z: 0 };
    await b.until(() => b.remote(a.c.pid)?.anim === ANIM.Idle, 3000, "B sees A idle");
    assert.equal(sp(srv, a).rest.sitting, false);
  } finally {
    a.stop();
    b.stop();
    await srv.stop();
  }
});
