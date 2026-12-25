/**
 * Stage 9.4c 補測：E2E 測試掛鉤 dev_eq（真正的伺服器＋NetClient 機器人）。
 * 這個掛鉤只給瀏覽器 E2E 用（三地圖多人 E2E 的 5b、6c）：給金幣、在旁邊放一件裝備掉落物、把裝備背包塞滿、下一隻怪必掉裝備。
 * 重點：正式設定（沒有 MP_E2E_HOOKS）一律 unknown_cmd、什麼都不會變；開啟時掉落物與撿取走的是和怪物掉落同一條路。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { CombatEvent } from "../shared/protocol.ts";

const sp = (srv: GameServer, b: Bot) => srv.playerOf(b.c.characterId)!;
const equips = (b: Bot) => (b.c.inventory?.items ?? []).filter((i) => i.eq === 1);

test("dev_eq：沒有 MP_E2E_HOOKS 時四種操作都是 unknown_cmd，金幣、背包、掉落物都不變", async () => {
  const srv = await startServer({ equipDrops: true });
  const a = new Bot(srv, { name: "掛鉤關", devMap: "starsprout" } as never);
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    const gold0 = a.c.inventory!.gold;
    const cb = srv.roomOf(a.c.characterId)!.combat!;
    const loot0 = cb.counters.lootSpawned;
    for (const p of [{ op: "gold", n: 100 }, { op: "drop", d: "t1_back" }, { op: "fill", d: "t1_back", n: 3 }, { op: "force" }]) {
      const r = await a.c.request("dev_eq", p);
      assert.deepEqual([r.ok, r.err], [false, "unknown_cmd"], `dev_eq ${p.op}`);
    }
    await a.c.request("inv");
    await sleep(200);
    assert.deepEqual([a.c.inventory!.gold, equips(a).length, cb.counters.lootSpawned, cb.e2eForceEquipDrop], [gold0, 0, loot0, false]);
    assert.equal((await srv.store.get(a.c.characterId))!.gold, gold0);
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("dev_eq（MP_E2E_HOOKS）：給金幣（重送只入帳一次）；放掉落物 → 正常的 pick 撿起；塞滿背包 → 撿不起來留在地上；參數檢查", async () => {
  const srv = await startServer({ equipDrops: true, e2eHooks: true });
  const ev: CombatEvent[] = [];
  const a = new Bot(srv, { name: "掛鉤開", devMap: "starsprout", onCombat: (e: CombatEvent) => ev.push(e) } as never);
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    const cid = a.c.characterId;
    const p = sp(srv, a);
    const cb = srv.roomOf(cid)!.combat!;
    const gold0 = a.c.inventory!.gold;

    // 金幣
    for (const n of [0, -5, 100001, "x"]) assert.equal((await a.c.request("dev_eq", { op: "gold", n })).err, "bad_amount", `gold ${n}`);
    const g = await a.c.request("dev_eq", { op: "gold", n: 200 }, "deveq_gold_0001");
    assert.deepEqual([g.ok, (g.data as { gold: number }).gold], [true, gold0 + 200]);
    const g2 = await a.c.request("dev_eq", { op: "gold", n: 200 }, "deveq_gold_0001");
    assert.equal(g2.ok, true, "重送回第一次的結果");
    await a.until(() => a.c.inventory!.gold === gold0 + 200, 3000, "gold on client");
    assert.equal((await srv.store.get(cid))!.gold, gold0 + 200, "只入帳一次");

    // 參數
    assert.equal((await a.c.request("dev_eq", { op: "drop", d: "t9_nothing" })).err, "bad_def");
    assert.equal((await a.c.request("dev_eq", { op: "fill", d: "t1_back", n: 41 })).err, "bad_amount");
    assert.equal((await a.c.request("dev_eq", { op: "nope" })).err, "bad_op");

    // 掉落物：事件帶 eq＝1、歸自己；位置在旁邊（偏移上限 5 m）；用正常的 pick 撿
    const d = await a.c.request("dev_eq", { op: "drop", d: "t1_back", dx: 99, dz: 0 });
    assert.equal(d.ok, true, `drop ${d.err}`);
    const dd = d.data as { uid: string; x: number; z: number };
    assert.ok(Math.abs(dd.x - (p.x + 5)) < 0.01 && Math.abs(dd.z - p.z) < 0.01, "偏移被限制在 5 m");
    await a.until(() => ev.some((e) => e.k === "loot" && e.u === dd.uid), 3000, "loot event");
    const le = ev.find((e): e is Extract<CombatEvent, { k: "loot" }> => e.k === "loot" && e.u === dd.uid)!;
    assert.deepEqual([le.i, le.eq, le.o], ["t1_back", 1, p.pid]);
    const far = await a.c.request("pick", { u: dd.uid });
    assert.deepEqual([far.ok, far.err], [false, "out_of_range"], "5 m 外撿不到（和怪物掉落同一個檢查）");
    p.state.x = Math.round(dd.x * 100) / 100;
    p.state.z = Math.round(dd.z * 100) / 100;
    const got = await a.c.request("pick", { u: dd.uid });
    assert.equal(got.ok, true, `pick ${got.err}`);
    await a.until(() => equips(a).length === 1, 3000, "equipment in bag");
    assert.deepEqual((await srv.store.listEquipLog(cid, "drop")).map((x) => [x.defId, x.detail]), [["t1_back", "e2e"]]);

    // 塞滿：要 40 件，已有 1 件 → 放進 39 件就滿
    const f = await a.c.request("dev_eq", { op: "fill", d: "t1_shoes", n: 40 });
    assert.deepEqual([f.ok, f.data], [true, { granted: 39, full: true }]);
    await a.until(() => equips(a).length === 40, 3000, "40 in bag");
    const d2 = await a.c.request("dev_eq", { op: "drop", d: "t1_pants", dx: 0, dz: 0 });
    const u2 = (d2.data as { uid: string }).uid;
    const full = await a.c.request("pick", { u: u2 });
    assert.deepEqual([full.ok, full.err], [false, "bag_full"]);
    assert.equal((cb as unknown as { loot: Map<string, unknown> }).loot.has(u2), true, "留在地上");
    assert.equal(equips(a).length, 40);
  } finally {
    a.stop();
    await srv.stop();
  }
});

test("dev_eq force（MP_E2E_HOOKS）：下一隻被打倒的怪物一定掉裝備（照掉落表的階級）；只有一次", async () => {
  // 種子 1：第一、二隻怪原本都不會掉（先確認，才知道掉落是掛鉤造成的）
  const srv = await startServer({ equipDrops: true, e2eHooks: true, combatSeed: 1 });
  const ev: CombatEvent[] = [];
  const a = new Bot(srv, { name: "必掉", devMap: "starsprout", onCombat: (e: CombatEvent) => ev.push(e) } as never);
  try {
    await a.online();
    await a.until(() => (a.c.inventory?.items.length ?? 0) >= 2, 5000, "starter kit");
    const p = sp(srv, a);
    const cb = srv.roomOf(a.c.characterId)!.combat!;
    const bobos = cb.monsters.filter((x) => x.ctl.instance.definition.monsterId === "star_dew_bobo");
    const kill = async (m: (typeof bobos)[number]): Promise<void> => {
      const inst = m.ctl.instance;
      inst.currentHp = 1;
      const t0 = Date.now();
      while (inst.isAlive && Date.now() - t0 < 15000) {
        p.state.x = Math.round((inst.currentPosition.x + 1.0) * 100) / 100;
        p.state.z = Math.round(inst.currentPosition.z * 100) / 100;
        p.cs.hp = p.cs.maxHp;
        await a.c.request("atk", { t: m.nid });
        await sleep(350);
      }
      assert.equal(inst.isAlive, false, "怪物倒下");
      await sleep(300);
    };
    const eqLoot = (): Extract<CombatEvent, { k: "loot" }>[] => ev.filter((e): e is Extract<CombatEvent, { k: "loot" }> => e.k === "loot" && e.eq === 1);
    await kill(bobos[0]!);
    assert.equal(eqLoot().length, 0, "沒有用掛鉤：這個種子的第一隻不掉裝備");
    const r = await a.c.request("dev_eq", { op: "force" });
    assert.equal(r.ok, true, `force ${r.err}`);
    assert.equal(cb.e2eForceEquipDrop, true);
    await kill(bobos[1]!);
    await a.until(() => eqLoot().length === 1, 3000, "forced equipment loot");
    assert.ok(/^t1_/.test(eqLoot()[0]!.i), `Lv.1 的怪掉第 1 階裝備：${eqLoot()[0]!.i}`);
    assert.equal(eqLoot()[0]!.o, p.pid, "歸打倒牠的人");
    assert.equal(cb.e2eForceEquipDrop, false, "用過一次就清掉");
    await kill(bobos[2]!);
    assert.equal(eqLoot().length, 1, "下一隻回到正常機率（這個種子不掉）");
  } finally {
    a.stop();
    await srv.stop();
  }
});
