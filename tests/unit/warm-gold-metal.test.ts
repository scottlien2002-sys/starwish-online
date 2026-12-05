// 角色金飾暖色反射環境（Claude C）：立方體貼圖的上下方向與色調
import { test } from "node:test";
import assert from "node:assert/strict";
import { warmGoldEnvFaces, WARM_GOLD_ENV_SIZE } from "../../src/characters/warmGoldEnvData.ts";

const lum = (d: Uint8Array, i: number) => 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
const mean = (d: Uint8Array) => {
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += lum(d, i);
  return s / (d.length / 4);
};

test("暖色環境：+Y（上）最亮、−Y（下）最暗、側面上半比下半亮（不會上下顛倒）", () => {
  const f = warmGoldEnvFaces();
  const n = WARM_GOLD_ENV_SIZE;
  assert.equal(f.length, 6);
  const up = mean(f[2]!), down = mean(f[3]!);
  assert.ok(up > down + 80, `up ${up} down ${down}`);
  for (const side of [0, 1, 4, 5]) {
    const d = f[side]!;
    const top = lum(d, ((1 * n) + n / 2) * 4), bottom = lum(d, (((n - 2) * n) + n / 2) * 4);
    assert.ok(top > bottom + 60, `face ${side}: top ${top} bottom ${bottom}`);
  }
});

test("暖色環境：每個像素都是暖色（R ≥ G ≥ B），沒有藍綠", () => {
  for (const d of warmGoldEnvFaces()) for (let i = 0; i < d.length; i += 4) assert.ok(d[i]! >= d[i + 1]! && d[i + 1]! >= d[i + 2]!, `${d[i]},${d[i + 1]},${d[i + 2]}`);
});
