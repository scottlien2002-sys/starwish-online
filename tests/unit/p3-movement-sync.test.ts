// Stage 8.8-P3（A）：客戶端預測 vs 伺服器位置同步——貼牆、轉角、斜向、狹窄通道、不同延遲。
// 判定沿用 D 的 wall-slide 標準（不放寬）：伺服器因量化退回＝0、伺服器卡住而客戶端滑走＝0、最大分歧 < 1.5 m。
// 延遲用「未確認的輸入步數」表示（SIM_HZ 每步）；伺服器每 tick 處理 3 步（20 Hz）。
// 延遲 30 步（約 0.5 秒）以上只記錄、不判定（D 報告「剩下的誤差」：村莊碰撞尖端的零寬卡死點，需另外申請修正）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { getMap, registerJunkyard } from "../../multiplayer/shared/maps.ts";
import { loadOfficialJunkyard } from "../../multiplayer/server/junkyard/officialMap.ts";
import { quantizeLegal, stepMove, type MoveState } from "../../multiplayer/shared/sim.ts";
import { quantizeDir } from "../../multiplayer/shared/protocol.ts";
import { SIM_HZ, TICK_HZ } from "../../multiplayer/shared/constants.ts";

type Map = ReturnType<typeof getMap>;
const STEPS_PER_TICK = Math.round(SIM_HZ / TICK_HZ);

function serverTick(s: MoveState, q: [number, number], m: Map): number {
  const x0 = s.x, z0 = s.z;
  for (let i = 0; i < STEPS_PER_TICK; i++) stepMove(s, q[0], q[1], m);
  const r = quantizeLegal(s.x, s.z, m) ?? { x: x0, z: z0 };
  s.x = r.x;
  s.z = r.z;
  if (!m.legal(s.x, s.z) && m.legal(x0, z0)) {
    s.x = x0;
    s.z = z0;
    return 1;
  }
  return 0;
}

function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}

/** 起點種類：wall＝離牆 0.6 m 內；corner＝兩個垂直方向都有牆；narrow＝左右（或前後）兩側都有牆（通道） */
function classify(m: Map, x: number, z: number): { wall: boolean; corner: boolean; narrow: boolean } {
  const d = 0.6;
  const e = !m.legal(x + d, z), w = !m.legal(x - d, z), n = !m.legal(x, z + d), s = !m.legal(x, z - d);
  return { wall: e || w || n || s, corner: (e || w) && (n || s), narrow: (e && w) || (n && s) };
}

function pickStarts(m: Map, kind: "wall" | "corner" | "narrow", want: number, r: () => number, span: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < 400000 && out.length < want; i++) {
    const x = (r() - 0.5) * span, z = (r() - 0.5) * span;
    if (!m.legal(x, z)) continue;
    const c = classify(m, x, z);
    if (c[kind]) out.push([Math.round(x * 100) / 100, Math.round(z * 100) / 100]);
  }
  return out;
}

interface Stat { trials: number; reverts: number; stuck: number; worst: number; errs: number[] }

/** lag 步數的未確認輸入：客戶端從伺服器確認位置預測 lag 步；伺服器同樣的輸入分 tick 處理 → 比較 */
function run(m: Map, starts: [number, number][], dirs: number[], lag: number): Stat {
  const st: Stat = { trials: 0, reverts: 0, stuck: 0, worst: 0, errs: [] };
  const ticks = Math.ceil(lag / STEPS_PER_TICK);
  for (const [x, z] of starts) {
    if (!m.legal(x, z)) continue;
    for (const a of dirs) {
      st.trials++;
      const q = quantizeDir(Math.sin(a), Math.cos(a));
      const srv: MoveState = { x, z, yaw: 0, speed: 0, anim: 0 as MoveState["anim"] };
      for (let i = 0; i < 24; i++) {
        const cl = { ...srv };
        for (let k = 0; k < ticks * STEPS_PER_TICK; k++) stepMove(cl, q[0], q[1], m);
        const sv = { ...srv };
        for (let k = 0; k < ticks; k++) st.reverts += serverTick(sv, q, m);
        const err = Math.hypot(cl.x - sv.x, cl.z - sv.z);
        if (Math.hypot(cl.x - srv.x, cl.z - srv.z) > 1 && Math.hypot(sv.x - srv.x, sv.z - srv.z) < 0.05) st.stuck++;
        st.worst = Math.max(st.worst, err);
        st.errs.push(err);
        st.reverts += serverTick(srv, q, m);
      }
    }
  }
  return st;
}

const pct = (a: number[], p: number): number => {
  const s = [...a].sort((u, v) => u - v);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0;
};
const cm = (v: number): number => Math.round(v * 100);

const MAPS = [
  { id: "village" as const, span: 150 },
  { id: "starsprout" as const, span: 200 },
  { id: "junkyard" as const, span: 280 },
];
const DIRS8 = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4); // 正向＋斜向
const DIRS_RAND = (r: () => number) => Array.from({ length: 3 }, () => r() * Math.PI * 2);
const report: Record<string, unknown> = {};
// 垃圾場用伺服器實際載入的正式地圖（B 的碰撞與地形）
registerJunkyard((await loadOfficialJunkyard()).authority);

for (const mp of MAPS) {
  for (const kind of ["wall", "corner", "narrow"] as const) {
    for (const lag of [3, 9, 18]) {
      test(`P3 ${mp.id} ${kind}：延遲 ${lag} 步，8 方向＋隨機方向，伺服器不退回、不卡住、分歧 < 1.5 m`, () => {
        const m = getMap(mp.id);
        const r = rng(1000 + lag * 7 + kind.length);
        const starts = pickStarts(m, kind, kind === "wall" ? 60 : 30, r, mp.span);
        if (starts.length === 0) {
          report[`${mp.id}/${kind}/${lag}`] = { trials: 0, note: "這張地圖沒有找到這種起點" };
          return;
        }
        const st = run(m, starts, [...DIRS8, ...DIRS_RAND(r)], lag);
        report[`${mp.id}/${kind}/${lag}`] = { trials: st.trials, reverts: st.reverts, stuck: st.stuck, p90cm: cm(pct(st.errs, 90)), p99cm: cm(pct(st.errs, 99)), worstCm: cm(st.worst) };
        assert.equal(st.reverts, 0, "量化後不應再觸發不合法退回");
        assert.equal(st.stuck, 0, "不應出現伺服器卡住、客戶端滑走");
        assert.ok(st.worst < 1.5, `最大分歧 ${cm(st.worst)} cm`);
      });
    }
  }
}

test("P3 延遲 30 步（約 0.5 秒）：只記錄（已知殘餘，D 報告）", () => {
  for (const mp of MAPS) {
    const m = getMap(mp.id);
    const r = rng(4242);
    const starts = [...pickStarts(m, "wall", 40, r, mp.span), ...pickStarts(m, "corner", 20, r, mp.span)];
    const st = run(m, starts, DIRS8, 30);
    report[`${mp.id}/wall+corner/30`] = { trials: st.trials, reverts: st.reverts, stuck: st.stuck, p90cm: cm(pct(st.errs, 90)), p99cm: cm(pct(st.errs, 99)), worstCm: cm(st.worst), note: "只記錄" };
  }
  console.log("P3_MOVEMENT_SYNC " + JSON.stringify(report));
});
