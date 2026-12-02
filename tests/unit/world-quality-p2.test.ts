import { test } from "node:test";
import assert from "node:assert/strict";
import { qualitySettings } from "../../src/render/quality.ts";
import { WORLD_SHADOW_BOX_HALF_DIAG, worldQualitySettings } from "../../src/render/worldQuality.ts";
import { reachPerHeight, shadowMayReach } from "../../src/render/shadowCull.ts";

test("8.8-P2 三張地圖高畫質：PCF 1024、上限 1.25x；陰影剔除依地圖", () => {
  const modes = { village: "village-radius", starsprout: "shadow-reach", junkyard: "map-native" } as const;
  for (const map of ["village", "starsprout", "junkyard"] as const) {
    const h = worldQualitySettings("high", { map });
    assert.equal(h.shadows.filter, "pcf", map);
    assert.equal(h.shadows.mapSize, 1024, map);
    assert.equal(h.maxPixelRatio, 1.25, map);
    assert.equal(h.world.worldCasters, true, `${map}：場景陰影保留`);
    assert.equal(h.world.cullMode, modes[map]);
  }
  // 村莊＝P1 已驗收（不變）
  const v = worldQualitySettings("high");
  assert.equal(v.world.cullMode, "village-radius");
  assert.equal(v.world.range, 31.5);
});

test("8.8-P2 中、低畫質：三張地圖都維持現行設定", () => {
  for (const map of ["village", "starsprout", "junkyard"] as const)
    for (const l of ["medium", "low"] as const) {
      const w = worldQualitySettings(l, { map });
      const old = qualitySettings(l);
      assert.deepEqual(w.shadows, old.shadows, `${map} ${l}`);
      assert.equal(w.maxPixelRatio, old.maxPixelRatio);
      assert.equal(w.world.worldCasters, false, "原野道具、植被只有高畫質投射（和改善前相同）");
    }
});

test("8.8-P2 舊設定對照（&wq=legacy）：原野、垃圾場＝改善前（PCSS 2048、2x）", () => {
  for (const map of ["starsprout", "junkyard"] as const) {
    const h = worldQualitySettings("high", { map, legacy: true });
    assert.equal(h.source, "legacy");
    assert.equal(h.shadows.filter, "contact");
    assert.equal(h.shadows.mapSize, 2048);
    assert.equal(h.maxPixelRatio, 2);
    assert.equal(h.world.worldCasters, true);
  }
  assert.equal(worldQualitySettings("high", { map: "starsprout", legacy: true }).world.cullMode, "none");
  assert.equal(worldQualitySettings("high", { map: "junkyard", legacy: true }).world.cullMode, "map-native", "垃圾場原本就有地標範圍");
});

test("8.8-P2 原野陰影剔除：依影子能伸多遠判斷，大型地標離得遠也保留", () => {
  // 原野太陽方向（StarsproutGame）：(-0.45, -1, 0.35)
  const k = { boxHalfDiag: WORLD_SHADOW_BOX_HALF_DIAG, reachPerHeight: reachPerHeight({ x: -0.45, y: -1, z: 0.35 }), margin: 2 };
  assert.ok(Math.abs(k.reachPerHeight - Math.hypot(0.45, 0.35)) < 1e-9);
  // 小物件（半徑 1、高 2 m）：35 m 外不畫；30 m 內畫
  assert.equal(shadowMayReach({ distXZ: 36, radius: 1, top: 2, ground: 0 }, k), false);
  assert.equal(shadowMayReach({ distXZ: 30, radius: 1, top: 2, ground: 0 }, k), true);
  // 大型地標（半徑 9、高 18 m）：45 m 外仍保留（影子能伸 9＋18×0.57≈19 m）
  assert.equal(shadowMayReach({ distXZ: 45, radius: 9, top: 18, ground: 0 }, k), true);
  assert.equal(shadowMayReach({ distXZ: 60, radius: 9, top: 18, ground: 0 }, k), false);
  // 高度用「離地面」計算：山坡上的物件不會因為海拔高被誤判成很高
  assert.equal(shadowMayReach({ distXZ: 36, radius: 1, top: 22, ground: 20 }, k), false);
  // 剔除距離一定涵蓋整個陰影盒（盒角）
  assert.equal(shadowMayReach({ distXZ: WORLD_SHADOW_BOX_HALF_DIAG, radius: 0, top: 0, ground: 0 }, k), true);
});
