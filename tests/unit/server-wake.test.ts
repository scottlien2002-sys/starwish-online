// 公開網址閘門的「先喚醒多人伺服器」（tests/e2e/server-wake.ts）：純邏輯，fetch 與時鐘用假的。
import test from "node:test";
import assert from "node:assert/strict";
import { httpOriginOf, serverOrigins, wakeServer } from "../e2e/server-wake.ts";

function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => { t += ms; }, advance: (ms: number) => { t += ms; } };
}

test("ws 網址換成 http 來源", () => {
  assert.equal(httpOriginOf("wss://starwish-mp-test.onrender.com/ws"), "https://starwish-mp-test.onrender.com");
  assert.equal(httpOriginOf("ws://127.0.0.1:18911/ws"), "http://127.0.0.1:18911");
});

test("只列出多人情境用到的伺服器，不重複", () => {
  const cases = [
    { mp: false },
    { mp: true },
    { mp: true, server: "ws://127.0.0.1:18911/ws" },
    { mp: true, server: "ws://127.0.0.1:18912/ws" },
    { mp: true, server: "ws://127.0.0.1:18911/ws" },
  ];
  assert.deepEqual(serverOrigins(cases, "wss://a.example/ws"), ["https://a.example", "http://127.0.0.1:18911", "http://127.0.0.1:18912"]);
  assert.deepEqual(serverOrigins([{ mp: false }], "wss://a.example/ws"), []);
});

test("伺服器醒著：第一次就有回應，不算冷啟動", async () => {
  const c = fakeClock();
  const r = await wakeServer("https://a.example", { now: c.now, sleep: c.sleep, fetchFn: async () => { c.advance(400); return { status: 200 }; } });
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 1);
  assert.equal(r.wakeMs, 400);
  assert.equal(r.coldStart, false);
});

test("冷啟動：先連不上、再 502，最後 200 → 合格並記下喚醒時間", async () => {
  const c = fakeClock();
  let n = 0;
  const urls: string[] = [];
  const r = await wakeServer("https://a.example", {
    now: c.now, sleep: c.sleep,
    fetchFn: async (url) => {
      urls.push(url);
      n++;
      c.advance(30_000);
      if (n === 1) throw new Error("The operation was aborted due to timeout");
      if (n === 2) return { status: 502 };
      return { status: 200 };
    },
  });
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 3);
  assert.equal(r.wakeMs, 96_000); // 30 + 3 + 30 + 3 + 30 秒
  assert.equal(r.coldStart, true);
  assert.equal(r.status, 200);
  assert.deepEqual(r.timeline.map((x) => x.status), [null, 502, 200]);
  assert.ok(urls.every((u) => u === "https://a.example/auth/config"));
});

test("舊伺服器沒有 /auth/config（404）也算醒了", async () => {
  const c = fakeClock();
  const r = await wakeServer("http://127.0.0.1:18912", { now: c.now, sleep: c.sleep, fetchFn: async () => ({ status: 404 }) });
  assert.equal(r.ok, true);
  assert.equal(r.status, 404);
});

test("一直沒有回應：到上限就不合格，不會無限等", async () => {
  const c = fakeClock();
  let n = 0;
  const r = await wakeServer("https://a.example", {
    limitMs: 100_000, now: c.now, sleep: c.sleep,
    fetchFn: async () => { n++; c.advance(30_000); throw new Error("ECONNREFUSED"); },
  });
  assert.equal(r.ok, false);
  assert.equal(r.lastError, "ECONNREFUSED");
  assert.ok(r.wakeMs <= 130_000, `wakeMs ${r.wakeMs}`);
  assert.ok(n >= 3 && n <= 4, `attempts ${n}`);
});

test("一直 503：不合格（5xx 不算醒）", async () => {
  const c = fakeClock();
  const r = await wakeServer("https://a.example", { limitMs: 20_000, now: c.now, sleep: c.sleep, fetchFn: async () => { c.advance(1_000); return { status: 503 }; } });
  assert.equal(r.ok, false);
  assert.equal(r.status, 503);
});
