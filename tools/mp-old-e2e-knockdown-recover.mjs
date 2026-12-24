// pages-c-migration 用 Stage 8.2 當時的 E2E 測 9 月的舊前端＋舊伺服器。那一版的合作戰鬥固定「B 先放魔法彈 → A 才開始打」，
// 怪物整場都追著 B 打；CI 的 Chromium 很慢時（一圈測試迴圈約 2.3 秒）這一場會拖到 3 分鐘，B 剛好在打倒目標時被打倒，
// 舊前端 3 秒後把 B 送回星芽村 → 之後讀原野狀態的步驟整個中斷（「E2E 執行完成」不合格）。
//   第一次結果：run 51538382965 preview-mp82 migrated chromium 23/24（這一場 187.7 秒、B 被打 13 下、生命 0；同一次 WebKit 56.2 秒、0 下）；
//   同一個機制之前出現在對照組：run 51369006343 preview-mp82 original chromium。
// 這裡在舊測試的工作目錄補上「被打倒的人等回村、走南門回原野」再繼續（用舊測試自己的 waitVillage／toSouth／waitField），
// 並把這件事記在結果裡。所有檢查項目與判定都沒有改；遊戲與伺服器程式沒有改。
// 用法：node tools/mp-old-e2e-knockdown-recover.mjs <Stage 8.2 worktree>；找不到要插入的位置就失敗（不會默默略過）
import { readFileSync, writeFileSync } from "node:fs";

const ANCHOR = `  await shot(A, "05_field_coop_kill_A");\n`;
const BEFORE = `  check("兩人都拿到經驗（伺服器結算，擊殺只結算一次）"`;
const ADD = `  // [mp-old-e2e-knockdown-recover] 合作戰鬥結束時被打倒的人：等舊前端把他送回星芽村，再走南門回原野（之後的步驟需要兩人都在原野）
  results.samples.knockdownRecover = [];
  for (const [P, f] of [[A, fldA], [B, fldB]]) {
    if (!(f?.self?.down === true || f?.self?.hp === 0)) continue;
    const t0 = Date.now();
    await waitVillage(P);
    await toSouth(P);
    await waitField(P);
    const back = await finfo(P);
    results.samples.knockdownRecover.push({ who: P.name ?? (P === A ? "A" : "B"), hpAtKill: f.self.hp, seconds: (Date.now() - t0) / 1000, room: back?.mp?.room ?? null, hp: back?.mp?.field?.self?.hp ?? null });
  }
  if (results.samples.knockdownRecover.length) console.log("NOTE 合作戰鬥結束時有人被打倒 → 回村後走回原野再繼續 " + JSON.stringify(results.samples.knockdownRecover));
`;

for (const w of process.argv.slice(2)) {
  const p = `${w}/tests/e2e/run-mp-e2e.mjs`;
  const s = readFileSync(p, "utf8");
  const i = s.indexOf(BEFORE);
  if (s.split(ANCHOR).length !== 2 || i < 0 || s.indexOf(ANCHOR) < i || s.slice(i, s.indexOf(ANCHOR)).split("\n").length !== 2) throw new Error(`${p}：找不到（或不只一處）「兩人都拿到經驗」之後的插入位置`);
  for (const need of ["const waitVillage = ", "const waitField = ", "const toSouth = ", "const finfo = "]) if (!s.includes(need)) throw new Error(`${p}：舊測試沒有 ${need.trim()}`);
  writeFileSync(p, s.replace(ANCHOR, () => ADD + ANCHOR));
  console.log(`${p}：已補上被打倒後回原野的步驟`);
}
