/**
 * Stage 9.5 第 3 段：多人伺服器的技能魔力。規則與數值和單機同一份（src/core/skillRules.ts：三連斬 6、旋風斬 6、跳斬 4、
 * 蓄力爆發 6、魔法彈 2、星隕術 8；每秒回復 2；坐下開始回復之後另外每秒 +3% 上限）。⚠ 數值是製作端設計。功能旗標 skillMp。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { NetEvent } from "../client/NetClient.ts";
import type { ServerMonster } from "../server/combat/FieldCombat.ts";
import { SKILL_MP_COST, MP_RULES, skillMpCost } from "../../src/core/skillRules.ts";
import { targetingOf } from "../server/combat/targeting.ts";
import { BASE_FEATURES } from "../server/build.ts";
import { REST } from "../../src/game/rest.ts";

type CmdRes = Extract<NetEvent, { type: "cmd" }>;
async function cmd(b: Bot, k: string, p?: unknown): Promise<CmdRes> {
  const rid = b.c.command(k, p);
  const t0 = Date.now();
  for (;;) {
    const e = b.events.find((x): x is CmdRes => x.type === "cmd" && x.id === rid);
    if (e) return e;
    if (Date.now() - t0 > 4000) throw new Error(`no result for ${k}`);
    await sleep(5);
  }
}
const sp = (srv: GameServer, b: Bot) => srv.playerOf(b.c.characterId)!;
function placePlayer(srv: GameServer, b: Bot, x: number, z: number): void {
  const p = sp(srv, b);
  p.state.x = x;
  p.state.z = z;
}

test("消耗表：伺服器的六個展示技能用和單機同一份表；功能旗標有 skillMp", () => {
  for (const [id, cost] of Object.entries(SKILL_MP_COST)) assert.equal(targetingOf(id)?.mpCost, cost, id);
  assert.ok((BASE_FEATURES as readonly string[]).includes("skillMp"));
});

test("星芽原野：施放扣魔力（只扣一次、客戶端看得到）；不夠時回 no_mp、不扣、不進冷卻；回復之後又可以放", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "魔力", devMap: "starsprout" } as never);
  try {
    await a.online();
    await a.until(() => !!a.c.self, 3000, "self stats");
    const p = sp(srv, a);
    const room = srv.roomOf(a.c.characterId)!;
    const cb = room.combat!;
    assert.ok((a.c.serverBuild?.features ?? []).includes("skillMp"), "welcome 的功能清單有 skillMp");
    assert.equal(p.cs.maxMp, 40);
    const m = cb.monsters.find((x: ServerMonster) => x.ctl.instance.definition.monsterId === "star_dew_bobo")!;
    const q = m.ctl.instance.currentPosition;
    placePlayer(srv, a, q.x + 1.2, q.z);
    await sleep(150);
    // 機器人拿劍 → 用劍的技能。三連斬（6）：魔力 40（滿的，不會回復）→ 34
    p.cs.mp = 40;
    const r1 = await cmd(a, "sk", { s: "triple_slash", t: m.nid });
    assert.equal(r1.ok, true, String(r1.err));
    assert.ok(p.cs.mp <= 34 + 0.5 && p.cs.mp >= 34, `扣 6（含回復誤差）：${p.cs.mp}`);
    await a.until(() => a.c.self?.mp === Math.floor(p.cs.mp), 2000, "client sees mp");
    // 等施放與冷卻結束
    const cdUntil = p.cs.cds.get("triple_slash") ?? 0;
    await a.until(() => room.clock >= cdUntil + 0.1 && p.cs.busyUntil <= room.clock, 8000, "cast finished");
    // 魔力 1：蓄力爆發（6）、跳斬（4）、三連斬（6）都放不出來
    for (const s of ["charge_burst", "leap_slam", "triple_slash"]) {
      p.cs.mp = 1;
      const cdBefore = p.cs.cds.get(s) ?? 0;
      const r = await cmd(a, "sk", { s, t: m.nid });
      assert.deepEqual([r.ok, r.err], [false, "no_mp"], s);
      assert.ok(p.cs.mp >= 1 && p.cs.mp < 1.5, "不夠不扣");
      assert.equal(p.cs.cds.get(s) ?? 0, cdBefore, "不進冷卻");
    }
    // 自然回復到 6 以上 → 三連斬可以放（每秒 2：1 → 6 約 2.5 秒）
    p.cs.mp = 1;
    await a.until(() => p.cs.mp >= skillMpCost("triple_slash"), 6000, "regen to 6");
    const r3 = await cmd(a, "sk", { s: "triple_slash", t: m.nid });
    assert.equal(r3.ok, true, String(r3.err));
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("星芽村也回復魔力（每秒 2）；坐下 2 秒後另外每秒 +3% 上限；倒地時不回", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "村莊魔力" });
  try {
    await a.online();
    await a.until(() => !!a.c.self, 3000, "self stats");
    const p = sp(srv, a);
    const room = srv.roomOf(a.c.characterId)!;
    assert.equal(room.combat ?? null, null, "星芽村沒有戰鬥系統（回復不能放在戰鬥系統裡）");
    // 站著：用房間時鐘算速率
    p.cs.mp = 0;
    const c0 = room.clock;
    await sleep(1500);
    const el = room.clock - c0;
    const rate = p.cs.mp / el;
    assert.ok(Math.abs(rate - MP_RULES.regenPerSec) < 0.25, `站著每秒 ${rate.toFixed(2)}（${p.cs.mp.toFixed(2)}／${el.toFixed(2)} 秒）`);
    await a.until(() => (a.c.self?.mp ?? 0) >= 2, 2000, "client sees village regen");
    // 坐下：2 秒之後的速率＝2＋40×3%＝3.2
    assert.equal((await a.c.request("rest", { on: true })).ok, true);
    await sleep(REST.delay * 1000 + 400);
    assert.equal(p.rest.recovering, true);
    p.cs.mp = 0;
    const c1 = room.clock;
    await sleep(1500);
    const el1 = room.clock - c1;
    const rate1 = p.cs.mp / el1;
    const want = MP_RULES.regenPerSec + 40 * MP_RULES.restPctPerSec;
    assert.ok(Math.abs(rate1 - want) < 0.3, `坐著每秒 ${rate1.toFixed(2)}（應該 ${want}）`);
    // 倒地不回
    p.rest.stand();
    p.down = true;
    p.cs.mp = 5;
    await sleep(600);
    assert.equal(p.cs.mp, 5, "倒地時不回復");
    p.down = false;
  } finally {
    a.stop();
    await srv.stop();
  }
});
