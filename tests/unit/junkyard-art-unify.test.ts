/**
 * 2026-11-29 世界美術統一（星廢垃圾場）：一般垃圾尺寸上限、卡牆、懸空檢查
 * - 道路／坡道／橋／怪物區 12 m 內：單件最大邊 ≤ 角色身高 × 2；遠處 ≤ × 3（地標不在 scatter 內，豁免）
 * - 不做 +10%：上限只改大小與埋深；仍懸空的少數件移除（不補件）
 * - 懸空：地面上的單件（非刻意疊高）下坡側間隙 ≤ 18% 尺寸
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { groundHeight, insideColliders, SCATTER_COLLIDERS, TERRAIN_MESH_STEP, terrainMeshHeight } from "../../src/maps/junkyard/terrain.ts";
import { CHAR_HEIGHT, FLOAT_TOL, JUNK_SIZE, nearPlayArea, SCATTER_OPTS, SCATTER_TIERS, scatterAll } from "../../src/maps/junkyard/scatter.ts";

const blocked = (x: number, z: number, p: number): boolean => insideColliders(SCATTER_COLLIDERS, x, z, p);

for (const tierName of ["high", "medium", "low"] as const) {
  test(`junkyard 垃圾尺寸上限（${tierName}）`, () => {
    SCATTER_OPTS.cap = false;
    const before = scatterAll(groundHeight, blocked, SCATTER_TIERS[tierName]);
    SCATTER_OPTS.cap = true;
    // 與遊戲相同：y 貼在該畫質的地形網格上
    const surf = terrainMeshHeight(TERRAIN_MESH_STEP[tierName]);
    const r = scatterAll(groundHeight, blocked, SCATTER_TIERS[tierName], surf);
    const { mound, floatRemoved, pileItems, ...rest } = r.counts;
    const { mound: mound0, floatRemoved: _f0, pileItems: pile0, ...rest0 } = before.counts;
    assert.deepEqual(rest, rest0, "垃圾山以外的件數不變");
    assert.equal(mound + pileItems + floatRemoved, mound0 + pile0, "垃圾山＋垃圾堆件數＝原件數－懸空移除");
    assert.ok(floatRemoved / mound0 < 0.06, `懸空移除 ${floatRemoved} 件（${((floatRemoved / mound0) * 100).toFixed(1)}%）應 < 6%`);
    console.log(`${tierName}: 垃圾山 ${mound0} → ${mound}（懸空移除 ${floatRemoved}）`);
    let moundItems = 0;
    let floating = 0;
    for (const [, byType] of r.junk)
      for (const [type, list] of byType)
        for (const it of list) {
          if (it.small) continue;
          const size = it.s * JUNK_SIZE[type];
          const cap = (nearPlayArea(it.x, it.z) ? 2 : 3) * CHAR_HEIGHT;
          assert.ok(size <= cap + 1e-6, `${type} (${it.x.toFixed(1)},${it.z.toFixed(1)}) 尺寸 ${size.toFixed(2)} m 超過 ${cap} m`);
          if (size > 0.8) assert.ok(!blocked(it.x, it.z, size * 0.45), `${type} (${it.x.toFixed(1)},${it.z.toFixed(1)}) 卡進碰撞物`);
          const g = surf(it.x, it.z);
          if (it.y > g + 0.05) continue; // 垃圾堆刻意疊高的件
          moundItems++;
          let minG = Infinity;
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            minG = Math.min(minG, surf(it.x + Math.cos(a) * size * 0.5, it.z + Math.sin(a) * size * 0.5));
          }
          if (it.y - minG > FLOAT_TOL * size + 1e-6) floating++;
        }
    assert.equal(floating, 0, `下坡側懸空（相對畫面上的地形網格，間隙 > 18% 尺寸）仍有 ${floating} 件`);
    // 物件中心不可高於網格（中心浮空）
    for (const [, byType] of r.junk) for (const [, list] of byType) for (const it of list) if (!it.small) assert.ok(it.y <= surf(it.x, it.z) + 0.9 * 1.25 + 1e-6);
  });
}
