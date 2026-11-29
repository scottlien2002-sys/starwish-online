/**
 * 2026-11-29 世界美術統一（星芽原野）：怪物出生區花草密度 −30%；其他區域完全不變；樹木、小物、碰撞不變
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { StarsproutTerrain } from "../../src/maps/starsprout/terrain.ts";
import { VEG_ART, VEG_HQ, VEG_LITE, buildVegetation, inSpawnZone } from "../../src/maps/starsprout/vegetation.ts";

const terrain = new StarsproutTerrain();

for (const [name, opt] of [["HQ", VEG_HQ], ["Lite", VEG_LITE]] as const) {
  test(`星芽原野出生區花草 −30%（${name}）`, () => {
    VEG_ART.spawnThin = 0;
    const a = buildVegetation(terrain, opt);
    VEG_ART.spawnThin = 0.3;
    const b = buildVegetation(terrain, opt);
    assert.deepEqual(b.trees, a.trees, "樹木不變");
    assert.deepEqual(b.smalls, a.smalls, "小物不變");
    assert.deepEqual(b.colliders, a.colliders, "碰撞不變");
    for (const key of ["grass", "flowers"] as const) {
      const inA = a[key].filter((g) => inSpawnZone(g.x, g.z)).length;
      const inB = b[key].filter((g) => inSpawnZone(g.x, g.z)).length;
      const outA = a[key].filter((g) => !inSpawnZone(g.x, g.z));
      const outB = b[key].filter((g) => !inSpawnZone(g.x, g.z));
      assert.deepEqual(outB, outA, `${key} 出生區外不變`);
      const cut = 1 - inB / inA;
      assert.ok(cut > 0.25 && cut < 0.35, `${key} 出生區減少 ${(cut * 100).toFixed(1)}%（目標 30%）`);
      console.log(`${name} ${key}: 出生區 ${inA} → ${inB}（−${(cut * 100).toFixed(1)}%），全圖 ${a[key].length} → ${b[key].length}`);
    }
  });
}
