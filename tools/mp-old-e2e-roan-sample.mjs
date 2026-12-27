// pages-c-migration 用 9 月的舊 E2E（Stage 8.1／8.2 的固定 commit）測舊前端＋舊伺服器。那一版的「N009 洛恩巡邏：兩位玩家看到的位置一致（< 0.5 m）」
// 是同一瞬間各讀一次兩個頁面「上一格畫出來的位置」。CI 的頁面只有 1～3 FPS 時，兩個頁面上一格的時間不同，洛恩在這段時間走了一小段。
//   第一次結果（都保留在 QA_REPORT 與問題追蹤表）：run 51648986763 preview-mp82 migrated chromium 0.52 m；run 52173567232 同一組 0.554 m（36/37）；
//   主要的多人 E2E 同一個檢查：run 52153895386 n75 chromium 0.5007 m。
//   依據：主要的多人 E2E 改成記錄每個頁面讀到的巡邏時間之後（run 52164602325），五組的兩個頁面相差 0.15～0.28 秒、位置差 0～0.11 m——
//   時間差確實存在，位置差跟著它走。舊測試那幾次不合格當下的時間差沒有記錄（不能直接證明那幾次就是這個原因）。
// 這裡把舊測試的讀法換成和主要的多人 E2E 相同（tests/e2e/run-mp-e2e.mjs，89cba29）：
//   在頁面畫完一格的當下讀位置與那一刻的巡邏時間；第一次讀到的值照原本的門檻判定、合格就結束（和原本相同）；
//   不合格時最多再讀 8 次，用「兩邊巡邏時間最接近」的那一次判定（門檻一樣是 0.5 m）。舊前端讀不到巡邏時間時不會換成別次（等於原本的判定）。
//   每一次的時間差與距離都記進結果（samples.roan 的 first、more）。檢查項目的名稱與 0.5 m 的門檻沒有改；遊戲與伺服器程式沒有改。
// 用法：node tools/mp-old-e2e-roan-sample.mjs <舊測試的 worktree>...；找不到要換掉的那一段就失敗（不會默默略過）
import { readFileSync, writeFileSync } from "node:fs";

const OLD = `  const [ma, mb] = await Promise.all([A.page.evaluate(() => window.__starwishWorld.info().mp), B.page.evaluate(() => window.__starwishWorld.info().mp)]);
  const roanGap = ma.merchantPose && mb.merchantPose ? Math.hypot(ma.merchantPose.x - mb.merchantPose.x, ma.merchantPose.z - mb.merchantPose.z) : null;
  results.samples.roan = { a: ma.merchantPose, b: mb.merchantPose, gapM: roanGap, server: ma.roan };
  check("N009 洛恩巡邏：兩位玩家看到的位置一致（< 0.5 m，伺服器時間）", roanGap !== null && roanGap < 0.5 && !!ma.roan, results.samples.roan);
`;
const NEW = `  // [mp-old-e2e-roan-sample] 畫完一格的當下讀位置與巡邏時間；第一次不合格時最多再讀 8 次，用兩邊巡邏時間最接近的那一次判定（門檻不變）
  const roanSample = (P) => P.page.evaluate(() => new Promise((res) => requestAnimationFrame(() => {
    const i = window.__starwishWorld.info().mp;
    res({ pose: i.merchantPose, roan: i.roan, patrolT: typeof i.roanPatrol === "number" ? i.roanPatrol : null, fps: i.stats?.fps ?? null });
  })));
  const roanPair = async () => {
    const [sa, sb] = await Promise.all([roanSample(A), roanSample(B)]);
    const gapM = sa.pose && sb.pose ? Math.hypot(sa.pose.x - sb.pose.x, sa.pose.z - sb.pose.z) : null;
    const dtS = sa.patrolT !== null && sb.patrolT !== null ? Math.abs(sa.patrolT - sb.patrolT) : null;
    return { a: sa.pose, b: sb.pose, gapM, dtS, server: sa.roan, serverB: sb.roan, fps: [sa.fps, sb.fps] };
  };
  const roanFirst = await roanPair();
  let roanUse = roanFirst;
  const roanMore = [];
  if (!(roanFirst.gapM !== null && roanFirst.gapM < 0.5)) {
    for (let k = 0; k < 8; k++) {
      await sleep(300);
      const r = await roanPair();
      roanMore.push({ gapM: r.gapM, dtS: r.dtS, paused: [r.a?.paused ?? null, r.b?.paused ?? null] });
      if (r.dtS !== null && (roanUse.dtS === null || r.dtS < roanUse.dtS)) roanUse = r;
    }
  }
  const roanGap = roanUse.gapM;
  const ma = { roan: roanUse.server };
  results.samples.roan = { ...roanUse, first: roanFirst === roanUse ? undefined : { a: roanFirst.a, b: roanFirst.b, gapM: roanFirst.gapM, dtS: roanFirst.dtS, fps: roanFirst.fps }, more: roanMore.length ? roanMore : undefined };
  check("N009 洛恩巡邏：兩位玩家看到的位置一致（< 0.5 m，伺服器時間）", roanGap !== null && roanGap < 0.5 && !!ma.roan, results.samples.roan);
`;

for (const w of process.argv.slice(2)) {
  const p = `${w}/tests/e2e/run-mp-e2e.mjs`;
  const s = readFileSync(p, "utf8");
  if (s.split(OLD).length !== 2) throw new Error(`${p}：找不到（或不只一處）洛恩巡邏的檢查（舊測試的內容和預期的不同）`);
  if (!s.includes("const sleep = ")) throw new Error(`${p}：舊測試沒有 sleep`);
  const out = s.replace(OLD, () => NEW);
  writeFileSync(p, out);
  console.log(`${p}：洛恩巡邏的檢查改成畫完一格的當下讀位置與巡邏時間（門檻不變）`);
}
