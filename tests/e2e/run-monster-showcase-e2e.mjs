// 怪物展示測試頁 E2E（Claude C）：?lab=monsters 在 Chromium／WebKit 實際載入。
// 檢查：七隻（M014 正式＝V1.1；V1 保留為 M014v1）HQ／Lite 載入、動作名稱與長度、面數與關節數、每組動作的蒙皮最低點（穿地／懸浮）、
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
  M014: { joints: 16, tris: [18000, 8000] }, M014v1: { joints: 16, tris: [18000, 8000] },
  // 第 10 輪：星芽原野 M002～M007（已驗收版本；HQ／Lite 同面數、Lite 貼圖較小）、M011 V1.1（只改 Death）
  M002: { joints: 26, tris: [9756, 9756] }, M003: { joints: 19, tris: [9754, 9754] }, M004: { joints: 32, tris: [9737, 9737] },
  M005: { joints: 26, tris: [9794, 9794] }, M006: { joints: 26, tris: [9528, 9528] }, M007: { joints: 29, tris: [9463, 9463] },
  M011v11: { joints: 11, tris: [10000, 4500] },
};
// 星芽原野攻擊特效落點（monsterFx.ts FIELD_ATTACK_FX：reach／side；沒有目標時特效放在這裡）
const FIELD_FX = { M002: [0, 0.82, 0.55], M003: [0, 0.7, 0.52], M004: [0, 0.58, 0.5], M005: [0, 0.82, 0.5], M006: [0, 0.97, 0.55], M007: [0.34, 1.27, 1.05] };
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
    check("list", list.length === 15, list.map((e) => e.key));
    check("M014_official_V1_1", list.find((e) => e.key === "M014")?.version === "V1.1" && list.find((e) => e.key === "M014v1")?.version === "V1", list);
    const qualities = name === "chromium" ? ["hq", "lite"] : ["hq", "lite"];
    for (const e of list) {
      for (const q of qualities) {
        const k = `${e.key}_${q}`;
        const ok = await page.evaluate(([key, qq]) => window.__mshow.load(key, qq), [e.key, q]);
        const info = await page.evaluate(() => window.__mshow.info());
        const clips = await page.evaluate(() => window.__mshow.clips());
        const ex = await page.evaluate(() => window.__mshow.extras());
        const want = e.key === "M014" ? [...STD.slice(0, 4), "AttackCoreBlast", ...STD.slice(4)] : STD;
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
    await page.evaluate(() => window.__mshow.load("M014", "hq"));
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
    check("M014_coreblast_telegraph", cone[0] !== null && near(cone[0], 0.2, 0.04) && near(cone[1], 1.6, 0.06), { cone, want: [0.2, 1.6] });
    check("M014_coreblast_charge", core[0] !== null && near(core[0], 0.2, 0.04) && core[1] <= 1.7, { core });
    check("M014_coreblast_jet", jet[0] !== null && near(jet[0], 1.6, 0.04) && near(jet[1], 2.3, 0.08), { jet, want: [1.6, 2.3] });
    check("M014_coreblast_hits", blasts.length >= 1 && near(blasts[0], 1.65, 0.04), { blasts, want: [1.65, 1.9, 2.15] });
    check("M014_coreblast_events", tlB.events.some((e) => e.kind === "end"), tlB.events);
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
    await page.evaluate(() => window.__mshow.load("M014", "hq"));
    await page.evaluate(() => window.__mshow.setFx(true));
    const bc = await page.evaluate(() => window.__mshow.bossCancelTest(0.8));
    run.results.bossCancel = bc;
    check("boss_cancel_cone_fade", bc.conesBefore >= 1 && bc.goneAfterS > 0 && bc.goneAfterS <= 0.2 + 1 / 60 + 1e-6, bc);
    check("boss_cancel_no_later_events", Array.isArray(bc.eventsAfterCancel) && bc.eventsAfterCancel.length === 0 && bc.jetSystemsAfter === 0, bc);
    // ---------------------------------------------------------------- Stage 8.7：伺服器 boss 事件（D 的格式）→ 畫面
    await page.evaluate(() => window.__mshow.load("M014", "hq"));
    await page.evaluate(() => window.__mshow.setFx(true));
    const srv = (skill, o) => page.evaluate(([s, oo]) => window.__mshow.serverTimeline(s, oo), [skill, o]);
    const span = (tl, pred) => firstLast(tl.frames, pred);
    const rises = (tl) => { const r = []; for (let i = 1; i < tl.frames.length; i++) if (tl.frames[i].cracks > tl.frames[i - 1].cracks) r.push(tl.frames[i].t); return r; };
    const zoneOf = (tl, pred) => { for (const f of tl.frames) { const z = f.zones.find(pred); if (z) return { ...z, t: f.t }; } return null; };
    const isCircle = (z) => z.key === "circleBig", isCone = (z) => z.key.startsWith("cone");
    const T = 1 / 60 + 0.02;
    const sv = {};
    // S1 重拳（預設＝C 的建議值，倍率 1）
    const s1 = await srv("M014_Slam", {});
    const s1z = span(s1, (f) => f.zones.some(isCircle)), s1i = span(s1, (f) => f.keys.includes("shock") || f.keys.includes("blast"));
    const s1c = zoneOf(s1, isCircle);
    sv.slam = { zone: s1z, impact: s1i[0], circle: s1c, stats: s1.stats };
    check("srv_slam_telegraph_time", s1z[0] !== null && near(s1z[0], 0.15, T) && near(s1z[1], 1.35, 0.06), s1z);
    check("srv_slam_hit_time", s1i[0] !== null && near(s1i[0], 1.35, T), s1i);
    check("srv_slam_centre", s1c && near(s1c.pos[0], 0, 0.02) && near(s1c.pos[2], 0.83, 0.02), s1c);
    // S2 重拳：伺服器給的半徑 5.5 m、中心 1.2 m、Boss 朝向 30°
    const s2 = await srv("M014_Slam", { radius: 5.5, forward: 1.2, yawDeg: 30 });
    const s2c = zoneOf(s2, isCircle);
    sv.slamServerRadius = { circle: s2c, ratio: s2c && s1c ? s2c.baseScale / s1c.baseScale : null };
    check("srv_slam_server_radius", s2c && s1c && near(s2c.baseScale / s1c.baseScale, 5.5 / 4.1, 0.02), sv.slamServerRadius);
    check("srv_slam_server_centre", s2c && near(s2c.pos[0], Math.sin(Math.PI / 6) * 1.2, 0.02) && near(s2c.pos[2], Math.cos(Math.PI / 6) * 1.2, 0.02), s2c);
    // S3 重拳晚加入 0.6 s：預警立刻出現、到 1.35 結束；命中照樣在 1.35
    const s3 = await srv("M014_Slam", { ago: 0.6 });
    const s3z = span(s3, (f) => f.zones.some(isCircle)), s3i = span(s3, (f) => f.keys.includes("shock") || f.keys.includes("blast"));
    sv.slamLate = { zone: s3z, impact: s3i[0], anim0: s3.frames[0].anim, stats: s3.stats };
    check("srv_slam_late_join", s3z[0] !== null && near(s3z[0], 0.6, T) && near(s3z[1], 1.35, 0.06) && near(s3i[0] ?? -1, 1.35, T) && s3.stats.lateJoins === 1, sv.slamLate);
    check("srv_slam_late_anim", near(s3.frames[0].anim, 0.6, 0.02), s3.frames[0].anim);
    // S4 重拳晚加入 1.8 s（已命中）：不補畫預警與命中
    const s4 = await srv("M014_Slam", { ago: 1.8 });
    const s4z = span(s4, (f) => f.zones.some(isCircle)), s4i = span(s4, (f) => f.keys.includes("shock") || f.keys.includes("blast"));
    sv.slamAfterHit = { zone: s4z, impact: s4i, stats: s4.stats };
    check("srv_slam_after_hit_no_replay", s4z[0] === null && s4i[0] === null && s4.stats.skipped >= 2, sv.slamAfterHit);
    // S5 噴射（預設）
    const s5 = await srv("M014_CoreBlast", {});
    const s5c = span(s5, (f) => f.zones.some(isCone)), s5j = span(s5, (f) => f.ps.includes("flameJet")), s5h = rises(s5);
    sv.blast = { cone: s5c, jet: s5j, hits: s5h };
    check("srv_blast_telegraph", s5c[0] !== null && near(s5c[0], 0.2, T) && near(s5c[1], 1.6, 0.06), s5c);
    check("srv_blast_jet", s5j[0] !== null && near(s5j[0], 1.6, T) && near(s5j[1], 2.3, 0.08), s5j);
    check("srv_blast_hits", s5h.length === 3 && near(s5h[0], 1.65, T) && near(s5h[1], 1.9, T) && near(s5h[2], 2.15, T), s5h);
    // S6 噴射：伺服器的朝向 40°、半徑 7 m、全角 35°
    const s6 = await srv("M014_CoreBlast", { yawDeg: 40, radius: 7, angleDeg: 35 });
    const s6c = zoneOf(s6, isCone);
    const y40 = (40 * Math.PI) / 180;
    sv.blastServerShape = s6c;
    check("srv_blast_server_shape", s6c && s6c.key === "cone35" && near(s6c.rotY, y40, 0.002) && near(s6c.baseScale, 7, 0.01) &&
      near(s6c.pos[0], Math.sin(y40) * 1.24, 0.02) && near(s6c.pos[2], Math.cos(y40) * 1.24, 0.02), s6c);
    // S7 噴射：倍率 1.25（時間都跟著伺服器縮短；動作＝已過 × 1.25）
    const s7 = await srv("M014_CoreBlast", { rate: 1.25 });
    const s7c = span(s7, (f) => f.zones.some(isCone)), s7j = span(s7, (f) => f.ps.includes("flameJet")), s7h = rises(s7);
    const s7rel = s7.frames.find((f) => f.t >= 1.28);
    sv.blastRate = { cone: s7c, jet: s7j, hits: s7h, animAtRelease: s7rel?.anim };
    check("srv_blast_rate_times", s7c[0] !== null && near(s7c[0], 0.16, T) && near(s7c[1], 1.28, 0.06) && near(s7j[0] ?? -1, 1.28, T) &&
      s7h.length === 3 && near(s7h[0], 1.32, T) && near(s7h[1], 1.52, T) && near(s7h[2], 1.72, T), sv.blastRate);
    check("srv_blast_rate_anim", s7rel && near(s7rel.anim, 1.6, 0.04), s7rel?.anim);
    // S8 噴射晚加入 0.9 s：預警與蓄力光剩下的部分、三段命中都在
    const s8 = await srv("M014_CoreBlast", { ago: 0.9 });
    const s8c = span(s8, (f) => f.zones.some(isCone)), s8h = rises(s8);
    sv.blastLate = { cone: s8c, hits: s8h, anim0: s8.frames[0].anim, aura0: s8.frames[1]?.auras };
    check("srv_blast_late_join", s8c[0] !== null && near(s8c[0], 0.9, T) && near(s8c[1], 1.6, 0.06) && s8h.length === 3 && near(s8h[0], 1.65, T) && near(s8.frames[0].anim, 0.9, 0.02), sv.blastLate);
    // S9 噴射晚加入 1.95 s：預警不再出現；噴射剩下的部分；第 1 段（已過 0.30 s）不補，第 2 段（0.05 s）補、第 3 段照常
    const s9 = await srv("M014_CoreBlast", { ago: 1.95 });
    const s9c = span(s9, (f) => f.zones.some(isCone)), s9j = span(s9, (f) => f.ps.includes("flameJet")), s9h = rises(s9);
    sv.blastLate2 = { cone: s9c, jet: s9j, hits: s9h, stats: s9.stats };
    check("srv_blast_late_after_release", s9c[0] === null && s9j[0] !== null && near(s9j[0], 1.95, T) && s9h.length === 2 && near(s9h[0], 1.95, T) && near(s9h[1], 2.15, T), sv.blastLate2);
    // S10 重連：1.0 s 時完整同步又送了同一個 bc → 不重播
    const s10 = await srv("M014_CoreBlast", { resendAt: 1.0 });
    const s10h = rises(s10);
    sv.reconnect = { hits: s10h, sync: s10.sync, stats: s10.stats, maxAura: Math.max(...s10.frames.map((f) => f.auras)) };
    check("srv_reconnect_no_duplicate", s10.stats.casts === 1 && s10h.length === 3 && sv.reconnect.maxAura <= 1, sv.reconnect);
    // S10b 斷線重連：0.95 s 清單被清空（已淡出）、1.0 s 完整同步再送同一個 bc → 從剩下的時間重新顯示，命中不重複
    const s10b = await srv("M014_CoreBlast", { removeAt: 0.95, resendAt: 1.0 });
    const s10bh = rises(s10b);
    const s10bCone = s10b.frames.filter((f) => f.t > 1.05 && f.t < 1.55 && f.zones.some(isCone)).length;
    sv.reconnectGap = { hits: s10bh, coneFramesAfter: s10bCone, stats: s10b.stats, sync: s10b.sync };
    check("srv_reconnect_gap_resume", s10b.stats.casts === 2 && s10b.stats.lateJoins === 1 && s10bCone > 20 && s10bh.length === 3 && near(s10bh[0], 1.65, T), sv.reconnectGap);
    // S11 取消：0.8 s 時伺服器送 bcancel（清單拿掉）→ 0.18 s 淡出、之後沒有噴射與命中
    const s11 = await srv("M014_CoreBlast", { removeAt: 0.8 });
    const s11c = span(s11, (f) => f.zones.some(isCone)), s11j = span(s11, (f) => f.ps.includes("flameJet")), s11h = rises(s11);
    sv.cancel = { cone: s11c, jet: s11j, hits: s11h, stats: s11.stats, sync: s11.sync };
    check("srv_cancel_fade", s11c[1] !== null && s11c[1] - 0.8 > 0.1 && s11c[1] - 0.8 <= 0.2 + T && s11j[0] === null && s11h.length === 0 && s11.stats.cancels === 1, sv.cancel);
    run.results.serverSync = sv;
    if (name === "chromium") {
      for (const [skill, o, at, label] of [["M014_Slam", { radius: 5.5, yawDeg: 30 }, 1.0, "slam_r55_yaw30"], ["M014_CoreBlast", { yawDeg: 40, radius: 7, angleDeg: 35 }, 1.2, "blast_r7_a35_yaw40"],
        ["M014_CoreBlast", { yawDeg: 40, radius: 7, angleDeg: 35 }, 1.85, "blast_r7_a35_yaw40_jet"], ["M014_CoreBlast", { ago: 0.9 }, 1.0, "blast_latejoin_0.9"]]) {
        await page.evaluate(([s, oo, tt]) => { window.__mshow.view(Math.PI / 2 - 0.9, 0.95, 18, 1.5); const e = window.__mshow.serverCast(s, oo); let n = Math.round((tt - (oo.ago ?? 0)) * 60); while (n-- > 0) window.__mshow.step(1 / 60); window.__mshow.render(); return e; }, [skill, o, at]);
        await shot(`server_${label}`);
      }
    }
    // ---------------------------------------------------------------- 第 10 輪：M011 V1.1 Death、星芽原野攻擊特效落點與時間
    {
      const d1 = await page.evaluate(async () => { await window.__mshow.load("M011", "hq"); window.__mshow.pose("Death", 0); return window.__mshow.minY(); });
      const d2 = await page.evaluate(async () => { await window.__mshow.load("M011v11", "hq"); const a = []; for (const t of [0, 0.2, 0.4, 0.62, 1.0, 1.6]) { window.__mshow.pose("Death", t); a.push(Math.round(window.__mshow.minY() * 1000) / 1000); } return a; });
      run.results.m011Death = { v1Start: d1, v11: d2 };
      check("M011v11_death_starts_hovering", d2[0] >= 0.5 && d2[1] >= 0.5 && d2[3] < 0.05 && d2[5] >= -0.04, { v1Start: d1, v11: d2 });
      check("M011v1_death_start_on_floor_documented", d1 < 0.05, d1);
      const fieldFx = {};
      for (const [id, [sx, rz, ht]] of Object.entries(FIELD_FX)) {
        const r = await page.evaluate(async ([key, sx_, rz_, ht_]) => {
          await window.__mshow.load(key, "hq");
          window.__mshow.setFx(true);
          window.__mshow.setClip("Attack");
          const near_ = (m) => Math.abs(m.pos[0] - sx_) < 0.06 && Math.abs(m.pos[2] - rz_) < 0.06;
          let before = 0, after = 0, keys = [];
          const n = Math.round((ht_ + 0.05) * 60);
          for (let i = 1; i <= n; i++) {
            window.__mshow.step(1 / 60);
            const act = window.__mshow.fxDebug().mesh;
            if (i === Math.round((ht_ - 0.05) * 60)) before = act.filter(near_).length;
            if (i === n) { after = act.filter(near_).length; keys = act.filter(near_).map((m) => m.key); }
          }
          const weapon = key === "M007" ? window.__mshow.lowestFront("Attack", ht_) : null;
          return { before, after, keys, weapon };
        }, [id, sx, rz, ht]);
        fieldFx[id] = r;
        check(`${id}_attack_fx_at_hit`, r.before === 0 && r.after >= 1, r);
      }
      // 王冠重錘兔：錘子在命中時間真的在特效落點（驗證 glTF→Babylon 左右鏡像換算）
      const w = fieldFx.M007?.weapon;
      check("M007_hammer_at_fx_point", w && Math.abs(w[0] - 0.34) < 0.12 && Math.abs(w[2] - 1.27) < 0.12 && w[1] < 0.06, w);
      run.results.fieldAttackFx = fieldFx;
    }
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
