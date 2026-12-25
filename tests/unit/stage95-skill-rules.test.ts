/**
 * Stage 9.5 技能與魔力的規則層（2026-12-25；還沒有接到遊戲）。⚠ 消耗表與回復是製作端設計的測試設定。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SKILL_MP_COST, MP_RULES, skillMpCost, hasMpFor, spendMp, regenMp } from "../../src/core/skillRules.ts";
import { SKILLS } from "../../src/combat-vfx/core/skills.ts";
import { levelStats } from "../../src/core/progression.ts";
import { MP_TEST } from "../../multiplayer/server/combat/targeting.ts";

test("消耗表剛好涵蓋六個展示技能，都是正整數；Lv.1 的魔力（40）每一個都至少放得出 5 次", () => {
  assert.deepEqual(Object.keys(SKILL_MP_COST).sort(), SKILLS.map((s) => s.id).sort());
  const max = levelStats(1).maxMp;
  assert.equal(max, 40);
  for (const s of SKILLS) {
    const c = skillMpCost(s.id);
    assert.ok(Number.isInteger(c) && c > 0, s.id);
    assert.ok(Math.floor(max / c) >= 5, `${s.id}: Lv.1 只能放 ${Math.floor(max / c)} 次`);
  }
  assert.equal(skillMpCost("no_such_skill"), 0);
});

test("回復和多人伺服器現在用的值相同（每秒 2）；範圍技能比單體技能貴或一樣、最便宜的是魔法彈", () => {
  assert.equal(MP_RULES.regenPerSec, MP_TEST.regenPerSec);
  assert.ok(SKILL_MP_COST.star_meteor! >= SKILL_MP_COST.staff_cast!);
  assert.ok(SKILL_MP_COST.whirlwind! >= SKILL_MP_COST.leap_slam!);
  assert.equal(Math.min(...Object.values(SKILL_MP_COST)), SKILL_MP_COST.staff_cast);
});

test("扣魔力：夠才扣、不夠不扣；回復不超過上限；坐下休息另外每秒 +3% 上限", () => {
  assert.equal(hasMpFor(6, "triple_slash"), true);
  assert.equal(hasMpFor(5.9, "triple_slash"), false);
  assert.equal(spendMp(40, "star_meteor"), 32);
  assert.equal(spendMp(7, "star_meteor"), null);
  assert.equal(spendMp(3, "no_such_skill"), 3);
  assert.equal(regenMp(10, 40, 1), 12);
  assert.equal(regenMp(39.5, 40, 1), 40);
  assert.equal(regenMp(10, 40, 0), 10);
  assert.equal(regenMp(10, 40, -1), 10);
  assert.equal(regenMp(50, 40, 1), 40, "上限變小（脫裝備、降級不會發生，但不能超過）");
  assert.ok(Math.abs(regenMp(0, 135, 1, true) - (2 + 135 * 0.03)) < 1e-9);
});

test("長期：一直放三連斬時魔力每 3 秒夠放一次（6 ÷ 每秒 2）；滿魔力連放 6 次後要等", () => {
  let mp = levelStats(1).maxMp;
  let casts = 0;
  while (spendMp(mp, "triple_slash") !== null) {
    mp = spendMp(mp, "triple_slash")!;
    casts++;
  }
  assert.deepEqual([casts, mp], [6, 4]);
  assert.equal(hasMpFor(regenMp(mp, 40, 0.9), "triple_slash"), false);
  assert.equal(hasMpFor(regenMp(mp, 40, 1), "triple_slash"), true);
});

// ---------------- 第 2 段（2026-12-26）：角色存檔上的魔力、坐下加成的節奏、FieldSkills 的扣除順序 ----------------
import { manaMax, manaNow, manaSet, manaTick, manaPay, parseSavedMp } from "../../src/core/skillRules.ts";
import { newGameSave, parseGameSave } from "../../src/core/gameSave.ts";
import { RestState, REST } from "../../src/game/rest.ts";
import { FieldSkills, type SkillHost } from "../../src/game/fieldSkills.ts";
import { gainExp } from "../../src/core/progression.ts";
import { readFileSync } from "node:fs";

test("存檔的魔力：新存檔是滿的（null）；扣了之後存數字、回滿存回 null；上限只看等級", () => {
  const s = newGameSave("male", 0);
  const c = s.character;
  assert.equal(c.mp, null);
  assert.equal(manaMax(c), 40);
  assert.equal(manaNow(c), 40);
  assert.equal(manaPay(c, "star_meteor"), true);
  assert.equal(c.mp, 32);
  assert.equal(manaTick(c, 1), 2);
  assert.equal(c.mp, 34);
  assert.equal(manaTick(c, 10), 6, "只回到上限");
  assert.equal(c.mp, null);
  assert.equal(manaTick(c, 10), 0);
  manaSet(c, 5);
  assert.equal(manaPay(c, "triple_slash"), false, "5 放不出要 6 的三連斬");
  assert.equal(c.mp, 5, "不夠不扣");
  manaSet(c, -3);
  assert.equal(c.mp, 0);
  manaSet(c, 999);
  assert.equal(c.mp, null);
  c.level = 20;
  assert.equal(manaMax(c), 135);
  c.mp = 500;
  assert.equal(manaNow(c), 135, "存檔的值超過上限（等級被改過）時以上限為準");
});

test("存檔往返：魔力 0 也要留著（不能像生命一樣把 0 當成滿的）；舊存檔沒有這個欄位＝滿的；不合法的值＝滿的", () => {
  const s = newGameSave("female", 0);
  s.character.mp = 0;
  assert.equal(parseGameSave(JSON.stringify(s))!.character.mp, 0);
  s.character.mp = 12.5;
  assert.equal(parseGameSave(JSON.stringify(s))!.character.mp, 12.5);
  const old = JSON.parse(JSON.stringify(s));
  delete old.character.mp;
  assert.equal(parseGameSave(JSON.stringify(old))!.character.mp, null);
  for (const bad of [-1, "7", null, Number.NaN]) assert.equal(parseSavedMp(bad), null);
});

test("坐下的魔力加成和生命同一個節奏：坐下 2 秒後才算回復中；站起來就停；Lv.1 坐著每秒 2＋40×3%＝3.2", () => {
  const r = new RestState();
  assert.equal(r.recovering, false);
  assert.equal(r.sit(100, { down: false, busy: false }), null);
  r.update(1.9, 100, 100);
  assert.equal(r.recovering, false, "滿血也要推進坐下的時間");
  r.update(0.2, 100, 100);
  assert.equal(r.recovering, true);
  const c = { level: 1, mp: 0 as number | null };
  assert.ok(Math.abs(manaTick(c, 1, r.recovering) - 3.2) < 1e-9);
  r.stand();
  assert.equal(r.recovering, false);
  assert.equal(manaTick(c, 1, r.recovering), 2);
  r.sit(200, { down: false, busy: false });
  assert.equal(r.recovering, false, "重新坐下要再等 2 秒");
  assert.equal(REST.delay, 2);
});

test("升級：等級 +1 之後上限 +5（回滿由 WorldSession.addExp 處理：mp 設成 null）", () => {
  const c = { level: 1, exp: 0, mp: 3 as number | null };
  const ups = gainExp(c, 1e6);
  assert.ok(ups > 0);
  assert.equal(manaMax(c), 40 + 5 * (c.level - 1));
  assert.equal(manaNow(c), 3, "規則層本身不動魔力");
});

/** 最小的 SkillHost：不畫任何東西，只記錄扣魔力的呼叫 */
function hostWith(mana: { mp: number }, o: { valid?: boolean; down?: boolean } = {}): { host: SkillHost; paid: string[]; played: string[] } {
  const paid: string[] = [];
  const played: string[] = [];
  const host: SkillHost = {
    now: () => 0,
    player: () => ({ x: 0, y: 0, z: 0, yaw: 0, down: !!o.down }),
    setYaw: () => {},
    move: () => 0,
    targets: () => [],
    damage: () => false,
    attackSpeed: () => 100,
    playClip: (n) => (played.push(n), true),
    clipTime: () => {},
    endClip: () => {},
    equipWeapon: () => {},
    startFx: () => null,
    validate: () => (o.valid === false ? { ok: false, error: "no_target" } : { ok: true, targetId: null }),
    canPay: (def) => mana.mp >= skillMpCost(def.id),
    pay: (def) => {
      mana.mp -= skillMpCost(def.id);
      paid.push(def.id);
    },
  };
  return { host, paid, played };
}
const CLIPS = (JSON.parse(readFileSync(new URL("../../public/combat-vfx/novice_combat_male.json", import.meta.url), "utf8")) as { clips: ConstructorParameters<typeof FieldSkills>[1] }).clips;

test("FieldSkills：魔力夠 → 施放並扣一次；不夠 → no_mp、不扣、不播放動作、不進入冷卻、不算施放", () => {
  const mana = { mp: 7 };
  const { host, paid, played } = hostWith(mana);
  const fs = new FieldSkills(host, CLIPS);
  const r1 = fs.cast("triple_slash");
  assert.equal(r1.ok, true);
  assert.deepEqual(paid, ["triple_slash"]);
  assert.equal(mana.mp, 1);
  fs.cancel();
  const r2 = fs.cast("staff_cast");
  assert.deepEqual(r2, { ok: false, reason: "no_mp" });
  assert.equal(mana.mp, 1);
  assert.equal(played.length, 1);
  assert.equal(fs.cooldownLeft("staff_cast"), 0);
  assert.equal(fs.stats.casts, 1);
  assert.equal(fs.stats.rejected.no_mp, 1);
});

test("FieldSkills：先檢查目標再檢查魔力（和多人伺服器的順序相同）——沒有目標時回 no_target、不扣魔力；倒地時回 down", () => {
  const mana = { mp: 0 };
  const a = hostWith(mana, { valid: false });
  assert.deepEqual(new FieldSkills(a.host, CLIPS).cast("star_meteor"), { ok: false, reason: "no_target" });
  const b = hostWith({ mp: 40 }, { down: true });
  assert.deepEqual(new FieldSkills(b.host, CLIPS).cast("star_meteor"), { ok: false, reason: "down" });
  assert.deepEqual(b.paid, []);
});

test("FieldSkills：沒有提供魔力的宿主（舊預覽頁）不受影響——照常施放", () => {
  const { host } = hostWith({ mp: 0 });
  delete (host as Partial<SkillHost>).canPay;
  delete (host as Partial<SkillHost>).pay;
  assert.equal(new FieldSkills(host, CLIPS).cast("star_meteor").ok, true);
});
