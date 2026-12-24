import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newEquipState, parseEquipState, resolveEquipment, type RawEquipmentConfig } from "../../src/economy/equipment.ts";
import { isPendingAffix, LocalEquipment, PENDING_AFFIX_STATS } from "../../src/economy/localEquipment.ts";
import { combatRates } from "../../src/core/combatRules.ts";
import type { AffixConfig } from "../../src/config/validate.ts";
import { ledgerConsistent, newWallet } from "../../src/economy/wallet.ts";
import { EQUIP_SLOTS, newGameSave, parseGameSave } from "../../src/core/gameSave.ts";
import { baseStatsForLevel, combatTuningFromStats } from "../../src/game/fieldRules.ts";
import { FieldLoot } from "../../src/game/fieldLoot.ts";
import { createRng } from "../../src/core/rng.ts";

/**
 * Stage 9.4b 裝備接單機：操作層（LocalEquipment）、存檔、戰鬥能力、掉落物「背包滿了留在地上」。
 * 規則本身（詞條、價格、機率）在 stage94-equipment.test.ts。
 */
const raw = JSON.parse(readFileSync(new URL("../../src/config/equipment.json", import.meta.url), "utf8")) as RawEquipmentConfig;
const affix = JSON.parse(readFileSync(new URL("../../src/config/affixes.json", import.meta.url), "utf8")) as AffixConfig;
const cfg = resolveEquipment("test", raw, affix);

function make(gold = 5000, level = 5, weapon = "sword") {
  const wallet = newWallet(gold);
  const state = newEquipState();
  const rng = createRng(7);
  const ctx = { level, weapon, changes: 0 };
  const eq = new LocalEquipment(cfg, state, wallet, { level: () => ctx.level, weapon: () => ctx.weapon, rand: () => rng.next(), changed: () => void ctx.changes++ });
  return { eq, wallet, state, ctx };
}

test("鐵匠鋪商品：自己武器種類的武器＋6 種防具 × 4 階；買到的是未鑑定、進裝備背包、扣款一次（重送不重複）", () => {
  const { eq, wallet, ctx } = make(1000);
  const offers = eq.offers();
  assert.equal(offers.length, 4 * 7);
  assert.ok(offers.every((o) => !o.def.includes("staff")));
  assert.deepEqual(offers.slice(0, 7).map((o) => o.level), [5, 5, 5, 5, 5, 5, 5]);
  assert.match(offers[0]!.text, /星芽之劍　Lv\.5　攻擊 \+12/);
  assert.ok(!offers[0]!.text.includes("未鑑定"));
  const r1 = eq.buy("t1_weapon_sword", "buy-1");
  const r2 = eq.buy("t1_weapon_sword", "buy-1");
  assert.ok(r1.ok && r2.ok && r2.repeated);
  assert.equal(wallet.balance, 850);
  assert.equal(eq.bagCount, 1);
  assert.equal(ctx.changes, 1, "重送不再觸發存檔");
  const it = eq.bag()[0]!;
  assert.deepEqual([it.appraised, it.worn, it.wearFail, it.appraiseCost, it.sellPrice], [false, false, null, 20, 45]);
  // 法杖角色看到的是杖
  assert.ok(make(0, 5, "staff").eq.offers().every((o) => !o.def.includes("sword")));
  // 金幣不足、不認得的裝備
  const poor = make(10).eq.buy("t1_weapon_sword", "x");
  assert.ok(!poor.ok && poor.fail === "not_enough_gold");
  const bad = eq.buy("t9_nothing", "y");
  assert.ok(!bad.ok && bad.fail === "unknown_item");
  assert.ok(ledgerConsistent(wallet, 1000));
});

test("穿、脫：等級不足與武器種類不同不能穿；穿上後舊欄位對照（GameSave.equipment）跟著變", () => {
  const { eq, ctx } = make(5000, 4);
  eq.buy("t1_weapon_sword", "b1");
  eq.buy("t1_clothes", "b2");
  const [sword, clothes] = eq.bag();
  assert.equal(sword!.wearFail, "level_low");
  const low = eq.wear(sword!.uid);
  assert.ok(!low.ok && low.fail === "level_low");
  ctx.level = 5;
  assert.equal(eq.bag()[0]!.wearFail, null);
  assert.ok(eq.wear(sword!.uid).ok && eq.wear(clothes!.uid).ok);
  assert.equal(eq.bagCount, 0);
  assert.deepEqual(eq.wornDefs(), { weapon: "t1_weapon_sword", headwear: null, clothes: "t1_clothes", pants: null, shoes: null, earrings: null, back: null });
  assert.equal(eq.worn().find((w) => w.slot === "weapon")!.item!.worn, true);
  // 換武器種類的角色不能穿劍
  ctx.weapon = "staff";
  eq.buy("t1_weapon_sword", "b3");
  assert.equal(eq.bag()[0]!.wearFail, "wrong_weapon");
  ctx.weapon = "sword";
  const off = eq.takeOff("clothes");
  assert.ok(off.ok);
  assert.equal(eq.wornDefs().clothes, null);
  assert.ok(!eq.takeOff("clothes").ok);
});

test("鑑定：每件一次、扣鑑定費、重送同一請求不重複扣款；穿在身上的也可以鑑定；紀錄分開", () => {
  const { eq, wallet, state } = make(1000);
  eq.buy("t1_clothes", "b1");
  eq.buy("t1_pants", "b2");
  const [a, b] = eq.bag();
  eq.wear(b!.uid);
  const g0 = wallet.balance;
  const r1 = eq.appraise(a!.uid, "ap-1");
  const r1b = eq.appraise(a!.uid, "ap-1");
  assert.ok(r1.ok && r1b.ok && r1b.repeated);
  assert.equal(wallet.balance, g0 - 20);
  const again = eq.appraise(a!.uid, "ap-2");
  assert.ok(!again.ok && again.fail === "already_appraised");
  assert.ok(eq.appraise(b!.uid, "ap-3").ok, "穿在身上的可以鑑定");
  assert.equal(wallet.balance, g0 - 40);
  const armorStats = cfg.affixes.armor.map((x) => x.stat);
  for (const it of [eq.bag()[0]!, eq.worn().find((w) => w.slot === "pants")!.item!]) {
    assert.equal(it.appraised, true);
    assert.equal(it.appraiseCost, null);
  }
  assert.ok(state.appraisalLog.every((l) => armorStats.includes(l.stat)));
  assert.deepEqual([state.dropLog.length, state.appraisalLog.length, state.enhanceLog.length], [2, 2, 0]);
  assert.ok(ledgerConsistent(wallet, 1000));
});

test("出售：背包裡的才能賣（商店價 3 成）、穿著的要先脫、重送不重複入帳", () => {
  const { eq, wallet } = make(1000);
  eq.buy("t1_weapon_sword", "b1");
  eq.buy("t1_back", "b2");
  const [sword, back] = eq.bag();
  eq.wear(sword!.uid);
  const worn = eq.sell(sword!.uid, "s-0");
  assert.ok(!worn.ok && worn.fail === "worn");
  const g0 = wallet.balance;
  const s1 = eq.sell(back!.uid, "s-1");
  const s2 = eq.sell(back!.uid, "s-1");
  assert.ok(s1.ok && s1.paid === 30 && s2.ok && s2.repeated);
  assert.equal(wallet.balance, g0 + 30);
  assert.equal(eq.bagCount, 0);
  const gone = eq.sell(back!.uid, "s-3");
  assert.ok(!gone.ok && gone.fail === "unknown_item");
  assert.ok(ledgerConsistent(wallet, 1000));
});

test("掉落與撿取：背包滿了撿不起來（回傳 null、資料不變）；掉落判定和規則層相同", () => {
  const { eq, state } = make(0);
  for (let i = 0; i < cfg.bagSize; i++) assert.ok(eq.pickUp("t1_shoes", "M001"));
  assert.equal(eq.bagFull, true);
  assert.equal(eq.pickUp("t1_shoes", "M001"), null);
  assert.equal(state.bag.length, cfg.bagSize);
  assert.equal(new Set(state.bag.map((x) => x.uid)).size, cfg.bagSize, "每件的編號不重複");
  assert.equal(eq.rollDrop(3, "normal", 0.5, 0), null);
  assert.match(eq.rollDrop(3, "normal", 0.01, 0)!, /^t1_/);
  assert.match(eq.rollDrop(12, "boss", 0.99, 0.5)!, /^t3_/);
});

test("FieldLoot：canPick 回傳 false 的掉落物留在地上（走開再回來、有空位後可以撿），時間到照樣消失", () => {
  const loot = new FieldLoot(1.5, 90);
  const [a, b] = loot.spawn(["monsterMaterial", "seed"], 0, 0, 0);
  const full = loot.update(1, 0, 0, (d) => d.id !== a!.id);
  assert.deepEqual(full.picked.map((d) => d.id), [b!.id]);
  assert.equal(loot.drops.length, 1);
  assert.deepEqual(loot.update(2, 0, 0).picked.map((d) => d.id), [a!.id]);
  const [c] = loot.spawn(["monsterMaterial"], 0, 0, 10);
  const gone = loot.update(100, 0, 0, () => false);
  assert.deepEqual([gone.picked.length, gone.expired.map((d) => d.id)], [0, [c!.id]]);
});

test("戰鬥能力：等級基礎 → 裝備 →（寵物在這之後）；一整套 Lv.5 未鑑定的傷害、生命、受傷倍率", () => {
  const { eq, state } = make(5000, 5);
  const base = baseStatsForLevel(5);
  assert.deepEqual(eq.apply(base), base, "沒穿裝備＝等級基礎");
  for (const s of EQUIP_SLOTS) {
    const r = eq.buy(`t1_${s}${s === "weapon" ? "_sword" : ""}`, `b-${s}`);
    assert.ok(r.ok && r.item);
    assert.ok(eq.wear(r.item!.uid).ok);
  }
  const st = eq.apply(base);
  assert.deepEqual(st, { attack: base.attack + 12, attackSpeed: base.attackSpeed, defense: base.defense + 11, maxHp: base.maxHp + 25 });
  const t0 = combatTuningFromStats(base);
  const t1 = combatTuningFromStats(st);
  assert.ok(t1.attackDamage > t0.attackDamage && t1.maxHp === t0.maxHp + 25 && t1.damageTakenMul < t0.damageTakenMul);
  // 詞條：攻擊 %、防禦 %、生命、攻速會生效；命中／暴擊／格擋不改這四項能力（它們是戰鬥判定的機率，見下面）
  state.worn.weapon!.affix = { stat: "attack", value: 10 };
  state.worn.clothes!.affix = { stat: "maxHp", value: 100 };
  state.worn.pants!.affix = { stat: "attackSpeed", value: 10 };
  state.worn.shoes!.affix = { stat: "blockRate", value: 8 };
  const st2 = eq.apply(base);
  assert.deepEqual(st2, { attack: Math.round((base.attack + 12) * 1.1), attackSpeed: base.attackSpeed + 10, defense: base.defense + 11, maxHp: base.maxHp + 125 });
  // Stage 9.4b-2：命中／暴擊／格擋已接進單機戰鬥 → 沒有「尚未生效」的詞條；機率＝基礎值＋詞條（百分點）
  assert.deepEqual([...PENDING_AFFIX_STATS], []);
  assert.equal(isPendingAffix(state.worn.shoes!.affix), false);
  assert.equal(isPendingAffix(state.worn.weapon!.affix), false);
  assert.equal(eq.worn().find((w) => w.slot === "shoes")!.item!.affixPending, false);
  assert.deepEqual(combatRates(eq.bonus()), { hit: 0.95, crit: 0.1, block: 0.08 });
  // 攻速上限 160（已定案）
  state.worn.pants!.affix = { stat: "attackSpeed", value: 10 };
  assert.ok(eq.apply({ ...base, attackSpeed: 158 }).attackSpeed === 160);
});

test("存檔：新存檔有空的裝備資料；舊存檔（沒有 equip 欄位）自動補；存檔 → 讀回內容相同；壞資料由 parseEquipState 丟掉", () => {
  const s = newGameSave("male", 100);
  assert.deepEqual(s.equip, newEquipState());
  const old = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
  delete old.equip;
  const back = parseGameSave(JSON.stringify(old))!;
  assert.deepEqual(parseEquipState(back.equip, cfg), newEquipState());
  const { eq, state } = make(5000, 5);
  eq.buy("t1_weapon_sword", "b1");
  eq.buy("t1_clothes", "b2");
  eq.wear(eq.bag()[0]!.uid);
  eq.appraise(eq.bag()[0]!.uid, "a1");
  s.equip = state;
  const round = parseGameSave(JSON.stringify(s))!;
  assert.deepEqual(parseEquipState(round.equip, cfg), state);
  // 被改壞的存檔：不存在的裝備、不合法的詞條（武器不能有格擋）
  const evil = JSON.parse(JSON.stringify(state));
  evil.bag.push({ uid: "e99", def: "t9_fake", affix: null, plus: 0 });
  evil.worn.weapon.affix = { stat: "blockRate", value: 8 };
  const clean = parseEquipState(evil, cfg);
  assert.equal(clean.bag.length, state.bag.length);
  assert.equal(clean.worn.weapon!.affix, null);
});
