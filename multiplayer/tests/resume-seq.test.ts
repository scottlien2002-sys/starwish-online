/**
 * Stage 8.8 Final（Claude A 發現，交給 D 審閱）：換地圖／重新整理後「新頁面接回同一個角色」時，輸入序號要從伺服器的 ack 接續。
 *
 * 換地圖＝整頁重新載入 → 新的 NetClient（seq 從 0 開始）用憑證接回同一個角色 → 伺服器 welcome.resumed = true。
 * 修正前：resumed 時客戶端不採用 m.ack 當序號 → 新頁面送出的序號 1、2、3… 都小於伺服器的 nextSeq，被當成「重複輸入」丟掉，
 * 角色要等客戶端序號追上 ack（＝之前走過的總步數）才會動。玩越久、換地圖後卡越久（CI 的 10 次往返每次多卡 20～30 秒）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, sleep, startServer } from "./helpers.ts";

test("新頁面接回同一個角色（resumed）：立刻可以移動，輸入不會被當成重複丟掉", async () => {
  const srv = await startServer();
  const bots: Bot[] = [];
  try {
    const A = new Bot(srv, { name: "舊頁面", gender: "male", devMap: "starsprout" } as never);
    bots.push(A);
    await A.online();
    // 先走 4 秒（伺服器 ack 累積到約 80 步）
    A.dir = { x: 1, z: 0 };
    await sleep(4000);
    A.dir = { x: 0, z: 0 };
    await sleep(500);
    const token = A.c.token!;
    // 新頁面（新的 NetClient，序號從 0 開始）接回同一個角色
    const B = new Bot(srv, { name: "新頁面", gender: "male", devMap: "starsprout", resumeToken: token } as never);
    bots.push(B);
    await B.online();
    const welcome = B.events.find((e) => e.type === "welcome") as { resumed: boolean } | undefined;
    assert.equal(welcome?.resumed, true, "伺服器接回同一個角色");
    await sleep(300);
    const x0 = B.c.server.x;
    const z0 = B.c.server.z;
    B.dir = { x: -1, z: 0 };
    await sleep(1500);
    B.dir = { x: 0, z: 0 };
    await sleep(500);
    const moved = Math.hypot(B.c.server.x - x0, B.c.server.z - z0);
    const live = [...(srv as unknown as { live: Map<string, { player: { counters: Record<string, number> } }> }).live.values()][0]!;
    assert.ok(moved > 2, `接回後 1.5 秒伺服器位置要移動 > 2 m（實際 ${moved.toFixed(2)} m；被當成重複的步數 ${live.player.counters.duplicateSteps ?? 0}）`);
  } finally {
    for (const b of bots) b.stop();
    await srv.stop();
  }
});

test("同一頁面斷線重連、再換一個新頁面接回、再重複登入：每一次之後都立刻可以移動，沒有輸入被當成重複", async () => {
  const srv = await startServer();
  const bots: Bot[] = [];
  const counters = () => [...(srv as unknown as { live: Map<string, { player: { counters: Record<string, number> } }> }).live.values()][0]!.player.counters;
  const walk = async (b: Bot, dx: number): Promise<number> => {
    await sleep(300);
    const x0 = b.c.server.x;
    const z0 = b.c.server.z;
    b.dir = { x: dx, z: 0 };
    await sleep(1500);
    b.dir = { x: 0, z: 0 };
    await sleep(500);
    return Math.hypot(b.c.server.x - x0, b.c.server.z - z0);
  };
  try {
    const A = new Bot(srv, { name: "連續", gender: "female", devMap: "starsprout" } as never);
    bots.push(A);
    await A.online();
    assert.ok((await walk(A, 1)) > 2, "第一次登入可以移動");
    const dup0 = counters().duplicateSteps ?? 0;
    // 1. 同一頁面斷線重連（未確認的輸入照常重送，不會被丟掉）
    A.c.dropConnection();
    await A.until(() => A.c.state !== "online", 3000, "dropped");
    await A.online();
    assert.ok((await walk(A, -1)) > 2, "斷線重連後可以移動");
    // 2. 新頁面接回（換地圖、重新整理）
    const B = new Bot(srv, { name: "連續", gender: "female", devMap: "starsprout", resumeToken: A.c.token! } as never);
    bots.push(B);
    await B.online();
    assert.ok((await walk(B, 1)) > 2, "新頁面接回後可以移動");
    // 3. 再一次新頁面接回（重複登入：B 被取代）
    const C = new Bot(srv, { name: "連續", gender: "female", devMap: "starsprout", resumeToken: B.c.token ?? A.c.token! } as never);
    bots.push(C);
    await C.online();
    assert.ok((await walk(C, -1)) > 2, "再次接回後可以移動");
    // 被取代的舊頁面還在送輸入：伺服器不採用（位置只跟 C）
    B.dir = { x: 1, z: 0 };
    const cx = C.c.server.x;
    await sleep(1200);
    B.dir = { x: 0, z: 0 };
    assert.ok(Math.abs(C.c.server.x - cx) < 0.05, "舊頁面的輸入不影響新連線的位置");
    assert.equal((counters().duplicateSteps ?? 0) - dup0 <= 40, true, `被當成重複丟掉的步數 ${(counters().duplicateSteps ?? 0) - dup0}`);
  } finally {
    for (const b of bots) b.stop();
    await srv.stop();
  }
});
