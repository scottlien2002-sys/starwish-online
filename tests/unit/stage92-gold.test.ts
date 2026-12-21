import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";
import { JY_ANIM, JY_TEST_PARAMS } from "../../multiplayer/server/junkyard/junkyardTest.ts";
import { resolveEconomy, rollGold, type RawEconomy } from "../../src/economy/economyConfig.ts";

/**
 * Stage 9.2b 金幣掉落表（economy.json test.goldDrops；設計見 docs/autonomous/GAME_DESIGN_DOCUMENT.md §金幣）。
 * 單機（StarsproutGame → rollGold）與多人伺服器（FieldCombat → rollGold）讀同一份表、同一個函式。
 */
const raw = JSON.parse(readFileSync(new URL("../../src/config/economy.json", import.meta.url), "utf8")) as RawEconomy;
const eco = resolveEconomy("test", raw);

interface Row { id: string; level: number; rank: string }
const rows: Row[] = [
  ...MONSTER_DEFINITIONS.filter((m) => !m.testOnly).map((m) => ({ id: m.monsterId, level: m.level, rank: m.rank ?? "normal" })),
  ...JY_ANIM.map((a) => ({ id: a.monsterId, level: JY_TEST_PARAMS[a.code]!.level, rank: JY_TEST_PARAMS[a.code]!.rank })),
].sort((a, b) => a.level - b.level);
const avg = (id: string): number => (eco.goldDrops[id]![0] + eco.goldDrops[id]![1]) / 2;

test("Stage 9.2b：M001～M014 都有金幣掉落範圍（整數、下限 ≤ 上限、> 0），表裡沒有不存在的怪物", () => {
  assert.equal(rows.length, 14);
  for (const r of rows) {
    const g = eco.goldDrops[r.id];
    assert.ok(g, `${r.id} 有金幣表`);
    assert.ok(Number.isInteger(g[0]) && Number.isInteger(g[1]) && g[0] > 0 && g[0] <= g[1], `${r.id} ${JSON.stringify(g)}`);
  }
  assert.deepEqual(Object.keys(eco.goldDrops).sort(), rows.map((r) => r.id).sort());
  assert.deepEqual(eco.goldDrops.star_dew_bobo, [3, 8], "星露啵啵維持 3～8（Stage 7 起的測試設定）");
});

test("Stage 9.2b：rollGold 一定落在範圍內（含邊界）；不在表裡的怪物 → 0", () => {
  for (const r of rows) {
    const [a, b] = eco.goldDrops[r.id]!;
    assert.equal(rollGold(eco, r.id, 0), a);
    assert.equal(rollGold(eco, r.id, 0.999999), b);
    for (let i = 0; i < 50; i++) {
      const g = rollGold(eco, r.id, i / 50);
      assert.ok(Number.isInteger(g) && g >= a && g <= b, `${r.id} ${g}`);
    }
  }
  assert.equal(rollGold(eco, "no_such_monster", 0.5), 0);
});

test("Stage 9.2b：一般怪的金幣隨等級增加；精英約 4～7 倍、Boss 約 15～30 倍（相對前一種一般怪）", () => {
  const normals = rows.filter((r) => r.rank === "normal");
  for (let i = 1; i < normals.length; i++) assert.ok(avg(normals[i]!.id) > avg(normals[i - 1]!.id), `${normals[i]!.id} > ${normals[i - 1]!.id}`);
  for (const r of rows.filter((x) => x.rank !== "normal")) {
    const base = avg(normals.filter((n) => n.level <= r.level).at(-1)!.id);
    const ratio = avg(r.id) / base;
    if (r.rank === "elite") assert.ok(ratio >= 4 && ratio <= 7, `${r.id} 精英倍率 ${ratio.toFixed(1)}`);
    else assert.ok(ratio >= 15 && ratio <= 30, `${r.id} Boss 倍率 ${ratio.toFixed(1)}`);
  }
});

test("Stage 9.2b：正式模式（cfg=official）仍未定案 → 不掉金幣（沒有被這次修改影響）", () => {
  const off = resolveEconomy("official", raw);
  assert.equal(rollGold(off, "star_dew_bobo", 0.5), 0);
  assert.equal(rollGold(off, "junk_slime", 0.5), 0);
  assert.ok(off.missing.includes("怪物金幣掉落量"));
});
