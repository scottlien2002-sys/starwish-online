import { test } from "node:test";
import assert from "node:assert/strict";
import { DYNRES_V2, DynResController, FrameWindow } from "../../src/render/dynres.ts";

/** 以固定 FPS 模擬一段時間：回傳期間的調整紀錄。steps＝[1.25, 1]（iPhone 高畫質）或 [1.5, 1.25, 1]（中畫質） */
function sim(c: DynResController, fw: FrameWindow, s: { t: number; idx: number }, opts: { fps: number; seconds: number; loadedAt: number | null; last: number; locked?: boolean }) {
  const log: { t: number; dir: string; idx: number }[] = [];
  const dtMs = 1000 / opts.fps;
  const end = s.t + opts.seconds * 1000;
  while (s.t < end) {
    s.t += dtMs;
    fw.push(s.t);
    const d = c.decide({ now: s.t, loadedAt: opts.loadedAt, fps2: fw.fps(2, s.t), fps5: fw.fps(5, s.t), stepIndex: s.idx, lastIndex: opts.last, locked: !!opts.locked });
    if (d) {
      s.idx += d.dir === "down" ? 1 : -1;
      log.push({ t: Math.round(s.t), dir: d.dir, idx: s.idx });
    }
  }
  return log;
}

test("8.8-P2 動態解析度：載入完成前（含載入卡頓）不降級", () => {
  const c = new DynResController();
  const fw = new FrameWindow();
  const s = { t: 0, idx: 0 };
  assert.deepEqual(sim(c, fw, s, { fps: 8, seconds: 30, loadedAt: null, last: 1 }), [], "載入中 8 FPS 也不降");
  // 載入完成後的 gateDelayS 內也不降
  const loadedAt = s.t;
  assert.deepEqual(sim(c, fw, s, { fps: 8, seconds: DYNRES_V2.gateDelayS - 0.1, loadedAt, last: 1 }), []);
});

test("8.8-P2 動態解析度：載入後持續低於 40 FPS → 降一級；穩定 ≥ 55 → 回升", () => {
  const c = new DynResController();
  const fw = new FrameWindow();
  const s = { t: 0, idx: 0 };
  const loadedAt = 0;
  const down = sim(c, fw, s, { fps: 30, seconds: 8, loadedAt, last: 1 });
  assert.equal(down.length, 1, "到最低一級後不再降");
  assert.equal(down[0]!.dir, "down");
  assert.equal(s.idx, 1);
  // 降級時間：開放（2 s）＋ 持續 2 s ＝ 約 4 s，不會更早
  assert.ok(down[0]!.t >= (DYNRES_V2.gateDelayS + DYNRES_V2.downSustainS) * 1000 - 50, String(down[0]!.t));
  const up = sim(c, fw, s, { fps: 60, seconds: 20, loadedAt, last: 1 });
  assert.equal(up.length, 1, "回升一級");
  assert.equal(up[0]!.dir, "up");
  assert.equal(s.idx, 0);
  // 回升至少要等：距上次調整 upCooldownS，且 5 秒平均 ≥ 55 持續 upSustainS
  assert.ok(up[0]!.t - down[0]!.t >= DYNRES_V2.upCooldownS * 1000, `${up[0]!.t - down[0]!.t}`);
});

test("8.8-P2 動態解析度：40～55 FPS 之間不動（遲滯區間）", () => {
  const c = new DynResController();
  const fw = new FrameWindow();
  const s = { t: 0, idx: 1 };
  assert.deepEqual(sim(c, fw, s, { fps: 48, seconds: 120, loadedAt: 0, last: 2 }), []);
});

test("8.8-P2 動態解析度：升級後馬上又掉 → 暫停升級（30 秒起加倍），不會來回跳", () => {
  const c = new DynResController();
  const fw = new FrameWindow();
  const s = { t: 0, idx: 1 };
  const log: { dir: string; t: number }[] = [];
  // 模擬：低解析度 60 FPS、高解析度 30 FPS（真實裝置的典型情況）
  for (let k = 0; k < 600; k++) {
    const fps = s.idx === 0 ? 30 : 60;
    log.push(...sim(c, fw, s, { fps, seconds: 0.5, loadedAt: 0, last: 1 }));
  }
  // 5 分鐘內：第 1 次升級 → 降級（反彈）→ 暫停 30 s → 升級 → 降級 → 暫停 60 s …
  const ups = log.filter((x) => x.dir === "up").length;
  assert.ok(ups >= 2 && ups <= 4, `5 分鐘內升級 ${ups} 次（沒有暫停會是 15 次以上）`);
  const upTimes = log.filter((x) => x.dir === "up").map((x) => x.t);
  for (let k = 2; k < upTimes.length; k++) assert.ok(upTimes[k]! - upTimes[k - 1]! > upTimes[k - 1]! - upTimes[k - 2]!, "暫停時間逐次加長");
});

test("8.8-P2 動態解析度：鎖定時不調整；降級冷卻 3 秒內不會連降兩級", () => {
  const c = new DynResController();
  const fw = new FrameWindow();
  const s = { t: 0, idx: 0 };
  assert.deepEqual(sim(c, fw, s, { fps: 10, seconds: 20, loadedAt: 0, last: 3, locked: true }), []);
  const c2 = new DynResController();
  const fw2 = new FrameWindow();
  const s2 = { t: 0, idx: 0 };
  const log = sim(c2, fw2, s2, { fps: 10, seconds: 20, loadedAt: 0, last: 3 });
  assert.ok(log.length >= 2);
  for (let k = 1; k < log.length; k++) assert.ok(log[k]!.t - log[k - 1]!.t >= DYNRES_V2.downCooldownS * 1000 - 1);
});

test("8.8-P2 動態解析度：沒有收到載入完成時，90 秒後才開始（保險）", () => {
  const c = new DynResController();
  const fw = new FrameWindow();
  const s = { t: 0, idx: 0 };
  const log = sim(c, fw, s, { fps: 20, seconds: 100, loadedAt: null, last: 1 });
  assert.equal(log.length, 1);
  assert.ok(log[0]!.t >= DYNRES_V2.gateFallbackS * 1000);
});
