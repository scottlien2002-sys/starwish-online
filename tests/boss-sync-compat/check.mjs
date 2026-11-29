#!/usr/bin/env node
/**
 * Stage 8.7 配合（Claude C）：C 的 Boss 畫面同步 vs Claude D 的伺服器事件規格（只讀 D 的分支，不修改）。
 *
 * 取出 D 的 multiplayer/shared/{protocol,bossGeometry}.ts、multiplayer/server/junkyard/{bossDirector,junkyardTest}.ts，
 * 用 D 的 BossDirector 真的產生 boss 事件（兩招 × 多組原點、朝向、倍率），再交給 C 的 decodeBossEvent／planBossCast／remainingPlan／castContains：
 *   1. 欄位與換算：中心／頂點、半徑、角度、朝向、倍率、預警時間、命中時間、結束時間
 *   2. 命中時間：C 畫命中的時間 vs D 伺服器 due() 結算的時間（30 Hz tick）
 *   3. 範圍：C 的 castContains vs D 的 bossContains（每次 300 點；只允許公分換算造成的邊界差）
 *   4. 晚加入：任一已過時間，伺服器還沒結算的命中，C 一定會畫；C 多畫的只在晚到寬限內
 *   5. 取消／結束事件的欄位
 *   6. 技能清單：D 的 BOSS_SKILLS 與 C 的 BOSS_SERVER_SKILLS 一致（形狀、動作）
 *
 * 用法：node tests/boss-sync-compat/check.mjs [D 的 ref]   結束碼：0 一致、1 不一致、2 找不到 D 的分支（SKIP，不算通過）
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const [dRef = "origin/integration/multiplayer-stage8-7", outFile] = process.argv.slice(2);
const git = (...a) => execFileSync("git", a, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
let dSha = null;
try { dSha = git("rev-parse", "--short", dRef).toString().trim(); } catch { /* */ }
if (!dSha) { console.log(`SKIP 找不到 D 的分支 ${dRef}（不算通過）`); process.exit(2); }

const dir = mkdtempSync(join(tmpdir(), "d-boss-"));
// D 的 multiplayer/shared 與 multiplayer/server（只取出到暫存資料夾，不碰 C 的工作目錄）
writeFileSync(join(dir, "d.tar"), git("archive", "--format=tar", dRef, "multiplayer/shared", "multiplayer/server"));
execFileSync("tar", ["-xf", "d.tar"], { cwd: dir });
const D = await import(pathToFileURL(join(dir, "multiplayer/server/junkyard/bossDirector.ts")).href);
const C = await import(pathToFileURL(join(root, "src/combat-vfx/core/bossSync.ts")).href);

const errs = [];
let checks = 0;
const ok = (what, cond, info) => { checks++; if (!cond) errs.push(`${what} ${info !== undefined ? JSON.stringify(info) : ""}`); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

// 6. 技能清單
for (const id of Object.keys(D.BOSS_SKILLS)) {
  const c = C.BOSS_SERVER_SKILLS[id];
  ok(`技能 ${id} C 有對應`, !!c);
  if (c) ok(`技能 ${id} 形狀`, c.shape === D.BOSS_SKILLS[id].shape, { C: c.shape, D: D.BOSS_SKILLS[id].shape });
}
ok("技能數量", Object.keys(C.BOSS_SERVER_SKILLS).length === Object.keys(D.BOSS_SKILLS).length);

const stats = { casts: 0, points: 0, edgeDiff: 0, lateCases: 0, hitTicks: 0, maxHitErrMs: 0 };
const samples = [];
const TICK = 1 / 30;
for (const skill of ["M014_Slam", "M014_CoreBlast"]) {
  for (const rate of [1, 1.25, 0.8]) {
    for (let n = 0; n < 12; n++) {
      const dir = new D.BossDirector();
      const origin = { x: (rnd() - 0.5) * 60, z: (rnd() - 0.5) * 60 };
      const yaw = (rnd() - 0.5) * 2 * Math.PI;
      const startS = 100 + rnd() * 50;
      const startMs = Math.round(1_700_000_000_000 + rnd() * 1e6);
      const c = dir.start(14, 1, origin, yaw, rate, startS, startMs, skill);
      const ev = JSON.parse(JSON.stringify(c.startEvent)); // 經過 JSON（網路上就是這樣）
      stats.casts++;
      const tag = `${skill} r${rate} #${n}`;
      // 1. 欄位與換算
      const cast = C.decodeBossEvent(ev, startMs);
      ok(`${tag} 技能`, cast.skill === skill);
      ok(`${tag} 形狀`, cast.shape === c.def.shape);
      ok(`${tag} 中心`, near(cast.centre.x, c.centre.x, 0.0051) && near(cast.centre.z, c.centre.z, 0.0051), { C: cast.centre, D: c.centre });
      ok(`${tag} 半徑`, near(cast.radius, c.def.radiusM, 0.0051));
      if (c.def.shape === "cone") ok(`${tag} 角度`, cast.angleDeg === c.def.angleDeg);
      ok(`${tag} 朝向`, Math.abs(Math.atan2(Math.sin(cast.yaw - c.yaw), Math.cos(cast.yaw - c.yaw))) <= 0.0006, { C: cast.yaw, D: c.yaw });
      ok(`${tag} 倍率`, near(cast.rate, c.rate, 0.0006));
      ok(`${tag} 預警`, near(cast.telegraph.fromS, c.def.telegraph.from / c.rate, 0.0006) && near(cast.telegraph.untilS, c.def.telegraph.until / c.rate, 0.0006), cast.telegraph);
      ok(`${tag} 命中數`, cast.hitTimesS.length === c.def.hits.length);
      ok(`${tag} 結束`, near(cast.durationS, c.def.duration / c.rate, 0.0006));
      // 2. 命中時間：C 的計畫 vs D 的 due()
      const plan = C.planBossCast(cast);
      const pTel = plan.find((e) => e.kind === "telegraph");
      ok(`${tag} 計畫預警`, pTel && pTel.at === cast.telegraph.fromS && pTel.until === cast.telegraph.untilS);
      if (c.def.shape === "cone") ok(`${tag} 噴射＝預警結束`, plan.find((e) => e.kind === "release")?.at === cast.telegraph.untilS);
      const cHits = plan.filter((e) => e.kind === "hit").map((e) => e.at);
      const serverHits = [];
      for (let t = startS; t <= startS + c.def.duration / c.rate + 0.2; t += TICK) for (const [, i] of dir.due(t)) serverHits[i] = t - startS;
      ok(`${tag} 伺服器命中段數`, serverHits.length === cHits.length, { serverHits, cHits });
      cHits.forEach((h, i) => {
        const e = Math.abs((serverHits[i] ?? 99) - h);
        stats.hitTicks++;
        stats.maxHitErrMs = Math.max(stats.maxHitErrMs, Math.round(e * 1000));
        ok(`${tag} 第 ${i + 1} 段命中時間`, e <= TICK + 0.001, { C: h, D: serverHits[i] });
      });
      // 3. 範圍
      const body = 0.4;
      for (let k = 0; k < 300; k++) {
        const reach = c.def.radiusM + 3;
        const p = { x: c.centre.x + (rnd() * 2 - 1) * reach, z: c.centre.z + (rnd() * 2 - 1) * reach };
        const cIn = C.castContains(cast, p, c.def.shape === "circle" ? body : 0);
        const dIn = D.bossContains(c, p, c.def.shape === "circle" ? body : 0);
        stats.points++;
        if (cIn !== dIn) {
          // 公分換算造成的邊界差：離邊界 2 cm 內才允許
          const d = Math.hypot(p.x - c.centre.x, p.z - c.centre.z);
          const edgeR = Math.abs(d - (c.def.radiusM + (c.def.shape === "circle" ? body : 0)));
          let edgeA = 99;
          if (c.def.shape === "cone") {
            const ang = Math.atan2(p.x - c.centre.x, p.z - c.centre.z) - c.yaw;
            edgeA = Math.abs(Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang))) - (c.def.angleDeg * Math.PI) / 360) * d;
          }
          stats.edgeDiff++;
          ok(`${tag} 範圍點 ${k}`, Math.min(edgeR, edgeA) <= 0.02, { p, cIn, dIn, edgeR, edgeA });
        }
      }
      // 4. 晚加入：已過 ago 秒
      for (let k = 0; k < 6; k++) {
        const ago = rnd() * (c.def.duration / c.rate);
        const d2 = new D.BossDirector();
        const c2 = d2.start(14, 1, origin, yaw, rate, startS, startMs, skill);
        const doneIdx = new Set();
        for (let t = startS; t <= startS + ago; t += TICK) for (const [, i] of d2.due(t)) doneIdx.add(i);
        const late = C.decodeBossEvent(JSON.parse(JSON.stringify(c2.startEvent)), startMs + ago * 1000);
        ok(`${tag} 晚加入已過時間`, near(late.startedAgoS, ago, 0.0011));
        const rem = C.remainingPlan(C.planBossCast(late), late.startedAgoS);
        const remHits = new Set(rem.filter((e) => e.kind === "hit").map((e) => e.index));
        for (let i = 0; i < c2.def.hits.length; i++) {
          if (!doneIdx.has(i)) ok(`${tag} 晚加入 ago=${ago.toFixed(2)} 第 ${i + 1} 段還沒結算 → C 要畫`, remHits.has(i));
          else if (remHits.has(i)) ok(`${tag} 晚加入 ago=${ago.toFixed(2)} 第 ${i + 1} 段補畫只在寬限內`, ago - late.hitTimesS[i] <= C.LATE_HIT_GRACE_S + 1e-9);
        }
        const tel = rem.find((e) => e.kind === "telegraph");
        const telLeft = late.telegraph.untilS - ago;
        ok(`${tag} 晚加入 ago=${ago.toFixed(2)} 預警只畫剩下的`, telLeft >= C.MIN_REMAINING_S ? !!tel && tel.until === late.telegraph.untilS : !tel, { telLeft });
        ok(`${tag} 晚加入 end 保留`, rem.at(-1)?.kind === "end");
        stats.lateCases++;
      }
      // 5. 取消／結束
      const d3 = new D.BossDirector();
      const c3 = d3.start(14, 1, origin, yaw, rate, startS, startMs, skill);
      const bc = d3.cancel(c3, "dead");
      ok(`${tag} bcancel 欄位`, bc.k === "bcancel" && bc.bc === c3.b && bc.why === "dead");
      if (samples.length < 4 && n === 0) samples.push({ skill, rate, event: ev, decoded: cast, plan });
    }
  }
}

const res = { dRef, dSha, checks, errors: errs.length, stats, firstErrors: errs.slice(0, 20), samples };
if (outFile) writeFileSync(outFile, JSON.stringify(res, null, 2));
console.log(`Boss 同步比對（C vs D ${dSha}）：${checks} 項，錯誤 ${errs.length}；施放 ${stats.casts}、範圍點 ${stats.points}（邊界換算差 ${stats.edgeDiff}）、晚加入 ${stats.lateCases}、命中時間最大差 ${stats.maxHitErrMs} ms`);
for (const e of errs.slice(0, 20)) console.log("  ✗ " + e);
process.exit(errs.length ? 1 : 0);
