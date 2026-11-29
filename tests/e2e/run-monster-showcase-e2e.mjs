// 怪物展示測試頁 E2E（Claude C）：?lab=monsters 在 Chromium／WebKit 實際載入。
// 檢查：七隻（＋M014 V1.1）HQ／Lite 載入、動作名稱與長度、面數與關節數、每組動作的蒙皮最低點（穿地／懸浮）、
// M014 重拳震地與魔導核心噴射的特效時間軸（預警、攻擊、命中、收招）、取消施放（施法圈 0.15～0.2 秒淡出、不再觸發命中）。
// 截圖：每隻每組動作 4 格（HQ，Chromium）＋ M014 兩種攻擊的特效關鍵格。CI 沒有 GPU，畫面是軟體繪圖；不代表 iPhone。
// 用法：node tests/e2e/run-monster-showcase-e2e.mjs dist [chromium,webkit]
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "chromium,webkit").split(",");
const outDir = new URL("../../test-results/monster-showcase/", import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪圖，不代表 iPhone", runs: [] };
let failures = 0;

// C 的交付規格（docs/monsters/CLAUDE_C_DELIVERY_M008-M014.md）
const STD = ["Idle", "Move", "Run", "Attack", "Hurt", "Death", "Respawn"];
const EXPECT = {
  M008: { joints: 10, tris: [10000, 4500] }, M009: { joints: 14, tris: [10000, 4500] }, M010: { joints: 29, tris: [12000, 5000] },
  M011: { joints: 11, tris: [10000, 4500] }, M012: { joints: 14, tris: [12000, 5000] }, M013: { joints: 24, tris: [14000, 6000] },
  M014: { joints: 16, tris: [18000, 8000] }, M014b: { joints: 16, tris: [18000, 8000] },
};
const ALIVE_MIN_Y = -0.02;   // 2 cm：肉眼看得出的穿地才算失敗（毫米級不追）
const DEATH_MIN_Y = -0.04;
const HOVER_ALIVE = new Set(["Idle", "Move", "Run", "Attack", "Hurt"]);
const near = (a, b, tol) => Math.abs(a - b) <= tol;

for (const name of browsers) {
  const browser = await pw[name].launch({ args: name === "chromium" ? ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : [] });
  const run = { browser: name, checks: {}, errors: [], results: {} };
  const check = (k, ok, detail) => {
    run.checks[k] = { ok: !!ok, detail };
    if (!ok) { failures++; console.log(`  ✗ ${k} ${JSON.stringify(detail).slice(0, 400)}`); }
  };
  const ctx = await browser.newContext({ viewport: { width: 900, height: 560 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => run.errors.push(`pageerror: ${e.message}`));
  const failedReq = [];
  page.on("requestfailed", (r) => !/favicon/.test(r.url()) && failedReq.push(`${r.failure()?.errorText ?? "failed"} ${r.url()}`));
  page.on("response", (r) => r.status() >= 400 && !/favicon/.test(r.url()) && failedReq.push(`${r.status()} ${r.url()}`));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && run.errors.push(`console: ${m.text()}`));
  const shot = (l) => page.screenshot({ path: `${outDir}${name}_${l}.png` }).catch(() => {});
  try {
    await page.goto(`${server.url}/?lab=monsters&manual=1&mute=1&tier=high`, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__mshow?.ready === true, null, { timeout: 120000 });
    const list = await page.evaluate(() => window.__mshow.list());
    await page.evaluate(() => window.__mshow.showUi(false));   // 截圖不要被按鈕擋住
    check("list", list.length === 8, list.map((e) => e.key));
    const qualities = name === "chromium" ? ["hq", "lite"] : ["hq", "lite"];
    for (const e of list) {
      for (const q of qualities) {
        const k = `${e.key}_${q}`;
        const ok = await page.evaluate(([key, qq]) => window.__mshow.load(key, qq), [e.key, q]);
        const info = await page.evaluate(() => window.__mshow.info());
        const clips = await page.evaluate(() => window.__mshow.clips());
        const ex = await page.evaluate(() => window.__mshow.extras());
        const want = e.key === "M014b" ? [...STD.slice(0, 4), "AttackCoreBlast", ...STD.slice(4)] : STD;
        const names = clips.map((c) => c.name);
        check(`${k}_load`, ok && info && info.skeletons === 1 && info.meshes >= 1, info);
        check(`${k}_clips`, want.every((c) => names.includes(c)) && names.length === want.length, names);
        const durBad = clips.filter((c) => ex?.clips?.[c.name] && !near(c.duration, ex.clips[c.name].duration, 0.02));
        check(`${k}_durations`, durBad.length === 0, { bad: durBad, extras: Object.fromEntries(Object.entries(ex?.clips ?? {}).map(([n, v]) => [n, v.duration])) });
        const exp = EXPECT[e.key];
        check(`${k}_joints_tris`, info.joints === exp.joints && Math.abs(Math.round(info.tris) - exp.tris[q === "hq" ? 0 : 1]) <= exp.tris[q === "hq" ? 0 : 1] * 0.005, { joints: info.joints, tris: info.tris });
        // 每組動作 9 個時間點的蒙皮最低點
        const ys = {};
        const hover = ex?.hoverHeightM ?? 0;
        for (const c of clips) {
          const arr = [];
          for (let i = 0; i <= 8; i++) {
            const tt = (c.duration * i) / 8;
            arr.push(await page.evaluate(([n, t]) => { window.__mshow.pose(n, t); return window.__mshow.minY(); }, [c.name, tt]));
          }
          ys[c.name] = { min: Math.round(Math.min(...arr) * 1000) / 1000, samples: arr.map((v) => Math.round(v * 1000) / 1000) };
          const lim = c.name === "Death" ? DEATH_MIN_Y : ALIVE_MIN_Y;
          check(`${k}_${c.name}_ground`, Math.min(...arr) >= lim, ys[c.name]);
          if (hover > 0 && HOVER_ALIVE.has(c.name)) check(`${k}_${c.name}_hover`, Math.min(...arr) >= hover * 0.6, ys[c.name]);
        }
        run.results[k] = { info, clips, minY: ys };
        // 截圖（HQ，Chromium）：每組動作 4 格
        if (q === "hq" && name === "chromium") {
          const h = ex?.heightM ?? 1;
          const r = Math.max(2.4, h * 2.8 + (e.key.startsWith("M014") ? 3 : 0));
          for (const c of clips) {
            for (const [fi, f] of [0, 0.33, 0.66, 1].entries()) {
              await page.evaluate(([n, t, rr, hh, hv]) => { window.__mshow.view(Math.PI / 2 - 0.75, 1.3, rr, hh * 0.5 + hv); window.__mshow.setFx(false); window.__mshow.pose(n, t); window.__mshow.render(); }, [c.name, c.duration * f, r, h, hover]);
              await shot(`${e.key}_${c.name}_${fi}`);
            }
          }
        }
      }
    }
    // ---------------------------------------------------------------- M014 特效時間軸
    await page.evaluate(() => window.__mshow.load("M014b", "hq"));
    await page.evaluate(() => window.__mshow.setFx(true));
    const firstLast = (frames, pred) => {
      const on = frames.filter(pred);
      return on.length ? [on[0].t, on[on.length - 1].t] : [null, null];
    };
    const tlA = await page.evaluate(() => window.__mshow.fxTimeline("Attack"));
    const zoneA = firstLast(tlA.frames, (f) => f.keys.includes("gglow"));
    const chargeA = firstLast(tlA.frames, (f) => f.keys.includes("aura"));
    const impactA = firstLast(tlA.frames, (f) => f.keys.includes("shock") || f.keys.includes("blast"));
    run.results.m014_attack = { zone: zoneA, charge: chargeA, impact: impactA, duration: tlA.duration };
    check("M014_attack_telegraph", zoneA[0] !== null && near(zoneA[0], 0.15, 0.04) && near(zoneA[1], 1.35, 0.06), { zone: zoneA, want: [0.15, 1.35] });
    check("M014_attack_windup", chargeA[0] !== null && near(chargeA[0], 0.15, 0.04), { charge: chargeA });
    check("M014_attack_impact", impactA[0] !== null && near(impactA[0], 1.35, 0.04), { impact: impactA, want: 1.35 });
    const tlB = await page.evaluate(() => window.__mshow.fxTimeline("AttackCoreBlast"));
    const cone = firstLast(tlB.frames, (f) => f.keys.some((k) => k.startsWith("cone")));
    const jet = firstLast(tlB.frames, (f) => f.ps.includes("flameJet"));
    const core = firstLast(tlB.frames, (f) => f.keys.includes("aura"));
    const blasts = [];
    for (let i = 1; i < tlB.frames.length; i++) {
      // 命中地裂（池鍵 crack）：數量增加的那一格＝新的命中
      const a = tlB.counts[i - 1] ?? 0, b = tlB.counts[i] ?? 0;
      if (b > a) blasts.push(tlB.frames[i].t);
    }
    const ev = Object.fromEntries(tlB.events.filter((e) => !e.kind.includes(":")).map((e, i) => [`${e.kind}${e.kind === "hit" ? i : ""}`, e.t]));
    run.results.m014_coreblast = { cone, jet, core, blasts, events: tlB.events, duration: tlB.duration };
    check("M014b_coreblast_telegraph", cone[0] !== null && near(cone[0], 0.2, 0.04) && near(cone[1], 1.6, 0.06), { cone, want: [0.2, 1.6] });
    check("M014b_coreblast_charge", core[0] !== null && near(core[0], 0.2, 0.04) && core[1] <= 1.7, { core });
    check("M014b_coreblast_jet", jet[0] !== null && near(jet[0], 1.6, 0.04) && near(jet[1], 2.3, 0.08), { jet, want: [1.6, 2.3] });
    check("M014b_coreblast_hits", blasts.length >= 1 && near(blasts[0], 1.65, 0.04), { blasts, want: [1.65, 1.9, 2.15] });
    check("M014b_coreblast_events", tlB.events.some((e) => e.kind === "end"), tlB.events);
    // （areaBlast 數量由 fxTimeline 的 counts 提供）
    // 特效關鍵格截圖
    if (name === "chromium") {
      for (const [clip, times] of [["Attack", [0.1, 0.6, 1.0, 1.3, 1.37, 1.5, 2.0, 2.6]], ["AttackCoreBlast", [0.1, 0.8, 1.4, 1.62, 1.75, 2.0, 2.3, 2.9]]]) {
        await page.evaluate(([c]) => { window.__mshow.view(Math.PI / 2 - 0.9, 0.95, 18, 1.5); window.__mshow.setClip(c); }, [clip]);
        let tt = 0;
        for (const tm of times) {
          await page.evaluate(([dt]) => { let n = Math.round(dt * 60); while (n-- > 0) window.__mshow.step(1 / 60); window.__mshow.render(); }, [tm - tt]);
          tt = tm;
          await shot(`M014fx_${clip}_${tm.toFixed(2)}`);
        }
      }
    }
    // ---------------------------------------------------------------- 取消施放
    const cancel = await page.evaluate(() => window.__mshow.cancelTest(0.45));
    run.results.cancel = cancel;
    check("cancel_circles_fade", cancel.circlesBefore >= 1 && cancel.goneAfterS > 0 && cancel.goneAfterS <= 0.2 + 1 / 60 + 1e-6 && cancel.goneAfterS >= 0.15 - 1 / 60 - 1e-6, cancel);
    check("cancel_no_later_hits", cancel.hitsAfter === 0 && cancel.projectilesAfter === 0, cancel);
    await page.evaluate(() => window.__mshow.load("M014b", "hq"));
    await page.evaluate(() => window.__mshow.setFx(true));
    const bc = await page.evaluate(() => window.__mshow.bossCancelTest(0.8));
    run.results.bossCancel = bc;
    check("boss_cancel_cone_fade", bc.conesBefore >= 1 && bc.goneAfterS > 0 && bc.goneAfterS <= 0.2 + 1 / 60 + 1e-6, bc);
    check("boss_cancel_no_later_events", Array.isArray(bc.eventsAfterCancel) && bc.eventsAfterCancel.length === 0 && bc.jetSystemsAfter === 0, bc);
    // ---------------------------------------------------------------- 錯誤
    const errs = [...run.errors, ...(await page.evaluate(() => window.__mshow.errors))];
    check("no_page_errors", errs.length === 0, errs);
    check("no_failed_requests", failedReq.length === 0, failedReq);
  } catch (err) {
    check("exception", false, String(err?.stack ?? err));
    await shot("exception");
  }
  report.runs.push(run);
  await ctx.close();
  await browser.close();
  const n = Object.keys(run.checks).length, bad = Object.values(run.checks).filter((c) => !c.ok).length;
  console.log(`${name}: ${n - bad}/${n} checks passed`);
}
await server.close();
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 2));
console.log(`failures: ${failures}`);
process.exit(failures ? 1 : 0);
