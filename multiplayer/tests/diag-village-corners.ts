/**
 * Stage 8.8-P3 診斷（D → B）：星芽村碰撞「公分量化」造成的伺服器／客戶端分歧，找出可重現的位置。
 *
 * 不連線、不改任何碰撞。用和多人遊戲完全相同的移動函式（shared/sim.ts 的 stepMove，內部呼叫 B 的 moveVillage）：
 *   - 客戶端預測：每一步 stepMove，位置不量化
 *   - 伺服器：每 tick（3 步）stepMove，結束時量化到公分（quantizeLegal，與 server/Room.ts 相同）
 * 兩邊從同一個公分位置、同一個搖桿方向出發走 18 步（≈ 0.3 秒，延遲 120±40 ms 時的未確認輸入數），
 * 位置差 ≥ 1 m 的記下來，並在「第一次分岔的那一步」解析 resolveVillageMove 的三個嘗試（直走、只走 X、只走 Z）各自失敗的原因：
 *   pushOut 後超出範圍（outOfBounds）／高度差 > 0.35 m（heightStep，附兩邊高度）／成功
 * 以及附近 1.5 m 內的碰撞物 ID（BOX_COLLIDERS／CIRCLE_COLLIDERS 的 kind）。
 *
 * 用法：node tests/diag-village-corners.ts [起點數=6000] [輸出 JSON 路徑]
 * 也可以重播單一案例：node tests/diag-village-corners.ts replay <x> <z> <qx> <qz>
 */
import { writeFileSync } from "node:fs";
import { getMap } from "../shared/maps.ts";
import { quantizeLegal, stepMove, type MoveState } from "../shared/sim.ts";
import { quantizeDir, dequantizeDir } from "../shared/protocol.ts";
import { MOVE_SPEED, STEP } from "../shared/constants.ts";
import { BOX_COLLIDERS, CIRCLE_COLLIDERS, PLAYER_RADIUS, MAX_STEP, groundHeight, inBounds, insideBox, pushOut } from "../../src/maps/village/layout.ts";

const m = getMap("village");
const PENDING = 18;
const STEPS_PER_TICK = 3;

type St = MoveState;
const mk = (x: number, z: number): St => ({ x, z, yaw: 0, speed: 0, anim: 0 as St["anim"] });

/** 解析一次 resolveVillageMove（與 B 的 layout.ts 同樣的三個嘗試，只是把每個嘗試的結果寫出來） */
function explain(x0: number, z0: number, qx: number, qz: number) {
  const d = dequantizeDir(qx, qz);
  const amt = Math.min(1, Math.hypot(d.x, d.z));
  const dist = MOVE_SPEED * amt * STEP;
  const n = Math.max(1, Math.ceil(dist / 0.1));
  const x1 = x0 + ((d.x / amt) * dist) / n;
  const z1 = z0 + ((d.z / amt) * dist) / n;
  const h0 = groundHeight(x0, z0);
  const tryAt = (x: number, z: number, label: string) => {
    const p = pushOut(x, z, PLAYER_RADIUS);
    if (!inBounds(p.x, p.z)) return { label, ok: false, why: "outOfBounds", pushed: [r4(p.x), r4(p.z)] };
    const h = groundHeight(p.x, p.z);
    if (Math.abs(h - h0) > MAX_STEP) return { label, ok: false, why: "heightStep", h0: r4(h0), h: r4(h), pushed: [r4(p.x), r4(p.z)] };
    return { label, ok: true, pushed: [r4(p.x), r4(p.z)], pushDist: r4(Math.hypot(p.x - x, p.z - z)) };
  };
  return { from: [r4(x0), r4(z0)], target: [r4(x1), r4(z1)], tries: [tryAt(x1, z1, "full"), tryAt(x1, z0, "xOnly"), tryAt(x0, z1, "zOnly")], legalAfterStep: (() => { const s = mk(x0, z0); stepMove(s, qx, qz, m); return { to: [r4(s.x), r4(s.z)], moved: r4(Math.hypot(s.x - x0, s.z - z0)), legal: m.legal(s.x, s.z) }; })() };
}
const r4 = (v: number) => Math.round(v * 10000) / 10000;

function nearColliders(x: number, z: number, within = 1.5) {
  const out: { id: string; type: string; dist: number; inside?: boolean }[] = [];
  for (const c of CIRCLE_COLLIDERS) {
    const dd = Math.hypot(x - c.x, z - c.z) - c.r;
    if (dd < within) out.push({ id: c.kind, type: "circle", dist: r4(dd) });
  }
  for (const b of BOX_COLLIDERS) {
    const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
    const dx = x - b.x, dz = z - b.z;
    const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
    const cx = Math.max(-b.hw, Math.min(b.hw, lx)), cz = Math.max(-b.hd, Math.min(b.hd, lz));
    const dd = Math.hypot(lx - cx, lz - cz);
    if (dd < within) out.push({ id: b.kind, type: "box", dist: r4(dd), inside: insideBox(b, x, z) });
  }
  return out.sort((a, b) => a.dist - b.dist);
}

/** 走 PENDING 步：回傳每一步兩邊的位置 */
function walk(x: number, z: number, q: [number, number]) {
  const cl = mk(x, z), sv = mk(x, z);
  const trace: { i: number; cl: [number, number]; sv: [number, number]; svRaw: [number, number] }[] = [];
  let svBuf = 0;
  for (let i = 1; i <= PENDING; i++) {
    stepMove(cl, q[0], q[1], m);
    stepMove(sv, q[0], q[1], m);
    const raw: [number, number] = [r4(sv.x), r4(sv.z)];
    if (++svBuf === STEPS_PER_TICK) {
      svBuf = 0;
      const qq = quantizeLegal(sv.x, sv.z, m);
      if (qq) {
        sv.x = qq.x;
        sv.z = qq.z;
      }
    }
    trace.push({ i, cl: [r4(cl.x), r4(cl.z)], sv: [r4(sv.x), r4(sv.z)], svRaw: raw });
  }
  return { cl, sv, trace };
}

function analyze(x: number, z: number, q: [number, number]) {
  const w = walk(x, z, q);
  const err = Math.hypot(w.cl.x - w.sv.x, w.cl.z - w.sv.z);
  // 第一次分岔：兩邊這一步的移動量差 > 2 cm
  let fork = -1;
  let pcl = [x, z], psv = [x, z];
  for (const t of w.trace) {
    const mc = Math.hypot(t.cl[0] - pcl[0]!, t.cl[1] - pcl[1]!);
    const ms = Math.hypot(t.svRaw[0] - psv[0]!, t.svRaw[1] - psv[1]!);
    if (Math.abs(mc - ms) > 0.02) {
      fork = t.i;
      break;
    }
    pcl = t.cl;
    psv = t.sv;
  }
  const f = fork > 0 ? w.trace[fork - 1]! : null;
  return {
    start: [x, z],
    q,
    dir: (() => { const d = dequantizeDir(q[0], q[1]); return [r4(d.x), r4(d.z)]; })(),
    errCm: Math.round(err * 100),
    end: { client: [r4(w.cl.x), r4(w.cl.z)], server: [r4(w.sv.x), r4(w.sv.z)] },
    forkStep: fork,
    atFork: f
      ? {
          clientFrom: pcl,
          serverFrom: psv,
          quantizationGapCm: r4(Math.hypot(pcl[0]! - psv[0]!, pcl[1]! - psv[1]!) * 100),
          client: explain(pcl[0]!, pcl[1]!, q[0], q[1]),
          server: explain(psv[0]!, psv[1]!, q[0], q[1]),
          colliders: nearColliders(pcl[0]!, pcl[1]!),
        }
      : null,
    trace: w.trace,
  };
}

if (process.argv[2] === "replay") {
  const [x, z, qx, qz] = process.argv.slice(3).map(Number) as [number, number, number, number];
  console.log(JSON.stringify(analyze(x, z, [qx, qz]), null, 1));
  process.exit(0);
}

const N = Number(process.argv[2] ?? 6000);
const outPath = process.argv[3];
let seed = 20261205;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const cases: ReturnType<typeof analyze>[] = [];
let tried = 0;
for (let t = 0; t < N; t++) {
  // 起點：碰撞物或高台邊緣附近（隨機點往隨機方向走到被擋住為止，再從被擋住的地方開始量）
  let x = 0, z = 0;
  for (let k = 0; k < 200; k++) {
    x = (rnd() - 0.5) * 120;
    z = (rnd() - 0.5) * 120;
    if (m.legal(x, z)) break;
  }
  if (!m.legal(x, z)) continue;
  const a = rnd() * Math.PI * 2;
  const q = quantizeDir(Math.sin(a), Math.cos(a)) as [number, number];
  const s = mk(Math.round(x * 100) / 100, Math.round(z * 100) / 100);
  for (let k = 0; k < 240; k++) {
    const bx = s.x, bz = s.z;
    for (let i = 0; i < STEPS_PER_TICK; i++) stepMove(s, q[0], q[1], m);
    const qq = quantizeLegal(s.x, s.z, m);
    if (qq) {
      s.x = qq.x;
      s.z = qq.z;
    }
    tried++;
    const r = Math.hypot(s.x - bx, s.z - bz) < STEPS_PER_TICK * MOVE_SPEED * STEP * 0.6 ? analyze(s.x, s.z, q) : null; // 只量被擋住、正在滑牆的位置
    if (r && r.errCm >= 100) {
      cases.push(r);
      break;
    }
  }
}
// 依位置分群（0.5 m 格）
const groups = new Map<string, typeof cases>();
for (const c of cases) {
  const k = `${Math.round(c.start[0]! * 2) / 2},${Math.round(c.start[1]! * 2) / 2}`;
  groups.set(k, [...(groups.get(k) ?? []), c]);
}
const summary = [...groups.entries()]
  .map(([k, v]) => {
    const worst = v.sort((a, b) => b.errCm - a.errCm)[0]!;
    const why = (e: ReturnType<typeof explain> | undefined) => e?.tries.map((t) => `${t.label}:${t.ok ? "ok" : t.why}`).join(" ");
    return {
      cell: k,
      count: v.length,
      worstErrCm: worst.errCm,
      start: worst.start,
      q: worst.q,
      dir: worst.dir,
      colliders: worst.atFork?.colliders.slice(0, 3).map((c) => `${c.id}(${c.dist} m)`).join("、") ?? "",
      clientAtFork: worst.atFork ? `${worst.atFork.clientFrom.join(",")} → ${why(worst.atFork.client)}` : "",
      serverAtFork: worst.atFork ? `${worst.atFork.serverFrom.join(",")} → ${why(worst.atFork.server)}` : "",
      quantGapCm: worst.atFork?.quantizationGapCm ?? null,
      replay: `node tests/diag-village-corners.ts replay ${worst.start[0]} ${worst.start[1]} ${worst.q[0]} ${worst.q[1]}`,
    };
  })
  .sort((a, b) => b.count - a.count || b.worstErrCm - a.worstErrCm);
console.log(JSON.stringify({ startsTried: N, slideTicksMeasured: tried, casesOver1m: cases.length, locations: summary.length }, null, 1));
for (const s of summary.slice(0, 25)) console.log(JSON.stringify(s));
if (outPath) writeFileSync(outPath, JSON.stringify({ note: "D 診斷：星芽村公分量化分歧（客戶端不量化 vs 伺服器每 3 步量化），18 步", playerRadius: PLAYER_RADIUS, maxStep: MAX_STEP, summary, cases }, null, 1));
