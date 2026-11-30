/**
 * Stage 8.8 Final R1（Claude D）：審閱 A 的「新頁面接回角色時序號從 ack 接續」修正（NetClient welcome resumed 分支）。
 * A 的最小測試在 resume-seq.test.ts（不修改）。這裡補上 D 要確認的情況：
 *
 * 1. 照瀏覽器實際流程：走進傳送門 → 換地圖 → 整頁重新載入（新的 NetClient 用憑證接回）→ 再走向下一個傳送門。
 *    村莊 ↔ 原野往返 10 次（20 次換地圖＋20 次重新載入）：每次接回後第一步的延遲不會累積。
 * 2. 舊連線的封包不會干擾新連線：舊頁面還在推搖桿時被新頁面接手 → 舊連線被關閉，伺服器只依新頁面的輸入移動。
 * 3. 重複封包防護仍然有效：接回後再送一次已處理過的序號 → 伺服器算成重複、位置不變；序號跳號仍照舊處理。
 * 4. 同一頁面斷線重連（不是新頁面）：未確認的輸入照常重送，不會因為修正而被跳過。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import type { GameServer } from "../server/GameServer.ts";
import type { MapId } from "../shared/protocol.ts";
import { quantizeDir } from "../shared/protocol.ts";
import { getMap } from "../shared/maps.ts";

const results: Record<string, unknown> = {};
test.after(() => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/resume-seq-crossmap.json", import.meta.url), JSON.stringify(results, null, 2));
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
/** 每張地圖要走的出口：村莊南門 → 原野；原野營地 → 村莊 */
const EXIT: Partial<Record<MapId, string>> = { village: "village-south", starsprout: "field-camp" };

test("瀏覽器流程：換地圖＋整頁重新載入，村莊 ↔ 原野往返 10 次，接回後馬上能走、不會越卡越久", async () => {
  const srv = await startServer({ graceMs: 20000 });
  let bot = new Bot(srv, { name: "往返", gender: "female", devMap: "village" } as never);
  const legs: Array<{ leg: number; from: MapId; to: MapId; firstMoveMs: number; legMs: number; ack: number; duplicateSteps: number; resumed: boolean; corrections: number; maxCorrectionCm: number }> = [];
  try {
    await bot.online();
    // 第一段的起點：村莊南門抵達點（原野營地傳送門的目的地）；之後每一段都從傳送門的抵達點直接走
    const vs = getMap("starsprout").portals.find((r) => r.id === "field-camp")!.to;
    const p0s = sp(srv, bot);
    p0s.state.x = vs.x;
    p0s.state.z = vs.z;
    p0s.state.speed = 0;
    await sleep(300);
    for (let leg = 0; leg < 20; leg++) {
      const from = mapOf(srv, bot);
      const rule = getMap(from).portals.find((r) => r.id === EXIT[from])!;
      const p0 = { x: sp(srv, bot).x, z: sp(srv, bot).z };
      const t0 = Date.now();
      let firstMoveMs = -1;
      // 走向出口（每 30 ms 重新瞄準，和 crossmap 一樣）；記錄伺服器位置第一次移動 0.5 m 的時間
      while (mapOf(srv, bot) === from) {
        if (Date.now() - t0 > 15000) throw new Error(`第 ${leg + 1} 段：15 秒內沒有走進 ${rule.id}（伺服器位置 ${sp(srv, bot).x.toFixed(1)}, ${sp(srv, bot).z.toFixed(1)}）`);
        const p = sp(srv, bot);
        if (firstMoveMs < 0 && Math.hypot(p.x - p0.x, p.z - p0.z) > 0.5) firstMoveMs = Date.now() - t0;
        const dx = rule.x - p.x;
        const dz = rule.z - p.z;
        const d = Math.hypot(dx, dz) || 1;
        bot.dir = { x: dx / d, z: dz / d };
        await sleep(30);
      }
      bot.dir = { x: 0, z: 0 };
      const legMs = Date.now() - t0;
      // 這一段走路期間客戶端被伺服器拉回的次數（客戶端預測與伺服器不一致＝畫面上的「回拉」）
      const corrections = bot.c.stats.corrections;
      const maxCorrectionCm = bot.c.stats.maxCorrectionCm;
      await untilT(() => bot.c.stats.map === rule.to.map, 5000, "client got map message");
      // 換地圖＝整頁重新載入：舊頁面關閉，新頁面（新的 NetClient，序號從 0 開始）用憑證接回
      const token = bot.c.token!;
      bot.stop();
      bot = new Bot(srv, { name: "往返", gender: "female", resumeToken: token } as never);
      await bot.online();
      const w = bot.events.find((e) => e.type === "welcome") as { resumed: boolean } | undefined;
      const pl = sp(srv, bot);
      legs.push({ leg: leg + 1, from, to: rule.to.map, firstMoveMs, legMs, ack: pl.ack, duplicateSteps: pl.counters.duplicateSteps, resumed: !!w?.resumed, corrections, maxCorrectionCm });
      assert.equal(w?.resumed, true, `第 ${leg + 1} 段：新頁面接回同一個角色`);
      assert.equal(mapOf(srv, bot), rule.to.map, `第 ${leg + 1} 段：接回後在 ${rule.to.map}`);
      await sleep(200);
    }
    const first = legs.slice(1, 6).map((l) => l.firstMoveMs);
    const last = legs.slice(-5).map((l) => l.firstMoveMs);
    results.roundTrips = { legs, firstMoveMsFirst5: first, firstMoveMsLast5: last, finalAck: legs.at(-1)!.ack };
    for (const l of legs) assert.ok(l.firstMoveMs >= 0 && l.firstMoveMs < 1000, `第 ${l.leg} 段：推搖桿後 1 秒內伺服器位置就移動（實際 ${l.firstMoveMs} ms，ack ${l.ack}）`);
    const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
    assert.ok(avg(last) <= avg(first) + 300, `最後 5 段的起步延遲沒有累積（前 ${avg(first).toFixed(0)} ms、後 ${avg(last).toFixed(0)} ms）`);
    assert.ok(legs.at(-1)!.ack > 400, `往返 10 次後序號已經累積（ack ${legs.at(-1)!.ack}），這個測試才有意義`);
    assert.equal(legs.at(-1)!.duplicateSteps, 0, "新頁面沒有送出被當成重複的輸入");
    // 第 1 段是測試自己把角色放到起點（會有一次大的拉回），從第 2 段開始檢查。
    // 修正前：每段 10、20、30…次、每次約 33 cm 的拉回（客戶端以為自己在走，伺服器沒收到輸入）
    const pulled = legs.slice(1).filter((l) => l.corrections > 3);
    assert.equal(pulled.length, 0, `重新載入後走路沒有被伺服器反覆拉回（[段, 次數, 最大 cm]：${JSON.stringify(pulled.map((l) => [l.leg, l.corrections, l.maxCorrectionCm]))}）`);
  } finally {
    bot.stop();
    await srv.stop();
  }
});

test("舊頁面被新頁面接手：舊連線關閉，之後只依新頁面的輸入移動；重複序號仍被擋下；序號跳號照舊", async () => {
  const srv = await startServer({ graceMs: 20000 });
  const A = new Bot(srv, { name: "兩分頁", gender: "male", devMap: "starsprout" } as never);
  let B: Bot | null = null;
  try {
    await A.online();
    A.dir = { x: 1, z: 0 };
    await sleep(3000);
    // 舊頁面還在推 +x 的時候，新頁面用同一個憑證接手
    B = new Bot(srv, { name: "兩分頁", gender: "male", resumeToken: A.c.token! } as never);
    await B.online();
    const b = B;
    await untilT(() => A.events.some((e) => e.type === "error" && (e as { code?: string }).code === "replaced") || A.c.state !== "online", 3000, "old page replaced");
    const pl = sp(srv, b);
    await sleep(300);
    const x0 = pl.x;
    const z0 = pl.z;
    b.dir = { x: -1, z: 0 };
    await sleep(1500);
    b.dir = { x: 0, z: 0 };
    await sleep(400);
    const dx = pl.x - x0;
    const moved = Math.hypot(pl.x - x0, pl.z - z0);
    results.oldConnection = { oldState: A.c.state, dx, moved, counters: { ...pl.counters } };
    assert.notEqual(A.c.state, "online", "舊頁面不再是線上狀態");
    assert.ok(dx < -2, `新頁面往 −x 走（實際 dx ${dx.toFixed(2)} m；舊頁面的 +x 沒有混進來）`);

    // 重複封包：再送一次「已處理過」的序號（往 +x 40 步）→ 全部算重複，位置不動
    const ackBefore = pl.ack;
    const dup0 = pl.counters.duplicateSteps;
    const xBefore = pl.x;
    const raw = b.c as unknown as { sendRaw: (m: unknown) => void; epoch: number };
    const [qx, qz] = quantizeDir(1, 0);
    raw.sendRaw({ t: "in", e: raw.epoch, s: Math.max(1, ackBefore - 39), d: [[qx, qz, 40]] });
    await sleep(500);
    results.duplicateGuard = { ackBefore, ackAfter: pl.ack, duplicates: pl.counters.duplicateSteps - dup0, dx: pl.x - xBefore };
    assert.equal(pl.counters.duplicateSteps - dup0, 40, "已處理過的 40 步全部算成重複");
    assert.ok(Math.abs(pl.x - xBefore) < 0.05, "重複的輸入沒有讓角色移動");
    assert.equal(pl.ack, ackBefore, "ack 不變");

    // 序號跳號（中間少了一段）：伺服器照舊接受、記錄 seqGap（和修正前相同）
    const gaps0 = pl.counters.seqGaps;
    raw.sendRaw({ t: "in", e: raw.epoch, s: pl.ack + 50, d: [[qx, qz, 5]] });
    await sleep(500);
    results.seqGap = { gaps: pl.counters.seqGaps - gaps0, ack: pl.ack };
    assert.equal(pl.counters.seqGaps - gaps0, 1, "跳號記錄一次");
    // 客戶端自己的序號落後伺服器：之後的輸入會被當成重複（這是測試故意送的封包造成的，和正常流程無關）→ 不檢查移動
  } finally {
    A.stop();
    B?.stop();
    await srv.stop();
  }
});

test("同一頁面斷線重連（不是新頁面）：尚未確認的輸入照常重送，修正不影響", async () => {
  const srv = await startServer({ graceMs: 20000 });
  const A = new Bot(srv, { name: "同頁重連", gender: "male", devMap: "starsprout" } as never);
  try {
    await A.online();
    A.dir = { x: 1, z: 0 };
    await sleep(1500);
    const seqBefore = (A.c as unknown as { seq: number }).seq;
    // 模擬網路中斷：伺服器端直接關掉這條連線（客戶端保留 seq 與未確認的輸入，自動重連）
    const live = (srv as unknown as { live: Map<string, { conn: { ws: { terminate(): void } } | null }> }).live.get(A.c.characterId!)!;
    live.conn!.ws.terminate();
    await untilT(() => A.c.state !== "online", 3000, "client noticed drop");
    await sleep(400); // 斷線期間繼續推搖桿：這些輸入會在重連後重送
    await untilT(() => A.c.state === "online", 8000, "reconnected");
    const seqAfter = (A.c as unknown as { seq: number }).seq;
    const pl = sp(srv, A);
    await sleep(800);
    A.dir = { x: 0, z: 0 };
    await sleep(500);
    const pending = (A.c as unknown as { pending: unknown[] }).pending.length;
    results.sameTabReconnect = { reconnects: A.c.stats.reconnects, seqBefore, clientSeq: seqAfter, serverAck: pl.ack, pendingAfterStop: pending, duplicateSteps: pl.counters.duplicateSteps, seqGaps: pl.counters.seqGaps };
    assert.ok(A.c.stats.reconnects >= 1, "有重連");
    assert.ok(seqAfter >= seqBefore, `同一頁面重連後序號沒有被往回改（斷線前 ${seqBefore}、重連後 ${seqAfter}）`);
    assert.equal(pending, 0, "停下後所有輸入都被伺服器確認（斷線期間的輸入有重送）");
    assert.equal(pl.counters.seqGaps, 0, "沒有序號跳號");
  } finally {
    A.stop();
    await srv.stop();
  }
});
