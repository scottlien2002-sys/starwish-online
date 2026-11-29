import { test } from "node:test";
import assert from "node:assert/strict";
import { BOSS_SKILL_FX, skillTimeline, inCone, coneApex, JUNKYARD_ATTACK_FX } from "../../src/combat-vfx/core/monsterFx.ts";
import { FX_KEY_LIST, SFX_KEY_LIST } from "../../src/combat-vfx/core/classKits.ts";

// GLB M014_ScrapMechKing_Rig_V1_1 extras.monster.bossAttack2（C 交付，assets/monster-m014-coreblast）
const GLB = { clip: "AttackCoreBlast", chargeStart: 0.2, releaseTime: 1.6, jetEnd: 2.3, clipEnd: 3.0, localOffsetM: [0.0, 0.476, 1.048] };

test("M014 魔導核心噴射：時間、掛點與動作檔一致；原本的重拳震地配方保留", () => {
  const d = BOSS_SKILL_FX.M014_CoreBlast!;
  assert.equal(d.clip, GLB.clip);
  assert.equal(d.chargeFrom, GLB.chargeStart);
  assert.equal(d.releaseAt, GLB.releaseTime);
  assert.equal(d.jetEnd, GLB.jetEnd);
  assert.equal(d.clipEnd, GLB.clipEnd);
  assert.deepEqual(d.coreSocket.localOffset, GLB.localOffsetM);
  assert.ok(d.hitTicks.every((h) => h >= d.releaseAt && h <= d.jetEnd));
  assert.ok(d.releaseAt - d.chargeFrom >= 1.0, "蓄力（扇形預警）至少 1 秒");
  for (const k of Object.values(d.sfx)) assert.ok(SFX_KEY_LIST.includes(k));
  assert.ok(FX_KEY_LIST.includes("chargeAura") && FX_KEY_LIST.includes("groundCrack") && FX_KEY_LIST.includes("dustRing"));
  assert.equal(JUNKYARD_ATTACK_FX.M014!.hitTime, 1.35);
  assert.ok(JUNKYARD_ATTACK_FX.M014!.telegraph);
});

test("同步事件表：依時間排序、攻速縮放、預警在噴射前結束", () => {
  const d = BOSS_SKILL_FX.M014_CoreBlast!;
  const ev = skillTimeline(d);
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i]!.t >= ev[i - 1]!.t);
  const kinds = ev.map((e) => e.kind);
  assert.ok(kinds.indexOf("telegraphStart") < kinds.indexOf("release"));
  assert.equal(ev.filter((e) => e.kind === "hit").length, d.hitTicks.length);
  assert.equal(ev.at(-1)!.kind, "end");
  const fast = skillTimeline(d, 2);
  assert.ok(Math.abs(fast.find((e) => e.kind === "release")!.t - d.releaseAt / 2) < 1e-9);
});

test("扇形判定 inCone（XZ）：半徑、角度、朝向", () => {
  const d = BOSS_SKILL_FX.M014_CoreBlast!;
  const apex = coneApex(d, { x: 0, z: 0 }, 0);
  assert.ok(Math.abs(apex.z - d.cone.apexForward) < 1e-9);
  assert.equal(inCone({ x: 0, z: 5 }, apex, 0, 9, 50), true);
  assert.equal(inCone({ x: 0, z: 11 }, apex, 0, 9, 50), false);          // 超過半徑
  assert.equal(inCone({ x: 4, z: apex.z + 4 }, apex, 0, 9, 50), false);  // 45° 在 25° 半角之外
  assert.equal(inCone({ x: 0, z: -3 }, apex, 0, 9, 50), false);          // 背後
  assert.equal(inCone({ x: 5, z: 0.5 }, { x: 0, z: 0 }, Math.PI / 2, 9, 50), true);   // 朝 +X
});
