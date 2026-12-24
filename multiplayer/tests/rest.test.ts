/**
 * Stage 9.4c 坐下休息（多人；伺服器結算）。規則與數值和單機同一份（src/game/rest.ts：坐下 2 秒後每秒回復最大生命的 3%；
 * 戰鬥 3 秒內不能坐；移動、出手、被打、倒地會站起來）。⚠ 數值是製作端設計。功能旗標 rest；其他玩家看到坐姿的部分在 equip-client.test.ts（ANIM.Sit）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { GameServer } from "../server/GameServer.ts";
import { REST } from "../../src/game/rest.ts";

const sp = (srv: GameServer, b: Bot) => srv.playerOf(b.c.characterId)!;

test("坐下休息（星芽村）：伺服器回血（2 秒後每秒 3%）、自己的狀態在 ps；再送一次站起來；移動會站起來；生命滿了不會超過上限", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "坐下" });
  try {
    await a.online();
    await a.until(() => !!a.c.self, 3000, "self stats");
    const p = sp(srv, a);
    assert.equal(a.c.self!.rest, false);
    p.cs.hp = 40; // 生命上限 100
    const room = srv.roomOf(a.c.characterId)!;
    const on = await a.c.request("rest", { on: true, heal: 9999, pct: 1 });
    const c0 = room.clock;
    assert.deepEqual([on.ok, on.data], [true, { on: 1 }]);
    await a.until(() => a.c.self?.rest === true, 2000, "client sees sitting");
    // 前 2 秒不回血（用伺服器的房間時鐘判斷，不靠測試端的時間）
    await sleep(1000);
    if (room.clock - c0 < REST.delay - 0.2) assert.equal(p.cs.hp, 40, "坐下未滿 2 秒不回血");
    // 2 秒開始，每秒 +3（100 × 3%）：回復次數＝floor(經過秒數 − 2)＋1（讀取當下可能剛好跨一次，容許差 1）
    await sleep(2600);
    const per = Math.max(1, Math.round(100 * REST.pct));
    const hpNow = p.cs.hp;
    const elapsed = room.clock - c0;
    const times = (hpNow - 40) / per;
    assert.ok(Number.isInteger(times) && times >= 1, `每次回復最大生命的 3%（${per}）：${hpNow}`);
    assert.ok(Math.abs(times - (Math.floor(elapsed - REST.delay) + 1)) <= 1, `經過 ${elapsed.toFixed(2)} 秒回了 ${times} 次`);
    await a.until(() => p.cs.hp > hpNow && a.c.self?.hp === p.cs.hp, 4000, "client sees the next heal tick");
    assert.equal(p.rest.healed, p.cs.hp - 40, "回復量＝生命增加量");
    // 再送一次 → 站起來，不再回血
    const off = await a.c.request("rest", { on: false });
    assert.deepEqual([off.ok, off.data], [true, { on: 0 }]);
    const hp1 = p.cs.hp;
    await sleep(1500);
    assert.equal(p.cs.hp, hp1, "站起來之後不回血");
    await a.until(() => a.c.self?.rest === false, 2000, "client sees standing");
    // 坐下後移動 → 站起來
    assert.equal((await a.c.request("rest", { on: true })).ok, true);
    a.dir = { x: 1, z: 0 };
    await a.until(() => p.rest.sitting === false, 3000, "moving stands up");
    a.dir = { x: 0, z: 0 };
    await sleep(300);
    // 快滿的時候不會超過上限
    p.cs.hp = 99;
    assert.equal((await a.c.request("rest", { on: true })).ok, true);
    await sleep(2600);
    assert.equal(p.cs.hp, 100);
    await sleep(1200);
    assert.equal(p.cs.hp, 100, "不會超過生命上限");
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("坐下休息（星芽原野）：出手中與戰鬥 3 秒內不能坐；倒地不能坐；被怪物打到會站起來", async () => {
  const srv = await startServer();
  const a = new Bot(srv, { name: "原野坐下", devMap: "starsprout" } as never);
  try {
    await a.online();
    await a.until(() => !!a.c.self, 3000, "self stats");
    const cid = a.c.characterId;
    const p = sp(srv, a);
    const room = srv.roomOf(cid)!;
    const cb = room.combat!;
    // 出手中（固定成出手中，不靠時間差）
    p.cs.busyUntil = room.clock + 30;
    const busy = await a.c.request("rest", { on: true });
    assert.deepEqual([busy.ok, busy.err], [false, "busy"]);
    await sleep(200); // 讓伺服器跑過幾個 tick（出手中的 tick 會記成「在戰鬥中」）
    p.cs.busyUntil = 0;
    // 剛出過手：3 秒內算在戰鬥中
    const combat = await a.c.request("rest", { on: true });
    assert.deepEqual([combat.ok, combat.err], [false, "combat"]);
    await sleep(REST.combatLock * 1000 + 200);
    const ok = await a.c.request("rest", { on: true });
    assert.equal(ok.ok, true, String(ok.err));
    assert.equal(p.rest.sitting, true);
    // 被怪物打到（用伺服器自己的傷害流程）→ 站起來、3 秒內不能再坐
    const m = cb.monsters.find((x) => x.ctl.instance.definition.monsterId === "star_dew_bobo")!;
    const hp0 = p.cs.hp;
    (cb as unknown as { damagePlayer(m: unknown, p: unknown, base: number, blocked: boolean, nowS: number): number }).damagePlayer(m, p, 8, false, room.clock);
    assert.ok(p.cs.hp < hp0);
    assert.equal(p.rest.sitting, false, "被打到會站起來");
    await a.until(() => a.c.self?.rest === false, 2000, "client sees standing");
    const again = await a.c.request("rest", { on: true });
    assert.deepEqual([again.ok, again.err], [false, "combat"]);
    // 被格擋的那一下也算戰鬥（不扣血，但會站起來）
    await sleep(REST.combatLock * 1000 + 200);
    assert.equal((await a.c.request("rest", { on: true })).ok, true);
    const hp1 = p.cs.hp;
    (cb as unknown as { damagePlayer(m: unknown, p: unknown, base: number, blocked: boolean, nowS: number): number }).damagePlayer(m, p, 8, true, room.clock);
    assert.deepEqual([p.cs.hp, p.rest.sitting], [hp1, false]);
    // 倒地不能坐
    cb.forceDown(p, room.clock);
    const down = await a.c.request("rest", { on: true });
    assert.deepEqual([down.ok, down.err], [false, "down"]);
  } finally {
    a.stop();
    await srv.stop();
  }
});
