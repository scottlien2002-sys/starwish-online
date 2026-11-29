import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeBossEvent, planBossCast, remainingPlan, castContains, bossClipTime, BOSS_SERVER_SKILLS, M014_OFFICIAL_MODEL, LATE_HIT_GRACE_S,
  type BossServerEvent } from "../../src/combat-vfx/core/bossSync.ts";
import { JUNKYARD_ATTACK_FX, BOSS_SKILL_FX } from "../../src/combat-vfx/core/monsterFx.ts";

// D 的 boss 事件（Stage 8.7 交接 §2.4 的格式；數值＝C 的建議範圍，倍率 1）
const SLAM: BossServerEvent = { k: "boss", bc: 7, m: 3, s: "M014_Slam", st: 100_000, x: 1000, z: -500, y: 0, r: 1000, sh: 1, cx: 1000, cz: -417, rad: 410, tf: 150, tu: 1350, hs: [1350], dur: 2600 };
const CONE: BossServerEvent = { k: "boss", bc: 8, m: 3, s: "M014_CoreBlast", st: 200_000, x: 0, z: 0, y: 1571, r: 1000, sh: 2, cx: 124, cz: 0, rad: 900, ang: 50, tf: 200, tu: 1600, hs: [1650, 1900, 2150], dur: 3000 };

const times = (p: { kind: string; at: number }[], k: string) => p.filter((e) => e.kind === k).map((e) => +e.at.toFixed(3));

test("decodeBossEvent：單位換算與 D 的 NetClient 相同", () => {
  const c = decodeBossEvent(SLAM, 100_450);
  assert.equal(c.startedAgoS, 0.45);
  assert.deepEqual(c.origin, { x: 10, z: -5 });
  assert.deepEqual(c.centre, { x: 10, z: -4.17 });
  assert.equal(c.radius, 4.1);
  assert.equal(c.shape, "circle");
  assert.deepEqual(c.telegraph, { fromS: 0.15, untilS: 1.35 });
  assert.deepEqual(c.hitTimesS, [1.35]);
  assert.equal(c.durationS, 2.6);
  const k = decodeBossEvent(CONE, 199_000);
  assert.equal(k.startedAgoS, 0, "伺服器時間比開始早（時鐘誤差）時不會變負的");
  assert.equal(k.angleDeg, 50);
  assert.equal(k.yaw, 1.571);
});

test("M014 正式採用 V1.1：兩招都對到 V1.1 的動作，V1 保留", () => {
  assert.equal(M014_OFFICIAL_MODEL.version, "V1.1");
  assert.ok(M014_OFFICIAL_MODEL.hq.includes("V1_1") && M014_OFFICIAL_MODEL.lite.includes("V1_1"));
  assert.ok(M014_OFFICIAL_MODEL.clips.includes("Attack") && M014_OFFICIAL_MODEL.clips.includes("AttackCoreBlast"));
  assert.equal(BOSS_SERVER_SKILLS.M014_Slam!.clip, "Attack");
  assert.equal(BOSS_SERVER_SKILLS.M014_CoreBlast!.clip, "AttackCoreBlast");
  assert.ok(M014_OFFICIAL_MODEL.previous.hq.endsWith("V1_HQ.glb"));
});

test("重拳震地：預警圈的時間、中心、半徑都用伺服器的值（不是固定 4.1 m）", () => {
  const big = decodeBossEvent({ ...SLAM, rad: 520, cx: 1200, cz: -300, tf: 120, tu: 1080, hs: [1080], dur: 2080, r: 1250 }, 100_000);
  const p = planBossCast(big);
  const tel = p.find((e) => e.kind === "telegraph")!;
  assert.deepEqual([tel.at, tel.until], [0.12, 1.08]);
  assert.deepEqual(times(p, "hit"), [1.08]);
  assert.equal(p.at(-1)!.kind, "end");
  assert.ok(castContains(big, { x: 12 + 5.1, z: -3 }) && !castContains(big, { x: 12 + 5.3, z: -3 }));
  // 配方本身沒有改（單機照舊）
  assert.equal(JUNKYARD_ATTACK_FX.M014!.telegraph!.radius, 4.1);
});

test("魔導核心噴射：扇形、噴射、三段命中跟著伺服器時間；倍率 1.25", () => {
  const c = decodeBossEvent({ ...CONE, r: 1250, tf: 160, tu: 1280, hs: [1320, 1520, 1720], dur: 2400 }, 200_000);
  const p = planBossCast(c);
  const tel = p.find((e) => e.kind === "telegraph")!;
  const rel = p.find((e) => e.kind === "release")!;
  assert.deepEqual([tel.at, tel.until], [0.16, 1.28]);
  assert.equal(rel.at, 1.28);
  assert.ok(Math.abs(rel.until! - BOSS_SKILL_FX.M014_CoreBlast!.jetEnd / 1.25) < 1e-9);
  assert.deepEqual(times(p, "hit"), [1.32, 1.52, 1.72]);
  assert.equal(p.at(-1)!.at, 2.4);
});

test("晚加入／重連：只畫剩下的部分，過去太久的命中不補畫", () => {
  const p = planBossCast(decodeBossEvent(CONE, 200_000));
  const at = (ago: number) => remainingPlan(p, ago).map((e) => e.kind + (e.index ?? ""));
  assert.deepEqual(at(0), ["charge", "telegraph", "release", "hit0", "hit1", "hit2", "end"]);
  assert.deepEqual(at(0.9), ["charge", "telegraph", "release", "hit0", "hit1", "hit2", "end"]);
  assert.deepEqual(at(1.58), ["release", "hit0", "hit1", "hit2", "end"], "預警剩 0.02 s：不畫");
  assert.deepEqual(at(1.95), ["release", "hit1", "hit2", "end"], "第 1 段已過 0.30 s（> 0.25）不補");
  assert.deepEqual(at(2.5), ["end"]);
  const s = planBossCast(decodeBossEvent(SLAM, 0));
  assert.deepEqual(remainingPlan(s, 1.35 + LATE_HIT_GRACE_S - 0.01).map((e) => e.kind), ["hit", "end"]);
  assert.deepEqual(remainingPlan(s, 1.8).map((e) => e.kind), ["end"]);
});

test("動作從已過時間開始（動作檔時間＝已過 × 倍率）", () => {
  assert.equal(bossClipTime({ startedAgoS: 0.8, rate: 1.25 }), 1);
  assert.equal(bossClipTime({ startedAgoS: -1, rate: 1 }), 0);
});
