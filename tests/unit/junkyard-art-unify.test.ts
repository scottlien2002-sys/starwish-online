/**
 * 2026-11-29 世界美術統一（星廢垃圾場）：一般垃圾尺寸上限、卡牆、懸空檢查
 * - 道路／坡道／橋／怪物區 12 m 內：單件最大邊 ≤ 角色身高 × 2；遠處 ≤ × 3（地標不在 scatter 內，豁免）
 * - 件數不變（不做 +10%）：上限只改大小，不改擺放位置與數量
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { groundHeight, insideColliders, SCATTER_COLLIDERS } from "../../src/maps/junkyard/terrain.ts";
import { CHAR_HEIGHT, JUNK_SIZE, nearPlayArea, SCATTER_OPTS, SCATTER_TIERS, scatterAll } from "../../src/maps/junkyard/scatter.ts";

const blocked = (x: number, z: number, p: number): boolean => insideColliders(SCATTER_COLLIDERS, x, z, p);

for (const tierName of ["high", "medium", "low"] as const) {
  test(`junkyard 垃圾尺寸上限（${tierName}）`, () => {
    SCATTER_OPTS.cap = false;
    const before = scatterAll(groundHeight, blocked, SCATTER_TIERS[tierName]);
    SCATTER_OPTS.cap = true;
    const r = scatterAll(groundHeight, blocked, SCATTER_TIERS[tierName]);
    assert.deepEqual(r.counts, before.counts, "件數不變");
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
          const g = groundHeight(it.x, it.z);
          if (it.y > g + 0.05) continue; // 垃圾堆刻意疊高的件
          moundItems++;
          let minG = Infinity;
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            minG = Math.min(minG, groundHeight(it.x + Math.cos(a) * size * 0.5, it.z + Math.sin(a) * size * 0.5));
          }
          if (it.y - minG > 0.2 * size) floating++;
        }
    assert.ok(floating / moundItems < 0.12, `下坡側懸空比例 ${((floating / moundItems) * 100).toFixed(1)}% 應 < 12%`);
  });
}
