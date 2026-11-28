import { test } from "node:test";
import assert from "node:assert/strict";
import { JUNKYARD_ATTACK_FX, ELEMENT_PALETTE, attackFxFor, scaledTimes } from "../../src/combat-vfx/core/monsterFx.ts";
import { FX_KEY_LIST, SFX_KEY_LIST } from "../../src/combat-vfx/core/classKits.ts";
import { elementForLevel, behaviourForLevel } from "../../src/combat-vfx/core/monsterRules.ts";

// 動作檔（C 交付，assets/monster-rigs-m008-m014 的 GLB extras.monster.clips.Attack）的命中時間與長度
const GLB_ATTACK = {
  M008: { hit: 0.62, dur: 1.4 }, M009: { hit: 0.50, dur: 1.2 }, M010: { hit: 0.58, dur: 1.4 }, M011: { hit: 0.55, dur: 1.3 },
  M012: { hit: 0.78, dur: 1.9 }, M013: { hit: 0.62, dur: 1.5 }, M014: { hit: 1.35, dur: 2.6 },
} as const;
const ART_ELEMENT = { M008: "water", M009: "fire", M010: "wood", M011: "light", M012: "wood", M013: "dark", M014: "fire" } as const;

test("星廢垃圾場怪物攻擊特效：七隻都有配方、屬性照美術圖、特效與音效都是現有的", () => {
  assert.deepEqual(Object.keys(JUNKYARD_ATTACK_FX).sort(), Object.keys(GLB_ATTACK).sort());
  for (const [id, d] of Object.entries(JUNKYARD_ATTACK_FX)) {
    assert.equal(d.element, ART_ELEMENT[id as keyof typeof ART_ELEMENT], id);
    for (const k of [...d.impact, ...(d.ground ?? []), ...(d.windup ? [d.windup.key] : [])]) assert.ok(FX_KEY_LIST.includes(k), `${id} ${k}`);
    assert.ok(SFX_KEY_LIST.includes(d.sfx), `${id} ${d.sfx}`);
  }
});

test("命中時間與動作檔一致，前搖在命中之前、在動作長度之內", () => {
  for (const [id, d] of Object.entries(JUNKYARD_ATTACK_FX)) {
    const g = GLB_ATTACK[id as keyof typeof GLB_ATTACK];
    assert.equal(d.hitTime, g.hit, id);
    if (d.windup) assert.ok(d.windup.at >= 0 && d.windup.at < d.hitTime && d.windup.at + d.windup.duration <= g.dur, id);
  }
});

test("Boss M014：危險範圍提示在前搖期間顯示、命中時結束；其他怪物沒有", () => {
  const b = JUNKYARD_ATTACK_FX.M014!;
  assert.ok(b.telegraph);
  assert.ok(b.telegraph.from < 0.3 && Math.abs(b.telegraph.until - b.hitTime) < 1e-9);
  assert.ok(b.telegraph.until - b.telegraph.from >= 1.0, "前搖至少 1 秒，玩家看得到");
  for (const id of ["M008", "M009", "M010", "M011", "M012", "M013"]) assert.equal(JUNKYARD_ATTACK_FX[id]!.telegraph, undefined);
});

test("攻速倍率：時間等比例縮短", () => {
  const t = scaledTimes(JUNKYARD_ATTACK_FX.M014!, 1.25);
  assert.ok(Math.abs(t.hitTime - 1.08) < 1e-9);
  assert.ok(Math.abs(t.telegraph!.until - 1.08) < 1e-9);
  assert.equal(attackFxFor("m013_scrap_mantis")?.id, "M013");
  assert.equal(attackFxFor("M001"), null);
});

test("屬性色只是顏色：Lv1～10 無屬性、主動／被動規則沒有改", () => {
  assert.deepEqual(Object.keys(ELEMENT_PALETTE).sort(), ["dark", "fire", "light", "water", "wood"]);
  assert.equal(elementForLevel(10), "neutral");
  assert.equal(elementForLevel(11), null);
  assert.equal(behaviourForLevel(4), "passive");
  assert.equal(behaviourForLevel(5), "aggressive");
});
