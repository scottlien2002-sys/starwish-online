// Stage 8.7 RC2（Claude A）：Boss 伺服器同步 E2E（?lab=bosssync&manual=1，M014 V1.1＋C 的 BossCastSync＋A 的 playFrom）
// 逐格 1/60 秒推進（與 CI 畫面幀率無關）。CI 軟體繪圖，不是 iPhone。
// 用法：node tests/e2e/run-boss-sync-e2e.mjs dist [chromium,webkit]
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "chromium,webkit").split(",");
const outDir = new URL("../../test-results/boss-sync-e2e/", import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪圖：不是 iPhone 實機", runs: [] };
let failures = 0;
const near = (a, b, tol) => typeof a === "number" && Math.abs(a - b) <= tol;

for (const name of browsers) {
  const browser = await pw[name].launch();
  for (const q of ["lite", "hq"]) {
    const run = { browser: name, lod: q, checks: {}, errors: [], samples: {} };
    const check = (k, ok, detail) => {
      run.checks[k] = { ok: !!ok, detail };
      if (!ok) failures++;
    };
    const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => run.errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && run.errors.push(`console: ${m.text()}`));
    try {
      await page.goto(`${server.url}/?lab=bosssync&manual=1&q=${q}`, { waitUntil: "load" });
      await page.waitForFunction(() => window.__starwishBossLab?.ready === true, null, { timeout: 240000 });
      const L = (fn, arg) => page.evaluate(fn, arg);
      const st = () => L(() => window.__starwishBossLab.state());
      const step = (s) => L((s) => window.__starwishBossLab.step(s), s);
      const clips = await L(() => window.__starwishBossLab.clips);
      check("M014 V1.1 載入：8 段動作（含 AttackCoreBlast）", clips.length === 8 && clips.includes("AttackCoreBlast") && clips.includes("Attack"), clips);
      const core = (await st()).core;
      check("胸口核心掛點可取得（Chest 骨＋偏移）", Array.isArray(core) && core[1] > 1.5, core);

      // 1) 一般開始：動作從 0 開始
      await L(() => window.__starwishBossLab.cast("M014_Slam"));
      await step(0.1);
      let s = await st();
      run.samples.fresh = s;
      check("重拳震地（剛開始）：播 Attack，從 0 秒開始（0.1 秒後在 0.1 秒附近）", s.ext?.name === "Attack" && near(s.extStats.lastFrom, 0, 0.034) && near(s.ext.t, 0.1, 0.05) && near(s.ext.frameT, s.ext.t, 0.05), s);
      // 2) 同一個 bc 重送（重連完整同步）：不重播
      const starts0 = s.sync.sync.started;
      const t0 = s.ext.t;
      await step(0.3);
      s = await st();
      check("同一個 bc 還在清單裡：不重播（開始次數不變、動作持續往前）", s.sync.sync.started === starts0 && s.ext?.t > t0 + 0.25, { started: s.sync.sync.started, t: s.ext?.t, t0 });
      // 3) 狀態機的 attack（伺服器快照）不會讓動作從頭開始
      await L(() => window.__starwishBossLab.stateEnter("attack"));
      await step(0.05);
      const s3 = await st();
      check("播放中收到狀態機 attack：不從頭播（時間繼續）", s3.ext?.name === "Attack" && s3.ext.t > s.ext.t && s3.extStats.ignoredStateRestarts >= 1, { before: s.ext?.t, after: s3.ext?.t, ignored: s3.extStats.ignoredStateRestarts });
      // 4) 斷線重連：清單清空 0.1 秒後再送 → 從剩餘時間接上，不從頭
      await L(() => window.__starwishBossLab.reconnect(0.1));
      await step(0.2);
      s = await st();
      run.samples.reconnect = s;
      const elapsed = s.active[0]?.ago ?? null;
      check("斷線重連：清單清空後同一個 bc 再出現，動作從已過時間接上（不是 0 秒）", s.extStats.lastName === "Attack" && s.extStats.starts >= 2 && s.extStats.lastFrom > 0.4 && elapsed !== null && near(s.ext?.t ?? -1, elapsed, 0.06), { lastFrom: s.extStats.lastFrom, elapsed, t: s.ext?.t, sync: s.sync.sync });
      // 5) 播完回待機
      await step(2.6);
      s = await st();
      check("播完（2.6 秒）回到待機", s.ext === null && s.clip === "idle", { ext: s.ext, clip: s.clip });

      // 6) 晚加入：魔導核心噴射已過 0.9 秒
      await L(() => window.__starwishBossLab.cast("M014_CoreBlast", { ago: 0.9 }));
      await step(1 / 60);
      s = await st();
      run.samples.late = s;
      check("晚加入 0.9 秒（魔導核心噴射）：播 AttackCoreBlast，從 0.9 秒開始", s.ext?.name === "AttackCoreBlast" && near(s.extStats.lastFrom, 0.9, 0.034) && near(s.ext.frameT, s.ext.t, 0.05), s);
      const lastLog = s.sync.log.at(-1);
      check("晚加入：C 的 BossCastSync 給的動作時間＝已過時間 × 倍率", lastLog && lastLog.clip === "AttackCoreBlast" && near(lastLog.clipTime, 0.9, 0.034), lastLog);
      await step(2.4);
      s = await st();
      check("晚加入的施放播完回待機（不會重頭再播一次）", s.ext === null && s.extStats.starts === 3, { ext: s.ext, starts: s.extStats.starts });

      // 7) 倍率 1.25、晚加入 0.8 秒 → 動作 1.0 秒
      await L(() => window.__starwishBossLab.cast("M014_CoreBlast", { ago: 0.8, rate: 1.25 }));
      await step(1 / 60);
      s = await st();
      check("倍率 1.25、已過 0.8 秒：動作從 1.0 秒開始", s.ext?.name === "AttackCoreBlast" && near(s.extStats.lastFrom, 1.0, 0.04), { lastFrom: s.extStats.lastFrom, t: s.ext?.t });
      // 8) bcancel：特效 0.18 秒淡出；之後同一個 bc 不再出現
      const bc = s.sync.active[0];
      const c0 = s.cancelStats;
      await L((bc) => window.__starwishBossLab.cancel(bc), bc);
      await step(0.3);
      s = await st();
      check("bcancel：C 的取消淡出（cancels 增加、有特效淡出），清單沒有這個施放", s.cancelStats.cancels > c0.cancels && s.cancelStats.faded > c0.faded && !s.sync.active.includes(bc), { before: c0, after: s.cancelStats, active: s.sync.active });
      // 9) 死亡中斷 Boss 動作
      await L(() => window.__starwishBossLab.cast("M014_Slam"));
      await step(0.5);
      await L(() => window.__starwishBossLab.stateEnter("death"));
      await step(0.1);
      s = await st();
      check("Boss 動作播放中死亡：中斷，改播死亡", s.ext === null && s.clip === "death", { ext: s.ext, clip: s.clip });
      check("沒有 JavaScript 錯誤", run.errors.length === 0, run.errors.slice(0, 5));
      await page.screenshot({ path: `${outDir}${name}_${q}.png` }).catch(() => {});
    } catch (e) {
      check("E2E 執行完成", false, String(e?.stack ?? e));
    }
    report.runs.push(run);
    await ctx.close();
  }
  await browser.close();
}
await server.close?.();
report.finishedAt = new Date().toISOString();
report.failures = failures;
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 1));
for (const r of report.runs) {
  const n = Object.keys(r.checks).length;
  const bad = Object.entries(r.checks).filter(([, v]) => !v.ok);
  console.log(`${r.browser} ${r.lod}: ${n - bad.length}/${n}`);
  for (const [k, v] of bad) console.log(`  ✗ ${k} ${JSON.stringify(v.detail).slice(0, 400)}`);
}
process.exit(failures ? 1 : 0);
