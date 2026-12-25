/**
 * 強化 +1～+10 的模擬（純計算，不開遊戲；設計草案用，見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §強化）。
 * 用法：node tools/sim/enhance-sim.ts
 * 資料來源：src/config/enhance.json 的 test 區塊（製作端草案）、src/config/equipment.json 的 test 區塊（裝備價格與基礎能力）、
 * src/core/progression.ts（等級基礎能力）。期望值用 src/economy/enhance.ts 的公式（單元測試和實際擲骰比對過）。
 */
import { readFileSync } from "node:fs";
import { resolveEnhance, expectedEnhance, enhancedBase, type RawEnhanceConfig } from "../../src/economy/enhance.ts";
import { resolveEquipment, applyEquipment, type RawEquipmentConfig } from "../../src/economy/equipment.ts";
import type { AffixConfig } from "../../src/config/validate.ts";
import { baseStatsForLevel } from "../../src/game/fieldRules.ts";

const json = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../src/config/${f}`, import.meta.url), "utf8")) as T;
const cfg = resolveEnhance("test", json<RawEnhanceConfig>("enhance.json"));
const eq = resolveEquipment("test", json<RawEquipmentConfig>("equipment.json"), json<AffixConfig>("affixes.json"));
const TARGETS = [3, 6, 7, 8, 9, 10];

console.log("== 每一級（從 +k 到 +k+1）==");
console.log("到   成功率  失敗      費用（價格的 %）");
for (const s of cfg.steps!) console.log(`+${String(s.to).padEnd(3)} ${String(s.successRate).padStart(4)}%   ${s.onFail === "down" ? "退一級" : "維持  "}   ${s.costPct}%`);

console.log("\n== 從 +0 到 +N 的期望（試幾次／金幣）==");
for (const tier of [1, 2, 3, 4]) {
  const set = eq.defs.filter((d) => d.tier === tier && d.variant !== "staff");
  const weapon = set.find((d) => d.slot === "weapon")!;
  const setPrice = set.reduce((a, d) => a + d.price!, 0);
  const row = (label: string, price: number): string => `${label.padEnd(18)} ` + TARGETS.map((t) => { const e = expectedEnhance(cfg, price, t)!; return `+${t}: ${e.attempts.toFixed(1)} 次／${Math.round(e.gold)}`; }).join("　");
  console.log(row(`Lv.${weapon.level} 武器（${weapon.price}）`, weapon.price!));
  console.log(row(`Lv.${weapon.level} 一整套（${setPrice}）`, setPrice).replace(/[\d.]+ 次／/g, ""));
}

console.log("\n== 一整套同階裝備全部 +N 的能力（沒有鑑定詞條；括號是相對於 +0 的變化）==");
for (const tier of [1, 2, 3, 4]) {
  const set = eq.defs.filter((d) => d.tier === tier && d.variant !== "staff");
  const lv = set[0]!.level;
  const base = baseStatsForLevel(lv);
  const stats = (plus: number): { attack: number; defense: number; maxHp: number } => {
    const b = { attack: 0, defense: 0, maxHp: 0, attackPct: 0, defensePct: 0, attackSpeed: 0, hitRate: 0, critRate: 0, blockRate: 0 };
    for (const d of set) b[d.stat] += enhancedBase(cfg, d.base!, plus);
    return applyEquipment(base, b);
  };
  const s0 = stats(0);
  const pct = (a: number, b: number): string => `${a >= b ? "+" : ""}${(((a - b) / b) * 100).toFixed(1)}%`;
  for (const plus of [0, 3, 6, 10]) {
    const s = stats(plus);
    console.log(`Lv.${lv} 全部 +${String(plus).padEnd(2)} 攻擊 ${s.attack}（${pct(s.attack, s0.attack)}）　防禦 ${s.defense}（${pct(s.defense, s0.defense)}）　生命 ${s.maxHp}（${pct(s.maxHp, s0.maxHp)}）`);
  }
}
