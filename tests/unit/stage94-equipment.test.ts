import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  addEquip, applyEquipment, appraisalCost, appraiseLocal, buyEquipLocal, dropTierForMonsterLevel, equipBonus, equipSellPrice, equipText, findEquipDef,
  newEquipState, parseEquipState, resolveEquipment, rollAffix, rollEquipDrop, takeOff, validateEquipment, wear, type EquipState, type RawEquipmentConfig,
} from "../../src/economy/equipment.ts";
import { validateAffixConfig, type AffixConfig } from "../../src/config/validate.ts";
import { ledgerConsistent, newWallet } from "../../src/economy/wallet.ts";
import { EQUIP_SLOTS } from "../../src/core/gameSave.ts";
import { CORE_RULES } from "../../src/core/rules.ts";
import { levelStats } from "../../src/core/progression.ts";
import { createRng } from "../../src/core/rng.ts";

/**
 * Stage 9.4a 裝備：規則與資料層（設計見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §裝備）。
 * 已定案的部分（階級、欄位、詞條種類與數值、每件一條、紀錄分開）用測試鎖住；製作端設計的數值（基礎能力、價格、掉落、鑑定）也鎖住，改動時要同步更新 GDD。
 */
const raw = JSON.parse(readFileSync(new URL("../../src/config/equipment.json", import.meta.url), "utf8")) as RawEquipmentConfig;
const affix = JSON.parse(readFileSync(new URL("../../src/config/affixes.json", import.meta.url), "utf8")) as AffixConfig;
const cfg = resolveEquipment("test", raw, affix);
const off = resolveEquipment("official", raw, affix);
const D = (id: string) => findEquipDef(cfg, id)!;
/** 穿上一整套（指定階級、劍），全部未鑑定 */
function fullSet(tier: number): EquipState {
  const st = newEquipState();
  for (const s of EQUIP_SLOTS) {
    const it = addEquip(cfg, st, `t${tier}_${s}${s === "weapon" ? "_sword" : ""}`, "test")!;
    assert.equal(wear(cfg, st, it.uid, 20, "sword").ok, true);
  }
  return st;
}

test("已定案的規則：4 階（Lv.5／10／15／20）× 7 個欄位、沒有稀有度；詞條種類與數值和 affixes.json 完全相同", () => {
  assert.deepEqual(validateEquipment(cfg), []);
  assert.deepEqual(validateEquipment(off), []);
  assert.deepEqual(validateAffixConfig(affix), []);
  assert.deepEqual([...new Set(cfg.defs.map((d) => d.level))], [...CORE_RULES.equipmentTierLevels]);
  assert.deepEqual([...new Set(cfg.defs.map((d) => d.slot))], [...EQUIP_SLOTS]);
  // 每階：6 件防具＋2 種武器（劍、杖）
  assert.equal(cfg.defs.length, 4 * 8);
  assert.ok(cfg.defs.every((d) => !("rarity" in d) && !("set" in d)));
  assert.equal(CORE_RULES.equipmentHasRarity, false);
  assert.deepEqual(cfg.affixes.weapon.map((a) => [a.stat, a.values]), [["attackSpeed", [4, 6, 8, 10]], ["attack", [10, 12, 15]], ["hitRate", [6, 8, 10]], ["critRate", [10, 20]]]);
  assert.deepEqual(cfg.affixes.armor.map((a) => [a.stat, a.values]), [["defense", [5, 10, 15, 20]], ["maxHp", [50, 100, 150, 200]], ["blockRate", [2, 4, 6, 8]], ["attackSpeed", [4, 6, 8, 10]]]);
  // 劍與杖的能力、價格相同（只有外觀與職業限制不同）
  for (let t = 1; t <= 4; t++) assert.deepEqual([D(`t${t}_weapon_sword`).base, D(`t${t}_weapon_sword`).price], [D(`t${t}_weapon_staff`).base, D(`t${t}_weapon_staff`).price]);
});

test("製作端設計的數值（測試設定）：基礎能力、價格、鑑定費用、掉落率（與 GDD §裝備 的表相同）", () => {
  const row = (slot: string) => [1, 2, 3, 4].map((t) => D(`t${t}_${slot}`)).map((d) => [d.base, d.price]);
  assert.deepEqual(row("weapon_sword"), [[12, 150], [24, 400], [36, 800], [48, 1400]]);
  assert.deepEqual(row("headwear"), [[2, 80], [4, 200], [6, 400], [8, 700]]);
  assert.deepEqual(row("clothes"), [[4, 80], [8, 200], [12, 400], [16, 700]]);
  assert.deepEqual(row("pants"), [[3, 80], [6, 200], [9, 400], [12, 700]]);
  assert.deepEqual(row("shoes"), [[2, 80], [4, 200], [6, 400], [8, 700]]);
  assert.deepEqual(row("earrings"), [[10, 100], [20, 250], [30, 500], [40, 900]]);
  assert.deepEqual(row("back"), [[15, 100], [30, 250], [45, 500], [60, 900]]);
  assert.deepEqual(cfg.appraisalCost, [20, 40, 60, 80]);
  assert.deepEqual(cfg.drops, { normal: 0.03, elite: 0.25, boss: 1 });
  assert.equal(cfg.bagSize, 40);
  assert.deepEqual(cfg.missing, []);
  assert.equal(D("t1_weapon_sword").name, "星芽之劍");
  assert.equal(D("t4_back").name, "星願披風");
  // 一整套（一把武器＋6 件）的價格
  const setPrice = (t: number) => cfg.defs.filter((d) => d.tier === t && d.variant !== "staff").reduce((s, d) => s + d.price!, 0);
  assert.deepEqual([1, 2, 3, 4].map(setPrice), [670, 1700, 3400, 6000]);
});

test("正式區塊未定案：不能買、不能鑑定、不掉落、基礎能力不計；缺項會列出來（不自行假設數值）", () => {
  assert.ok(off.defs.every((d) => d.base === null && d.price === null));
  assert.deepEqual(off.missing, ["裝備基礎能力", "裝備價格", "裝備鑑定費用", "裝備鑑定機率", "裝備掉落率", "裝備 NPC 收購價"]);
  const st = newEquipState();
  const w = newWallet(9999);
  const b = buyEquipLocal(off, w, st, "t1_clothes", "r1");
  assert.ok(!b.ok && b.fail === "price_unset");
  const it = addEquip(off, st, "t1_clothes", "test")!;
  const a = appraiseLocal(off, w, st, it.uid, "r2", () => 0.5);
  assert.ok(!a.ok && a.fail === "appraisal_unset");
  assert.equal(rollAffix(off, "armor", 0.5, 0.5), null);
  for (const rank of ["normal", "elite", "boss"] as const) assert.equal(rollEquipDrop(off, 10, rank, 0, 0.5), null);
  assert.equal(equipSellPrice(off, findEquipDef(off, "t1_clothes")!), null);
  wear(off, st, it.uid, 20, "sword");
  assert.deepEqual(equipBonus(off, st), { attack: 0, defense: 0, maxHp: 0, attackPct: 0, defensePct: 0, attackSpeed: 0, hitRate: 0, critRate: 0, blockRate: 0 });
  assert.equal(w.balance, 9999);
});

test("穿脫：等級不足、武器種類不對、換裝一進一出、背包滿不能脫", () => {
  const st = newEquipState();
  const sword = addEquip(cfg, st, "t2_weapon_sword", "test")!;
  const staff = addEquip(cfg, st, "t1_weapon_staff", "test")!;
  const old = addEquip(cfg, st, "t1_weapon_sword", "test")!;
  let r = wear(cfg, st, sword.uid, 9, "sword");
  assert.ok(!r.ok && r.fail === "level_low");
  r = wear(cfg, st, staff.uid, 20, "sword");
  assert.ok(!r.ok && r.fail === "wrong_weapon");
  r = wear(cfg, st, "e999", 20, "sword");
  assert.ok(!r.ok && r.fail === "unknown_item");
  assert.equal(wear(cfg, st, old.uid, 5, "sword").ok, true);
  assert.equal(st.bag.length, 2);
  r = wear(cfg, st, sword.uid, 10, "sword");
  assert.ok(r.ok && r.slot === "weapon" && r.replaced?.uid === old.uid);
  assert.equal(st.worn.weapon?.uid, sword.uid);
  assert.deepEqual(st.bag.map((x) => x.uid).sort(), [old.uid, staff.uid].sort());
  // 背包塞滿 → 不能脫
  while (st.bag.length < cfg.bagSize) assert.ok(addEquip(cfg, st, "t1_shoes", "test"));
  assert.equal(addEquip(cfg, st, "t1_shoes", "test"), null);
  const t = takeOff(cfg, st, "weapon");
  assert.ok(!t.ok && t.fail === "bag_full");
  assert.equal(st.worn.weapon?.uid, sword.uid);
  st.bag.pop();
  assert.equal(takeOff(cfg, st, "weapon").ok, true);
  assert.equal(st.worn.weapon, null);
  assert.equal(takeOff(cfg, st, "weapon").ok, false);
});

test("鑑定：每件一條、永久固定、扣款一次、重送不重抽；金幣不足不變；紀錄分開儲存", () => {
  const st = newEquipState();
  const w = newWallet(100);
  const rng = createRng(7);
  const it = addEquip(cfg, st, "t2_clothes", "boss:M007")!;
  assert.equal(equipText(cfg, it), "晨星上衣　Lv.10　防禦 +8　未鑑定");
  const a = appraiseLocal(cfg, w, st, it.uid, "ap-1", rng.next, 1000);
  assert.ok(a.ok && !a.repeated && a.cost === 40 && a.gold === 60);
  const entry = cfg.affixes.armor.find((e) => e.stat === a.affix.stat)!;
  assert.ok(entry.values.includes(a.affix.value));
  assert.deepEqual(it.affix, a.affix);
  // 同一個請求重送：結果相同、不再扣款
  const again = appraiseLocal(cfg, w, st, it.uid, "ap-1", rng.next, 1001);
  assert.ok(again.ok && again.repeated && w.balance === 60);
  assert.deepEqual(again.affix, a.affix);
  // 新的請求：已鑑定 → 拒絕、不扣款、詞條不變
  const re = appraiseLocal(cfg, w, st, it.uid, "ap-2", rng.next, 1002);
  assert.ok(!re.ok && re.fail === "already_appraised");
  assert.equal(w.balance, 60);
  assert.deepEqual(it.affix, a.affix);
  // 金幣不足（4 階鑑定 80）
  const it4 = addEquip(cfg, st, "t4_weapon_staff", "shop")!;
  const poor = appraiseLocal(cfg, w, st, it4.uid, "ap-3", rng.next, 1003);
  assert.ok(!poor.ok && poor.fail === "not_enough_gold");
  assert.equal(it4.affix, null);
  assert.equal(w.balance, 60);
  // 穿在身上的也可以鑑定
  const shoes = addEquip(cfg, st, "t1_shoes", "shop")!;
  wear(cfg, st, shoes.uid, 5, "sword");
  const worn = appraiseLocal(cfg, w, st, shoes.uid, "ap-4", rng.next, 1004);
  assert.ok(worn.ok && worn.cost === 20 && st.worn.shoes?.affix !== null);
  assert.ok(ledgerConsistent(w, 100));
  // 紀錄：掉落 3 筆、鑑定 2 筆、強化 0 筆（分開）
  assert.deepEqual(st.dropLog.map((x) => [x.uid, x.source]), [[it.uid, "boss:M007"], [it4.uid, "shop"], [shoes.uid, "shop"]]);
  assert.deepEqual(st.appraisalLog.map((x) => [x.uid, x.cost]), [[it.uid, 40], [shoes.uid, 20]]);
  assert.deepEqual(st.enhanceLog, []);
  assert.equal(appraisalCost(cfg, D("t3_back")), 60);
});

test("鑑定機率：四種詞條機率相同；數值越高越少（4 個數值 40／30／20／10%）", () => {
  const n = 200;
  const count = new Map<string, number>();
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = rollAffix(cfg, "armor", (i + 0.5) / n, (j + 0.5) / n)!;
    count.set(`${a.stat}:${a.value}`, (count.get(`${a.stat}:${a.value}`) ?? 0) + 1);
  }
  const share = (k: string) => (count.get(k) ?? 0) / (n * n);
  for (const [v, p] of [[5, 0.1], [10, 0.075], [15, 0.05], [20, 0.025]] as const) assert.ok(Math.abs(share(`defense:${v}`) - p) < 1e-9, `defense ${v}: ${share(`defense:${v}`)}`);
  for (const s of ["defense", "maxHp", "blockRate", "attackSpeed"]) assert.ok(Math.abs([...count].filter(([k]) => k.startsWith(`${s}:`)).reduce((t, [, c]) => t + c, 0) / (n * n) - 0.25) < 1e-9, s);
  // 武器：暴擊 +10%／+20% 是 70／30；攻擊 +10／12／15% 是 50／30／20
  assert.deepEqual(rollAffix(cfg, "weapon", 0.99, 0.69), { stat: "critRate", value: 10 });
  assert.deepEqual(rollAffix(cfg, "weapon", 0.99, 0.71), { stat: "critRate", value: 20 });
  assert.deepEqual(rollAffix(cfg, "weapon", 0.3, 0.49), { stat: "attack", value: 10 });
  assert.deepEqual(rollAffix(cfg, "weapon", 0.3, 0.99), { stat: "attack", value: 15 });
  // 邊界值不會超出範圍
  assert.ok(rollAffix(cfg, "weapon", 1, 1) && rollAffix(cfg, "weapon", 0, 0) && rollAffix(cfg, "armor", -1, 2));
});

test("購買與收購：扣款與給物同時成功；重送只成交一次；背包滿、金幣不足不變；收購價是 3 成", () => {
  const st = newEquipState();
  const w = newWallet(500);
  const b = buyEquipLocal(cfg, w, st, "t1_weapon_sword", "buy-1", 10);
  assert.ok(b.ok && b.cost === 150 && b.gold === 350 && b.item?.affix === null && st.bag.length === 1);
  const dup = buyEquipLocal(cfg, w, st, "t1_weapon_sword", "buy-1", 11);
  assert.ok(dup.ok && dup.repeated && w.balance === 350 && st.bag.length === 1);
  const poor = buyEquipLocal(cfg, w, st, "t2_weapon_sword", "buy-2", 12);
  assert.ok(!poor.ok && poor.fail === "not_enough_gold" && w.balance === 350 && st.bag.length === 1);
  const none = buyEquipLocal(cfg, w, st, "t9_nothing", "buy-3", 13);
  assert.ok(!none.ok && none.fail === "unknown_item");
  while (st.bag.length < cfg.bagSize) addEquip(cfg, st, "t1_pants", "test");
  const full = buyEquipLocal(cfg, w, st, "t1_shoes", "buy-4", 14);
  assert.ok(!full.ok && full.fail === "bag_full" && w.balance === 350);
  assert.ok(ledgerConsistent(w, 500));
  for (const d of cfg.defs) {
    const s = equipSellPrice(cfg, d)!;
    assert.ok(s >= 1 && s < d.price! && s === Math.floor(d.price! * 0.3), d.id);
  }
});

test("掉落：怪物等級對應階級；一般 3%、精英 25%、Boss 必掉；同階每一種機率相同", () => {
  assert.deepEqual([1, 5, 6, 10, 11, 15, 16, 20, 0, 99].map(dropTierForMonsterLevel), [1, 1, 2, 2, 3, 3, 4, 4, 1, 4]);
  assert.equal(rollEquipDrop(cfg, 3, "normal", 0.03, 0.5), null);
  assert.ok(rollEquipDrop(cfg, 3, "normal", 0.0299, 0.5)!.startsWith("t1_"));
  assert.equal(rollEquipDrop(cfg, 9, "elite", 0.25, 0.5), null);
  assert.ok(rollEquipDrop(cfg, 9, "elite", 0.2499, 0.5)!.startsWith("t2_"));
  assert.ok(rollEquipDrop(cfg, 20, "boss", 0.999999, 0.999999)!.startsWith("t4_"));
  const seen = new Map<string, number>();
  for (let i = 0; i < 800; i++) {
    const id = rollEquipDrop(cfg, 13, "boss", 0, (i + 0.5) / 800)!;
    seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  assert.equal(seen.size, 8);
  assert.ok([...seen.keys()].every((k) => k.startsWith("t3_")) && [...seen.values()].every((c) => c === 100));
});

test("能力合成：(等級基礎＋固定值) ×(1＋詞條%)；生命相加；攻速不超過 160；未鑑定沒有詞條加成", () => {
  const st = fullSet(4);
  const base = levelStats(20);
  const plain = applyEquipment(base, equipBonus(cfg, st));
  assert.deepEqual(equipBonus(cfg, st), { attack: 48, defense: 44, maxHp: 100, attackPct: 0, defensePct: 0, attackSpeed: 0, hitRate: 0, critRate: 0, blockRate: 0 });
  assert.deepEqual(plain, { attack: 300, attackSpeed: 100, defense: 151, maxHp: 580, hitRate: 0, critRate: 0, blockRate: 0 });
  // 詞條
  st.worn.weapon!.affix = { stat: "attack", value: 15 };
  st.worn.clothes!.affix = { stat: "defense", value: 20 };
  st.worn.pants!.affix = { stat: "defense", value: 10 };
  st.worn.earrings!.affix = { stat: "maxHp", value: 200 };
  st.worn.back!.affix = { stat: "blockRate", value: 8 };
  st.worn.shoes!.affix = { stat: "attackSpeed", value: 10 };
  const s = applyEquipment(base, equipBonus(cfg, st));
  assert.deepEqual(s, { attack: Math.round(300 * 1.15), attackSpeed: 110, defense: Math.round(151 * 1.3), maxHp: 780, hitRate: 0, critRate: 0, blockRate: 8 });
  // 七件全是攻速 +10 → 170 → 上限 160（已定案）
  for (const k of EQUIP_SLOTS) st.worn[k]!.affix = { stat: "attackSpeed", value: 10 };
  assert.equal(applyEquipment(base, equipBonus(cfg, st)).attackSpeed, CORE_RULES.maxAttackSpeed);
  // 沒穿裝備＝等級基礎
  assert.deepEqual(applyEquipment(levelStats(7), equipBonus(cfg, newEquipState())), { attack: 148, attackSpeed: 100, defense: 68, maxHp: 220, hitRate: 0, critRate: 0, blockRate: 0 });
});

test("平衡檢查：同階一整套（未鑑定）讓攻擊提高 9.1～19.0%、受到的傷害減少 15.1～29.1%、生命提高 13.9～20.8%（不會蓋過等級成長）", () => {
  for (const [tier, lv] of [[1, 5], [2, 10], [3, 15], [4, 20]] as const) {
    const base = levelStats(lv);
    const s = applyEquipment(base, equipBonus(cfg, fullSet(tier)));
    const atk = s.attack / base.attack - 1;
    const dmgTaken = 1 - base.defense / s.defense;
    const hp = s.maxHp / base.maxHp - 1;
    assert.ok(atk >= 0.09 && atk <= 0.195, `Lv.${lv} 攻擊 +${(atk * 100).toFixed(1)}%`);
    assert.ok(dmgTaken >= 0.15 && dmgTaken <= 0.3, `Lv.${lv} 減傷 ${(dmgTaken * 100).toFixed(1)}%`);
    assert.ok(hp >= 0.13 && hp <= 0.21, `Lv.${lv} 生命 +${(hp * 100).toFixed(1)}%`);
    // 一整套的固定值加成不超過 5 個等級的成長（攻擊每級 +8、防禦 +3、生命 +20）× 1.5
    assert.ok(s.attack - base.attack <= 8 * 6 && s.defense - base.defense <= 3 * 15 && s.maxHp - base.maxHp <= 20 * 5);
  }
});

test("讀存檔：不認得的裝備、重複編號、不合法的詞條、穿錯欄位、超過背包上限都會被修正", () => {
  const st = parseEquipState({
    nextUid: 2,
    bag: [
      { uid: "e1", def: "t1_shoes", affix: { stat: "defense", value: 10 }, plus: 7 },
      { uid: "e1", def: "t1_pants", affix: null },
      { uid: "e2", def: "no_such", affix: null },
      { uid: "e3", def: "t1_weapon_sword", affix: { stat: "defense", value: 10 } },
      { uid: "e4", def: "t2_back", affix: { stat: "maxHp", value: 999 } },
      { uid: "x5", def: "t1_pants", affix: null },
      null,
    ],
    worn: { weapon: { uid: "e6", def: "t1_clothes", affix: null }, shoes: { uid: "e7", def: "t3_shoes", affix: { stat: "attackSpeed", value: 8 } }, pants: "junk" },
    dropLog: [{ uid: "e1", def: "t1_shoes", source: "shop", at: 1 }, "bad"],
    appraisalLog: "bad",
  }, cfg);
  assert.deepEqual(st.bag.map((x) => [x.uid, x.def, x.affix, x.plus]), [
    ["e1", "t1_shoes", { stat: "defense", value: 10 }, 0],
    ["e3", "t1_weapon_sword", null, 0],
    ["e4", "t2_back", null, 0],
    ["e6", "t1_clothes", null, 0],
  ]);
  assert.equal(st.worn.weapon, null);
  assert.deepEqual(st.worn.shoes, { uid: "e7", def: "t3_shoes", affix: { stat: "attackSpeed", value: 8 }, plus: 0 });
  assert.equal(st.nextUid, 8);
  assert.equal(st.dropLog.length, 1);
  assert.deepEqual(st.appraisalLog, []);
  // 空的、壞的存檔 → 新狀態；存檔往返不變
  assert.deepEqual(parseEquipState(null, cfg), newEquipState());
  assert.deepEqual(parseEquipState(JSON.parse(JSON.stringify(st)), cfg), st);
  const many = { bag: Array.from({ length: 60 }, (_, i) => ({ uid: `e${i + 1}`, def: "t1_pants", affix: null })) };
  const p = parseEquipState(many, cfg);
  assert.equal(p.bag.length, cfg.bagSize);
  // 新編號不會和「因為背包上限被丟掉的」重複
  assert.equal(p.nextUid, 61);
});
