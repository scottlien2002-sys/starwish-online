/**
 * 強化 +1～+10 的規則層（2026-12-25 設計草案；還沒有接到遊戲）。
 * 已定案：+1～+10、平衡型、強化設定在獨立檔案（enhance.json）、正式數值待企劃提供（正式區塊維持 null）。
 * ⚠ test 區塊的成功率、費用、失敗處理、加成是製作端設計，不是已定案規則。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveEnhance, validateEnhance, enhancedBase, enhanceCost, enhanceBlocked, rollEnhance, expectedEnhance, type RawEnhanceConfig, type EnhanceCfg } from "../../src/economy/enhance.ts";
import { resolveEquipment, findEquipDef, type RawEquipmentConfig } from "../../src/economy/equipment.ts";
import type { AffixConfig } from "../../src/config/validate.ts";
import { createRng } from "../../src/core/rng.ts";

const json = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../src/config/${f}`, import.meta.url), "utf8")) as T;
const raw = json<RawEnhanceConfig>("enhance.json");
const cfg = resolveEnhance("test", raw);
const eq = resolveEquipment("test", json<RawEquipmentConfig>("equipment.json"), json<AffixConfig>("affixes.json"));
const price = (id: string): number => findEquipDef(eq, id)!.price!;

test("正式區塊沒有數值 → 不能強化、強化值不加能力（不自行假設）", () => {
  const off = resolveEnhance("official", raw);
  assert.deepEqual([off.steps, off.bonusPerPlusPct, off.missing.length], [null, null, 2]);
  assert.deepEqual(validateEnhance(off), []);
  assert.equal(enhanceCost(off, 1400, 0), null);
  assert.equal(enhanceBlocked(off, 1400, 0, 99999), "enhance_unset");
  assert.equal(rollEnhance(off, 0, 0), null);
  assert.equal(expectedEnhance(off, 1400, 10), null);
  assert.equal(enhancedBase(off, 48, 10), 48);
});

test("測試區塊：10 階、通過設定檢查；平衡型＝失敗只有「維持」或「退一級」，+1～+3 必定成功", () => {
  assert.deepEqual(validateEnhance(cfg), []);
  assert.equal(cfg.steps!.length, 10);
  assert.deepEqual(cfg.steps!.map((s) => s.successRate), [100, 100, 100, 80, 70, 60, 50, 40, 30, 20]);
  assert.deepEqual(cfg.steps!.map((s) => s.onFail), ["keep", "keep", "keep", "keep", "keep", "keep", "down", "down", "down", "down"]);
  assert.ok(cfg.steps!.every((s) => s.onFail === "keep" || s.onFail === "down"), "不會損壞、不會歸零");
});

test("設定檢查抓得到錯誤：成功率 0、越強化越容易、越強化越便宜、+1 退一級、階數不對", () => {
  const bad = (f: (c: EnhanceCfg) => void): string[] => {
    const c = structuredClone(cfg);
    f(c);
    return validateEnhance(c);
  };
  assert.ok(bad((c) => (c.steps![9]!.successRate = 0)).length > 0);
  assert.ok(bad((c) => (c.steps![5]!.successRate = 90)).some((e) => e.includes("成功率不能比")));
  assert.ok(bad((c) => (c.steps![9]!.costPct = 1)).some((e) => e.includes("費用不能比")));
  assert.ok(bad((c) => (c.steps![0]!.onFail = "down")).some((e) => e.includes("+1")));
  assert.ok(bad((c) => c.steps!.pop()).some((e) => e.includes("10 階")));
  assert.ok(bad((c) => (c.steps![3]!.onFail = "break" as never)).length > 0);
  assert.ok(bad((c) => (c.bonusPerPlusPct = 50)).length > 0);
});

test("加成：每 +1 基礎能力 +5%，+10＝1.5 倍；不四捨五入到整數（全身加總後才四捨五入）", () => {
  assert.equal(enhancedBase(cfg, 48, 0), 48);
  assert.equal(enhancedBase(cfg, 48, 1), 50.4);
  assert.equal(enhancedBase(cfg, 48, 10), 72);
  assert.equal(enhancedBase(cfg, 2, 1), 2.1);
  assert.equal(enhancedBase(cfg, 2, 10), 3);
  assert.equal(enhancedBase(cfg, 48, 11), 72, "超過上限當成 +10");
  assert.equal(enhancedBase(cfg, 48, -1), 48);
  // Lv.20 一整套全部 +10：攻擊 48 → 72、防禦 44 → 66、生命 100 → 150
  const sum = (ids: string[], plus: number): number => ids.reduce((a, id) => a + enhancedBase(cfg, findEquipDef(eq, id)!.base!, plus), 0);
  assert.deepEqual([sum(["t4_weapon_sword"], 10), sum(["t4_headwear", "t4_clothes", "t4_pants", "t4_shoes"], 10), sum(["t4_earrings", "t4_back"], 10)], [72, 66, 150]);
});

test("費用：NPC 價格的百分比，每一級不便宜於上一級；檢查順序 未定案 → 已滿 → 沒有價格 → 金幣不足", () => {
  const p = price("t4_weapon_sword");
  assert.equal(p, 1400);
  assert.deepEqual([0, 3, 6, 9].map((k) => enhanceCost(cfg, p, k)), [56, 84, 112, 140]);
  assert.equal(enhanceCost(cfg, p, 10), null, "+10 不能再強化");
  assert.equal(enhanceCost(cfg, null, 0), null);
  assert.equal(enhanceCost(cfg, 10, 0), 1, "最少 1 金幣");
  assert.equal(enhanceBlocked(cfg, p, 10, 99999), "max_plus");
  assert.equal(enhanceBlocked(cfg, null, 0, 99999), "price_unset");
  assert.equal(enhanceBlocked(cfg, p, 0, 55), "not_enough_gold");
  assert.equal(enhanceBlocked(cfg, p, 0, 56), null);
});

test("擲骰：亂數 × 100 小於成功率＝成功；失敗依那一級的處理（維持／退一級），不會低於 0、不會消失", () => {
  assert.deepEqual(rollEnhance(cfg, 0, 0.999), { ok: true, from: 0, to: 1 }, "+1 必定成功");
  assert.deepEqual(rollEnhance(cfg, 3, 0.79), { ok: true, from: 3, to: 4 });
  assert.deepEqual(rollEnhance(cfg, 3, 0.8), { ok: false, from: 3, to: 3 }, "+4 失敗：維持 +3");
  assert.deepEqual(rollEnhance(cfg, 6, 0.49), { ok: true, from: 6, to: 7 });
  assert.deepEqual(rollEnhance(cfg, 6, 0.5), { ok: false, from: 6, to: 5 }, "+7 失敗：退到 +5");
  assert.deepEqual(rollEnhance(cfg, 9, 0.2), { ok: false, from: 9, to: 8 });
  assert.equal(rollEnhance(cfg, 10, 0), null);
  // 任何一級、任何亂數：結果只會是 +1、維持、−1 三種
  for (let k = 0; k < 10; k++) for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
    const x = rollEnhance(cfg, k, r)!;
    assert.ok(x.to === k + 1 || x.to === k || x.to === k - 1);
    assert.ok(x.to >= 0);
  }
});

test("期望值（公式）和實際擲骰（固定種子、每個目標 4000 次）一致；Lv.20 武器 +6 約 530 金幣、+10 約 14,400 金幣", () => {
  const p = price("t4_weapon_sword");
  const e6 = expectedEnhance(cfg, p, 6)!;
  const e10 = expectedEnhance(cfg, p, 10)!;
  assert.ok(Math.abs(e6.gold - 532) < 2 && Math.abs(e6.attempts - 7.35) < 0.01, JSON.stringify(e6));
  assert.ok(Math.abs(e10.gold - 14392) < 30 && Math.abs(e10.attempts - 134) < 0.5, JSON.stringify(e10));
  assert.deepEqual(expectedEnhance(cfg, p, 0), { attempts: 0, gold: 0 });
  const rng = createRng(20261225);
  for (const target of [4, 7, 10]) {
    const N = 4000;
    let gold = 0;
    let attempts = 0;
    for (let i = 0; i < N; i++) {
      let plus = 0;
      while (plus < target) {
        gold += enhanceCost(cfg, p, plus)!;
        attempts++;
        plus = rollEnhance(cfg, plus, rng.next())!.to;
      }
    }
    const e = expectedEnhance(cfg, p, target)!;
    assert.ok(Math.abs(gold / N / e.gold - 1) < 0.06, `+${target} 金幣：模擬 ${gold / N}，公式 ${e.gold}`);
    assert.ok(Math.abs(attempts / N / e.attempts - 1) < 0.06, `+${target} 次數：模擬 ${attempts / N}，公式 ${e.attempts}`);
  }
});
