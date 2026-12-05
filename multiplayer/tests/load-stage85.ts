/**
 * Stage 8.5 多人效能測試：10／20／32／40 位模擬玩家同時移動、攻擊、施放技能（含位移技能），
 * 同時加上斷線重連、延遲（部分機器人 120±40 ms）、格式錯誤封包。
 * 伺服器以「獨立子行程」執行，從 /metrics 讀取伺服器 CPU、記憶體、每 tick 時間、網路流量。
 *
 * ⚠ 這是 CI 主機（或本機）上的伺服器數據，不是 iPhone 實機結果；iPhone 畫面效能只能由實機測試填寫。
 *
 * 執行：node tests/load-stage85.ts [秒數，預設 20] [人數清單，預設 10,20,32,40]
 * 結果：test-results/load85.json、test-results/load85.md；任一情境不合格時結束碼 1。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { NetClient } from "../client/NetClient.ts";
import type { CombatEvent } from "../shared/protocol.ts";
import { PROTOCOL_VERSION } from "../shared/constants.ts";

const DURATION_S = Number(process.argv[2] ?? 20);
const COUNTS = (process.argv[3] ?? "10,20,32,40").split(",").map(Number);
const PORT = 25000 + Math.floor(Math.random() * 2000);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** 合格標準（測試設定）：伺服器 20 Hz，一個 tick 50 ms；平均 < 10 ms、最大 < 50 ms、全部機器人最後都在線、伺服器沒有當機 */
const LIMITS = { tickAvgMs: 10, tickMaxMs: 50, maxCorrectionCm: 200, positionMaxCm: 5 };
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
/** 輸出檔名標籤（長時間測試：LOAD_TAG=soak → load85-soak.json） */
const TAG = process.env.LOAD_TAG ? `-${process.env.LOAD_TAG}` : "";
const SKILLS = ["triple_slash", "leap_slam", "charge_burst", "whirlwind"];
/** Stage 8.7：LOAD_MAP=jytest → 星廢垃圾場獨立測試場景（M008～M014 測試參數＋Boss 範圍技能） */
const MAP = process.env.LOAD_MAP === "jytest" ? "jytest" : "starsprout";
/** 診斷（D）：LOAD_MAP=village → 機器人從星芽村出生（不指定 devMap；沒有戰鬥，只看移動） */
const VILLAGE = process.env.LOAD_MAP === "village";
/** 診斷用開關（預設全部開啟＝原本的測試）：LOAD_NO_DROPS=1 不做斷線重連、LOAD_NO_LAG=1 不加延遲、LOAD_NO_SKILLS=1 不放技能（沒有位移技能） */
const NO_DROPS = process.env.LOAD_NO_DROPS === "1";
const NO_LAG = process.env.LOAD_NO_LAG === "1";
const NO_SKILLS = process.env.LOAD_NO_SKILLS === "1";
/**
 * 診斷結論（D）：機器人原本在「倒地中」與「斷線重連中」也一直推搖桿，客戶端持續預測移動，但伺服器（正確地）丟棄倒地時的輸入，
 * 重連接回時這段預測一次被拉回 → CI 偶發 1～2 m 校正。遊戲本體（MpWorld.step）在離線或倒地時不送移動輸入。
 * 機器人改成與遊戲本體相同；LOAD_RAW_INPUT=1 恢復舊行為（用來重現）。
 */
const RAW_INPUT = process.env.LOAD_RAW_INPUT === "1";

const GRACE_MS = 8000;
async function startServerProcess(): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["server/main.ts"], {
    cwd: new URL("..", import.meta.url).pathname,
    env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", MP_DEV: "1", ...(MAP === "jytest" ? { MP_JUNKYARD_TEST: "1" } : {}), MP_GRACE_MS: String(GRACE_MS), MP_ROOM_CAPACITY: "50", MP_MAX_PLAYERS: "200", DATABASE_URL: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout!.on("data", (d) => (log += d));
  child.stderr!.on("data", (d) => (log += d));
  for (let i = 0; i < 200; i++) {
    const ok = await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok).catch(() => false);
    if (ok) return child;
    if (child.exitCode !== null) throw new Error("server exited: " + log.slice(-500));
    await sleep(100);
  }
  throw new Error("server did not start: " + log.slice(-500));
}
type Metrics = { process: { cpuPct: number | null; rssMB: number; heapUsedMB: number }; tick: { avgMs: number; maxMs: number; count: number }; netPerSec: { bytesIn: number; bytesOut: number; msgsIn: number; msgsOut: number }; connections: number; players: number; stats?: Record<string, number> };
const metrics = (): Promise<Metrics | null> => fetch(`http://127.0.0.1:${PORT}/metrics`).then((r) => r.json() as Promise<Metrics>).catch(() => null);

interface Sim {
  c: NetClient;
  dir: { x: number; z: number };
  lagged: boolean;
  lastSkillAt: number;
  lastDispEndAt: number;
  /** 診斷（P2R1 後）：最近一次 welcome（連線／重連）時間、上一次的校正次數、大校正紀錄 */
  lastWelcomeAt: number;
  corrSeen: number;
  bigCorr: { cm: number; lagged: boolean; sinceWelcomeMs: number; sinceSkillMs: number; dispEndsInMs: number; lastDisp: { s: string; md: number } | null; pending: number; snap: boolean; serverDisp: boolean; pred?: [number, number]; server?: [number, number]; dir?: [number, number]; held?: boolean; prev?: string; down?: boolean; map?: string; trace?: string }[];
  lastDisp: { s: string; md: number } | null;
  res: Map<string, number>;
  errs: Map<string, number>;
  casts: number;
  disp: number;
  welcomes: number;
  nextAct: number;
  nextSkill: number;
  turnAt: number;
  skillIdx: number;
  /** 收到的戰鬥事件序號（檢查重複） */
  qSeen: Set<number>;
  qDup: number;
  /** Stage 8.7：Boss 範圍技能打到自己的次數、同一段（bc＋hi）重複 */
  bossHits: number;
  bossDup: number;
  bossSeen: Set<string>;
  /** Stage 8.7R：整段測試的重複檢查（命中 c|h|t、死亡 m|l、自己的經驗 m|l） */
  hitKeys: Set<string>;
  dupHits: number;
  dieKeys: Set<string>;
  dupDies: number;
  expKeys: Set<string>;
  dupExp: number;
  expGained: number;
  qBase: number;
}

async function scenario(n: number) {
  const sims: Sim[] = [];
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    const lagged = !NO_LAG && i % 5 === 0;
    const s: Sim = { c: null as unknown as NetClient, dir: { x: 0, z: 0 }, lagged, res: new Map(), errs: new Map(), casts: 0, disp: 0, welcomes: 0, lastSkillAt: 0, lastDispEndAt: 0, lastWelcomeAt: 0, corrSeen: 0, bigCorr: [], lastDisp: null, nextAct: 0, nextSkill: 1 + (i % 7) * 0.4, turnAt: 0, skillIdx: i % SKILLS.length, qSeen: new Set(), qDup: 0, qBase: 0, bossHits: 0, bossDup: 0, bossSeen: new Set(), hitKeys: new Set(), dupHits: 0, dieKeys: new Set(), dupDies: 0, expKeys: new Set(), dupExp: 0, expGained: 0 };
    s.c = new NetClient({
      url: `ws://127.0.0.1:${PORT}/ws`,
      name: `load${n}_${i}`,
      ...(VILLAGE ? {} : { devMap: MAP }),
      ...(lagged ? { lagMs: 120, jitterMs: 40 } : {}),
      onEvent: (e) => {
        if (e.type === "welcome") {
          s.welcomes++;
          s.lastWelcomeAt = performance.now();
          s.qSeen.clear(); // 重連後序號仍連續，但只檢查同一段連線內的重複
        }
        if (e.type === "cmd") {
          if (e.ok) s.res.set("ok", (s.res.get("ok") ?? 0) + 1);
          else s.errs.set(e.err ?? "?", (s.errs.get(e.err ?? "?") ?? 0) + 1);
        }
      },
      onCombat: (e: CombatEvent) => {
        if (e.q !== undefined) {
          if (s.qSeen.has(e.q)) s.qDup++;
          s.qSeen.add(e.q);
          if (s.qSeen.size > 20000) s.qSeen.clear();
        }
        if (e.k === "hit") {
          const k = `${e.c}|${e.h}|${e.t}`;
          if (s.hitKeys.has(k)) s.dupHits++;
          else s.hitKeys.add(k);
        } else if (e.k === "die" && e.l !== undefined) {
          const k = `${e.m}|${e.l}`;
          if (s.dieKeys.has(k)) s.dupDies++;
          else s.dieKeys.add(k);
        } else if (e.k === "exp" && e.p === s.c.pid && e.sm !== undefined) {
          const k = `${e.sm}|${e.sl}`;
          if (s.expKeys.has(k)) s.dupExp++;
          else s.expKeys.add(k);
          s.expGained += e.n;
        }
        if (e.k === "mh" && e.p === s.c.pid && e.bc !== undefined) {
          const key = `${e.bc}|${e.hi}`;
          if (s.bossSeen.has(key)) s.bossDup++;
          s.bossSeen.add(key);
          s.bossHits++;
        }
        if (e.k === "cast" && e.p === s.c.pid) {
          s.casts++;
          if (e.md) {
            s.disp++;
            s.lastDispEndAt = performance.now() + e.md;
            s.lastDisp = { s: e.s, md: e.md };
            s.c.holdInput(e.md + 60);
          }
        }
      },
    });
    s.c.connect();
    sims.push(s);
    await sleep(15);
  }
  const deadline = Date.now() + 10000;
  while (sims.some((s) => s.c.state !== "online") && Date.now() < deadline) await sleep(20);
  const joinMs = Math.round(performance.now() - t0);
  const onlineAtStart = sims.filter((s) => s.c.state === "online").length;

  // 格式錯誤封包：一條連線持續送壞資料（被斷開就重開）
  const junk = { sent: 0, reopened: 0 };
  let junkWs: WebSocket | null = null;
  const junkTimer = setInterval(() => {
    if (!junkWs || junkWs.readyState > 1) {
      junkWs = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      junk.reopened++;
      junkWs.onopen = () => junkWs?.send(JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, name: "junk", devMap: MAP }));
      junkWs.onerror = () => {};
      return;
    }
    if (junkWs.readyState !== 1) return;
    const bad = ["{", JSON.stringify({ t: "in", e: 0, s: -1, d: "x" }), JSON.stringify({ t: "cmd", id: 5, k: {} }), JSON.stringify({ t: "cmd", id: "j-" + junk.sent, k: "trade", p: { op: "accept", tid: 1 } }), "x".repeat(5000)];
    junkWs.send(bad[junk.sent % bad.length]!);
    junk.sent++;
  }, 100);

  // 斷線重連：每 2 秒讓一位機器人斷線（自動重連）
  let drops = 0;
  const dropUntil = performance.now() + (DURATION_S - 3) * 1000; // 最後 3 秒不再斷線（結束時檢查重連都完成）
  const dropTimer = setInterval(() => {
    if (NO_DROPS || performance.now() > dropUntil) return;
    const s = sims[(drops * 7) % sims.length]!;
    if (s.c.state === "online") {
      s.c.dropConnection();
      drops++;
    }
  }, 2000);

  // 每幀：移動（朝最近怪物前進、偶爾隨機轉向）＋攻擊＋技能
  let last = performance.now();
  const samples: Metrics[] = [];
  await metrics(); // 歸零 CPU 量測區間
  const tStart = performance.now();
  let nextSample = tStart + 1000;
  while (performance.now() - tStart < DURATION_S * 1000) {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    const tsec = (now - tStart) / 1000;
    for (const s of sims) {
      if (s.c.state === "online" && s.c.self) {
        const me = s.c.renderPos;
        let best: { nid: number; x: number; z: number; d: number } | null = null;
        // Stage 8.7（jytest）：三分之一的機器人專打 Boss（M014），其他打最近的怪物
        const bossGroup = MAP === "jytest" && sims.indexOf(s) % 3 === 0;
        for (const m of s.c.monsters()) {
          if (m.hp <= 0) continue;
          const d = Math.hypot(m.x - me.x, m.z - me.z);
          if (bossGroup && m.rank === "boss") {
            best = { nid: m.nid, x: m.x, z: m.z, d };
            break;
          }
          if (!best || d < best.d) best = { nid: m.nid, x: m.x, z: m.z, d };
        }
        if (tsec >= s.turnAt) {
          s.turnAt = tsec + 1 + Math.random() * 2;
          if (best && best.d > 2.2 && best.d < (MAP === "jytest" ? 90 : 25) && Math.random() < 0.7) s.dir = { x: (best.x - me.x) / best.d, z: (best.z - me.z) / best.d };
          else {
            const a = Math.random() * Math.PI * 2;
            s.dir = { x: Math.cos(a), z: Math.sin(a) };
          }
        }
        if (best && tsec >= s.nextAct && best.d < 3.2) {
          s.c.command("atk", { t: best.nid });
          s.nextAct = tsec + 0.55 + Math.random() * 0.3;
        }
        if (!NO_SKILLS && tsec >= s.nextSkill) {
          // Stage 8.6R（A 的 Target Lock）：需要敵人的技能一律指定附近的怪物；
          // 附近沒有怪物時只放旋風斬（self_area，不需要目標）——跟真實玩家一樣，不送沒有目標的攻擊技能
          if (best && best.d < 6) {
            const sk = SKILLS[s.skillIdx++ % SKILLS.length]!;
            s.lastSkillAt = performance.now();
            s.c.command("sk", { s: sk, t: best.nid, y: Math.round(Math.atan2(best.x - me.x, best.z - me.z) * 1000) });
            s.nextSkill = tsec + 2.6 + Math.random() * 1.5;
          } else if (Math.random() < 0.35) {
            s.lastSkillAt = performance.now();
            s.c.command("sk", { s: "whirlwind", y: Math.round(Math.atan2(s.dir.x, s.dir.z) * 1000) });
            s.nextSkill = tsec + 2.6 + Math.random() * 1.5;
          } else s.nextSkill = tsec + 0.5;
        }
      }
      const blocked = !RAW_INPUT && (s.c.state !== "online" || s.c.down); // 與 MpWorld.step 相同
      s.c.update(dt, blocked ? 0 : s.dir.x, blocked ? 0 : s.dir.z);
      // 診斷：這一幀有沒有新的大校正（≥ 1 m）？記下當時的狀況（重連多久、技能多久、位移、延遲機器人）
      if (s.c.stats.corrections !== s.corrSeen) {
        s.corrSeen = s.c.stats.corrections;
        const cm = s.c.stats.lastCorrectionCm;
        if (cm >= 100 && s.bigCorr.length < 50) {
          const lg = s.c.correctionLog.at(-1);
          s.bigCorr.push({ cm, lagged: s.lagged, sinceWelcomeMs: Math.round(performance.now() - s.lastWelcomeAt), sinceSkillMs: Math.round(performance.now() - s.lastSkillAt), dispEndsInMs: Math.round(s.lastDispEndAt - performance.now()), lastDisp: s.lastDisp, pending: lg?.pending ?? -1, snap: !!lg?.snap, serverDisp: false, pred: lg?.pred, server: lg?.server, dir: [+s.dir.x.toFixed(2), +s.dir.z.toFixed(2)], held: lg?.held, down: s.c.down, map: lg?.map, trace: s.c.meTrace.map((e) => e.join("/")).join(" "), prev: s.c.correctionLog.slice(-6, -1).map((e) => `${e.cm}cm@${(lg ? e.at - lg.at : 0)}ms`).join(" ") });
        }
      }
    }
    if (now >= nextSample) {
      nextSample += 1000;
      const m = await metrics();
      if (m) samples.push(m);
    }
    await sleep(1000 / 60);
  }
  clearInterval(junkTimer);
  clearInterval(dropTimer);
  (junkWs as WebSocket | null)?.close();
  // 讓斷線的機器人重連完成
  const rdl = Date.now() + 20000;
  while (sims.some((s) => s.c.state !== "online") && Date.now() < rdl) {
    for (const s of sims) s.c.update(1 / 60, 0, 0);
    await sleep(16);
  }
  // 位置一致性（Stage 8.6R 修正量測定義，門檻不變：5 cm）
  //  - 停止輸入 1.5 秒後（時間點與 8.5 相同）量「已經停下的玩家」：伺服器最近 0.5 秒內都沒有再移動他（meTrace 位置不變）
  //  - 8.6 的 5.8 cm 是量到「還在技能位移中」的玩家：停止輸入前最後一兩秒放的技能（蓄力衝刺、跳斬）位移還沒結束，
  //    伺服器每 tick 仍移動他 1 cm 左右、ack 不變（不是輸入造成）；看的人因延遲＋100 ms 插值落後，量到的是「移動中」的差距。
  //  - 這些玩家等伺服器真的停下後（最多 6 秒）再量，同樣要 < 5 cm；6 秒內沒停下＝不合格。
  for (let i = 0; i < 90; i++) {
    for (const s of sims) s.c.update(1 / 60, 0, 0);
    await sleep(16);
  }
  const serverStill = (o: Sim): boolean => {
    const now = performance.now();
    const tr = o.c.meTrace.filter((e) => e[0] >= now - 500);
    if (tr.length < 6) return false;
    return tr.every((e) => e[1] === tr[0]![1] && e[2] === tr[0]![2]);
  };
  let posPairs = 0;
  let posPairsSettled = 0;
  const posDiag: unknown[] = [];
  let posMaxCm = 0;
  let posMaxCmSettled = 0;
  let settleMs = 0;
  const measure = (only: Set<Sim> | null, phase: "at1.5s" | "settled"): number => {
    let max = 0;
    for (const v of sims) {
      if (v.c.state !== "online") continue;
      for (const o of sims) {
        if (o === v || o.c.state !== "online" || o.c.stats.map !== v.c.stats.map) continue;
        if (only && !only.has(o)) continue;
        const r = v.c.remotes().find((x) => x.id === o.c.pid);
        if (!r) continue;
        if (phase === "at1.5s") posPairs++;
        else posPairsSettled++;
        const gapCm = Math.hypot(r.x - o.c.renderPos.x, r.z - o.c.renderPos.z) * 100;
        max = Math.max(max, gapCm);
        // 位置差 ≥ 2 cm 的組合記錄細節（找出差距在「看的人」還是「被看的人」那邊）
        if (gapCm >= 2 && posDiag.length < 30) {
          const oc = o.c as unknown as { server: { x: number; z: number }; offX: number; offZ: number; local: { x: number; z: number; anim: number }; pending: unknown[] };
          const vb = (v.c as unknown as { remoteBuf: Map<number, { latest?: { t: number; x: number; z: number; anim: number }; count: number; tail(n: number): { t: number; x: number; z: number; anim: number }[] }> }).remoteBuf.get(o.c.pid);
          posDiag.push({
            phase,
            gapCm: +gapCm.toFixed(1),
            viewer: { lagged: v.lagged, reconnects: v.c.stats.reconnects },
            owner: { lagged: o.lagged, reconnects: o.c.stats.reconnects, render: [+o.c.renderPos.x.toFixed(3), +o.c.renderPos.z.toFixed(3)], server: [oc.server.x, oc.server.z], offCm: +(Math.hypot(oc.offX, oc.offZ) * 100).toFixed(1), local: [+oc.local.x.toFixed(3), +oc.local.z.toFixed(3)], anim: oc.local.anim, pending: oc.pending.length },
            remote: { pose: [+r.x.toFixed(3), +r.z.toFixed(3)], latest: vb?.latest ? [vb.latest.x, vb.latest.z, vb.latest.anim] : null, samples: vb?.count ?? 0, tail: vb ? vb.tail(6).map((q) => [q.t % 100000, q.x, q.z, q.anim]) : [] },
            ownerTrace: o.c.meTrace.slice(-8),
            ownerLastSkillMsAgo: Math.round(performance.now() - o.lastSkillAt),
            ownerLastDisp: o.lastDisp,
            ownerDispEndsInMs: Math.round(o.lastDispEndAt - performance.now()),
          });
        }
      }
    }
    return max;
  };
  const online = sims.filter((s) => s.c.state === "online");
  const moving = new Set(online.filter((o) => !serverStill(o)));
  const movingAtStop = [...moving].map((o) => ({ lastDisp: o.lastDisp, dispEndsInMs: Math.round(o.lastDispEndAt - performance.now()), lastSkillMsAgo: Math.round(performance.now() - o.lastSkillAt) }));
  posMaxCm = measure(new Set(online.filter((o) => !moving.has(o))), "at1.5s");
  let unsettled = 0;
  if (moving.size) {
    const t0 = performance.now();
    while ([...moving].some((o) => o.c.state === "online" && !serverStill(o)) && performance.now() - t0 < 6000) {
      for (const s of sims) s.c.update(1 / 60, 0, 0);
      await sleep(16);
    }
    unsettled = [...moving].filter((o) => o.c.state === "online" && !serverStill(o)).length;
    // 停下後再給 0.5 秒（延遲 160 ms＋插值 100 ms＋快照間隔），量同樣的 5 cm
    for (let i = 0; i < 30; i++) {
      for (const s of sims) s.c.update(1 / 60, 0, 0);
      await sleep(16);
    }
    settleMs = Math.round(performance.now() - t0);
    posMaxCmSettled = measure(moving, "settled");
  }
  const final = await metrics();
  const onlineAtEnd = sims.filter((s) => s.c.state === "online").length;
  const notOnline = sims.filter((s) => s.c.state !== "online").map((s) => ({ name: (s.c as unknown as { opts: { name?: string } }).opts.name ?? null, state: s.c.state, lagged: s.lagged, welcomes: s.welcomes, reconnects: s.c.stats.reconnects, lagQueueErrors: s.c.stats.lagQueueErrors ?? 0, map: s.c.stats.map }));
  const errs: Record<string, number> = {};
  for (const s of sims) for (const [k, v] of s.errs) errs[k] = (errs[k] ?? 0) + v;
  const sum = (f: (s: Sim) => number) => sims.reduce((a, s) => a + f(s), 0);
  const cpu = samples.map((m) => m.process.cpuPct ?? 0);
  const tickAvg = samples.length ? samples.reduce((a, m) => a + m.tick.avgMs, 0) / samples.length : NaN;
  const tickMax = samples.length ? Math.max(...samples.map((m) => m.tick.maxMs)) : NaN;
  const out = {
    players: n,
    durationS: DURATION_S,
    joinMs,
    onlineAtStart,
    onlineAtEnd,
    notOnline,
    laggedBots: sims.filter((s) => s.lagged).length,
    server: {
      cpuPctAvg: +(cpu.reduce((a, b) => a + b, 0) / Math.max(1, cpu.length)).toFixed(1),
      cpuPctMax: Math.max(0, ...cpu),
      rssMBMax: Math.max(0, ...samples.map((m) => m.process.rssMB)),
      // 記憶體成長：前 10% 取樣與最後 10% 取樣的平均差（長時間測試用）
      rssGrowthMB: samples.length >= 10 ? +(avg(samples.slice(-Math.ceil(samples.length / 10)).map((m) => m.process.rssMB)) - avg(samples.slice(0, Math.ceil(samples.length / 10)).map((m) => m.process.rssMB))).toFixed(1) : null,
      heapGrowthMB: samples.length >= 10 ? +(avg(samples.slice(-Math.ceil(samples.length / 10)).map((m) => m.process.heapUsedMB)) - avg(samples.slice(0, Math.ceil(samples.length / 10)).map((m) => m.process.heapUsedMB))).toFixed(1) : null,
      heapMBMax: Math.max(0, ...samples.map((m) => m.process.heapUsedMB)),
      tickAvgMs: +tickAvg.toFixed(3),
      tickMaxMs: +tickMax.toFixed(3),
      bytesOutPerSecAvg: Math.round(samples.reduce((a, m) => a + m.netPerSec.bytesOut, 0) / Math.max(1, samples.length)),
      bytesInPerSecAvg: Math.round(samples.reduce((a, m) => a + m.netPerSec.bytesIn, 0) / Math.max(1, samples.length)),
      msgsOutPerSecAvg: Math.round(samples.reduce((a, m) => a + m.netPerSec.msgsOut, 0) / Math.max(1, samples.length)),
      bytesOutPerPlayerPerSec: Math.round(samples.reduce((a, m) => a + m.netPerSec.bytesOut, 0) / Math.max(1, samples.length) / n),
    },
    clients: {
      cmdsOk: sum((s) => s.res.get("ok") ?? 0),
      cmdErrors: errs,
      castsSeen: sum((s) => s.casts),
      displacements: sum((s) => s.disp),
      reconnects: sum((s) => s.c.stats.reconnects),
      drops,
      maxCorrectionCm: Math.max(...sims.map((s) => s.c.stats.maxCorrectionCm)),
      bigCorrections: sims.flatMap((s, i) => s.bigCorr.map((b) => ({ bot: i, ...b }))).sort((a, b) => b.cm - a.cm).slice(0, 60),
      snapCorrections: sum((s) => s.c.stats.snapCorrections),
      duplicateEvents: sum((s) => s.qDup),
      positionPairs: posPairs,
      positionMaxCm: +posMaxCm.toFixed(1),
      positionMovingAtStop: movingAtStop,
      positionPairsSettled: posPairsSettled,
      positionMaxCmSettled: +posMaxCmSettled.toFixed(1),
      positionSettleMs: settleMs,
      positionUnsettled: unsettled,
      positionDiag: posDiag,
    },
    junk,
    // Stage 8.7：Boss 範圍技能（伺服器統計 vs 每位機器人收到的事件）與慢 tick 細節（追蹤 8.6R 的 245 ms）
    boss: MAP === "jytest" ? bossReport(sims, final) : null,
    // Stage 8.7R：重複傷害／死亡／經驗（整段測試、每位機器人）與伺服器內部累積（第一筆 vs 最後一筆取樣）
    duplicates: { hits: sum((s) => s.dupHits), dies: sum((s) => s.dupDies), exp: sum((s) => s.dupExp), hitsSeen: sum((s) => s.hitKeys.size), diesSeen: sum((s) => s.dieKeys.size), expEvents: sum((s) => s.expKeys.size) },
    internal: { first: internalOf(samples[0]), last: internalOf(final), killsSettled: combatOf(final)?.killsSettled ?? null, duplicateKillsBlocked: combatOf(final)?.duplicateKillsBlocked ?? null, duplicateHitsBlocked: combatOf(final)?.duplicateHitsBlocked ?? null },
    // Stage 8.7R3：因高度或視線打不到的次數（施放／命中／怪物攻擊／Boss／選目標 × 原因）；地圖活動區域拉回次數
    reach: { blocked: (combatOf(final) as unknown as { reachBlocked?: Record<string, number> })?.reachBlocked ?? {}, attacksAccepted: combatOf(final)?.attacksAccepted ?? null, hitsResolved: combatOf(final)?.hitsResolved ?? null, areaClamped: combatOf(final)?.areaClamped ?? 0 },
    slowTicks: (final as unknown as { slowTicks?: unknown[] })?.slowTicks ?? [],
    loopDelayMs: (final as unknown as { loopDelayMs?: unknown })?.loopDelayMs ?? null,
    gcRecent: (final as unknown as { gcRecent?: unknown })?.gcRecent ?? null,
    finalStats: final ? { badMessages: (final as unknown as { totals?: Record<string, number> }).totals?.badMessages, kicked: (final as unknown as { totals?: Record<string, number> }).totals?.kicked } : null,
    samples: samples.length,
  };
  const bossOk = MAP !== "jytest" || (!!out.boss && out.boss.ok);
  const dupOk = out.duplicates.hits === 0 && out.duplicates.dies === 0 && out.duplicates.exp === 0 && (out.internal.duplicateKillsBlocked ?? 0) === 0;
  const internalOk = internalBounded(out.internal.last, n, junk.reopened);
  // Stage 8.7R：全部離線並等斷線保留時間（MP_GRACE_MS）過後，伺服器不能留下任何連線、角色或待結算資料（真正的洩漏檢查）
  for (const s of sims) s.c.close();
  await sleep(GRACE_MS + 2000);
  const afterGrace = internalOf(await metrics());
  const leakOk = !!afterGrace && (afterGrace.srv_live ?? -1) === 0 && (afterGrace.srv_conns ?? -1) === 0 && (afterGrace.pending ?? 0) === 0 && (afterGrace.locks ?? 0) === 0 && (afterGrace.resolvedCasts ?? 0) === 0 && (afterGrace.bossActive ?? 0) === 0;
  (out.internal as Record<string, unknown>).afterGrace = afterGrace;
  (out.internal as Record<string, unknown>).leakOk = leakOk;
  (out.internal as Record<string, unknown>).boundedOk = internalOk;
  (out.internal as Record<string, unknown>).junkSessions = junk.reopened;
  const pass = bossOk && dupOk && internalOk && leakOk && out.onlineAtEnd === n && out.server.tickAvgMs < LIMITS.tickAvgMs && out.server.tickMaxMs < LIMITS.tickMaxMs && out.clients.castsSeen > 0 && out.clients.displacements > 0 && out.clients.maxCorrectionCm < LIMITS.maxCorrectionCm && out.clients.duplicateEvents === 0 && out.clients.positionPairs > 0 && out.clients.positionMaxCm < LIMITS.positionMaxCm && out.clients.positionMaxCmSettled < LIMITS.positionMaxCm && out.clients.positionUnsettled === 0;
  return { ...out, pass };
}

/** Stage 8.7R：伺服器內部累積（/metrics 的 combat[0].internal＋internal） */
function combatOf(m: unknown): Record<string, number> | null {
  return ((m as { combat?: Record<string, number>[] })?.combat ?? [])[0] ?? null;
}
function internalOf(m: unknown): Record<string, number> | null {
  if (!m) return null;
  const c = (combatOf(m) as unknown as { internal?: Record<string, number> })?.internal ?? {};
  const g = (m as { internal?: Record<string, number> }).internal ?? {};
  return { ...c, ...Object.fromEntries(Object.entries(g).map(([k, v]) => [`srv_${k}`, v])) };
}
/** 上限（測試設定）：待結算命中／鎖定／去重紀錄只跟「進行中的施放」有關，不能隨時間累積；事件佇列每 tick 清空 */
function internalBounded(i: Record<string, number> | null, n: number, junkSessions: number): boolean {
  if (!i) return false;
  return (i.pending ?? 0) <= n * 12 && (i.locks ?? 0) <= n * 3 && (i.resolvedCasts ?? 0) <= n * 3 && (i.events ?? 0) <= 2000 && (i.bossLog ?? 0) <= 32 && (i.hitAudit ?? 0) <= 128 && (i.srv_slowTicks ?? 0) <= 20 && (i.srv_gcLog ?? 0) <= 200 && (i.srv_live ?? 0) <= n + 1 + junkSessions; // 格式錯誤連線每次重開都是新訪客，斷線保留期間仍算在線；是否真的釋放由 afterGrace 檢查
}

/** Stage 8.7：Boss 範圍技能的一致性（每位全程在線的機器人：收到的開始事件不重複、每次施放都有結束或取消、被打到的段數與伺服器紀錄一致） */
function bossReport(sims: Sim[], final: unknown) {
  const srv = ((final as { boss?: { started: number; ended: number; cancelled: number; hitTicks: number; playersHit: number; bySkill: Record<string, number> }[] })?.boss ?? [])[0] ?? null;
  const per = sims.map((s) => ({ starts: s.c.bossStats.starts, startsNew: s.c.bossStats.startsNew, ends: s.c.bossStats.ends, cancels: s.c.bossStats.cancels, hitTicks: s.c.bossStats.hitTicks, bossHitsOnMe: s.bossHits, dupBossHits: s.bossDup }));
  const dupBossHits = per.reduce((a, p) => a + p.dupBossHits, 0);
  const ok = !!srv && srv.started > 0 && srv.hitTicks > 0 && dupBossHits === 0;
  return { server: srv, clientsSum: { startsNew: per.reduce((a, p) => a + p.startsNew, 0), bossHitsOnMe: per.reduce((a, p) => a + p.bossHitsOnMe, 0), dupBossHits }, ok };
}

const child = await startServerProcess();
const all: Awaited<ReturnType<typeof scenario>>[] = [];
let crashed = false;
child.on("exit", (code) => {
  if (code !== null && code !== 0) crashed = true;
});
try {
  for (const n of COUNTS) {
    const r = await scenario(n);
    all.push(r);
    console.log(`${n} 人：${r.pass ? "合格" : "不合格"} tick 平均 ${r.server.tickAvgMs} ms／最大 ${r.server.tickMaxMs} ms、CPU 平均 ${r.server.cpuPctAvg}%、記憶體 ${r.server.rssMBMax} MB、下行 ${r.server.bytesOutPerSecAvg} B/s、在線 ${r.onlineAtEnd}/${n}、重連 ${r.clients.reconnects}、位移技能 ${r.clients.displacements}`);
    await sleep(1500);
  }
} finally {
  child.kill("SIGTERM");
}
const env = { switches: { rawInput: RAW_INPUT, noDrops: NO_DROPS, noLag: NO_LAG, noSkills: NO_SKILLS }, node: process.version, cpu: cpus()[0]?.model, cores: cpus().length, memGB: +(totalmem() / 1073741824).toFixed(1), ci: !!process.env.CI };
const report = { note: "CI／本機伺服器數據，不是 iPhone 實機結果（iPhone 畫面效能由實機測試填寫）", limits: LIMITS, env, crashed, scenarios: all };
mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
writeFileSync(new URL(`../test-results/load85${TAG}.json`, import.meta.url), JSON.stringify(report, null, 2));
const md = [
  `# Stage 8.5 多人效能測試${TAG ? `（長時間，每情境 ${DURATION_S} 秒）` : ""}（伺服器數據）`,
  "",
  `> ${report.note}`,
  "",
  `環境：Node ${env.node}、${env.cpu}（${env.cores} 核）、${env.memGB} GB${env.ci ? "（GitHub Actions）" : ""}；每個情境 ${DURATION_S} 秒；20% 機器人加 120±40 ms 延遲；每 2 秒一位斷線重連；一條連線持續送格式錯誤封包。`,
  "",
  "| 人數 | 結果 | tick 平均 | tick 最大 | CPU 平均／最高 | 記憶體 | 下行 B/s（每人） | 上行 B/s | 在線 | 重連 | 位移技能 | 最大校正 | 位置一致（最大差） | 重複事件 | 記憶體成長 |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...all.map((r) => `| ${r.players} | ${r.pass ? "合格" : "不合格"} | ${r.server.tickAvgMs} ms | ${r.server.tickMaxMs} ms | ${r.server.cpuPctAvg}%／${r.server.cpuPctMax}% | ${r.server.rssMBMax} MB | ${r.server.bytesOutPerSecAvg}（${r.server.bytesOutPerPlayerPerSec}） | ${r.server.bytesInPerSecAvg} | ${r.onlineAtEnd}/${r.players} | ${r.clients.reconnects} | ${r.clients.displacements} | ${r.clients.maxCorrectionCm} cm | ${r.clients.positionMaxCm} cm（${r.clients.positionPairs} 組） | ${r.clients.duplicateEvents} | ${r.server.rssGrowthMB ?? "—"} MB |`),
  "",
  `合格標準（測試設定）：tick 平均 < ${LIMITS.tickAvgMs} ms、最大 < ${LIMITS.tickMaxMs} ms（20 Hz 一個 tick 50 ms）、結束時全部在線、有技能與位移技能同步、一般校正 < ${LIMITS.maxCorrectionCm / 100} m（重連、換地圖的完整重新同步不算）、停下後玩家之間看到的位置差 < ${LIMITS.positionMaxCm} cm、同一連線沒有重複的戰鬥事件、伺服器未當機。`,
].join("\n");
writeFileSync(new URL(`../test-results/load85${TAG}.md`, import.meta.url), md + "\n");
console.log(md);
if (crashed || all.some((r) => !r.pass)) process.exit(1);
process.exit(0);
