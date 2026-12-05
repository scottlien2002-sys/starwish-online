// 垃圾場「巡迴（實際步行）」判定（主 E2E 與低幀率回歸共用）。
//
// Stage 8.8 修正：舊做法固定等 25 秒。步行距離＝5 m/s × 每幀 dt（上限 0.1 秒），
// CI 軟體繪圖 25 秒內少於約 35 幀就走不到第 2 點而假失敗（A 的 P2 報告 §5，run 46637633442）。
//
// 現在依「模擬步行時間＋實際更新幀數＋真正走到路線點」判定。判定標準不變：
//  - 必須「真正走到」E1（距離 < 1.2 m；被卡住判定跳過的不算）、路線索引 ≥ 2、離入口抵達點 > 3 m；
//  - 而且在模擬步行 23 秒內做到（＝舊測試 25 秒 − 暖身 2 秒、幀率 ≥ 10 時的步行時間）。
// 只延長「等待實際幀數」的時間。下列情況一律判定失敗並寫明原因（不掩蓋真正錯誤）：
//  - 遊戲迴圈 60 秒沒有更新（loop-stalled）
//  - 等了 240 秒仍沒有足夠幀數（wall-cap）
//  - 沒有真正走到 E1（卡住或被跳過）、或走到時模擬時間超過 23 秒
export const WALK_SIM_BUDGET = 23;
export const WALL_CAP_MS = 240000;
export const LOOP_STALL_MS = 60000;

/**
 * @param {import("playwright").Page} page
 * @param {{ wallCapMs?: number, loopStallMs?: number, onPoll?: (sm: any) => Promise<void> | void }} [opt]
 */
export async function junkyardWalkCheck(page, opt = {}) {
  const wallCap = opt.wallCapMs ?? WALL_CAP_MS;
  const loopStall = opt.loopStallMs ?? LOOP_STALL_MS;
  const V = (fn, arg) => page.evaluate(fn, arg);
  await V(() => window.__starwishJunkyard.startSampler("walk"));
  const w0 = Date.now();
  let sm = null;
  let lastEngine = -1;
  let lastEngineAt = Date.now();
  let ended = "condition";
  const timeline = [];
  for (;;) {
    await page.waitForTimeout(250);
    sm = await V(() => window.__starwishJunkyard.sampling());
    const now = Date.now();
    if (sm.engineFrames !== lastEngine) {
      lastEngine = sm.engineFrames;
      lastEngineAt = now;
    }
    if (timeline.length === 0 || now - timeline.at(-1).wallMs >= 2000) timeline.push({ wallMs: now - w0, engineFrames: sm.engineFrames, walkFrames: sm.frames, sim: sm.sim, idx: sm.idx, pos: sm.pos });
    if (opt.onPoll) await opt.onPoll(sm);
    if (sm.idx >= 2 || sm.sim >= WALK_SIM_BUDGET || sm.done) break;
    if (now - lastEngineAt > loopStall) {
      ended = "loop-stalled";
      break;
    }
    if (now - w0 > wallCap) {
      ended = "wall-cap";
      break;
    }
  }
  const stw = await V(() => window.__starwishJunkyard.state());
  const e1 = sm.reached.find((r) => r.idx === 1);
  const evidence = { ended, wallSec: Math.round((Date.now() - w0) / 100) / 10, engineFrames: sm.engineFrames, walkFrames: sm.frames, sim: sm.sim, idx: sm.idx, reached: sm.reached, stuck: sm.stuck, pos: [stw.x, stw.y, stw.z], timeline };
  const why =
    ended === "loop-stalled" ? `遊戲迴圈 ${loopStall / 1000} 秒沒有更新`
    : ended === "wall-cap" ? `${wallCap / 1000} 秒內只有 ${sm.frames} 個步行幀（模擬 ${sm.sim} 秒）`
    : !e1 ? "沒有真正走到 E1（卡住或被跳過）"
    : e1.sim > WALK_SIM_BUDGET ? `走到 E1 花了模擬 ${e1.sim} 秒（上限 ${WALK_SIM_BUDGET}）`
    : Math.hypot(stw.x, stw.z + 124) <= 3 ? "離入口不到 3 m"
    : "";
  const pass = ended === "condition" && sm.idx >= 2 && !!e1 && e1.sim <= WALK_SIM_BUDGET && Math.hypot(stw.x, stw.z + 124) > 3;
  const label = `巡迴（實際步行）會沿路線前進：模擬 ${sm.sim} 秒、${sm.frames} 個步行幀、實際 ${evidence.wallSec} 秒${why ? `｜${why}` : ""}`;
  return { pass, label, why, evidence };
}
