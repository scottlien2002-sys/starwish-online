/**
 * Stage 8.7R：追查「斷線重連後，其他玩家偶發看不到角色恢復」（8.6R CI 46179769059、A 候選 46191169818：A 看得到 B，但 link 一直是 0）。
 *
 * 用真正的 NetClient（與瀏覽器同一套程式）反覆讓 B 斷線重連，各種時機與網路狀況：
 *  - 一般斷線（close）、移動中斷線、施放技能中斷線、連續兩次斷線（重連還沒完成又斷）
 *  - B 有延遲（120±40 ms）、A 有延遲
 *  - 「新連線先到、舊連線的關閉晚到」：B 用同一個憑證開第二條連線（伺服器接回並關掉舊連線）
 * 每一次都量：B 收到 welcome → B 收到完整同步 → A 看到 B link=1 的時間；伺服器看到的 B（connected）。
 * 判定：B 完整同步後 600 ms 內 A 一定要看到 link=1（與 E2E 相同的標準）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import { NetClient } from "../client/NetClient.ts";

const results: Record<string, unknown> = {};
process.on("exit", () => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/reconnect-visibility.json", import.meta.url), JSON.stringify(results, null, 2));
});
const CYCLES = Number(process.env.RECONNECT_CYCLES ?? 60);

async function untilT(pred: () => boolean, ms: number): Promise<number | null> {
  const t0 = performance.now();
  while (!pred()) {
    if (performance.now() - t0 > ms) return null;
    await sleep(5);
  }
  return performance.now() - t0;
}

test(`反覆斷線重連 ${CYCLES} 次 × 4 種情境：B 完整同步後 600 ms 內 A 一定看到 B 恢復（link=1）`, async () => {
  const srv = await startServer({ graceMs: 8000 });
  const variants = [
    { id: "plain", aLag: 0, bLag: 0 },
    { id: "bLagged", aLag: 0, bLag: 120 },
    { id: "aLagged", aLag: 120, bLag: 0 },
    { id: "bothLagged", aLag: 120, bLag: 120 },
  ];
  const summary: Record<string, unknown> = {};
  try {
    for (const v of variants) {
      const a = new Bot(srv, { name: `rvA${v.id}`, devMap: "starsprout", ...(v.aLag ? { lagMs: v.aLag, jitterMs: 40 } : {}) } as never);
      const b = new Bot(srv, { name: `rvB${v.id}`, devMap: "starsprout", ...(v.bLag ? { lagMs: v.bLag, jitterMs: 40 } : {}) } as never);
      await a.until(() => a.c.state === "online", 8000, "A online");
      await b.until(() => b.c.state === "online", 8000, "B online");
      await a.until(() => a.c.remotes().some((r) => r.id === b.c.pid), 5000, "A sees B");
      const fails: unknown[] = [];
      const times: number[] = [];
      let i = 0;
      for (; i < CYCLES; i++) {
        const mode = i % 4; // 0 一般、1 移動中、2 施放中、3 連續兩次
        if (mode === 1) b.dir = { x: Math.cos(i), z: Math.sin(i) };
        if (mode === 2) b.c.command("sk", { s: "whirlwind" });
        await sleep(30 + ((i * 37) % 200));
        const n0 = b.c.stats.reconnects;
        b.c.dropConnection();
        if (mode === 3) {
          await untilT(() => b.c.state === "reconnecting", 2000);
          await sleep(520 + (i % 5) * 20); // 第一次重連剛開始時再斷一次
          b.c.dropConnection();
        }
        const online = await untilT(() => b.c.state === "online" && b.c.stats.reconnects > n0, 20000);
        b.dir = { x: 0, z: 0 };
        if (online === null) {
          fails.push({ i, mode, stage: "B never online", state: b.c.state });
          continue;
        }
        const resync = await untilT(() => !(b.c as unknown as { awaitingResync: boolean }).awaitingResync, 3000);
        const seen = await untilT(() => a.c.remotes().find((r) => r.id === b.c.pid)?.link === 1, 600);
        const sp = srv.playerOf(b.c.characterId);
        if (resync === null || seen === null) {
          // 追蹤：再等 5 秒看會不會恢復、伺服器怎麼看 B
          const later = await untilT(() => a.c.remotes().find((r) => r.id === b.c.pid)?.link === 1, 5000);
          fails.push({ i, mode, resyncMs: resync, seenMs: seen, laterMs: later, serverConnected: sp?.connected, bState: b.c.state, aSees: a.c.remotes().find((r) => r.id === b.c.pid) ?? null });
        } else times.push(resync + seen);
      }
      times.sort((x, y) => x - y);
      summary[v.id] = { cycles: i, fails: fails.length, p50Ms: Math.round(times[Math.floor(times.length / 2)] ?? -1), p95Ms: Math.round(times[Math.floor(times.length * 0.95)] ?? -1), maxMs: Math.round(times.at(-1) ?? -1), failures: fails.slice(0, 10) };
      a.stop();
      b.stop();
      await sleep(300);
    }
    // 情境 5：新連線先到、舊連線還開著（同一個憑證開第二條連線）
    {
      const a = new Bot(srv, { name: "rvA2nd", devMap: "starsprout" } as never);
      const b = new Bot(srv, { name: "rvB2nd", devMap: "starsprout" } as never);
      await a.until(() => a.c.state === "online", 8000, "A online");
      await b.until(() => b.c.state === "online", 8000, "B online");
      const fails: unknown[] = [];
      let token = (b.c as unknown as { token: string }).token;
      let old: { c: NetClient; stop?: () => void } = b;
      const extra: NetClient[] = [];
      for (let i = 0; i < Math.min(CYCLES, 30); i++) {
        const c2 = new NetClient({ url: `ws://127.0.0.1:${srv.port}/ws`, name: "rvB2nd", resumeToken: token } as never);
        extra.push(c2);
        c2.connect();
        const t = performance.now();
        const tick = setInterval(() => c2.update(1 / 60, 0, 0), 16);
        const online = await untilT(() => c2.state === "online", 5000);
        const resync = online === null ? null : await untilT(() => !(c2 as unknown as { awaitingResync: boolean }).awaitingResync || (c2 as unknown as { stats: { snapsPerSec: number } }).stats.snapsPerSec > 0, 1500);
        const seen = await untilT(() => a.c.remotes().find((r) => r.id === c2.pid)?.link === 1, 900);
        clearInterval(tick);
        if (online === null || seen === null) fails.push({ i, online, resync, seen, oldState: old.c.state, serverConnected: srv.playerOf(c2.characterId)?.connected, ms: Math.round(performance.now() - t) });
        token = (c2 as unknown as { token: string }).token || token;
        old = { c: c2 };
        // 讓這條連線繼續收快照（下一輪會被新的接手）
        const keep = setInterval(() => c2.update(1 / 60, 0, 0), 16);
        setTimeout(() => clearInterval(keep), 1500);
        await sleep(200);
      }
      summary.takeover = { cycles: Math.min(CYCLES, 30), fails: fails.length, failures: fails.slice(0, 10), replaced: (srv.metrics().totals as Record<string, number>).replaced };
      for (const c of extra) c.close();
      a.stop();
      b.stop();
    }
    results.summary = summary;
    const totalFails = Object.values(summary).reduce((x: number, v) => x + ((v as { fails: number }).fails ?? 0), 0);
    assert.equal(totalFails, 0, `重連後看不到恢復：${JSON.stringify(summary)}`);
  } finally {
    await srv.stop();
  }
});
