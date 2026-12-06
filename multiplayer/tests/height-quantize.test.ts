// Stage 8.8-P3-D2（D）：伺服器位置量化不跨高度層（B 診斷 bd48b0d 建議 1）。
// 判定：量化前後同一高度層、量化調整必須是合法移動、合法上下石階不受影響、找不到格點時不會卡死或震盪、
// 其他地圖（沒有台階規則）結果與修正前一致。客戶端預測不量化（與正式 NetClient 相同）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { getMap, registerJunkyard } from "../shared/maps.ts";
import { loadOfficialJunkyard } from "../server/junkyard/officialMap.ts";
import { quantizeLegal, quantizeStats, stepMove, type MoveState } from "../shared/sim.ts";
import { quantizeDir } from "../shared/protocol.ts";
import { PLATFORM, STAIRS, STAIR_FROM, STAIR_WIDTH, MAX_STEP } from "../../src/maps/village/layout.ts";

type Map = ReturnType<typeof getMap>;
const DEG = Math.PI / 180;

function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}

/** 86e742c0 版本（修正前）：只檢查合法站立 */
function quantizeOld(x: number, z: number, map: Pick<Map, "legal">): { x: number; z: number } | null {
  const rx = Math.round(x * 100) / 100, rz = Math.round(z * 100) / 100;
  if (map.legal(rx, rz) || !map.legal(x, z)) return { x: rx, z: rz };
  const xs = [Math.floor(x * 100) / 100, Math.ceil(x * 100) / 100], zs = [Math.floor(z * 100) / 100, Math.ceil(z * 100) / 100];
  const c: { x: number; z: number; d: number }[] = [];
  for (const cx of xs) for (const cz of zs) c.push({ x: cx, z: cz, d: Math.hypot(cx - x, cz - z) });
  c.sort((a, b) => a.d - b.d);
  for (const p of c) if (map.legal(p.x, p.z)) return { x: p.x, z: p.z };
  return null;
}

type Q = (x: number, z: number, m: Map) => { x: number; z: number } | null;
/** 與 server/Room.ts 相同：走 n 步 → 量化 → 不合法就退回 tick 開始位置 */
function serverTick(s: MoveState, q: [number, number], n: number, m: Map, quant: Q): { reverted: number; crossed: number; fallback: number } {
  const x0 = s.x, z0 = s.z;
  for (let i = 0; i < n; i++) stepMove(s, q[0], q[1], m);
  const hRaw = m.ground(s.x, s.z);
  const r = quant(s.x, s.z, m);
  const out = { reverted: 0, crossed: 0, fallback: r ? 0 : 1 };
  const p = r ?? { x: x0, z: z0 };
  if (m.maxStep !== undefined && r && Math.abs(m.ground(p.x, p.z) - hRaw) > m.maxStep) out.crossed = 1;
  s.x = p.x;
  s.z = p.z;
  if (!m.legal(s.x, s.z) && m.legal(x0, z0)) {
    s.x = x0;
    s.z = z0;
    out.reverted = 1;
  }
  return out;
}
const mk = (x: number, z: number): MoveState => ({ x, z, yaw: 0, speed: 0, anim: 0 as MoveState["anim"] });

/** 星芽村高台、石階邊緣附近的起點（±3 cm） */
function edgeStarts(r: () => number, n: number): [number, number][] {
  const m = getMap("village");
  const out: [number, number][] = [];
  const inArc = (b: number) => { const a = ((b % 360) + 360) % 360; return PLATFORM.from > PLATFORM.to ? a >= PLATFORM.from || a <= PLATFORM.to : a >= PLATFORM.from && a <= PLATFORM.to; };
  for (let i = 0; out.length < n && i < n * 50; i++) {
    const kind = Math.floor(r() * 4);
    let x = 0, z = 0;
    const e = (r() - 0.5) * 0.06;
    if (kind === 0 || kind === 1) {
      const rad = (kind === 0 ? PLATFORM.r0 : PLATFORM.r1) + e;
      let b = 0;
      do b = r() * 360; while (!inArc(b));
      x = Math.sin(b * DEG) * rad; z = Math.cos(b * DEG) * rad;
    } else if (kind === 2) {
      const b = (r() < 0.5 ? PLATFORM.from : PLATFORM.to) * DEG;
      const rad = PLATFORM.r0 + r() * (PLATFORM.r1 - PLATFORM.r0);
      x = Math.sin(b) * rad + Math.cos(b) * e; z = Math.cos(b) * rad - Math.sin(b) * e;
    } else {
      const st = STAIRS[Math.floor(r() * STAIRS.length)]!;
      const b = st * DEG, rad = STAIR_FROM + r() * (PLATFORM.r0 - STAIR_FROM);
      const side = (r() < 0.5 ? -1 : 1) * (STAIR_WIDTH / 2) + e;
      x = Math.sin(b) * rad + Math.cos(b) * side; z = Math.cos(b) * rad - Math.sin(b) * side;
    }
    if (m.legal(x, z)) out.push([x, z]);
  }
  return out;
}

test("量化結果一定和量化前同一高度層，而且是合法移動（星芽村邊緣 ±3 cm，20 萬點）", () => {
  const m = getMap("village");
  assert.equal(m.maxStep, MAX_STEP);
  const r = rng(11);
  let n = 0, none = 0, crossOld = 0;
  for (const [x, z] of edgeStarts(r, 200000)) {
    n++;
    const q = quantizeLegal(x, z, m);
    const o = quantizeOld(x, z, m);
    if (o && Math.abs(m.ground(o.x, o.z) - m.ground(x, z)) > MAX_STEP) crossOld++;
    if (!q) { none++; continue; }
    assert.ok(m.legal(q.x, q.z));
    assert.ok(Math.abs(m.ground(q.x, q.z) - m.ground(x, z)) <= MAX_STEP, `跨高度層 (${x},${z}) → (${q.x},${q.z})`);
    const rr = m.resolve(x, z, q.x, q.z);
    assert.ok(Math.abs(rr.x - q.x) <= 0.001 && Math.abs(rr.z - q.z) <= 0.001, "量化調整必須走得到");
    // 仍是公分格點
    assert.ok(Math.abs(q.x * 100 - Math.round(q.x * 100)) < 1e-6 && Math.abs(q.z * 100 - Math.round(q.z * 100)) < 1e-6);
  }
  console.log(`P3D2_EDGE ${JSON.stringify({ points: n, none, oldCrossings: crossOld })}`);
  assert.ok(n > 150000);
  assert.ok(crossOld > 0, "修正前的量化確實會跨層（測試抓得到問題）");
  assert.ok(none / n < 0.001, `找不到格點的比例 ${none}/${n}`);
});

test("B 的 D 點：(−28.8002, 5.5972) 高度 0 → 修正前量化到高度 2，修正後留在高度 0", () => {
  const m = getMap("village");
  const o = quantizeOld(-28.8002, 5.5972, m)!;
  assert.equal(m.ground(o.x, o.z), 2);
  const q = quantizeLegal(-28.8002, 5.5972, m)!;
  assert.equal(m.ground(-28.8002, 5.5972), 0);
  assert.equal(m.ground(q.x, q.z), 0);
});

test("合法上下石階：四座石階往上走到高台、再走下來，修正前後伺服器結果一致，客戶端分歧 < 5 cm", () => {
  const m = getMap("village");
  const r = rng(5);
  let maxDiff = 0, maxClient = 0;
  for (const st of STAIRS) {
    for (const off of [-1.5, 0, 1.5]) {
      const b = st * DEG;
      const x = Math.sin(b) * (STAIR_FROM - 2) + Math.cos(b) * off, z = Math.cos(b) * (STAIR_FROM - 2) - Math.sin(b) * off;
      const qUp = quantizeDir(Math.sin(b), Math.cos(b)) as [number, number];
      const qDown = quantizeDir(-Math.sin(b), -Math.cos(b)) as [number, number];
      const a = mk(Math.round(x * 100) / 100, Math.round(z * 100) / 100), o = { ...a }, cl = { ...a };
      for (const [q, ticks] of [[qUp, 40], [qDown, 40]] as const) {
        for (let t = 0; t < ticks; t++) {
          const n = 2 + Math.floor(r() * 3);
          serverTick(a, q, n, m, quantizeLegal);
          serverTick(o, q, n, m, quantizeOld);
          maxDiff = Math.max(maxDiff, Math.hypot(a.x - o.x, a.z - o.z));
          // 客戶端：每 tick 從伺服器位置重新預測同樣的步數（等同收到快照後重播）
          const c = mk(cl.x, cl.z);
          for (let i = 0; i < n; i++) stepMove(c, q[0], q[1], m);
          maxClient = Math.max(maxClient, Math.hypot(c.x - a.x, c.z - a.z));
          cl.x = a.x; cl.z = a.z;
        }
        const top = q === qUp;
        assert.equal(m.ground(a.x, a.z), top ? PLATFORM.height : 0, `石階 ${st}° ${top ? "上" : "下"}行應到 ${top ? "高台" : "地面"}`);
        assert.equal(m.ground(o.x, o.z), m.ground(a.x, a.z));
      }
    }
  }
  console.log(`P3D2_STAIRS ${JSON.stringify({ maxDiffNewVsOldCm: Math.round(maxDiff * 1000) / 10, maxClientPerTickCm: Math.round(maxClient * 1000) / 10 })}`);
  assert.ok(maxDiff < 0.02, `修正前後差 ${maxDiff}`);
  assert.ok(maxClient < 0.02, `每 tick 客戶端與伺服器差 ${maxClient}`);
});

/** 延遲 lag 步：客戶端預測 lag 步 vs 伺服器同樣輸入、每 tick 2～4 步（隨機分組） */
function divergence(m: Map, starts: [number, number][], lag: number, quant: Q, seed: number) {
  const r = rng(seed);
  const res = { windows: 0, over1m: 0, levelMismatch: 0, crossed: 0, reverted: 0, fallback: 0, stuckLong: 0, worst: 0, errs: [] as number[] };
  for (const [x0, z0] of starts) {
    const a = r() * Math.PI * 2;
    const q = quantizeDir(Math.sin(a), Math.cos(a)) as [number, number];
    const srv = mk(Math.round(x0 * 100) / 100, Math.round(z0 * 100) / 100);
    if (!m.legal(srv.x, srv.z)) continue;
    let still = 0;
    for (let w = 0; w < 30; w++) {
      const cl = { ...srv };
      for (let k = 0; k < lag; k++) stepMove(cl, q[0], q[1], m);
      const sv = { ...srv };
      let left = lag;
      while (left > 0) {
        const n = Math.min(left, 2 + Math.floor(r() * 3));
        const o = serverTick(sv, q, n, m, quant);
        res.crossed += o.crossed; res.reverted += o.reverted; res.fallback += o.fallback;
        left -= n;
      }
      const err = Math.hypot(cl.x - sv.x, cl.z - sv.z);
      res.windows++;
      res.errs.push(err);
      res.worst = Math.max(res.worst, err);
      if (err >= 1) res.over1m++;
      if (m.maxStep !== undefined && Math.abs(m.ground(cl.x, cl.z) - m.ground(sv.x, sv.z)) > m.maxStep) res.levelMismatch++;
      const bx = srv.x, bz = srv.z;
      const o = serverTick(srv, q, 3, m, quant);
      res.crossed += o.crossed; res.reverted += o.reverted; res.fallback += o.fallback;
      // 永久卡住／震盪：伺服器連續 20 tick 沒動，同一段時間客戶端從同位置預測能走 > 1 m
      if (Math.hypot(srv.x - bx, srv.z - bz) < 0.005) {
        const probe = mk(srv.x, srv.z);
        for (let k = 0; k < 18; k++) stepMove(probe, q[0], q[1], m);
        still = Math.hypot(probe.x - srv.x, probe.z - srv.z) > 1 ? still + 1 : 0;
        if (still === 20) res.stuckLong++;
      } else still = 0;
    }
  }
  return res;
}
const pct = (a: number[], p: number) => { const s = [...a].sort((u, v) => u - v); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0; };
const cm = (v: number) => Math.round(v * 100);

test("星芽村邊緣，延遲 3／9／18 步：≥ 1 m 拉回 0、高度層不一致 0、量化跨層 0、不合法退回 0、不卡死", () => {
  const m = getMap("village");
  const starts = edgeStarts(rng(21), 1500);
  const report: Record<string, unknown> = {};
  for (const lag of [3, 9, 18]) {
    const before = divergence(m, starts, lag, quantizeOld, 100 + lag);
    const after = divergence(m, starts, lag, quantizeLegal, 100 + lag);
    report[lag] = {
      before: { windows: before.windows, over1m: before.over1m, levelMismatch: before.levelMismatch, crossed: before.crossed, p99cm: cm(pct(before.errs, 99)), maxCm: cm(before.worst) },
      after: { windows: after.windows, over1m: after.over1m, levelMismatch: after.levelMismatch, crossed: after.crossed, reverted: after.reverted, fallback: after.fallback, stuckLong: after.stuckLong, p99cm: cm(pct(after.errs, 99)), maxCm: cm(after.worst) },
    };
    assert.equal(after.crossed, 0);
    assert.equal(after.levelMismatch, 0);
    assert.equal(after.over1m, 0, `延遲 ${lag} 步 ≥ 1 m：${after.over1m}`);
    assert.equal(after.reverted, 0);
    assert.equal(after.stuckLong, 0);
  }
  assert.ok((report[18] as { before: { crossed: number } }).before.crossed > 0, "修正前確實會跨層");
  console.log(`P3D2_VILLAGE_EDGE ${JSON.stringify(report)}`);
});

test("延遲 30 步（約 0.5 秒）：跨層 0（只記錄拉回量）", () => {
  const m = getMap("village");
  const after = divergence(m, edgeStarts(rng(31), 800), 30, quantizeLegal, 330);
  console.log(`P3D2_LAG30 ${JSON.stringify({ windows: after.windows, over1m: after.over1m, levelMismatch: after.levelMismatch, crossed: after.crossed, fallback: after.fallback, stuckLong: after.stuckLong, p99cm: cm(pct(after.errs, 99)), maxCm: cm(after.worst) })}`);
  assert.equal(after.crossed, 0);
  assert.equal(after.levelMismatch, 0);
});

test("沒有台階規則的地圖（原野、正式垃圾場、測試垃圾場）：量化結果與修正前完全相同", async () => {
  registerJunkyard((await loadOfficialJunkyard()).authority);
  const out: Record<string, unknown> = {};
  for (const [id, span] of [["starsprout", 200], ["junkyard", 280], ["jytest", 60]] as const) {
    const m = getMap(id);
    assert.equal(m.maxStep, undefined);
    const r = rng(77);
    let n = 0, same = 0, diff = 0, none = 0;
    for (let i = 0; i < 60000; i++) {
      // 隨機起點走一段，再取每 tick 的量化前位置（貼牆、斜坡都會遇到）
      let x = (r() - 0.5) * span, z = (r() - 0.5) * span;
      if (!m.legal(x, z)) continue;
      const a = r() * Math.PI * 2;
      const q = quantizeDir(Math.sin(a), Math.cos(a));
      const s = mk(x, z);
      for (let k = 0; k < 3 + Math.floor(r() * 120); k++) stepMove(s, q[0], q[1], m);
      x = s.x; z = s.z;
      n++;
      const nw = quantizeLegal(x, z, m), od = quantizeOld(x, z, m);
      if (!nw) none++;
      if ((nw === null && od === null) || (nw && od && nw.x === od.x && nw.z === od.z)) same++;
      else diff++;
    }
    out[id] = { samples: n, same, diff, none };
    assert.ok(n > 20000);
    assert.equal(diff, 0, `${id} 與修正前不同 ${diff}`);
  }
  console.log(`P3D2_OTHER_MAPS ${JSON.stringify(out)}`);
});

test("quantizeStats 有計數（/metrics 用）", () => {
  assert.ok(quantizeStats.calls > 0);
  console.log(`P3D2_STATS ${JSON.stringify(quantizeStats)}`);
});
