import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDeathPenalty, DEATH_PENALTY, expToNext, gainExp, MAX_LEVEL, sanitizeProgress } from "../../src/core/progression.ts";

/** Stage 9.2c 死亡懲罰：Lv.5 以上損失升級所需經驗的 5%，不降級、不低於 0；Lv.1～4 與滿級免除 */

test("Stage 9.2c：規則常數（5%、Lv.5 起）", () => {
  assert.equal(DEATH_PENALTY.expLossRate, 0.05);
  assert.equal(DEATH_PENALTY.exemptBelowLevel, 5);
});

test("Stage 9.2c：Lv.1～4 免除（經驗完全不變）", () => {
  for (let lv = 1; lv <= 4; lv++) {
    const p = { level: lv, exp: expToNext(lv) - 1 };
    assert.equal(applyDeathPenalty(p), 0, `Lv${lv}`);
    assert.deepEqual(p, { level: lv, exp: expToNext(lv) - 1 });
  }
});

test("Stage 9.2c：Lv.5～19 損失升級所需經驗的 5%（無條件捨去）；等級不變", () => {
  for (let lv = 5; lv < MAX_LEVEL; lv++) {
    const need = expToNext(lv);
    const p = { level: lv, exp: need - 1 };
    const lost = applyDeathPenalty(p);
    assert.equal(lost, Math.floor(need * 0.05), `Lv${lv}`);
    assert.equal(p.level, lv);
    assert.equal(p.exp, need - 1 - lost);
    assert.ok(lost >= 1 && lost / need <= 0.05);
  }
  // 例：Lv.10 升級需要 1250 → 損失 62
  const p10 = { level: 10, exp: 600 };
  assert.equal(applyDeathPenalty(p10), 62);
  assert.equal(p10.exp, 538);
});

test("Stage 9.2c：經驗不夠扣 → 只扣到 0，不會變負數、不會降級；經驗 0 時沒有損失", () => {
  const p = { level: 8, exp: 10 }; // Lv.8 的 5% 是 41
  assert.equal(applyDeathPenalty(p), 10);
  assert.deepEqual(p, { level: 8, exp: 0 });
  assert.equal(applyDeathPenalty(p), 0);
  assert.deepEqual(p, { level: 8, exp: 0 });
});

test("Stage 9.2c：滿級沒有經驗條 → 免除", () => {
  const p = { level: MAX_LEVEL, exp: 0 };
  assert.equal(applyDeathPenalty(p), 0);
  assert.deepEqual(p, { level: MAX_LEVEL, exp: 0 });
});

test("Stage 9.2c：連續倒地 20 次也不會降級；之後照常升級；結果通過存檔檢查", () => {
  const p = { level: 6, exp: 300 };
  let total = 0;
  for (let i = 0; i < 20; i++) total += applyDeathPenalty(p);
  assert.equal(p.level, 6);
  assert.equal(p.exp, 0);
  assert.equal(total, 300);
  assert.equal(gainExp(p, expToNext(6)), 1);
  assert.equal(p.level, 7);
  assert.deepEqual(sanitizeProgress(p.level, p.exp), p);
});

test("Stage 9.2c：異常輸入（小數、負數、非數字）不會產生負數或 NaN", () => {
  for (const bad of [{ level: 7.9, exp: 100.7 }, { level: 7, exp: -50 }, { level: Number.NaN, exp: 50 }, { level: 9, exp: Number.NaN }]) {
    const p = { ...bad };
    const lost = applyDeathPenalty(p);
    assert.ok(Number.isInteger(lost) && lost >= 0, JSON.stringify(bad));
    assert.ok(Number.isFinite(p.exp) && p.exp >= 0, JSON.stringify(p));
  }
});
