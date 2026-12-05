import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TargetLock, TARGET_ERROR_TEXT, DEMO_SKILL_TARGET_TYPE, pickNearestOnScreen, isTap, type TargetResolver, type LockedTarget } from "../../src/game/targetLock.ts";
import { FieldSkills, type SkillHost, type SkillTarget, type SkillFxHooks } from "../../src/game/fieldSkills.ts";
import { SKILLS } from "../../src/combat-vfx/core/skills.ts";
import { SkillTimeline, type ClipTiming } from "../../src/combat-vfx/core/timeline.ts";

const CLIPS = (JSON.parse(readFileSync(new URL("../../public/combat-vfx/novice_combat_male.json", import.meta.url), "utf8")) as { clips: Record<string, ClipTiming> }).clips;

function world(mons: { id: string; x: number; z: number; alive?: boolean }[], ally?: { id: string; x: number; z: number }) {
  const me = { x: 0, z: 0 };
  const res: TargetResolver = {
    state: (t: LockedTarget) => {
      if (t.kind === "self") return { x: me.x, z: me.z, r: 0, alive: true, present: true };
      if (t.kind === "ally") return ally && ally.id === t.id ? { x: ally.x, z: ally.z, r: 0.3, alive: true, present: true } : null;
      const m = mons.find((x) => x.id === t.id);
      return m ? { x: m.x, z: m.z, r: 0.4, alive: m.alive !== false, present: true } : null;
    },
    self: () => me,
  };
  return { me, res };
}

test("Target Lock：同時只鎖一個；點其他目標切換；取消；目標死亡或消失自動解除", () => {
  const mons = [{ id: "a", x: 0, z: 3 }, { id: "b", x: 2, z: 3, alive: true }];
  const { res } = world(mons);
  const tl = new TargetLock();
  const seen: (string | null)[] = [];
  tl.onChange((t) => seen.push(t?.id ?? null));
  tl.lock({ kind: "enemy", id: "a" });
  tl.lock({ kind: "enemy", id: "a" });
  tl.lock({ kind: "enemy", id: "b" });
  assert.equal(tl.current?.id, "b");
  assert.deepEqual(seen, ["a", "b"]);
  tl.clear();
  assert.equal(tl.current, null);
  tl.lock({ kind: "enemy", id: "b" });
  mons[1]!.alive = false;
  tl.update(res);
  assert.equal(tl.current, null, "死亡解除");
  tl.lock({ kind: "enemy", id: "zzz" });
  tl.update(res);
  assert.equal(tl.current, null, "消失解除");
  assert.equal(tl.stats.autoClears, 2);
});

test("Target Lock：施放驗證（沒有目標、類型錯誤、超出距離、目標死亡）與訊息", () => {
  const mons = [{ id: "near", x: 0, z: 2 }, { id: "far", x: 0, z: 30 }, { id: "dead", x: 0, z: 1, alive: false }];
  const { res } = world(mons, { id: "p2", x: 1, z: 1 });
  const tl = new TargetLock();
  const enemy = { type: "enemy_single" as const, range: 9 };
  assert.deepEqual(tl.validate(enemy, res), { ok: false, error: "no_target" });
  tl.lock({ kind: "ally", id: "p2" });
  assert.deepEqual(tl.validate(enemy, res), { ok: false, error: "invalid_target" });
  tl.lock({ kind: "enemy", id: "far" });
  assert.deepEqual(tl.validate(enemy, res), { ok: false, error: "out_of_range" });
  tl.lock({ kind: "enemy", id: "dead" });
  assert.deepEqual(tl.validate(enemy, res), { ok: false, error: "target_dead" });
  tl.lock({ kind: "enemy", id: "near" });
  const v = tl.validate({ type: "enemy_area", range: 12 }, res);
  assert.ok(v.ok && v.center?.z === 2, "範圍技能的作用中心＝指定敵人");
  // 單體治療：要友方；自己只在 allowSelf 時可以
  tl.lock({ kind: "enemy", id: "near" });
  assert.deepEqual(tl.validate({ type: "ally_single", range: 9 }, res), { ok: false, error: "invalid_target" });
  tl.lock({ kind: "ally", id: "p2" });
  assert.ok(tl.validate({ type: "ally_single", range: 9 }, res).ok);
  tl.lockSelf();
  assert.deepEqual(tl.validate({ type: "ally_single", range: 9 }, res), { ok: false, error: "invalid_target" });
  assert.ok(tl.validate({ type: "ally_single", range: 9, allowSelf: true }, res).ok);
  // 自身輔助、以自己為中心：不需要目標
  tl.clear();
  assert.ok(tl.validate({ type: "self", range: null }, res).ok);
  assert.ok(tl.validate({ type: "self_area", range: null }, res).ok);
  assert.equal(TARGET_ERROR_TEXT.no_target, "請先選擇目標");
  assert.equal(TARGET_ERROR_TEXT.invalid_target, "無效的技能目標");
  assert.equal(TARGET_ERROR_TEXT.out_of_range, "目標距離過遠");
});

test("Target Lock：六段展示技能都有目標類型", () => {
  for (const d of SKILLS) assert.ok(DEMO_SKILL_TARGET_TYPE[d.id], d.id);
  assert.equal(DEMO_SKILL_TARGET_TYPE.star_meteor, "enemy_area");
  assert.equal(DEMO_SKILL_TARGET_TYPE.staff_cast, "enemy_single");
});

test("點選判定：點擊才選（拖曳不算）、選畫面上最近的候選", () => {
  assert.ok(isTap({ x: 0, y: 0, t: 0 }, { x: 5, y: 4, t: 200 }));
  assert.ok(!isTap({ x: 0, y: 0, t: 0 }, { x: 40, y: 0, t: 200 }), "拖曳");
  assert.ok(!isTap({ x: 0, y: 0, t: 0 }, { x: 2, y: 0, t: 900 }), "長按");
  const c = [
    { id: "a", sx: 100, sy: 100, visible: true, screenRadius: 20 },
    { id: "b", sx: 130, sy: 100, visible: true, screenRadius: 20 },
    { id: "c", sx: 300, sy: 100, visible: false, screenRadius: 60 },
  ];
  assert.equal(pickNearestOnScreen(c, 125, 101)?.id, "b");
  assert.equal(pickNearestOnScreen(c, 300, 100), null, "看不到的不選");
  assert.equal(pickNearestOnScreen(c, 200, 300), null, "點空地不選");
});

// ---------------- FieldSkills × Target Lock ----------------
function skillWorld(mons: SkillTarget[], lockId: string | null, useDriver = true) {
  const st = { now: 0, x: 0, z: 0, yaw: 0, dmg: [] as { id: string; t: number }[], drivers: [] as { tl: SkillTimeline; hooks: SkillFxHooks; cancelled: boolean }[], fx: 0, clips: 0 };
  const tl = new TargetLock();
  if (lockId) tl.lock({ kind: "enemy", id: lockId });
  const res: TargetResolver = {
    state: (t) => {
      const m = mons.find((x) => x.id === t.id);
      return m ? { x: m.x, z: m.z, r: m.r, alive: m.alive, present: true } : null;
    },
    self: () => ({ x: st.x, z: st.z }),
  };
  const host: SkillHost = {
    now: () => st.now,
    player: () => ({ x: st.x, y: 0, z: st.z, yaw: st.yaw, down: false }),
    setYaw: (y) => (st.yaw = y),
    move: () => 0,
    targets: () => mons,
    damage: (id) => {
      st.dmg.push({ id, t: st.now });
      return true;
    },
    attackSpeed: () => 100,
    playClip: () => {
      st.clips++;
      return true;
    },
    clipTime: () => {},
    endClip: () => {},
    equipWeapon: () => {},
    startFx: (def, clip, rate, hooks) => {
      if (!useDriver) return null;
      st.fx++;
      const d = { tl: new SkillTimeline(def, clip, rate), hooks, cancelled: false };
      st.drivers.push(d);
      return { timeline: d.tl, hitstop: (ms: number) => d.tl.hitstop(ms), cancel: () => (d.cancelled = true), get done() { return d.tl.done || d.cancelled; } };
    },
    validate: (def) => {
      const v = tl.validate({ type: DEMO_SKILL_TARGET_TYPE[def.id]!, range: DEMO_SKILL_TARGET_TYPE[def.id] === "self_area" ? null : def.range }, res);
      return v.ok ? { ok: true, targetId: v.target?.kind === "enemy" ? v.target.id : null } : v;
    },
  };
  const step = (fs: FieldSkills, dt: number) => {
    st.now += dt;
    for (const d of st.drivers) {
      if (d.cancelled || d.tl.done) continue;
      for (const e of d.tl.advance(dt)) {
        if (e.event.kind === "hit") d.hooks.onHit(e.event.hit, e.t);
        else if (e.event.kind === "projectile") d.hooks.onProjectile(e.event, null, e.t);
      }
      if (d.tl.done) d.hooks.onEnd();
    }
    fs.update(dt);
  };
  return { st, tl, host, step };
}
const mon = (id: string, x: number, z: number): SkillTarget => ({ id, x, z, r: 0.4, h: 0.8, alive: true });

test("星隕：落點＝指定敵人；目標移動中（遊走）仍然命中、只扣一次（修正前會飛離目標）", () => {
  const a = mon("a", 3, 8);
  const decoy = mon("decoy", 0, 6); // 舊行為的「身前 6 m」位置
  const { st, host, step } = skillWorld([a, decoy], "a");
  const fs = new FieldSkills(host, CLIPS);
  const r = fs.cast("star_meteor");
  assert.ok(r.ok && r.targetId === "a");
  for (let i = 0; i < 400; i++) {
    a.x += 0.012; // 怪物遊走（約 0.7 m/s）
    step(fs, 1 / 60);
  }
  const onA = st.dmg.filter((d) => d.id === "a");
  assert.equal(onA.length, 1, JSON.stringify(st.dmg));
  assert.ok(!st.dmg.some((d) => d.id === "decoy"), "範圍 3 m 外的怪物不會被打到");
});

test("指定型技能不再隨機／自由施放：沒有鎖定 → 不施放、不冷卻、不播動作與特效", () => {
  const { st, host } = skillWorld([mon("a", 0, 2)], null);
  const fs = new FieldSkills(host, CLIPS);
  for (const id of ["triple_slash", "staff_cast", "leap_slam", "star_meteor", "charge_burst"]) {
    const r = fs.cast(id);
    assert.ok(!r.ok && r.reason === "no_target", id);
    assert.equal(fs.cooldownLeft(id), 0);
  }
  assert.equal(st.clips, 0);
  assert.equal(st.fx, 0);
  // 旋風斬（以自己為中心）不需要目標
  assert.ok(fs.cast("whirlwind").ok);
});

test("單體技能只打指定敵人；魔法彈朝指定敵人飛（旁邊更近的怪物不會被打）", () => {
  const near = mon("near", 0, 1.5);
  const tgt = mon("tgt", 4, 5);
  const { st, host, step } = skillWorld([near, tgt], "tgt");
  const fs = new FieldSkills(host, CLIPS);
  assert.ok(fs.cast("staff_cast").ok);
  for (let i = 0; i < 300; i++) step(fs, 1 / 60);
  assert.deepEqual(st.dmg.map((d) => d.id), ["tgt"]);
});

test("P2-R2 點擊判斷用事件時間：處理時卡頓不影響；無效時間改用現在", async () => {
  const { eventTime, isTap } = await import("../../src/game/targetLock.ts");
  // 按下 1000 ms、放開 1080 ms（事件時間）；處理放開時已經是 1900 ms（中間卡了一幀）
  const down = { x: 10, y: 10, t: eventTime({ timeStamp: 1000 }, 1005) };
  const up = { x: 12, y: 11, t: eventTime({ timeStamp: 1080 }, 1900) };
  assert.equal(isTap(down, up), true);
  assert.equal(isTap(down, { ...up, t: 1900 }), false, "舊算法（處理時間）會誤判成長按");
  assert.equal(eventTime({ timeStamp: 1_700_000_000_000 }, 5000), 5000, "1970 起算的舊格式");
  assert.equal(eventTime({ timeStamp: 0 }, 5000), 5000);
  assert.equal(eventTime({ timeStamp: Number.NaN }, 5000), 5000);
});
