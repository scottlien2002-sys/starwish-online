import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REST, RestState } from "../../src/game/rest.ts";
import { AFFIX_REV, newEquipState, parseEquipState, resolveEquipment, type RawEquipmentConfig } from "../../src/economy/equipment.ts";
import type { AffixConfig } from "../../src/config/validate.ts";
import { newGameSave } from "../../src/core/gameSave.ts";

const free = { down: false, busy: false };

test("坐下休息：2 秒後開始、每秒 3% 最大生命；不同幀率結果相同；不會超過最大生命", () => {
  for (const dt of [1 / 60, 1 / 10, 0.1]) {
    const r = new RestState();
    assert.equal(r.update(1, 50, 200), 0, "沒坐下不回血");
    assert.equal(r.sit(100, free), null);
    let hp = 50;
    let t = 0;
    while (t < REST.delay - 0.15) { hp += r.update(dt, hp, 200); t += dt; }
    assert.equal(hp, 50, "開始前不回血");
    while (t < 5.5) { hp += r.update(dt, hp, 200); t += dt; }
    assert.equal(hp, 50 + 4 * 6, "第 2、3、4、5 秒各 +6");
    for (let i = 0; i < 2000; i++) hp += r.update(0.1, hp, 200);
    assert.equal(hp, 200);
    assert.equal(r.healed, 150);
  }
});

test("坐下休息：倒地、動作中、戰鬥 3 秒內不能坐；站起來就停止回血；重新坐下要再等 2 秒", () => {
  const r = new RestState();
  assert.equal(r.sit(0, { down: true, busy: false }), "down");
  assert.equal(r.sit(0, { down: false, busy: true }), "busy");
  r.combat(10);
  assert.equal(r.sit(12.9, free), "combat");
  assert.equal(r.sit(13, free), null);
  assert.equal(r.update(2.01, 10, 100), 3);
  assert.equal(r.stand(), true);
  assert.equal(r.stand(), false);
  assert.equal(r.update(10, 10, 100), 0);
  assert.equal(r.sit(20, free), null);
  assert.equal(r.update(1.9, 10, 100), 0);
  assert.equal(r.update(1, 0, 100), 0, "生命 0 不回血");
});

test("生命值詞條調整（+50～200 → +25～100）：舊存檔換算後保留原本的等級，不會變成未鑑定；新存檔不再換算", () => {
  const read = (p: string): unknown => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
  const cfg = resolveEquipment("test", read("../../src/config/equipment.json") as RawEquipmentConfig, read("../../src/config/affixes.json") as AffixConfig);
  assert.equal(newGameSave("male", 0).equip.affixRev, AFFIX_REV);
  const old = JSON.parse(JSON.stringify(newEquipState()));
  delete old.affixRev;
  old.bag = [50, 100, 150, 200].map((value, i) => ({ uid: `e${i + 1}`, def: "t1_clothes", affix: { stat: "maxHp", value }, plus: 0 }));
  old.worn.shoes = { uid: "e9", def: "t1_shoes", affix: { stat: "defense", value: 20 }, plus: 0 };
  const st = parseEquipState(old, cfg);
  assert.deepEqual(st.bag.map((x) => x.affix?.value), [25, 50, 75, 100]);
  assert.deepEqual(st.worn.shoes?.affix, { stat: "defense", value: 20 }, "其他詞條不變");
  assert.deepEqual(parseEquipState(JSON.parse(JSON.stringify(st)), cfg), st, "第二次讀檔不會再減半");
});
