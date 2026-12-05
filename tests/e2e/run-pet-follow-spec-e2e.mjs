// 寵物跟隨規格 E2E（Claude C，Stage 8.8-P2-R1 回歸修復）：在正式遊戲 ?play=starsprout 用真正的角色頭部位置檢查 A 的 PetFollower。
// 規格來源：src/pets/PetFollower.ts（Stage 7.1）
//   - 寵物在角色右側、稍微偏後；寵物外緣與頭部外緣的可見間距 15～25 cm（PET_GAP 0.2）
//   - 任何時候（轉身、衝刺）都不會比 15 cm 更靠近頭部外緣（PET_MIN_GAP）
//   - 寵物面向角色前方
//   - Stage 5.6 E2E：裝備後在頭部附近跟隨（≤ 0.8 m；原本就是在站著時量）
//   - 移動中：PetFollower 的「中心跟隨有延遲」是設計（指數平滑，約落後 速度／12），所以移動、轉身中只檢查
//     不靠近頭部 15 cm 以內與跟上角色；離頭部的最大距離只記錄（報告裡附上），不當門檻
// 檢查：靜止位置、移動同步、轉身、停止後的位置與面向。時間用遊戲時間（每格 min(dt, 0.1) 秒，與遊戲相同）。
// 用法：node tests/e2e/run-pet-follow-spec-e2e.mjs dist [chromium,webkit]
// CI 是無頭瀏覽器＋軟體繪圖，不代表 iPhone。
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "chromium,webkit").split(",");
const outDir = new URL("../../test-results/pet-follow-spec/", import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪圖，不代表 iPhone", runs: [] };
let failures = 0;

// 規格數值（從 A 的 PetFollower 規格抄過來；不放寬）
const GAP_MIN = 0.15;
const GAP_REST = [0.15, 0.25];
const NEAR_HEAD = 0.8;
const FACE_TOL = 0.15; // 停下後寵物面向與角色面向的差（弧度）
const SETTLE_S = 1.5; // 停下後站定的遊戲時間

const CASES = [
  { g: "male", source: "birdEgg", label: "male bird（飛翔）" },
  { g: "female", source: "seed", label: "female sprout（漂浮）" },
];

for (const name of browsers) {
  const browser = await pw[name].launch(name === "chromium" ? { args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } : {});
  for (const c of CASES) {
    const run = { browser: name, label: c.label, checks: {}, errors: [], results: {} };
    const check = (k, ok, detail) => {
      run.checks[k] = { ok: !!ok, detail };
      if (!ok) console.log(`  ✗ ${name} ${c.label} ${k} ${JSON.stringify(detail).slice(0, 600)}`);
    };
    const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, hasTouch: true });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => run.errors.push(`pageerror: ${e.message}`));
    try {
      await page.goto(server.url + "/__clear__", { waitUntil: "load" }).catch(() => {});
      await page.evaluate(() => localStorage.clear());
      await page.goto(server.url + `/?play=starsprout&g=${c.g}&lod=lite&quality=low&seed=7`, { waitUntil: "load" });
      const ready = await page
        .waitForFunction(() => window.__starwishPlay?.ready === true || document.querySelector(".boot-status.error"), null, { timeout: 180000 })
        .then(() => page.evaluate(() => window.__starwishPlay?.ready === true))
        .catch(() => false);
      check("啟動", ready, null);
      if (!ready) throw new Error("未啟動");
      // 裝備寵物（測試設定）：孵化 → 成長到第 1 階段 → 裝備
      const eq = await page.evaluate((src) => {
        const p = window.__starwishPlay.pet;
        p.give(src, 1);
        const id = p.hatch(src);
        p.timeWarp(40);
        p.equip(id);
        return { id, stage: p.list().find((x) => x.id === id)?.stage ?? null };
      }, c.source);
      run.results.equip = eq;

      // 依遊戲時間錄製一段：phase(move) → 每格記錄跟隨資料
      const record = (move, seconds) =>
        page.evaluate(
          ({ move, seconds }) =>
            new Promise((resolve) => {
              const api = window.__starwishPlay;
              api.setMove(move[0], move[1]);
              const out = [];
              let game = 0;
              let last = performance.now();
              const step = (now) => {
                game += Math.min((now - last) / 1000, 0.1);
                last = now;
                const pt = api.info().pets;
                const f = pt.follower;
                out.push({ t: game, gap: f.gap, dist: pt.followerDist, facing: f.facing, yaw: f.playerYaw, pos: f.pos, head: f.head, player: f.player, vis: pt.followerVisible });
                if (game >= seconds) resolve(out);
                else requestAnimationFrame(step);
              };
              requestAnimationFrame(step);
            }),
          { move, seconds },
        );
      const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
      // 寵物相對頭部：右側分量（side）、前方分量（ahead）
      const rel = (f) => {
        const vx = f.pos[0] - f.head[0], vz = f.pos[2] - f.head[2];
        return { side: vx * Math.cos(f.yaw) - vz * Math.sin(f.yaw), ahead: vx * Math.sin(f.yaw) + vz * Math.cos(f.yaw) };
      };
      const summary = (fr) => ({
        frames: fr.length,
        minGap: Math.min(...fr.map((f) => f.gap)),
        maxGap: Math.max(...fr.map((f) => f.gap)),
        maxDist: Math.max(...fr.map((f) => f.dist)),
      });

      // 1. 靜止：站著 3 秒後的位置與面向
      const idle = await record([0, 0], 3);
      const idleEnd = idle.at(-1);
      const r0 = rel(idleEnd);
      run.results.idle = { ...summary(idle), end: { gap: idleEnd.gap, ...r0, faceDiff: angDiff(idleEnd.facing, idleEnd.yaw) } };
      check("靜止：寵物可見", idleEnd.vis, null);
      check("靜止：在頭部附近（≤ 0.8 m）", idleEnd.dist <= NEAR_HEAD, { dist: idleEnd.dist });
      check("靜止：頭部外緣間距 15～25 cm", idleEnd.gap >= GAP_REST[0] && idleEnd.gap <= GAP_REST[1], run.results.idle.end);
      check("靜止：在角色右側、稍微偏後", r0.side > 0 && r0.ahead < 0, r0);
      check("靜止：寵物面向角色前方", angDiff(idleEnd.facing, idleEnd.yaw) < FACE_TOL, run.results.idle.end);

      // 2. 移動同步：往前跑 3 秒（5 m/s）
      const walk = await record([0, 1], 3);
      const ws = summary(walk);
      const late = walk.filter((f) => f.t >= 1);
      const a = late[0], b = late.at(-1);
      const petMove = Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2]);
      const playerMove = Math.hypot(b.player[0] - a.player[0], b.player[2] - a.player[2]);
      run.results.walk = { ...ws, petMove, playerMove, ratio: petMove / Math.max(1e-6, playerMove) };
      check("移動：任何一格都不比 15 cm 更靠近頭部外緣", ws.minGap >= GAP_MIN - 1e-3, ws);
      check("移動同步：寵物移動距離＝角色移動距離（±10%）", playerMove > 2 && Math.abs(petMove / playerMove - 1) <= 0.1, run.results.walk);
      check("移動：仍在角色右側", late.every((f) => rel(f).side > 0), late.map((f) => Math.round(rel(f).side * 1000) / 1000).slice(-5));

      // 3. 轉身：往回跑 3 秒（角色轉 180°）
      const turn = await record([0, -1], 3);
      const ts = summary(turn);
      const yawChange = angDiff(turn.at(-1).yaw, walk.at(-1).yaw);
      const turnLate = turn.filter((f) => f.t >= 1.5);
      run.results.turn = { ...ts, yawChange, endSide: rel(turn.at(-1)).side, endFaceDiff: angDiff(turn.at(-1).facing, turn.at(-1).yaw) };
      check("轉身：角色確實轉向（> 150°）", yawChange > (150 * Math.PI) / 180, { yawChange });
      check("轉身：任何一格都不比 15 cm 更靠近頭部外緣（不穿過頭）", ts.minGap >= GAP_MIN - 1e-3, ts);
      check("轉身後：繞到新方向的右側", turnLate.every((f) => rel(f).side > 0), turnLate.map((f) => Math.round(rel(f).side * 1000) / 1000).slice(-5));
      check("轉身後：寵物面向跟著轉", run.results.turn.endFaceDiff < 0.5, run.results.turn);

      // 4. 停止：放開移動 3 秒
      const stop = await record([0, 0], 3);
      const ss = summary(stop);
      const ok = (f) => f.gap >= GAP_REST[0] && f.gap <= GAP_REST[1] && rel(f).side > 0 && rel(f).ahead < 0;
      // 站定時間：之後每一格都在靜止規格內、而且水平速度 < 0.1 m/s（只剩上下漂浮與左右小擺動）
      let settleAt = null;
      for (let i = 1; i < stop.length; i++) {
        const rest = stop.slice(i);
        const still = rest.every((f, k) => {
          if (k === 0) return true;
          const p = rest[k - 1];
          const dt = Math.max(1e-3, f.t - p.t);
          return Math.hypot(f.pos[0] - p.pos[0], f.pos[2] - p.pos[2]) / dt < 0.1;
        });
        if (rest.every(ok) && still) {
          settleAt = stop[i].t;
          break;
        }
      }
      const se = stop.at(-1);
      run.results.stop = { ...ss, settleAt, end: { gap: se.gap, ...rel(se), faceDiff: angDiff(se.facing, se.yaw) } };
      check("停止：任何一格都不比 15 cm 更靠近頭部外緣", ss.minGap >= GAP_MIN - 1e-3, ss);
      check(`停止：${SETTLE_S} 秒內站定在右側稍後、間距 15～25 cm`, settleAt !== null && settleAt <= SETTLE_S, run.results.stop);
      check("停止：在頭部附近（≤ 0.8 m）", se.dist <= NEAR_HEAD, { dist: se.dist });
      check("停止：寵物面向角色前方", angDiff(se.facing, se.yaw) < FACE_TOL, run.results.stop.end);
      check("停止位置與靜止位置相同（間距差 < 2 cm）", Math.abs(se.gap - idleEnd.gap) < 0.02, { idle: idleEnd.gap, stop: se.gap });
    } catch (e) {
      run.errors.push(`exception: ${e.message}`);
    }
    await ctx.close();
    run.ok = run.errors.length === 0 && Object.values(run.checks).every((x) => x.ok);
    if (!run.ok) failures++;
    report.runs.push(run);
    console.log(`${run.ok ? "PASS" : "FAIL"}  ${name} / ${c.label}`);
    for (const [k, v] of Object.entries(run.checks)) console.log(`   ${v.ok ? "✓" : "✗"} ${k}`);
    for (const [k, v] of Object.entries(run.results)) console.log(`   · ${k}: ${JSON.stringify(v).slice(0, 700)}`);
    for (const e of run.errors) console.log(`   ! ${e}`);
  }
  await browser.close();
}
await server.close();
report.failures = failures;
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 2));
console.log(failures ? `\n${failures} 組失敗` : "\n全部通過");
process.exit(failures ? 1 : 0);
