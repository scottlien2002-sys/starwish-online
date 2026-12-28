// 精英／Boss 的專屬招式（單機，?play=world；2026-12-28 第 14 輪）端對端測試：
// 新存檔 → 星芽原野 → 站在王冠重錘兔面前：第 3 次攻擊是「重錘震地」——地上的危險範圍、放慢的動作、
//   (1) 站在圓內不動 → 命中，扣生命上限的 25%；(2) 下一次震地開始後移到圓外 → 沒有受傷。
// 移動用測試指令直接換位置（CI 軟體繪製約 1～6 FPS，「用搖桿來不來得及走出去」要等 iPhone 實機；規則層的單元測試有算反應時間）。
// 等待上限用遊戲時間（CI 的 WebKit 遊戲時鐘比真實時間慢很多）。CI 軟體繪製（Chromium＋WebKit iPhone 尺寸模擬），不是 iPhone 實機。
// 用法：node tests/e2e/run-boss-skill-e2e.mjs dist chromium,webkit [輸出資料夾]
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";
import { FIELD_MONSTER_SKILLS, planSkillCast, skillDamage, skillForAttack } from "../../src/monsters/skills/monsterSkills.ts";
import { MONSTER_DEFINITIONS } from "../../src/config/monsters.ts";
import { baseStatsForLevel, combatTuningFromStats } from "../../src/game/fieldRules.ts";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "chromium").split(",");
const outDir = (process.argv[4] ?? new URL("../../test-results/boss-skill-e2e/", import.meta.url).pathname).replace(/\/?$/, "/");
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪製（不是 iPhone 實機）；數值是製作端的測試設定", runs: [] };
let failures = 0;
const BOSS = MONSTER_DEFINITIONS.find((m) => m.monsterId === "crown_hammer_rabbit");
const QUAKE = skillForAttack(FIELD_MONSTER_SKILLS, "crown_hammer_rabbit", 3);
const PLAN = planSkillCast(QUAKE, { x: 0, z: 0 }, 0);

for (const engine of browsers) {
  const run = { browser: engine, checks: {}, errors: [], screenshots: [], results: {} };
  const check = (k, ok, detail) => (run.checks[k] = { ok: !!ok, detail });
  let browser;
  try {
    browser = await pw[engine].launch();
  } catch (e) {
    run.errors.push(`無法啟動瀏覽器：${e.message}`);
    report.runs.push(run);
    failures++;
    continue;
  }
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => run.errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && run.errors.push(`console: ${m.text().slice(0, 300)}`));
  const shot = async (label) => {
    const f = `${engine}_${label}.png`;
    await page.screenshot({ path: outDir + f }).catch(() => {});
    run.screenshots.push(f);
  };
  const V = (fn, arg) => page.evaluate(fn, arg);
  const waitVillage = () => page.waitForFunction(() => window.__starwishWorld?.ready === true && !!window.__starwishWorld.info().interact, null, { timeout: 240000 });
  const waitField = () => page.waitForFunction(() => window.__starwishPlay?.ready === true && !!window.__starwishPlay.world && window.__starwishPlay.info().gameTime > 0.5, null, { timeout: 240000 });
  try {
    await page.goto(`${server.url}/?play=world&newgame=1&g=male&seed=33`, { waitUntil: "load" });
    await waitVillage();
    const nav = page.waitForNavigation({ timeout: 120000 }).catch(() => null);
    await V(() => window.__starwishWorld.toField());
    await nav;
    await waitField();
    const s0 = await V(() => {
      const api = window.__starwishPlay;
      const i = api.info();
      return { casts: api.world.skillCasts(), boss: i.monsters.filter((m) => m.kind === "crown_hammer_rabbit").map((m) => ({ id: m.id, x: m.x, z: m.z, hp: m.hp, state: m.state })), maxHp: i.maxHp, level: api.world.info().level };
    });
    run.results.start = s0;
    check("原野有王冠重錘兔 1 隻；單機世界模式的專屬招式是開著的、還沒有施放", s0.boss.length === 1 && s0.casts?.enabled === true && s0.casts.stats.casts === 0 && s0.casts.active.length === 0, s0);
    // 提示文字、危險範圍出現過記在頁面裡
    await V(() => {
      const rec = (window.__e2eBoss = { toasts: [] });
      const t = document.querySelector(".hud-toast");
      if (t) new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) if (n.textContent) rec.toasts.push(n.textContent); }).observe(t, { childList: true });
    });
    // 站在 Boss 面前等牠打：普通攻擊之間把生命補滿（這裡只測招式）；招式一開始就不再補，量這一下扣多少。
    // mode＝"stay"：站著不動；"leave"：看到施放後移到圓外（圓心往外 半徑＋2 m）。回傳這一次施放的完整記錄。
    const oneCast = (mode) =>
      V(
        ({ mode, limitGameS }) =>
          new Promise((res) => {
            const api = window.__starwishPlay;
            const w = api.world;
            const t0 = performance.now();
            const g0 = api.info().gameTime;
            const c0 = w.skillCasts().stats;
            const out = { mode, seen: null, during: [], moved: null, hpAtCast: null, hpAfter: null, maxHp: null, attacksBefore: null, bossAttacks: null, end: null, gameSec: 0, wallSec: 0, fx: null, last: null, stats: null, normalHits: 0 };
            let placed = false;
            const step = () => {
              try {
                const i = api.info();
                const sc = w.skillCasts();
                const boss = i.monsters.find((m) => m.kind === "crown_hammer_rabbit");
                out.maxHp = i.maxHp;
                if (!boss || boss.hp <= 0) { out.end = "no_boss"; return done(); }
                const act = sc.active.find((a) => a.monster === boss.id) ?? null;
                if (!out.seen) {
                  // 還沒輪到招式：站在 Boss 前方 2 m（牠會轉過來面對玩家）、生命補滿
                  if (!placed || Math.hypot(boss.x - i.pos[0], boss.z - i.pos[2]) > 2.6) { api.teleport(boss.x, boss.z + 2.0); placed = true; }
                  if (i.hp < i.maxHp) { out.normalHits++; w.setHp(i.maxHp); }
                  if (act) {
                    out.seen = { ...act, bossAt: [boss.x, boss.z], playerAt: [i.pos[0], i.pos[2]], bossState: boss.state, attacks: boss.attacks, rig: boss.rig ? { clip: boss.rig.clip, ratio: boss.rig.ratio } : null, fx: sc.fx };
                    out.hpAtCast = api.info().hp;
                    out.attacksBefore = boss.attacks?.started ?? null;
                    if (mode === "leave") {
                      const dx = i.pos[0] - act.centre[0], dz = i.pos[2] - act.centre[1];
                      const d = Math.hypot(dx, dz) || 1;
                      const to = [act.centre[0] + (dx / d) * (act.radius + 2), act.centre[1] + (dz / d) * (act.radius + 2)];
                      api.teleport(to[0], to[1]);
                      out.moved = { to, distFromCentre: act.radius + 2 };
                    }
                  }
                } else if (act) {
                  if (out.during.length < 12) out.during.push({ elapsed: act.elapsed, hitInS: act.hitInS, inside: act.inside, hp: i.hp, bossState: boss.state, ratio: boss.rig?.ratio ?? null });
                } else if (sc.stats.hits + sc.stats.dodged + sc.stats.cancelled > c0.hits + c0.dodged + c0.cancelled) {
                  out.hpAfter = i.hp;
                  out.last = sc.stats.last;
                  out.stats = sc.stats;
                  out.fx = sc.fx;
                  out.bossAttacks = boss.attacks;
                  out.end = "resolved";
                  return done();
                }
                if (i.gameTime - g0 > limitGameS || performance.now() - t0 > 900000) { out.end = "timeout"; out.stats = sc.stats; return done(); }
                setTimeout(step, 60);
              } catch (e) {
                out.end = "error:" + String(e).slice(0, 200);
                done();
              }
            };
            const done = () => {
              out.gameSec = Math.round((api.info().gameTime - g0) * 10) / 10;
              out.wallSec = Math.round((performance.now() - t0) / 1000);
              out.toasts = [...(window.__e2eBoss?.toasts ?? [])];
              res(out);
            };
            step();
          }),
        { mode, limitGameS: 40 },
      );
    // ---------- 1. 站著不動 ----------
    const a = await oneCast("stay");
    await shot("01_quake_hit");
    run.results.stay = a;
    // 預期的傷害：規則層的公式（生命上限 25% 與 Boss 攻擊 ×2×防禦減傷 取大的）。新角色沒有裝備 → 防禦減傷用等級的基礎能力算
    const tune = combatTuningFromStats(baseStatsForLevel(s0.level ?? 1));
    const pctFloor = Math.ceil((a.maxHp ?? 0) * QUAKE.damage.pctMaxHp);
    const dmg = skillDamage(QUAKE, BOSS.attack, a.maxHp ?? 0, tune.damageTakenMul);
    const normal = Math.max(1, Math.floor(BOSS.attack * tune.damageTakenMul));
    check(
      "重錘震地：第 3 次攻擊開始時出現（危險範圍在 Boss 前方 1.27 m、半徑 3 m，開始時鎖定）；玩家站在圓內；畫面提示要離開紅色範圍",
      a.end === "resolved" && a.seen?.skill === "crown_hammer_quake" && a.seen.attackId === 3 && a.seen.radius === PLAN.radiusM && a.seen.rate === QUAKE.rate && a.seen.inside === true && Math.abs(Math.hypot(a.seen.centre[0] - a.seen.bossAt[0], a.seen.centre[1] - a.seen.bossAt[1]) - QUAKE.forwardM) < 0.05 && a.toasts.some((t) => t.includes("重錘震地") && t.includes("紅色範圍")),
      { seen: a.seen, end: a.end, gameSec: a.gameSec, wallSec: a.wallSec, toasts: a.toasts.slice(-5) },
    );
    check(
      "重錘震地：站在圓內不動 → 被打中，傷害＝規則算出來的值（生命上限 25% 與 攻擊 ×2 取大的；比普通攻擊痛、至少是生命上限的 25%）；提示被打中；危險範圍的特效有播",
      a.last?.result === "hit" && a.last.skill === "crown_hammer_quake" && tune.maxHp === a.maxHp && a.hpAtCast === a.maxHp && a.last.damage === dmg && dmg >= pctFloor && dmg > normal && a.hpAfter === a.maxHp - dmg && a.stats?.hits === 1 && a.stats.casts === 1 && a.toasts.some((t) => t.includes("被重錘震地打中")) && (a.fx?.casts ?? 0) >= 1,
      { last: a.last, hp: [a.hpAtCast, a.hpAfter, a.maxHp], expected: dmg, pctFloor, normal, level: s0.level, stats: a.stats, fx: a.fx, during: a.during.slice(0, 4), normalHits: a.normalHits },
    );
    // 放慢：施放中怪物的攻擊動作播放倍率是 0.7（有讀到才判定；畫面外或距離分級可能讀不到）
    const ratios = a.during.map((d) => d.ratio).filter((r) => r !== null);
    if (ratios.length) check("重錘震地：施放中 Boss 的攻擊動作放慢（播放倍率 0.7）", ratios.every((r) => Math.abs(r - QUAKE.rate) < 0.01), ratios);
    else run.results.ratioUnverified = "施放中沒有讀到動作的播放倍率 → 沒有驗證（單元測試有檢查攻擊狀態的長度）";
    await V(() => window.__starwishPlay.world.setHp(window.__starwishPlay.info().maxHp));
    // ---------- 2. 下一次震地：移到圓外 ----------
    const b = await oneCast("leave");
    await shot("02_quake_dodged");
    run.results.leave = b;
    check(
      "重錘震地：下一次（第 6 次攻擊）開始後移到圓外 → 沒有受傷、記為閃開；提示「閃開了重錘震地」",
      b.end === "resolved" && b.seen?.attackId === 6 && b.last?.result === "dodged" && b.last.damage === 0 && b.hpAfter === b.hpAtCast && b.stats?.dodged === 1 && b.stats.hits === 1 && b.stats.casts === 2 && b.during.every((d) => d.inside === false) && b.toasts.some((t) => t.includes("閃開了重錘震地")),
      { seen: b.seen, moved: b.moved, last: b.last, hp: [b.hpAtCast, b.hpAfter], stats: b.stats, during: b.during.slice(0, 4), end: b.end, gameSec: b.gameSec, wallSec: b.wallSec },
    );
    check("過程中沒有頁面錯誤", run.errors.length === 0, run.errors.slice(0, 5));
  } catch (err) {
    run.errors.push(`例外：${err.stack ?? err.message}`);
    await shot("error");
  }
  await browser.close();
  run.ok = run.errors.length === 0 && Object.values(run.checks).every((c) => c.ok);
  if (!run.ok) failures++;
  report.runs.push(run);
  for (const [k, c] of Object.entries(run.checks)) console.log(`${c.ok ? "✓" : "✗"} [${engine}] ${k}${c.ok ? "" : `  ${JSON.stringify(c.detail).slice(0, 1800)}`}`);
  for (const e of run.errors) console.log(`  ! [${engine}] ${e}`);
}
report.finishedAt = new Date().toISOString();
report.ok = failures === 0;
writeFileSync(outDir + "report.json", JSON.stringify(report, null, 2));
await server.close();
console.log(report.ok ? "Boss 招式 E2E：全部通過" : `Boss 招式 E2E：${failures} 組不合格`);
process.exit(report.ok ? 0 : 1);
