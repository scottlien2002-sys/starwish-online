import { test } from "node:test";
import assert from "node:assert/strict";
import { FIELD_MONSTER_SKILLS, escapeDistance, planSkillCast, skillDamage, skillForAttack, skillHits, skillSetOf, validateSkillSets, type MonsterSkillSet } from "../../src/monsters/skills/monsterSkills.ts";
import { MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";
import { RIGGED_MONSTERS } from "../../src/monsters/rigged/riggedSpec.ts";
import { FIELD_ATTACK_FX } from "../../src/combat-vfx/core/monsterFx.ts";
import { baseStatsForLevel, combatTuningFromStats } from "../../src/game/fieldRules.ts";
import { PLAYER_RADIUS } from "../../src/maps/starsprout/route.ts";
import { TUNING } from "../../src/config/tuning.ts";

/**
 * 精英與 Boss 的專屬招式——規則層（測試設定；還沒有接到遊戲與伺服器）。
 * 設計目標寫在 docs/autonomous/PLAN_FIELD_ELITE_BOSS.md；這裡把目標變成檢查，之後調數值時會被擋下來。
 */
const def = (id: string) => MONSTER_DEFINITIONS.find((m) => m.monsterId === id)!;
const FX_CODE: Record<string, string> = { carrot_king: "M006", crown_hammer_rabbit: "M007" };

test("設定：只有精英與 Boss 有招式；每一招都排進輪替表、輪替表裡有普通攻擊；動作時間與特效落點和美術資料一致", () => {
  assert.deepEqual(validateSkillSets(FIELD_MONSTER_SKILLS), []);
  assert.deepEqual(FIELD_MONSTER_SKILLS.map((s) => s.monsterId), ["carrot_king", "crown_hammer_rabbit"]);
  for (const s of FIELD_MONSTER_SKILLS) {
    const m = def(s.monsterId);
    assert.ok(m.rank === "elite" || m.rank === "boss", `${s.monsterId} 是 ${m.rank}`);
    const rig = RIGGED_MONSTERS.find((r) => r.monsterId === s.monsterId)!;
    const fx = FIELD_ATTACK_FX[FX_CODE[s.monsterId]!]!;
    for (const k of s.skills) {
      assert.equal(k.clip.duration, rig.expect.durations.attack, `${k.id}：動作長度`);
      assert.equal(k.clip.hitTime, rig.attackHitTime, `${k.id}：命中時間`);
      assert.equal(k.clip.hitTime, fx.hitTime, `${k.id}：特效配方的命中時間`);
      assert.equal(k.forwardM, fx.reach, `${k.id}：圓心＝特效量到的落點`);
      assert.equal(k.blockable, false);
    }
  }
  // 一般怪沒有招式
  for (const m of MONSTER_DEFINITIONS.filter((x) => (x.rank ?? "normal") === "normal")) assert.equal(skillSetOf(FIELD_MONSTER_SKILLS, m.monsterId), null, m.monsterId);
});

test("設定檢查抓得到錯誤", () => {
  const base = FIELD_MONSTER_SKILLS[1]!;
  const bad = (patch: (s: { rotation: (string | null)[]; skills: Record<string, unknown>[] }) => void): string[] => {
    const c = JSON.parse(JSON.stringify(base)) as { monsterId: string; rotation: (string | null)[]; skills: Record<string, unknown>[] };
    patch(c);
    return validateSkillSets([c as unknown as MonsterSkillSet]);
  };
  assert.ok(bad((s) => (s.rotation = [])).some((e) => e.includes("輪替表是空的")));
  assert.ok(bad((s) => (s.rotation = ["crown_hammer_quake"])).some((e) => e.includes("沒有普通攻擊")));
  assert.ok(bad((s) => (s.rotation = [null, "nope"])).some((e) => e.includes("不存在的招式")));
  assert.ok(bad((s) => (s.skills[0]!.rate = 1.2)).some((e) => e.includes("播放倍率")));
  assert.ok(bad((s) => (s.skills[0]!.clip = { telegraphFrom: 1.2, hitTime: 1.05, duration: 2 })).some((e) => e.includes("動作時間")));
  assert.ok(bad((s) => (s.skills[0]!.damage = { pctMaxHp: 1, attackMul: 2 })).some((e) => e.includes("生命比例")));
  assert.ok(validateSkillSets([base, base]).some((e) => e.includes("重複的怪物")));
});

test("輪替：王冠重錘兔每 3 次攻擊的第 3 次是重錘震地；胡蘿蔔大王每 4 次的第 4 次是權杖重擊；其他怪、不對的編號是普通攻擊", () => {
  const seq = (id: string, n: number) => Array.from({ length: n }, (_, i) => skillForAttack(FIELD_MONSTER_SKILLS, id, i + 1)?.id ?? null);
  assert.deepEqual(seq("crown_hammer_rabbit", 7), [null, null, "crown_hammer_quake", null, null, "crown_hammer_quake", null]);
  assert.deepEqual(seq("carrot_king", 8), [null, null, null, "carrot_king_smash", null, null, null, "carrot_king_smash"]);
  assert.deepEqual(seq("star_dew_bobo", 4), [null, null, null, null]);
  for (const bad of [0, -1, 1.5, Number.NaN]) assert.equal(skillForAttack(FIELD_MONSTER_SKILLS, "crown_hammer_rabbit", bad), null);
});

test("施放：範圍在開始時鎖定（怪物前方）；時間＝動作時間 ÷ 播放倍率；圓內（含身體外緣）才算命中", () => {
  const quake = skillForAttack(FIELD_MONSTER_SKILLS, "crown_hammer_rabbit", 3)!;
  // 朝 +Z（yaw 0）
  const p = planSkillCast(quake, { x: 10, z: 20 }, 0);
  assert.deepEqual([+p.centre.x.toFixed(3), +p.centre.z.toFixed(3), p.radiusM], [10, 21.27, 3]);
  assert.deepEqual([p.telegraphFromS, p.hitAtS, p.durationS].map((v) => +v.toFixed(3)), [0.286, 1.5, 2.857]);
  // 朝 +X（yaw 90°）
  const q = planSkillCast(quake, { x: 0, z: 0 }, Math.PI / 2);
  assert.deepEqual([+q.centre.x.toFixed(3), +q.centre.z.toFixed(3)], [1.27, 0]);
  assert.equal(skillHits(p, { x: 10, z: 21.27 }, PLAYER_RADIUS), true, "圓心");
  assert.equal(skillHits(p, { x: 10, z: 21.27 + 3 + PLAYER_RADIUS - 0.01 }, PLAYER_RADIUS), true, "身體外緣還在圓內");
  assert.equal(skillHits(p, { x: 10, z: 21.27 + 3 + PLAYER_RADIUS + 0.01 }, PLAYER_RADIUS), false, "整個人在圓外");
  assert.equal(skillHits(p, { x: 10, z: 20 - 2.2 }, PLAYER_RADIUS), false, "繞到背後 2.2 m 就在圓外");
  assert.equal(escapeDistance(p, { x: 10, z: 30 }, PLAYER_RADIUS), 0);
});

test("傷害：有下限（生命上限的比例，不吃防禦）；防禦低的時候照攻擊倍數；至少 1", () => {
  const quake = skillForAttack(FIELD_MONSTER_SKILLS, "crown_hammer_rabbit", 3)!;
  const boss = def("crown_hammer_rabbit");
  const t10 = combatTuningFromStats(baseStatsForLevel(10));
  // Lv.10 沒有裝備：生命 280 → 下限 70；照攻擊算 22×2×0.649＝29 → 取 70
  assert.equal(skillDamage(quake, boss.attack, t10.maxHp, t10.damageTakenMul), 70);
  // 裝備齊全（生命 +400、防禦很高）：下限跟著生命上限走，不會變成打不痛
  assert.equal(skillDamage(quake, boss.attack, 680, 0.2), 170);
  // 生命很少、沒有防禦的角色：照攻擊倍數（44）比下限（25）高
  assert.equal(skillDamage(quake, boss.attack, 100, 1), 44);
  assert.equal(skillDamage(quake, 0, 1, 0), 1);
  const smash = skillForAttack(FIELD_MONSTER_SKILLS, "carrot_king", 4)!;
  const t9 = combatTuningFromStats(baseStatsForLevel(9));
  assert.equal(skillDamage(smash, def("carrot_king").attack, t9.maxHp, t9.damageTakenMul), 39, "Lv.9：生命 260 的 15%");
});

test("平衡目標：看到危險範圍之後來得及走出去（最差的站位，反應時間至少 0.4 秒）；站在怪物攻擊距離上、原地不動一定被打到", () => {
  const speed = TUNING.player.moveSpeed;
  for (const s of FIELD_MONSTER_SKILLS) {
    const m = def(s.monsterId);
    for (const k of s.skills) {
      const plan = planSkillCast(k, { x: 0, z: 0 }, 0);
      const window = plan.hitAtS - plan.telegraphFromS;
      // 玩家可能站的位置：怪物正前方，從貼著身體（身體半徑＋玩家半徑）到怪物的攻擊距離
      const near = (m.bodyRadius ?? 0.5) + PLAYER_RADIUS;
      let worst = 0;
      for (let d = near; d <= m.attackRange + 1e-9; d += 0.05) {
        const at = { x: 0, z: d };
        assert.equal(skillHits(plan, at, PLAYER_RADIUS), true, `${k.id}：站在前方 ${d.toFixed(2)} m 不動會被打到`);
        worst = Math.max(worst, escapeDistance(plan, at, PLAYER_RADIUS));
      }
      const reaction = window - worst / speed;
      assert.ok(reaction >= 0.4, `${k.id}：預警 ${window.toFixed(2)} 秒、最遠要走 ${worst.toFixed(2)} m（${(worst / speed).toFixed(2)} 秒）→ 反應時間只有 ${reaction.toFixed(2)} 秒`);
      assert.ok(window <= 1.6, `${k.id}：預警 ${window.toFixed(2)} 秒太長（戰鬥會拖慢）`);
    }
  }
});

test("平衡目標（Lv.10 單挑王冠重錘兔，只算普通攻擊、每 20 秒喝一瓶小治療藥水）：震地全部沒閃會倒下；閃掉三分之二以上打得贏", () => {
  const boss = def("crown_hammer_rabbit");
  const t = combatTuningFromStats(baseStatsForLevel(10));
  const quake = skillForAttack(FIELD_MONSTER_SKILLS, "crown_hammer_rabbit", 3)!;
  const dps = (t.attackDamage * 0.95 * (1 + 0.1 * 0.5)) / t.attackInterval;
  const ttk = boss.maxHp / dps;
  // 一輪＝2 次普通攻擊＋1 次震地；震地的動作放慢，多花 duration×(1/rate−1) 秒
  const cycleS = 3 * boss.attackCooldown + quake.clip.duration * (1 / quake.rate - 1);
  const cycles = ttk / cycleS;
  const normal = Math.max(1, Math.round(boss.attack * t.damageTakenMul));
  const q = skillDamage(quake, boss.attack, t.maxHp, t.damageTakenMul);
  const potions = Math.floor(ttk / 20) * 60;
  const lossPct = (dodged: number): number => ((cycles * 2 * normal + cycles * (1 - dodged) * q - potions) / t.maxHp) * 100;
  assert.ok(ttk > 85 && ttk < 110, `擊殺時間 ${ttk.toFixed(0)} 秒`);
  assert.ok(lossPct(0) > 100, `全部沒閃：淨損失 ${lossPct(0).toFixed(0)}%（要倒下）`);
  assert.ok(lossPct(1 / 3) > 100, `只閃三分之一：${lossPct(1 / 3).toFixed(0)}%（還是會倒下）`);
  assert.ok(lossPct(2 / 3) < 100, `閃掉三分之二：${lossPct(2 / 3).toFixed(0)}%（打得贏）`);
  assert.ok(lossPct(1) < 60, `全部閃掉：${lossPct(1).toFixed(0)}%（很從容）`);
});

// ---------- 第 2 段：怪物框架的「這一次攻擊放慢」＋單機的招式命中 ----------
import { MonsterFactory, createMonsterRegistry, type MonsterTarget } from "../../src/monsters/framework/index.ts";
import { PreviewCombat } from "../../src/game/previewCombat.ts";

/** 王冠重錘兔（沒有畫面）對著站在面前的玩家打 n 次：回傳每一次攻擊「開始 → 命中」花了多久、整個攻擊狀態多長、每一次的開始時間 */
function bossAttacks(n: number, arm: boolean): { windups: number[]; lengths: number[]; starts: number[]; rates: number[] } {
  const c = new MonsterFactory(createMonsterRegistry()).create("crown_hammer_rabbit", { x: 0, y: 0, z: 0 }, { visual: false, brain: { seed: 3 } });
  if (arm) c.attackRateFor = (id) => skillForAttack(FIELD_MONSTER_SKILLS, "crown_hammer_rabbit", id)?.rate ?? 1;
  const target: MonsterTarget = { id: "player", x: 0, z: 2.0, alive: true };
  const out = { windups: [] as number[], lengths: [] as number[], starts: [] as number[], rates: [] as number[] };
  const dt = 1 / 60;
  let t = 0;
  let startedAt = -1;
  let seen = 0;
  while (out.lengths.length < n && t < 120) {
    t += dt;
    const frame = c.update(dt, t, target);
    if (c.instance.attackId !== seen) {
      seen = c.instance.attackId;
      startedAt = t;
      out.starts.push(+t.toFixed(2));
      out.rates.push(c.attackRate);
    }
    if (frame.effects.includes("attackImpact") && c.instance.claimAttackImpact() !== null) out.windups.push(+(t - startedAt).toFixed(2));
    if (startedAt >= 0 && c.instance.currentState !== "attack" && out.lengths.length < out.windups.length) out.lengths.push(+(t - startedAt).toFixed(2));
  }
  return out;
}

test("怪物框架：沒有設定招式的怪物完全照舊（攻擊 2.0 秒、1.05 秒命中、每 3.2 秒一次）", () => {
  const r = bossAttacks(4, false);
  assert.deepEqual(r.rates, [1, 1, 1, 1]);
  for (const w of r.windups) assert.ok(Math.abs(w - 1.05) <= 0.04, `命中時間 ${w}`);
  for (const l of r.lengths) assert.ok(Math.abs(l - 2.0) <= 0.05, `攻擊長度 ${l}`);
  for (let i = 1; i < r.starts.length; i++) assert.ok(Math.abs(r.starts[i]! - r.starts[i - 1]! - 3.2) <= 0.05, `攻擊間隔 ${r.starts[i]! - r.starts[i - 1]!}`);
});

test("怪物框架：輪到招式的那一次攻擊放慢（重錘震地 ×0.7：1.5 秒命中、動作 2.86 秒），其他次照舊；每一次只結算一次；冷卻不變", () => {
  const r = bossAttacks(6, true);
  assert.deepEqual(r.rates, [1, 1, 0.7, 1, 1, 0.7]);
  r.windups.forEach((w, i) => assert.ok(Math.abs(w - (i % 3 === 2 ? 1.5 : 1.05)) <= 0.04, `第 ${i + 1} 次命中時間 ${w}`));
  r.lengths.forEach((l, i) => assert.ok(Math.abs(l - (i % 3 === 2 ? 2.0 / 0.7 : 2.0)) <= 0.06, `第 ${i + 1} 次攻擊長度 ${l}`));
  assert.equal(r.windups.length, 6);
  // 攻擊冷卻 3.2 秒從開始算；放慢的那一次 2.86 秒還在冷卻內 → 節奏不變
  for (let i = 1; i < r.starts.length; i++) assert.ok(Math.abs(r.starts[i]! - r.starts[i - 1]! - 3.2) <= 0.05, `攻擊間隔 ${r.starts[i]! - r.starts[i - 1]!}`);
  // 不合理的倍率當成 1
  const c = new MonsterFactory(createMonsterRegistry()).create("crown_hammer_rabbit", { x: 0, y: 0, z: 0 }, { visual: false, brain: { seed: 3 } });
  c.attackRateFor = () => 3;
  let t = 0;
  while (c.instance.attackId === 0 && t < 30) c.update(1 / 60, (t += 1 / 60), { id: "player", x: 0, z: 2, alive: true });
  assert.equal(c.attackRate, 1);
});

test("單機的招式命中（PreviewCombat.skillImpact）：不看攻擊距離、不可格擋；生命歸零就倒地；倒地後不再扣", () => {
  const pc = new PreviewCombat();
  pc.rolls = { hit: () => true, crit: () => false, block: () => true } as never;
  const hp0 = pc.hp;
  assert.equal(pc.skillImpact(1, 70.9), 70, "無條件捨去");
  assert.equal(pc.hp, hp0 - 70);
  assert.equal(pc.lastImpactBlocked, false, "格擋詞條擋不掉招式");
  assert.equal(pc.blocks, 0);
  assert.equal(pc.skillImpact(2, 0.2), 1, "至少 1");
  const left = pc.hp;
  assert.equal(pc.skillImpact(3, left + 500), left + 500);
  assert.equal(pc.hp, 0);
  assert.equal(pc.isDown, true);
  assert.equal(pc.skillImpact(4, 50), 0, "已經倒地");
});
