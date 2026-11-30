/**
 * Stage 8.7R3：攻擊高度與視線判斷（shared/reach.ts）——用合成地形驗證每一種情況；
 * 再用星芽原野的真實地形確認「原野既有戰鬥不受影響」。
 * ⚠ 容許值是測試參數（REACH_TEST_RULES，provisional）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { reach, sameFloor, wallBetween, REACH_TEST_RULES as RR, type ReachWorld, type Occluder } from "../shared/reach.ts";
import { getMap } from "../shared/maps.ts";

const results: Record<string, unknown> = { rules: RR };
process.on("exit", () => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/reach.json", import.meta.url), JSON.stringify(results, null, 2));
});

const flat: ReachWorld = { ground: () => 0 };
/** x ≥ 0 是 4 m 高台（懸崖，像橋邊／高架步道邊） */
const cliff = (h = 4): ReachWorld => ({ ground: (x) => (x >= 0 ? h : 0) });
/** 30° 斜坡（x 方向） */
const slope30: ReachWorld = { ground: (x) => Math.max(0, x) * Math.tan(Math.PI / 6) };
/** 階梯：每 0.5 m 高 0.28 m（約 29°，B 的金屬階梯約 27°） */
const stairs: ReachWorld = { ground: (x) => (x <= 0 ? 0 : Math.floor(x / 0.5) * 0.28) };
/** 中間 2 m 寬、高 4 m 的橋面（兩邊都是地面 0） */
const deckBetween: ReachWorld = { ground: (x) => (Math.abs(x) < 1 ? 4 : 0) };
/** 中間 3 m 高的山脊（平滑） */
const ridge: ReachWorld = { ground: (x) => 3 * Math.exp(-(x * x) / 2) };

test("Stage 8.7R3 同一層：平地、30° 斜坡、階梯都不會因為高低差打不到", () => {
  for (const k of ["melee", "area", "ranged", "jump", "monster", "boss"] as const) {
    assert.equal(reach(flat, { x: 0, z: 0 }, { x: 2, z: 0 }, k).ok, true, `平地 ${k}`);
  }
  // 斜坡：水平 3 m、高低差 1.73 m（超過近戰容許 0.8 m）——同一層所以可以打
  const s = reach(slope30, { x: 0, z: 0 }, { x: 3, z: 0 }, "melee");
  assert.equal(s.ok, true);
  assert.equal(s.sameFloor, true);
  assert.ok(s.dh > 1.7);
  // 階梯：每階 0.28 m（走得上去）
  const st = reach(stairs, { x: 0, z: 0 }, { x: 2.2, z: 0 }, "melee");
  assert.equal(st.ok, true, JSON.stringify(st));
  assert.equal(st.sameFloor, true);
  results.sameFloor = { slope30: s, stairs: st };
});

test("Stage 8.7R3 不同層：高台（懸崖）上下互打——近戰、範圍、遠程、怪物、Boss 都打不到；跳斬容許較大；小高低差可以打", () => {
  const top = { x: 0.5, z: 0 };
  const below = { x: -1.0, z: 0 };
  for (const k of ["melee", "area", "ranged", "monster", "boss", "jump"] as const) {
    const r = reach(cliff(4), top, below, k);
    assert.equal(r.ok, false, `4 m 高台 ${k}`);
    assert.equal(r.ok === false && r.why, "height");
    // 反方向（怪物在下面打上面的玩家）也一樣
    assert.equal(reach(cliff(4), below, top, k).ok, false, `反方向 ${k}`);
  }
  assert.equal(reach(cliff(2.0), top, below, "jump").ok, true, "跳斬容許 2.2 m");
  assert.equal(reach(cliff(2.0), top, below, "ranged").ok, false, "遠程容許 1.6 m");
  assert.equal(reach(cliff(1.4), top, below, "ranged").ok, true);
  // 相鄰的小高低差（0.6 m，例如路緣、平台邊）：近戰仍可打
  assert.equal(reach(cliff(0.6), top, below, "melee").ok, true);
  assert.equal(reach(cliff(0.6), top, below, "monster").ok, true);
  assert.equal(sameFloor(cliff(0.6), top, below), false, "0.6 m 的落差不是同一層，但在容許值內");
  results.cliff = { tolerance: RR.floorTolerance };
});

test("Stage 8.7R3 地形視線：同高度但中間有橋面或山脊擋住 → los_terrain；兩端腳邊的小起伏不算", () => {
  const r = reach(deckBetween, { x: -3, z: 0 }, { x: 3, z: 0 }, "ranged");
  assert.equal(r.ok, false);
  assert.equal(r.ok === false && r.why, "los_terrain", "橋面擋住（兩人都在地面）");
  const r2 = reach(ridge, { x: -6, z: 0 }, { x: 6, z: 0 }, "ranged");
  assert.equal(r2.ok === false && r2.why, "los_terrain", "山脊擋住");
  // 很低的起伏（0.5 m）不擋
  const low: ReachWorld = { ground: (x) => 0.5 * Math.exp(-(x * x) / 2) };
  assert.equal(reach(low, { x: -6, z: 0 }, { x: 6, z: 0 }, "ranged").ok, true);
});

test("Stage 8.7R3 碰撞視線：牆（旋轉矩形）、柱子（圓）擋住；站在阻隔物邊緣、沒有擋到時照常", () => {
  const wall: Occluder = { kind: "box", x: 0, z: 0, hx: 0.3, hz: 3, rot: 0, id: "wall" };
  const w: ReachWorld = { ground: () => 0, occluders: [wall] };
  const r = reach(w, { x: -2, z: 0 }, { x: 2, z: 0 }, "melee");
  assert.equal(r.ok === false && r.why, "los_wall");
  assert.equal(r.ok === false && r.by, "wall");
  assert.equal(reach(w, { x: -2, z: 4 }, { x: 2, z: 4 }, "melee").ok, true, "牆的旁邊");
  // 旋轉 90°（與 B 的碰撞相同慣例：本地 x 軸＝(cos rot, sin rot)）：牆變成東西向（|x|<3、|z|<0.3）
  const rot: ReachWorld = { ground: () => 0, occluders: [{ ...wall, rot: Math.PI / 2 }] };
  assert.equal(reach(rot, { x: 1, z: -2 }, { x: 1, z: 2 }, "melee").ok, false, "南北方向穿過東西向的牆 → 擋住");
  assert.equal(reach(rot, { x: 4, z: -2 }, { x: 4, z: 2 }, "melee").ok, true, "牆的盡頭外側 → 不擋");
  assert.equal(reach(rot, { x: -2, z: 0.5 }, { x: 2, z: 0.5 }, "melee").ok, true, "與牆平行、相距 0.5 m → 不擋");
  const pillar: Occluder = { kind: "circle", x: 0, z: 0, r: 0.75, id: "p" };
  assert.equal(wallBetween([pillar], { x: -3, z: 0 }, { x: 3, z: 0 })?.id, "p");
  assert.equal(wallBetween([pillar], { x: -3, z: 1 }, { x: 3, z: 1 }), null);
  // 端點在阻隔物裡（怪物貼著柱子）：不算這個阻隔物
  assert.equal(wallBetween([pillar], { x: 0.3, z: 0 }, { x: 3, z: 0 }), null);
});

test("Stage 8.7R3 星芽原野既有戰鬥不受影響：營地附近 9 m 內的合法位置互打，抽樣幾乎都可以打；石柱擋住的會擋", () => {
  const m = getMap("starsprout");
  const w: ReachWorld = { ground: m.ground, occluders: m.occluders };
  assert.ok((m.occluders?.length ?? 0) > 0, "原野有遺跡石柱／拱門阻隔");
  // 抽樣：營地出生點周圍 30 m 內的合法點，配對距離 1～9 m
  const sp = m.spawn(0);
  let seed = 12345;
  const rnd = (): number => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const pts: { x: number; z: number }[] = [];
  while (pts.length < 400) {
    const p = { x: sp.x + (rnd() * 2 - 1) * 30, z: sp.z + (rnd() * 2 - 1) * 30 };
    if (m.legal(p.x, p.z)) pts.push(p);
  }
  const by: Record<string, number> = {};
  let pairs = 0;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length && pairs < 4000; j++) {
      const d = Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.z - pts[j]!.z);
      if (d < 1 || d > 9) continue;
      pairs++;
      for (const k of ["melee", "ranged"] as const) {
        const r = reach(w, pts[i]!, pts[j]!, k);
        if (!r.ok) by[`${k}:${r.why}`] = (by[`${k}:${r.why}`] ?? 0) + 1;
      }
    }
  }
  const blocked = Object.values(by).reduce((a, b) => a + b, 0);
  results.starsproutSample = { pairs, blocked, by, rate: +(blocked / (pairs * 2)).toFixed(4) };
  // 原野營地周圍是平緩草地：打不到的比例要很低（只有真的被石柱／地形擋住的才擋）
  assert.ok(blocked / (pairs * 2) < 0.05, `原野抽樣打不到的比例 ${(blocked / (pairs * 2) * 100).toFixed(2)}%（${JSON.stringify(by)}）`);
});

test("Stage 8.8 阻隔物高度（預留）：有 top 時，視線從上面越過就不擋；沒有 top 照舊一定擋", () => {
  const low: Occluder = { kind: "box", x: 0, z: 0, hx: 0.3, hz: 3, rot: 0, id: "low", top: 0.5 };
  const tall: Occluder = { kind: "box", x: 0, z: 0, hx: 0.3, hz: 3, rot: 0, id: "tall" };
  const lowCircle: Occluder = { kind: "circle", x: 0, z: 0, r: 0.8, id: "lowc", top: 0.4 };
  // 視線：眼睛 1.2 m → 身體 0.9 m，都高於 0.5 m
  assert.equal(reach({ ground: () => 0, occluders: [low] }, { x: -2, z: 0 }, { x: 2, z: 0 }, "ranged").ok, true, "矮牆（0.5 m）不擋");
  assert.equal(reach({ ground: () => 0, occluders: [lowCircle] }, { x: -3, z: 0 }, { x: 3, z: 0 }, "ranged").ok, true, "矮的圓形物件不擋");
  assert.equal(reach({ ground: () => 0, occluders: [tall] }, { x: -2, z: 0 }, { x: 2, z: 0 }, "ranged").ok, false, "沒有高度＝當成高的，照舊擋");
  assert.equal(reach({ ground: () => 0, occluders: [{ ...low, top: 2.0 }] }, { x: -2, z: 0 }, { x: 2, z: 0 }, "ranged").ok, false, "高 2 m 的牆擋住");
  // 不帶 line 呼叫（舊用法）行為不變
  assert.equal(wallBetween([low], { x: -2, z: 0 }, { x: 2, z: 0 })?.id, "low");
});
