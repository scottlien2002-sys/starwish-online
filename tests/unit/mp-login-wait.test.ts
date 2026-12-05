// Stage 8.8 診斷（D）：主機休眠／喚醒中時，登入查詢要等到伺服器真的回答，不能把「沒回應」當成「訪客／憑證無效」
import { test } from "node:test";
import assert from "node:assert/strict";
import { callUntilAnswered, LOGIN_WAIT_MS } from "../../src/net/mpLogin.ts";

type R = { status: number; data: Record<string, unknown> };
function fake(script: (R | "throw")[]) {
  let t = 0;
  const calls: number[] = [];
  const doCall = async (_b: string, _p: string, _body?: unknown, _tok?: string, timeoutMs?: number): Promise<R> => {
    calls.push(timeoutMs ?? -1);
    const r = script.shift() ?? "throw";
    t += 200; // 每次查詢花 0.2 秒
    if (r === "throw") throw new TypeError("Failed to fetch");
    return r;
  };
  return { now: () => t, sleep: async (ms: number) => void (t += ms), doCall, calls, get t() { return t; } };
}

test("502／網路錯誤時在總上限內重試，直到伺服器回答", async () => {
  const f = fake(["throw", { status: 502, data: {} }, { status: 503, data: {} }, { status: 200, data: { guest: true } }]);
  const r = await callUntilAnswered("b", "/auth/config", undefined, LOGIN_WAIT_MS, f.now, f.sleep, f.doCall);
  assert.equal(r?.status, 200);
  assert.equal(f.calls.length, 4);
  assert.ok(f.t < 5000, `喚醒後立刻接上（${f.t} ms）`);
});

test("4xx 是伺服器明確的回答，不重試", async () => {
  const f = fake([{ status: 401, data: { err: "auth" } }]);
  const r = await callUntilAnswered("b", "/auth/me", "tok", LOGIN_WAIT_MS, f.now, f.sleep, f.doCall);
  assert.equal(r?.status, 401);
  assert.equal(f.calls.length, 1);
  const g = fake([{ status: 404, data: {} }]);
  assert.equal((await callUntilAnswered("b", "/auth/config", undefined, LOGIN_WAIT_MS, g.now, g.sleep, g.doCall))?.status, 404);
});

test("總上限不延長：一直沒回應 → 90 秒內回傳 null；每次查詢的逾時不超過剩餘時間", async () => {
  const f = fake([]);
  const r = await callUntilAnswered("b", "/auth/config", undefined, LOGIN_WAIT_MS, f.now, f.sleep, f.doCall);
  assert.equal(r, null);
  assert.ok(f.t <= LOGIN_WAIT_MS + 200, `總等待 ${f.t} ms`);
  assert.ok(f.calls.every((ms, i) => i === 0 ? ms === LOGIN_WAIT_MS : ms < LOGIN_WAIT_MS));
});
