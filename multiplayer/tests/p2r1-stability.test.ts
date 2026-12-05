/**
 * Stage 8.8 P2R1（Claude D）：多人連線穩定性修復的回歸測試。
 *
 * §1 原野重新整理後被送回村莊（A P2R1 §1）：
 *    D 用伺服器紀錄重現（Chromium＋CPU 降速）：走進村莊南門時一直推搖桿，換到原野後頁面重新載入前的那段時間，
 *    舊頁面繼續送「往南」的輸入 → 伺服器在營地抵達點 (−56, −64) 繼續往南走、角色轉向營地傳送陣（−56, −68，只隔 4 m）。
 *    推久一點（CI 1～2 FPS 時換頁要好幾秒）就直接走回村莊；只走一點點時，重新整理後鏡頭朝向傳送陣，往前推就走回村莊。
 *    修正（NetClient）：換地圖後先停住，等搖桿放開才接受移動。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { MapId } from "../shared/protocol.ts";
import { getMap } from "../shared/maps.ts";

const results: Record<string, unknown> = {};
test.after(() => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/p2r1-stability.json", import.meta.url), JSON.stringify(results, null, 2));
});
const sp = (srv: GameServer, b: Bot) => srv.playerOf(b.c.characterId)!;
const mapOf = (srv: GameServer, b: Bot): MapId => srv.roomOf(b.c.characterId)!.map;
async function untilT(pred: () => boolean, ms: number, what: string): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
    await sleep(10);
  }
}

test("§1 走進村莊南門時一直按著往南：到原野後不會繼續走、不會走回營地傳送陣；放開後才能走；重新整理後仍在原野", async () => {
  const srv = await startServer({ graceMs: 20000 });
  let b = new Bot(srv, { name: "按著搖桿", devMap: "village" } as never);
  try {
    await b.online();
    const gate = getMap("village").portals.find((r) => r.id === "village-south")!;
    const camp = getMap("starsprout").portals.find((r) => r.id === "field-camp")!;
    const p = sp(srv, b);
    // 南門前 4 m（南門抵達點 (0, −39) 附近），往南走進去
    p.state.x = gate.x;
    p.state.z = gate.z + 4;
    p.state.speed = 0;
    await sleep(200);
    b.dir = { x: 0, z: -1 };
    await untilT(() => mapOf(srv, b) === "starsprout", 8000, "enter field");
    const arrival = { x: sp(srv, b).x, z: sp(srv, b).z, yaw: sp(srv, b).state.yaw };
    // 頁面重新載入前（CI 1～2 FPS 時好幾秒），舊頁面還按著往南：3 秒
    await sleep(3000);
    const h = sp(srv, b);
    const held = { x: h.x, z: h.z, state: { yaw: h.state.yaw } };
    const moved = Math.hypot(held.x - arrival.x, held.z - arrival.z);
    results.holdSouth = { arrival, after3s: { x: held.x, z: held.z, yaw: held.state.yaw }, moved, map: mapOf(srv, b), heldSteps: b.c.arrivalHeldSteps, campPortalDist: Math.hypot(held.x - camp.x, held.z - camp.z) };
    assert.equal(mapOf(srv, b), "starsprout", "沒有走回村莊");
    assert.ok(moved < 0.05, `換地圖後按著搖桿不會繼續走（移動 ${moved.toFixed(2)} m）`);
    assert.ok(Math.abs(held.state.yaw - arrival.yaw) < 0.01, "朝向維持抵達方向（沒有轉向營地傳送陣）");
    assert.ok(b.c.arrivalHeldSteps > 0, "NetClient 記錄了被擋下的步數");
    // 放開搖桿後再推：可以正常走（往東北離開營地）
    b.dir = { x: 0, z: 0 };
    await sleep(200);
    // 往營地傳送陣的反方向（北）走
    b.dir = { x: 0, z: 1 };
    await sleep(1000);
    b.dir = { x: 0, z: 0 };
    await sleep(300);
    const moved2 = Math.hypot(sp(srv, b).x - held.x, sp(srv, b).z - held.z);
    assert.ok(moved2 > 2, `放開後再推可以走（${moved2.toFixed(2)} m）`);
    // 重新整理（新的 NetClient 接回）：仍在原野，閒置 3 秒不會換地圖
    const token = b.c.token!;
    b.stop();
    b = new Bot(srv, { name: "按著搖桿", resumeToken: token } as never);
    await b.online();
    await sleep(3000);
    assert.equal(mapOf(srv, b), "starsprout", "重新整理後仍在原野");
    results.afterRelease = { moved2, mapAfterReload: mapOf(srv, b) };
  } finally {
    b.stop();
    await srv.stop();
  }
});

/**
 * §2 重複登入：舊分頁的連線剛好斷掉（背景分頁、網路切換）時，新分頁接手；
 *    舊分頁之後自動重連，不可以把新分頁搶回去（新分頁才是有效的那一個；舊分頁應該停在「已在其他分頁登入」）。
 */
test("§2 舊分頁斷線期間新分頁接手 → 舊分頁自動重連時被拒絕（不會把新分頁踢掉）；同一分頁的一般重連不受影響", async () => {
  const srv = await startServer({ graceMs: 20000 });
  const tab1 = new Bot(srv, { name: "兩分頁", devMap: "starsprout" } as never);
  let tab2: Bot | null = null;
  try {
    await tab1.online();
    const token = tab1.c.token!;
    const cid = tab1.c.characterId!;
    // 同一分頁的一般斷線重連（基準）：照常成功
    const live = () => (srv as unknown as { live: Map<string, { conn: { ws: { terminate(): void } } | null }> }).live.get(cid)!;
    live().conn!.ws.terminate();
    await untilT(() => tab1.c.state !== "online", 3000, "tab1 dropped");
    await untilT(() => tab1.c.state === "online", 8000, "tab1 same-tab reconnect");
    // 舊分頁的連線斷掉（伺服器還沒看到新分頁）：先讓 tab1 斷線但延後它的自動重連
    const c1 = tab1.c as unknown as { scheduleReconnect: () => void; setState: (s: string) => void; connect: () => void };
    const origSched = c1.scheduleReconnect.bind(tab1.c);
    let resume1: (() => void) | null = null;
    c1.scheduleReconnect = () => {
      c1.setState("reconnecting");
      resume1 = () => c1.connect();
    };
    live().conn!.ws.terminate();
    await untilT(() => tab1.c.state !== "online", 3000, "tab1 dropped again");
    // 新分頁（複製分頁會帶同一個憑證）接手
    tab2 = new Bot(srv, { name: "兩分頁", resumeToken: token } as never);
    await tab2.online();
    const t2 = tab2;
    assert.equal(t2.c.characterId, cid);
    // 舊分頁這時才自動重連
    c1.scheduleReconnect = origSched;
    assert.ok(resume1, "tab1 有排程重連");
    (resume1 as unknown as () => void)();
    await sleep(2500);
    const tab2Replaced = t2.events.some((e) => e.type === "error" && (e as { code?: string }).code === "replaced");
    const tab1Err = tab1.events.filter((e) => e.type === "error").map((e) => (e as { code?: string }).code);
    results.staleTab = { tab1State: tab1.c.state, tab2State: t2.c.state, tab2Replaced, tab1Err };
    assert.equal(tab2Replaced, false, "新分頁沒有被舊分頁踢掉");
    assert.equal(t2.c.state, "online", "新分頁仍然在線");
    assert.notEqual(tab1.c.state, "online", "舊分頁沒有搶回角色");
    assert.ok(tab1Err.includes("replaced"), "舊分頁收到「已在其他分頁登入」");
    // 新分頁之後的一般重連仍然可以
    live().conn!.ws.terminate();
    await untilT(() => t2.c.state !== "online", 3000, "tab2 dropped");
    await untilT(() => t2.c.state === "online", 8000, "tab2 same-tab reconnect");
  } finally {
    tab1.stop();
    tab2?.stop();
    await srv.stop();
  }
});

/**
 * §6 重新整理、重連、重新登入不能變成漏洞：逃避死亡、重置冷卻、回血。
 */
type CmdRes = { type: "cmd"; id: string; ok: boolean; err?: string; data?: unknown };
async function cmd(b: Bot, k: string, p?: unknown): Promise<CmdRes> {
  const rid = b.c.command(k, p);
  const t0 = Date.now();
  for (;;) {
    const e = b.events.find((x) => x.type === "cmd" && (x as CmdRes).id === rid) as CmdRes | undefined;
    if (e) return e;
    if (Date.now() - t0 > 5000) throw new Error(`no result for ${k}`);
    await sleep(5);
  }
}
const GUARD = "test_guard";

test("§6 重新整理（保留時間內接回）：倒地、生命、冷卻都維持；不能用重新整理復活或重置冷卻", async () => {
  const srv = await startServer({ graceMs: 20000, e2eHooks: true } as never);
  let b = new Bot(srv, { name: "整理不復活", devMap: "starsprout" } as never);
  try {
    await b.online();
    const g = await cmd(b, "sk", { s: GUARD });
    assert.equal(g.ok, true, `守護 ${g.err}`);
    const p = sp(srv, b);
    p.cs.hp = 37;
    p.cs.statsDirty = true;
    const cdEnd = p.cs.cds.get(GUARD)!;
    const pos = { x: p.x, z: p.z };
    const d = await cmd(b, "dev_down");
    assert.equal(d.ok, true);
    await untilT(() => b.c.self?.down === true, 3000, "down");
    const token = b.c.token!;
    b.stop();
    b = new Bot(srv, { name: "整理不復活", resumeToken: token } as never);
    await b.online();
    await untilT(() => !!b.c.self, 3000, "self");
    const q = sp(srv, b);
    results.refreshWhileDown = { down: q.down, clientDown: b.c.self!.down, hp: q.cs.hp, map: mapOf(srv, b), cdSame: q.cs.cds.get(GUARD) === cdEnd, moved: Math.hypot(q.x - pos.x, q.z - pos.z) };
    assert.equal(q.down, true, "重新整理後仍倒地");
    assert.equal(b.c.self!.down, true, "畫面也是倒地");
    assert.equal(mapOf(srv, b), "starsprout", "仍在原野（倒地處），沒有被送到別處");
    assert.equal(q.cs.cds.get(GUARD), cdEnd, "冷卻沒有被重置");
    // 倒地中移動、攻擊都無效
    b.dir = { x: 1, z: 0 };
    await sleep(800);
    b.dir = { x: 0, z: 0 };
    assert.ok(Math.hypot(sp(srv, b).x - pos.x, sp(srv, b).z - pos.z) < 0.05, "倒地中不能移動");
    // 只能按「回村」：回村後滿血（和一直在線時相同）
    const r = await cmd(b, "respawn");
    assert.equal(r.ok, true);
    await untilT(() => mapOf(srv, b) === "village", 3000, "respawned");
  } finally {
    b.stop();
    await srv.stop();
  }
});

test("§6 保留時間過後重新登入：生命、魔力、冷卻沿用離線當下；倒地中離線 → 和按回村相同（村莊、不是倒地處）", async () => {
  const srv = await startServer({ graceMs: 800, e2eHooks: true } as never);
  let b = new Bot(srv, { name: "離線再登入", devMap: "starsprout" } as never);
  try {
    await b.online();
    const cid = b.c.characterId!;
    const token = b.c.token!;
    const g = await cmd(b, "sk", { s: GUARD });
    assert.equal(g.ok, true);
    const p = sp(srv, b);
    p.cs.hp = 23;
    p.cs.mp = Math.max(0, p.cs.mp - 9);
    p.cs.statsDirty = true;
    const mp0 = p.cs.mp;
    const room0 = srv.roomOf(cid)!;
    const cdLeft0 = p.cs.cds.get(GUARD)! - room0.clock;
    b.stop();
    await untilT(() => !srv.playerOf(cid), 5000, "grace expired");
    b = new Bot(srv, { name: "離線再登入", resumeToken: token } as never);
    await b.online();
    const q = sp(srv, b);
    const cdLeft1 = (q.cs.cds.get(GUARD) ?? 0) - srv.roomOf(cid)!.clock;
    results.reloginKeepsState = { hp: q.cs.hp, mp: [mp0, q.cs.mp], cdLeft: [cdLeft0, cdLeft1], map: mapOf(srv, b) };
    assert.equal(q.cs.hp, 23, "重新登入沒有回滿血");
    assert.ok(q.cs.mp >= mp0 && q.cs.mp < mp0 + 5, `魔力沿用（離線前 ${mp0}、登入後 ${q.cs.mp.toFixed(1)}；只有自然回復）`);
    assert.ok(cdLeft1 > 0 && cdLeft1 <= cdLeft0, `冷卻沿用（離線前剩 ${cdLeft0.toFixed(2)} 秒、登入後剩 ${cdLeft1.toFixed(2)} 秒）`);
    assert.equal(mapOf(srv, b), "starsprout");

    // 倒地中離線 → 保留時間過後再登入：村莊出生點、滿血（和按回村相同），不是在原野倒地處復活
    const d = await cmd(b, "dev_down");
    assert.equal(d.ok, true);
    await untilT(() => b.c.self?.down === true, 3000, "down");
    b.stop();
    await untilT(() => !srv.playerOf(cid), 5000, "grace expired 2");
    b = new Bot(srv, { name: "離線再登入", resumeToken: token } as never);
    await b.online();
    const r = sp(srv, b);
    results.reloginWhileDown = { map: mapOf(srv, b), down: r.down, hp: r.cs.hp, maxHp: r.cs.maxHp };
    assert.equal(mapOf(srv, b), "village", "倒地中離線再登入：在村莊");
    assert.equal(r.down, false);
    assert.equal(r.cs.hp, r.cs.maxHp, "和按回村相同：滿血");
    assert.ok((srv.stats as unknown as { afterGraceDownToVillage: number }).afterGraceDownToVillage >= 1);
  } finally {
    b.stop();
    await srv.stop();
  }
});
