/**
 * 診斷（D）：原野 20 人穩定性測試偶爾出現 1～2 m 的「一般校正」（上限 2 m）。CI 紀錄顯示全部發生在延遲機器人身上、
 * 和位移技能、重連無關，校正量 ≈ 未確認輸入（pending）× 每步距離 —— 也就是伺服器那段時間完全沒有移動。
 * 假設：角色在移動中「倒地」（伺服器立刻停止移動並丟棄輸入），客戶端要等一個來回才知道，這段時間的預測移動被拉回。
 * 這個測試在本機直接重現：機器人持續往前走，伺服器（E2E 掛鉤 dev_down）讓它倒地，量倒地那一刻的校正量。
 * 用法：node tests/diag-death-correction.ts [每種延遲的次數=5]
 */
import { spawn } from "node:child_process";
import { NetClient } from "../client/NetClient.ts";

const PORT = 18960;
const N = Number(process.argv[2] ?? 5);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, ["server/main.ts"], {
  cwd: new URL("..", import.meta.url).pathname,
  env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", MP_DEV: "1", MP_REALM: "test", MP_E2E_HOOKS: "1", DATABASE_URL: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
srv.stdout!.on("data", (d) => (log += d));
srv.stderr!.on("data", (d) => (log += d));
for (let i = 0; ; i++) {
  if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok).catch(() => false)) break;
  if (i > 200) throw new Error("server did not start " + log.slice(-400));
  await sleep(100);
}

async function trial(lagMs: number, jitterMs: number, stopWhenDown: boolean, k: number, dropWhileDown = false) {
  const c = new NetClient({ url: `ws://127.0.0.1:${PORT}/ws`, name: `diagD${lagMs}_${k}`, devMap: "starsprout", ...(lagMs ? { lagMs, jitterMs } : {}) });
  c.connect();
  for (let i = 0; i < 200 && c.state !== "online"; i++) await sleep(20);
  let t = performance.now();
  const ang = k * 1.3;
  const dir = { x: Math.sin(ang), z: Math.cos(ang) };
  const step = (ms: number) => new Promise<void>((res) => {
    const end = performance.now() + ms;
    const iv = setInterval(() => {
      const n = performance.now();
      const blocked = stopWhenDown && (c.down || c.state !== "online");
      c.update((n - t) / 1000, blocked ? 0 : dir.x, blocked ? 0 : dir.z);
      t = n;
      if (n >= end) { clearInterval(iv); res(); }
    }, 16);
  });
  await step(1500); // 走穩
  const before = c.stats.corrections;
  const maxBefore = c.stats.maxCorrectionCm;
  const t0 = performance.now();
  c.command("dev_down");
  let downSeenMs = -1;
  let end = t0 + 1500;
  let dropped = false;
  while (performance.now() < end) {
    await step(16);
    if (downSeenMs < 0 && c.down) downSeenMs = Math.round(performance.now() - t0);
    // 倒地中斷線重連（壓力測試每 2 秒強制斷一個機器人；CI 的大校正就發生在倒地中重連後約 0.3 秒）
    if (dropWhileDown && !dropped && downSeenMs >= 0 && performance.now() - t0 > downSeenMs + 300) {
      dropped = true;
      c.dropConnection();
      end = performance.now() + 2500;
    }
  }
  const corr = c.correctionLog.filter((e) => e.at >= Date.now() - (performance.now() - t0) - 50);
  const big = corr.reduce((m, e) => Math.max(m, e.cm), 0);
  c.close();
  await sleep(100);
  return { lagMs, jitterMs, stopWhenDown, dropWhileDown, downSeenMs, newCorrections: c.stats.corrections - before, maxCorrAtDownCm: big, corrAll: corr.map((e) => e.cm).join(","), pendingAtCorr: corr.find((e) => e.cm === big)?.pending ?? null, maxBeforeCm: maxBefore, rttMs: c.stats.rttMs };
}

const rows = [];
for (const [lag, jit] of [[0, 0], [60, 20], [120, 40], [200, 40]] as const) {
  for (const [stop, drop] of [[true, false], [false, false], [true, true], [false, true]] as const) {
    for (let k = 0; k < N; k++) {
      const r = await trial(lag, jit, stop, k, drop);
      rows.push(r);
      console.log(JSON.stringify(r));
    }
  }
}
const groups = new Map<string, number[]>();
for (const r of rows) {
  const key = `lag ${r.lagMs}±${r.jitterMs} ms, ${r.dropWhileDown ? "倒地中斷線重連, " : ""}${r.stopWhenDown ? "倒地／離線時停止輸入（遊戲本體）" : "倒地／離線時繼續輸入（舊壓力測試機器人）"}`;
  groups.set(key, [...(groups.get(key) ?? []), r.maxCorrAtDownCm]);
}
for (const [k, v] of groups) console.log(`${k}：倒地瞬間校正 ${Math.min(...v)}～${Math.max(...v)} cm（${v.join(", ")}）`);
srv.kill();
