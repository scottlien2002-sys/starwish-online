// 職業特效辨識度＋多人同時施放 E2E（Claude C 第 10 輪）：?lab=classfx 在 Chromium／WebKit 實際載入。
// 檢查：
//   1. 辨識度：六職業各 3 個展示草稿技能，量畫面上特效的主色相；六個職業的色相彼此要分得開（且招牌特效不同，見單元測試）
//   2. 單一技能的手機負擔：同時特效數、粒子數（低／中畫質）
//   3. 多人：1 位自己＋11 位其他玩家連續施放 8 秒：同時特效、粒子不超過上限；其他玩家特效被限制；畫面中央被其他玩家特效蓋住的比例
//   4. 重複事件：同一個施放（castKey）重送不重播
//   5. 資源：全部播完、移除玩家後，網格／材質／貼圖／粒子／節點回到起始值；重複建立／釋放 3 次不累積
// CI 沒有 GPU（軟體繪圖），耗時數字只做相對比較，不代表 iPhone。
// 用法：node tests/e2e/run-classfx-e2e.mjs dist [chromium,webkit]
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "chromium,webkit").split(",");
const outDir = new URL("../../test-results/classfx/", import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪圖，不代表 iPhone", runs: [] };
let failures = 0;
const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

for (const name of browsers) {
  const browser = await pw[name].launch({ args: name === "chromium" ? ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : [] });
  const run = { browser: name, checks: {}, errors: [], results: {} };
  const check = (k, ok, detail) => {
    run.checks[k] = { ok: !!ok, detail };
    if (!ok) { failures++; console.log(`  ✗ ${k} ${JSON.stringify(detail).slice(0, 500)}`); }
  };
  const ctx = await browser.newContext({ viewport: { width: 900, height: 560 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => run.errors.push(`pageerror: ${e.message}`));
  const failedReq = [];
  page.on("requestfailed", (r) => !/favicon/.test(r.url()) && failedReq.push(`${r.failure()?.errorText ?? "failed"} ${r.url()}`));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && run.errors.push(`console: ${m.text()}`));
  const shot = (l) => page.screenshot({ path: `${outDir}${name}_${l}.png` }).catch(() => {});
  try {
    await page.goto(`${server.url}/?lab=classfx&manual=1&mute=1&tier=medium`, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__cfx?.ready === true, null, { timeout: 120000 });
    await page.evaluate(() => window.__cfx.showUi(false));
    const classes = await page.evaluate(() => window.__cfx.classes);
    const skills = await page.evaluate(() => window.__cfx.skills);
    check("six_classes_18_skills", classes.length === 6 && skills.length === 18, { classes: classes.map((c) => c.id), skills: skills.length });
    check("skills_marked_tbd", skills.every((s) => s.tbd.includes("weaponLook")), skills.map((s) => [s.id, s.tbd]));

    // 1. 辨識度（中畫質）
    const ident = {};
    for (const c of classes) ident[c.id] = await page.evaluate((id) => window.__cfx.identity(id), c.id);
    run.results.identity = ident;
    const hue = {};
    for (const [id, r] of Object.entries(ident)) {
      // 職業色相＝三個技能（有顏色的）色相的平均（圓形平均）
      let x = 0, y = 0;
      for (const s of r.skills) if (s.hueDeg !== null) { x += Math.cos((s.hueDeg * Math.PI) / 180) * s.chroma; y += Math.sin((s.hueDeg * Math.PI) / 180) * s.chroma; }
      hue[id] = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
      check(`${id}_visible`, r.skills.every((s) => s.peakCoverage > 0.002), r.skills.map((s) => [s.skill, s.peakCoverage]));
    }
    run.results.classHue = hue;
    // 職業平均顏色（灰色背景上特效像素的平均 RGB）：任兩個職業的距離 ≥ 20（0～441）
    const mean = {};
    for (const [id, r] of Object.entries(ident)) {
      const ms = r.skills.map((s) => s.mean).filter(Boolean);
      mean[id] = ms.length ? [0, 1, 2].map((k) => Math.round(ms.reduce((a, m) => a + m[k], 0) / ms.length)) : null;
    }
    run.results.classMeanRgb = mean;
    const ids = Object.keys(mean);
    let minPair = null;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = mean[ids[i]], b = mean[ids[j]];
      const d = a && b ? Math.round(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])) : 0;
      if (!minPair || d < minPair.d) minPair = { a: ids[i], b: ids[j], d, hueA: hue[ids[i]], hueB: hue[ids[j]], hueDiff: hueDist(hue[ids[i]], hue[ids[j]]) };
    }
    run.results.closestPair = minPair;
    check("class_colours_distinct", minPair && minPair.d >= 20, { mean, hue, minPair });

    // 2. 單一技能負擔（中畫質；低畫質另外量）
    const perSkill = Object.values(ident).flatMap((r) => r.skills);
    const maxA = Math.max(...perSkill.map((s) => s.maxActive)), maxP = Math.max(...perSkill.map((s) => s.maxParticles));
    run.results.singleSkillPeak = { maxActive: maxA, maxParticles: maxP };
    check("single_skill_within_medium_budget", maxA <= 32 && maxP <= 1200, run.results.singleSkillPeak);

    // 3＋4. 多人壓力（中、低畫質）
    const KEYS = ["meshes", "materials", "textures", "particles", "transforms"];
    for (const t of ["medium", "low"]) {
      const r = await page.evaluate((tt) => window.__cfx.stress({ others: 11, seconds: 8, dupEvery: 3, t: tt }), t);
      // 再跑兩次同樣的壓力：物件池在第一次就長到需要的大小，之後結束時的資源數不能再增加（沒有殘留、沒有累積）
      const r2 = await page.evaluate((tt) => window.__cfx.stress({ others: 11, seconds: 8, dupEvery: 3, t: tt }), t);
      const r3 = await page.evaluate((tt) => window.__cfx.stress({ others: 11, seconds: 8, dupEvery: 3, t: tt }), t);
      run.results[`stress_${t}`] = r;
      run.results[`stress_${t}_repeat`] = { second: { after: r2.after, settled: r2.settled }, third: { after: r3.after, settled: r3.settled } };
      check(`stress_${t}_caps`, r.overCap === 0 && r.maxActive <= r.caps.maxActiveEffects && r.maxParticles <= r.caps.maxParticlesTotal, r);
      check(`stress_${t}_remote_limited`, r.budget.denied + r.budget.scaled > 0, r.budget);
      check(`stress_${t}_dedupe`, r.dupSent > 0 && r.dupSkipped === r.dupSent, { dupSent: r.dupSent, dupSkipped: r.dupSkipped });
      // 遮擋（最壞情況：11 位其他玩家同一刻施放，目標在畫面中央）：
      //   強烈遮蓋（顏色變化很大、幾乎看不到底下）≤ 25%；其他玩家特效 60% 透明度要比不透明時少
      check(`stress_${t}_occlusion`, r.strongCenterOthersOnlyMax <= 0.25 && r.coverageCenterOthersOnlyMax <= 0.6, { othersOnly: r.coverageCenterOthersOnlyMax, strong: r.strongCenterOthersOnlyMax, opaque: r.opaqueCompare, all: r.coverageCenterAllMax });
      check(`stress_${t}_remote_alpha_helps`, r.strongCenterOthersOnlyMax <= r.opaqueCompare.strong, { alpha06: r.strongCenterOthersOnlyMax, alpha1: r.opaqueCompare.strong });
      check(`stress_${t}_released`, [r, r2, r3].every((x) => x.settled.active === 0 && x.settled.projectiles === 0 && x.settled.playing === 0 && x.settled.particlesLive === 0), { s1: r.settled, s2: r2.settled, s3: r3.settled });
      // 物件池上限：第三次比第一次多的物件 ≤ 6（池子補到同時最多的數量就停；殘留會每次都增加）
      check(`stress_${t}_no_growth`, KEYS.every((k) => r3.after[k] - r.after[k] <= 6 && r3.after[k] - r2.after[k] <= 3), { first: r.after, second: r2.after, third: r3.after });
    }
    // 5. 進出 3 次不累積
    const life = await page.evaluate(() => window.__cfx.lifecycle(3));
    run.results.lifecycle = life;
    const same = (k) => life.every((x) => x[k] === life[0][k]);
    check("lifecycle_no_growth", ["meshes", "materials", "textures", "particles", "transforms"].every(same), life);

    // 截圖（Chromium）：每個職業 1 個招牌技能的高峰格
    if (name === "chromium") {
      await page.evaluate(() => window.__cfx.setTier("high"));
      for (const [id, at] of [["sc_sword_charge", 1.05], ["sc_knight_guard", 0.8], ["sc_smith_slam", 1.05], ["sc_mage_nova", 1.0], ["sc_priest_heal", 0.8], ["sc_clown_prop", 1.0]]) {
        await page.evaluate(([i, a]) => { window.__cfx.view(Math.PI / 2 - 0.55, 1.05, 9); window.__cfx.castShot(i, a); }, [id, at]);
        await shot(id);
      }
    }
    const errs = [...run.errors, ...(await page.evaluate(() => window.__cfx.errors))];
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
