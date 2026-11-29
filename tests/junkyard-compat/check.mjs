#!/usr/bin/env node
/**
 * Stage 8.7（Claude D）：伺服器的垃圾場動作資料 vs Claude C 的交付（只讀 C 的分支，不修改）。
 *  1. C 的 GLB（assets/monster-rigs-m008-m014、assets/monster-m014-coreblast）extras.monster：
 *     動作長度、命中時間、原生速度、碰撞半徑、高度、等級、屬性、Boss 預警建議範圍與時間
 *  2. C 的 core/monsterFx.ts（feature/combat-vfx-m014-coreblast）：命中時間、Boss 預警時間、扇形、多段命中時間；
 *     inCone／coneApex 與伺服器 shared/bossGeometry.ts 用 2000 個隨機點逐點比對
 * 伺服器用的戰鬥數值（血量、傷害…）是測試參數，不在比對範圍。
 *
 * 用法：node tests/junkyard-compat/check.mjs [資產 ref] [V1.1 資產 ref] [特效 ref]
 * 結束碼：0 一致、1 不一致、2 找不到 C 的分支（SKIP，不算通過）
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const [assetRef = "origin/assets/monster-rigs-m008-m014", coreRef = "origin/assets/monster-m014-coreblast", fxRef = "origin/feature/combat-vfx-m014-coreblast"] = process.argv.slice(2);
const git = (...a) => execFileSync("git", a, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
const sha = (r) => {
  try {
    return git("rev-parse", "--short", r).toString().trim();
  } catch {
    return null;
  }
};
const refs = { asset: sha(assetRef), core: sha(coreRef), fx: sha(fxRef) };
if (!refs.asset || !refs.core || !refs.fx) {
  console.log(`SKIP 找不到 C 的分支 ${JSON.stringify({ assetRef, coreRef, fxRef, refs })}（不算通過）`);
  process.exit(2);
}
const glbJson = (ref, path) => {
  const b = git("show", `${ref}:${path}`);
  const len = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + len).toString("utf8"));
};
const monsterExtras = (j) => j.asset?.extras?.monster ?? j.scenes?.[0]?.extras?.monster ?? j.nodes?.find((n) => n.extras?.monster)?.extras?.monster ?? null;

const D = await import(pathToFileURL(join(root, "multiplayer/server/junkyard/junkyardTest.ts")).href);
const G = await import(pathToFileURL(join(root, "multiplayer/shared/bossGeometry.ts")).href);
const B = await import(pathToFileURL(join(root, "multiplayer/server/junkyard/bossDirector.ts")).href);
const dir = mkdtempSync(join(tmpdir(), "c-monsterfx-"));
mkdirSync(join(dir, "core"), { recursive: true });
writeFileSync(join(dir, "core", "monsterFx.ts"), git("show", `${fxRef}:src/combat-vfx/core/monsterFx.ts`));
writeFileSync(join(dir, "core", "skills.ts"), "export {};\n"); // monsterFx.ts 只 import type（執行時不需要）
const C = await import(pathToFileURL(join(dir, "core", "monsterFx.ts")).href);

const errs = [];
let checks = 0;
const near = (what, c, d, tol = 1e-6) => {
  checks++;
  if (typeof c !== "number" || Math.abs(c - d) > tol) errs.push(`${what}：C=${c} D=${d}`);
};
const same = (what, c, d) => {
  checks++;
  if (JSON.stringify(c) !== JSON.stringify(d)) errs.push(`${what}：C=${JSON.stringify(c)} D=${JSON.stringify(d)}`);
};
const CLIP = { idle: "Idle", move: "Move", run: "Run", attack: "Attack", hurt: "Hurt", death: "Death", respawn: "Respawn" };

for (const a of D.JY_ANIM) {
  for (const lod of ["lite", "hq"]) {
    // M014 正式採用 V1.1（C 的 assets/monster-m014-coreblast）；其他六隻是 V1
    const j = glbJson(a.code === "M014" ? coreRef : assetRef, `public/models/${a.files[lod]}`);
    const m = monsterExtras(j);
    if (!m) {
      errs.push(`${a.code} ${lod}：GLB 沒有 extras.monster`);
      continue;
    }
    same(`${a.code} ${lod} 關節數`, j.skins?.[0]?.joints?.length, a.joints);
    for (const [k, n] of Object.entries(CLIP)) near(`${a.code} ${lod} ${n} 長度`, m.clips?.[n]?.duration, a.durations[k]);
    near(`${a.code} ${lod} 命中時間`, m.clips?.Attack?.hitTime, a.attackHitTime);
    near(`${a.code} ${lod} Move 原生速度`, m.clips?.Move?.nativeSpeedMps, a.moveNativeMps);
    near(`${a.code} ${lod} Run 原生速度`, m.clips?.Run?.nativeSpeedMps, a.runNativeMps);
    near(`${a.code} ${lod} 高度`, m.heightM, a.heightM);
    if (m.collisionRadiusM !== undefined) near(`${a.code} ${lod} 碰撞半徑`, m.collisionRadiusM, a.bodyRadius);
    same(`${a.code} ${lod} 屬性`, m.element, a.element);
    same(`${a.code} ${lod} 等級`, String(m.level), a.levelText);
    same(`${a.code} ${lod} 類別`, String(m.class).toLowerCase().startsWith("boss") ? "boss" : "normal", a.cls);
    if (a.code === "M014") {
      const z = m.bossAttack?.suggestedZone;
      near("M014 重拳 半徑", z?.radiusM, D.JY_M014_SLAM_CLIP.radiusM);
      near("M014 重拳 中心前方", z?.centreM?.[2], D.JY_M014_SLAM_CLIP.centreForwardM);
      near("M014 重拳 預警開始", z?.showFrom, D.JY_M014_SLAM_CLIP.showFrom);
      near("M014 重拳 預警結束", z?.showUntil, D.JY_M014_SLAM_CLIP.showUntil);
      near("M014 重拳 命中", m.bossAttack?.hitTime, D.JY_M014_SLAM_CLIP.hitTime);
    }
  }
}
// M014 V1.1 的 7 組基本動作必須與 V1 完全相同（C 的交付規格）
{
  const v1 = monsterExtras(glbJson(assetRef, "public/models/monsters/m014/M014_ScrapMechKing_Rig_V1_Lite.glb"));
  const v11 = monsterExtras(glbJson(coreRef, "public/models/monsters/m014/M014_ScrapMechKing_Rig_V1_1_Lite.glb"));
  for (const n of Object.values(CLIP)) same(`M014 V1.1 ${n} 與 V1 相同`, v11?.clips?.[n], v1?.clips?.[n]);
  same("M014 V1.1 重拳預警與 V1 相同", v11?.bossAttack, v1?.bossAttack);
}
// V1.1 魔導核心噴射
{
  const m = monsterExtras(glbJson(coreRef, "public/models/monsters/m014/M014_ScrapMechKing_Rig_V1_1_Lite.glb"));
  const b2 = m?.bossAttack2;
  const k = D.JY_M014_CORE_BLAST_CLIP;
  near("CoreBlast 動作長度", m?.clips?.AttackCoreBlast?.duration, k.duration);
  near("CoreBlast 蓄力開始", b2?.chargeStart, k.chargeStart);
  near("CoreBlast 噴射", b2?.releaseTime, k.releaseTime);
  near("CoreBlast 噴射結束", b2?.jetEnd, k.jetEnd);
  near("CoreBlast 結束", b2?.clipEnd, k.clipEnd);
  same("CoreBlast 命中時間", b2?.suggestedHitTicks, k.hitTicks);
  near("CoreBlast 頂點前方", b2?.suggestedZone?.apexM?.[2], k.apexForwardM);
  near("CoreBlast 半徑", b2?.suggestedZone?.radiusM, k.radiusM);
  near("CoreBlast 角度", b2?.suggestedZone?.angleDeg, k.angleDeg);
  near("CoreBlast 預警開始", b2?.suggestedZone?.showFrom, k.showFrom);
  near("CoreBlast 預警結束", b2?.suggestedZone?.showUntil, k.showUntil);
}
// C 的 monsterFx.ts
for (const a of D.JY_ANIM) near(`${a.code} 特效命中時間（C monsterFx）`, C.JUNKYARD_ATTACK_FX[a.code]?.hitTime, a.attackHitTime);
same("M008～M014 屬性（C monsterFx）", D.JY_ANIM.map((a) => C.JUNKYARD_ATTACK_FX[a.code]?.element), D.JY_ANIM.map((a) => a.element));
{
  const t = C.JUNKYARD_ATTACK_FX.M014.telegraph;
  const s = B.BOSS_SKILLS.M014_Slam;
  near("重拳預警開始（C monsterFx）", t.from, s.telegraph.from);
  near("重拳預警結束（C monsterFx）", t.until, s.telegraph.until);
  near("重拳中心前方（C monsterFx）", t.centreForward, s.forwardM);
  near("重拳半徑（C monsterFx）", t.radius, s.radiusM);
  const cb = C.BOSS_SKILL_FX.M014_CoreBlast;
  const k = B.BOSS_SKILLS.M014_CoreBlast;
  near("噴射預警開始（C monsterFx）", cb.chargeFrom, k.telegraph.from);
  near("噴射預警結束（C monsterFx）", cb.releaseAt, k.telegraph.until);
  same("噴射命中時間（C monsterFx）", cb.hitTicks, k.hits);
  near("噴射結束（C monsterFx）", cb.clipEnd, k.duration);
  near("扇形頂點（C monsterFx）", cb.cone.apexForward, k.forwardM);
  near("扇形半徑（C monsterFx）", cb.cone.radius, k.radiusM);
  near("扇形角度（C monsterFx）", cb.cone.angleDeg, k.angleDeg);
  // skillTimeline（rate 1、1.25）的命中時間＝伺服器 boss 事件的 hs
  for (const rate of [1, 1.25]) {
    const tl = C.skillTimeline(cb, rate).filter((e) => e.kind === "hit").map((e) => Math.round(e.t * 1000));
    same(`噴射命中時間 rate ${rate}（C skillTimeline）`, tl, k.hits.map((h) => Math.round((h / rate) * 1000)));
  }
  // 幾何：2000 個隨機點
  let rs = 12345;
  const rnd = () => ((rs = (rs * 1103515245 + 12345) >>> 0) / 4294967296);
  let diff = 0;
  for (let i = 0; i < 2000; i++) {
    const origin = { x: (rnd() - 0.5) * 40, z: (rnd() - 0.5) * 40 };
    const yaw = (rnd() - 0.5) * Math.PI * 4;
    const apexC = C.coneApex(cb, origin, yaw);
    const apexD = G.forwardPoint(origin, yaw, k.forwardM);
    if (Math.hypot(apexC.x - apexD.x, apexC.z - apexD.z) > 1e-9) diff++;
    const p = { x: apexC.x + (rnd() - 0.5) * 24, z: apexC.z + (rnd() - 0.5) * 24 };
    if (C.inCone(p, apexC, yaw, k.radiusM, k.angleDeg) !== G.inCone(p, apexD, yaw, k.radiusM, k.angleDeg)) diff++;
  }
  checks++;
  if (diff) errs.push(`扇形判定與 C 的 inCone／coneApex 有 ${diff} 點不同`);
}

if (errs.length) {
  console.log(`FAIL D 的垃圾場動作資料與 C 的交付不一致（${errs.length}/${checks}）：\n  ${errs.join("\n  ")}`);
  process.exit(1);
}
console.log(`PASS C 資產 ${refs.asset}、V1.1 ${refs.core}、特效 ${refs.fx}：${checks} 項一致（7 隻 × HQ／Lite 動作資料、Boss 預警、魔導核心噴射時間與扇形、inCone 2000 點）`);
