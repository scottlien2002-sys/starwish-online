/**
 * Stage 8.7R2／8.7R3：星廢垃圾場正式地圖（地圖代碼 junkyard＝B 已使用的代碼；地形、碰撞、抵達點、60 個怪物出生點）
 * 資料：B 的 src/maps/junkyard/（claude/Starwish_Junkyard_Server_Map_Handoff_ClaudeB_to_ClaudeD.md）
 * - 沒有 B 的檔案時整份測試標成 skip（不是通過）：本機用 MP_JUNKYARD_SRC 指到 B 分支的唯讀副本；CI 用 git worktree
 * - 怪物數值仍是測試參數；不開傳送門；只有開發模式（正式開放由 A 安排）；80 m 測試平地 jytest 保留
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import { getMap } from "../shared/maps.ts";
import { loadOfficialJunkyard, officialJunkyardDir, B_JUNKYARD_HASHES, B_JUNKYARD_PARITY, B_JUNKYARD_LINKS_ACCEPTED } from "../server/junkyard/officialMap.ts";
import { JY_SPAWNS } from "../server/junkyard/junkyardTest.ts";

const dir = officialJunkyardDir();
const have = existsSync(dir + "/authority.ts") || existsSync(dir + "authority.ts");
const skip = have ? false : `沒有 B 的正式垃圾場程式（${dir}）；請設定 MP_JUNKYARD_SRC`;
const results: Record<string, unknown> = { source: dir, available: have };
process.on("exit", () => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/junkyard-official.json", import.meta.url), JSON.stringify(results, null, 2));
});

/** B 文件 §3 的出生區表（區、怪物、同時上限） */
const B_ZONES: Record<string, { monster: string; cap: number }> = {
  S08a: { monster: "M008", cap: 8 }, S08b: { monster: "M008", cap: 5 }, S09a: { monster: "M009", cap: 7 },
  S10a: { monster: "M010", cap: 7 }, S10b: { monster: "M010", cap: 4 }, S11a: { monster: "M011", cap: 9 },
  S11b: { monster: "M011", cap: 5 }, S12a: { monster: "M012", cap: 4 }, S13a: { monster: "M013", cap: 6 },
  S13b: { monster: "M013", cap: 4 }, S14: { monster: "M014", cap: 1 },
};

test("Stage 8.7R2 B 的正式垃圾場資料：雜湊與 B 文件相同；60 個出生點＝各區上限、都可站立；390 個碰撞", { skip }, async () => {
  const jy = await loadOfficialJunkyard(dir);
  assert.deepEqual(jy.hashes, { ...B_JUNKYARD_HASHES }, "地形雜湊要與 B 文件 §4 相同");
  // B 的六個核對值（用伺服器實際使用的 resolve／legal／ground／spawn 計算）
  if (jy.parity) {
    const { counts, ...h } = jy.parity as Record<string, unknown> & { counts: unknown };
    // links 接受 B 核對過的兩個版本（8.8 抵達點修正前後）；其他五項必須相同
    assert.ok(B_JUNKYARD_LINKS_ACCEPTED.includes(String(h.links)), `links ${String(h.links)} 是 B 核對過的值`);
    assert.deepEqual({ ...h, links: B_JUNKYARD_PARITY.links }, { ...B_JUNKYARD_PARITY }, "B 的 parity（地形、可走、碰撞、出生、行為抽樣）");
    results.parity = { ...h, counts };
  } else results.parity = "B 的模組沒有 junkyardParity（舊版）";
  assert.equal(jy.spawns.length, 60);
  assert.equal(jy.zones.length, 11);
  for (const [id, z] of Object.entries(B_ZONES)) {
    const pts = jy.spawns.filter((s) => s.zone === id);
    assert.equal(pts.length, z.cap, `${id} 出生點數＝上限 ${z.cap}`);
    assert.ok(pts.every((s) => s.code === z.monster), `${id} 全部是 ${z.monster}`);
  }
  for (const s of jy.spawns) assert.ok(jy.authority.legal(s.x, s.z), `出生點 ${s.zone} (${s.x}, ${s.z}) 可站立`);
  assert.deepEqual(jy.colliders, { total: 390, circle: 225, box: 165 });
  assert.deepEqual(jy.arena, { x: 22, z: 104, r: 24, y: 20 });
  const boss = jy.spawns.find((s) => s.code === "M014")!;
  assert.deepEqual([boss.x, boss.z], [22, 108]);
  for (let i = 0; i < 6; i++) assert.ok(jy.authority.legal(jy.authority.spawn(i).x, jy.authority.spawn(i).z), `抵達點 ${i} 合法`);
  assert.equal(jy.authority.portals.length, 0, "傳送門由 A 決定何時開放");
  results.data = { hashes: jy.hashes, spawns: jy.spawns.length, zones: jy.zones, colliders: jy.colliders, arena: jy.arena, arrival: jy.arrival, buildMs: jy.buildMs };
});

test("Stage 8.7R3 伺服器使用正式垃圾場（junkyard）：抵達點、怪物出生在 B 的 60 點、移動不進入不可走區或碰撞；關閉後取消登記", { skip }, async () => {
  const srv = await startServer({ junkyardTest: true, junkyardMap: "official" });
  const a = new Bot(srv, { name: "jyOff", devMap: "junkyard" } as never);
  try {
    await a.online();
    assert.equal(a.c.stats.map, "junkyard");
    const jy = srv.jyOfficial!;
    assert.ok(jy, "伺服器載入了正式垃圾場");
    const met = srv.metrics() as { junkyardMap: { loaded: boolean; hashes: unknown } };
    assert.equal(met.junkyardMap.loaded, true);
    assert.deepEqual(met.junkyardMap.hashes, { ...B_JUNKYARD_HASHES });

    const p = srv.playerOf(a.c.characterId)!;
    assert.ok(Math.hypot(p.x - jy.arrival.x, p.z - jy.arrival.z) < 3, `玩家在 B 的抵達點附近（${p.x.toFixed(2)}, ${p.z.toFixed(2)}）`);

    // 怪物：60 隻，初始位置＝B 的出生點；高度＝B 的地面高度
    const cb = srv.roomOf(a.c.characterId)!.combat!;
    assert.equal(cb.monsters.length, 60);
    const spawns = cb.monsters.map((m) => (m.ctl.instance as unknown as { spawnPosition: { x: number; y: number; z: number } }).spawnPosition);
    for (const [i, s] of jy.spawns.entries()) {
      const sp = spawns[i]!;
      assert.ok(Math.abs(sp.x - s.x) < 0.01 && Math.abs(sp.z - s.z) < 0.01, `第 ${i} 隻在 B 的出生點`);
    }
    const boss = cb.monsters.find((m) => m.code === "M014")!;
    // 伺服器只算水平位置（怪物高度不同步，客戶端貼地）；Boss 的平台高度 y 20 由畫面處理
    assert.ok(boss && Math.hypot(boss.ctl.instance.currentPosition.x - 22, boss.ctl.instance.currentPosition.z - 108) < 0.01, "Boss 在熔煉場中心 (22, 108)");
    assert.ok(Math.hypot(22 - jy.arena.x, 108 - jy.arena.z) < jy.arena.r, "Boss 出生點在戰鬥場內");
    assert.equal(cb.monsters.filter((m) => m.code === "M013").every((m) => m.rank === "elite"), true);
    assert.ok(cb.monsters.every((m) => JY_SPAWNS.some((t) => t.code === m.code)), "怪物種類都在測試參數表裡（M008～M014）");

    // 移動：8 個方向各走 1.2 秒，伺服器位置每一格都合法（可走格＋不在碰撞內）
    let samples = 0;
    let illegal = 0;
    const timer = setInterval(() => {
      samples++;
      if (!jy.authority.legal(p.x, p.z)) illegal++;
    }, 50);
    for (let k = 0; k < 8; k++) {
      a.dir = { x: Math.sin((k / 8) * Math.PI * 2), z: Math.cos((k / 8) * Math.PI * 2) };
      await sleep(1200);
    }
    a.dir = { x: 0, z: 0 };
    await sleep(300);
    clearInterval(timer);
    assert.equal(illegal, 0, `移動中不合法的位置 ${illegal}／${samples}`);
    // 一段時間後怪物仍在可站立的位置（怪物移動同樣用 B 的碰撞）
    const offMesh = cb.monsters.filter((m) => m.ctl.instance.isAlive && !jy.authority.terrainQuery!.canStand(m.ctl.instance.currentPosition.x, m.ctl.instance.currentPosition.z, 0.3)).length;
    results.server = { arrival: { x: +p.x.toFixed(2), z: +p.z.toFixed(2) }, monsters: cb.monsters.length, moveSamples: samples, illegal, monstersOffMesh: offMesh };
    assert.equal(offMesh, 0, "怪物不在不可站立的位置");
  } finally {
    a.stop();
    await srv.stop();
  }
  // 伺服器停止後取消登記；80 m 測試平地 jytest 一直都在
  assert.throws(() => getMap("junkyard"), /尚未載入/);
  assert.ok(getMap("jytest").legal(0, 0), "測試平地中心可站立");
});
