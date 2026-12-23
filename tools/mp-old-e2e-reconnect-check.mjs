// pages-c-migration 用 8.1／8.2 當時的 E2E 測舊前端，「B 自動重連、A 看到 B 恢復」還是舊判定（重連後 600 ms 看畫面值）。
// 畫面值每畫一格才更新，CI 約 1 FPS 時會讀到舊值（根因：run 50848931591；同一項再出現：51357416132，舊測試沒有記幀率）。
// 這裡把 run-mp-e2e.mjs 現在的兩層判定套到舊測試的工作目錄（不改遊戲程式）：
//   資料層：600 ms 當下 A 收到的最新快照必須已是 link＝1（不放寬）
//   畫面層：A 幀率 ≥ 10 維持 600 ms 判定；< 10 時改為 A 再畫 3 格以內（上限 5 秒）
// 用法：node tools/mp-old-e2e-reconnect-check.mjs <worktree>…；找不到要換的程式就失敗（不會默默略過）
import { readFileSync, writeFileSync } from "node:fs";

const OLD_BACK = `  const back = fa.mp.remotes.find((r) => r.id === fb.mp.pid);\n  check("B 自動重連、同一角色、A 看到 B 恢復", back?.link === 1 && fb.mp.stats.reconnects >= 1, { reconnects: fb.mp.stats.reconnects, resyncMs: fb.mp.stats.lastResyncMs });`;
const OLD_WAIT = `  await sleep(600);\n  fb = await finfo(B);\n  fa = await finfo(A);\n`;
const NEW = `  await sleep(600);
  const aAt600 = await A.page.evaluate((pid) => { const c = window.__mpWorld.client; return { dataLink: c.remoteBuf?.get(pid)?.latest?.link ?? null, fps: c.stats.fps }; }, fb.mp.pid);
  fb = await finfo(B);
  fa = await finfo(A);
  let back = fa.mp.remotes.find((r) => r.id === fb.mp.pid);
  let lowFpsFrames = null;
  if (back?.link !== 1 && typeof aAt600.fps === "number" && aAt600.fps < 10) {
    lowFpsFrames = await A.page.evaluate(() => new Promise((res) => { let n = 0; const t = setTimeout(() => res(n), 5000); const f = () => { if (++n >= 3) { clearTimeout(t); res(n); } else requestAnimationFrame(f); }; requestAnimationFrame(f); }));
    if (lowFpsFrames >= 3) {
      fa = await finfo(A);
      back = fa.mp.remotes.find((r) => r.id === fb.mp.pid);
    }
  }
  check("B 自動重連、同一角色、A 看到 B 恢復", aAt600.dataLink === 1 && back?.link === 1 && fb.mp.stats.reconnects >= 1, { reconnects: fb.mp.stats.reconnects, resyncMs: fb.mp.stats.lastResyncMs, aAt600, lowFpsFrames, link: back?.link ?? null });`;

for (const w of process.argv.slice(2)) {
  const p = `${w}/tests/e2e/run-mp-e2e.mjs`;
  const s = readFileSync(p, "utf8");
  if (s.split(OLD_WAIT + OLD_BACK).length !== 2) throw new Error(`${p}：找不到（或不只一處）要更換的重連判定`);
  writeFileSync(p, s.replace(OLD_WAIT + OLD_BACK, () => NEW));
  console.log(`${p}：重連判定已換成兩層`);
}
