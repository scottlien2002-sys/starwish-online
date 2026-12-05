// Stage 8.8 診斷（D）：貼牆滑動時，伺服器（每 tick 量化到公分＋不合法退回）與客戶端預測（每步 stepMove）要一致，
// 不能出現「伺服器卡在牆邊、客戶端滑過去」的整段拉回（CI 原野 20 人 1～1.8 m 校正的主因）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { getMap } from "../shared/maps.ts";
import { quantizeLegal, stepMove, type MoveState } from "../shared/sim.ts";
import { quantizeDir } from "../shared/protocol.ts";

function serverTick(s: MoveState, q: [number, number], n: number, m: ReturnType<typeof getMap>): number {
  const x0 = s.x, z0 = s.z;
  for (let i = 0; i < n; i++) stepMove(s, q[0], q[1], m);
  const r = quantizeLegal(s.x, s.z, m) ?? { x: x0, z: z0 };
  s.x = r.x;
  s.z = r.z;
  if (!m.legal(s.x, s.z) && m.legal(x0, z0)) {
    s.x = x0;
    s.z = z0;
    return 1;
  }
  return 0;
}

for (const id of ["village", "starsprout"] as const) {
  test(`${id}：貼牆走 18 步（≈0.3 秒延遲）伺服器與預測不再整段分歧；伺服器不再因量化退回`, () => {
    const m = getMap(id);
    let seed = 777;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let trials = 0, reverts = 0, stuckWindows = 0, worst = 0;
    for (let t = 0; t < 600; t++) {
      let x = 0, z = 0;
      for (let k = 0; k < 200; k++) { x = (rnd() - 0.5) * 160; z = (rnd() - 0.5) * 160; if (m.legal(x, z)) break; }
      if (!m.legal(x, z)) continue;
      trials++;
      const a = rnd() * Math.PI * 2;
      const q = quantizeDir(Math.sin(a), Math.cos(a));
      const srv: MoveState = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, yaw: 0, speed: 0, anim: 0 as MoveState["anim"] };
      for (let i = 0; i < 40; i++) {
        const cl = { ...srv };
        for (let k = 0; k < 18; k++) stepMove(cl, q[0], q[1], m);
        const sv = { ...srv };
        for (let k = 0; k < 6; k++) reverts += serverTick(sv, q, 3, m);
        const err = Math.hypot(cl.x - sv.x, cl.z - sv.z);
        const clMoved = Math.hypot(cl.x - srv.x, cl.z - srv.z);
        const svMoved = Math.hypot(sv.x - srv.x, sv.z - srv.z);
        if (clMoved > 1 && svMoved < 0.05) stuckWindows++; // 客戶端走了 1 m 以上、伺服器原地不動
        worst = Math.max(worst, err);
        reverts += serverTick(srv, q, 3, m);
      }
    }
    assert.ok(trials > 400);
    assert.equal(reverts, 0, "量化後不應再觸發不合法退回");
    assert.equal(stuckWindows, 0, "不應出現伺服器卡住、客戶端滑走");
    assert.ok(worst < 1.5, `最大分歧 ${Math.round(worst * 100)} cm`);
  });
}

test("quantizeLegal：四捨五入的點不合法時改用最近的合法公分格點；原本就不合法的位置照舊四捨五入", () => {
  const wall = { legal: (x: number, _z: number) => x <= 1.0052 }; // x > 1.0052 是牆
  assert.deepEqual(quantizeLegal(1.0051, 0.5, wall), { x: 1, z: 0.5 }); // 四捨五入 1.01 在牆內 → 改用 1.00
  assert.deepEqual(quantizeLegal(1.0049, 0.5, wall), { x: 1, z: 0.5 }); // 四捨五入本來就合法
  assert.deepEqual(quantizeLegal(1.02, 0.5, wall), { x: 1.02, z: 0.5 }); // 本來就不合法的位置：照舊四捨五入（交給退回處理）
  const corner = { legal: (x: number, z: number) => x <= 1.0052 && z <= 2.0053 };
  assert.deepEqual(quantizeLegal(1.0051, 2.0052, corner), { x: 1, z: 2 });
  const wall5 = { legal: (x: number, _z: number) => x >= 1.0046 && x < 1.0099 };
  assert.equal(quantizeLegal(1.0047, 0.5, wall5), null); // 1.00 與 1.01 都不合法 → 呼叫端退回
});
