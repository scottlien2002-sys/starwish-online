import { test } from "node:test";
import assert from "node:assert/strict";
import { TIER_PRESETS } from "../../src/render/graphicsTiers.ts";
import { qualitySettings } from "../../src/render/quality.ts";
import { WORLD_SHADOW_BOX, wantsLegacyWorldQuality, worldQualitySettings } from "../../src/render/worldQuality.ts";
import { shadowSpec } from "../../src/maps/village/villagePerf.ts";

test("8.8-P1 高畫質：套用 Stage 6.4 定案（PCF 1024、剔除、1.25x），不是 PCSS 2048", () => {
  const h = worldQualitySettings("high");
  assert.equal(h.source, "stage64");
  assert.equal(h.shadows.filter, "pcf");
  assert.equal(h.shadows.mapSize, 1024);
  assert.equal(h.shadows.mapSize, shadowSpec(TIER_PRESETS.high.shadow).size);
  assert.equal(h.shadows.pcfQuality, shadowSpec(TIER_PRESETS.high.shadow).filtering);
  assert.equal(h.maxPixelRatio, TIER_PRESETS.high.maxRes);
  assert.equal(h.maxPixelRatio, 1.25);
  assert.equal(h.world.worldCasters, true, "建築、NPC 陰影保留");
  assert.equal(h.world.casterCull, true);
  // 剔除半徑涵蓋整個 ±22 m 陰影盒（半對角線），盒角的建築影子不會消失
  assert.ok(h.world.range >= Math.hypot(WORLD_SHADOW_BOX, WORLD_SHADOW_BOX) - 0.01);
  assert.equal(h.world.range, TIER_PRESETS.high.shadowRange);
});

test("8.8-P1 中、低畫質：維持現行設定（使用者決策；中畫質不加建築陰影）", () => {
  for (const l of ["medium", "low"] as const) {
    const w = worldQualitySettings(l);
    const old = qualitySettings(l);
    assert.equal(w.maxPixelRatio, old.maxPixelRatio);
    assert.deepEqual(w.shadows, old.shadows);
    assert.equal(w.postProcess, old.postProcess);
    assert.equal(w.canvasAntialias, old.canvasAntialias);
    assert.equal(w.world.worldCasters, false);
  }
});

test("8.8-P1 舊設定對照（&wq=legacy）＝P1 之前的行為", () => {
  const h = worldQualitySettings("high", { legacy: true });
  assert.equal(h.source, "legacy");
  assert.equal(h.shadows.filter, "contact");
  assert.equal(h.shadows.mapSize, 2048);
  assert.equal(h.maxPixelRatio, 2);
  assert.equal(h.world.worldCasters, true);
  assert.equal(h.world.casterCull, false);
  assert.equal(worldQualitySettings("medium", { legacy: true }).world.worldCasters, false);
  assert.equal(wantsLegacyWorldQuality(new URLSearchParams("wq=legacy")), true);
  assert.equal(wantsLegacyWorldQuality(new URLSearchParams("")), false);
});

test("8.8-P1 HQ 模型與材質相關設定不受影響（色調映射、環境貼圖照舊）", () => {
  const h = worldQualitySettings("high");
  const old = qualitySettings("high");
  assert.deepEqual(h.toneMapping, old.toneMapping);
  assert.equal(h.environmentMap, old.environmentMap);
  assert.deepEqual(h.bloom, old.bloom);
});
