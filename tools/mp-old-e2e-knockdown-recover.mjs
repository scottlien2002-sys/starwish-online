// pages-c-migration 用 Stage 8.2 當時的 E2E 測 9 月的舊前端＋舊伺服器。那一版的合作戰鬥固定「B 先放魔法彈 → A 才開始打」，
// 怪物整場都追著 B 打；CI 的 Chromium 很慢時（一圈測試迴圈約 2.3 秒）這一場會拖到 3 分鐘，B 剛好在打倒目標時被打倒，
// 舊前端 3 秒後把 B 送回星芽村 → 之後讀原野狀態的步驟整個中斷（「E2E 執行完成」不合格）。
//   第一次結果：run 51538382965 preview-mp82 migrated chromium 23/24（這一場 187.7 秒、B 被打 13 下、生命 0；同一次 WebKit 56.2 秒、0 下）；
//   同一個機制之前出現在對照組：run 51369006343 preview-mp82 original chromium。
// 這裡在舊測試的工作目錄補上「被打倒的人等回村、走南門回原野」再繼續（用舊測試自己的 waitVillage／toSouth／waitField），
// 並把這件事記在結果裡。所有檢查項目與判定都沒有改；遊戲與伺服器程式沒有改。
//
// 2026-12-25 補充（這條路第一次實際用到就不合格：run 51647746665 preview-mp82 migrated chromium 30/31）：
//   B 被打倒 → 回村 → 走回原野都成功，之後的掉落、重生、重連檢查也通過；最後「沿原路走回營地傳送陣」逾時（waitVillage(B) 420 秒）。
//   根因（讀舊測試確認）：舊測試在原野會記錄走過的路（P.trail，P.recording＝true），回營地時倒著走。上面補的回村那一段是在
//   recording 還開著的時候走的 → 村莊的座標被記進原野的路線；而且 B 回原野後站在營地抵達點，已經不在路線的終點。
//   修正：回村前先停止記錄；回到原野後照舊測試自己的做法重新開始記錄（路線＝營地傳送陣 → 目前位置）。
// 同一個檔案另外修一個等待條件（run 51648986763 preview-mp82 migrated chromium「怪物重生同步」不合格）：
//   舊測試等「生命回滿而且 state 不是 dead」就比對位置；怪物的狀態有 death（倒下動畫）、dead、respawn 三種，那一次取樣是
//   生命已經回滿、兩邊的 state 都還是 death（A 畫面還在倒下的位置、B 畫面正在移到重生點，差 2.1 m；通過的那幾次取樣時狀態是 idle／move）。
//   修正：等到兩邊都不是 death／dead／respawn 才比對（位置一致 < 0.5 m 的判定沒有改，等待上限 40 秒也沒有改）。
// 用法：node tools/mp-old-e2e-knockdown-recover.mjs <Stage 8.2 worktree>；找不到要插入的位置就失敗（不會默默略過）
import { readFileSync, writeFileSync } from "node:fs";

const ANCHOR = `  await shot(A, "05_field_coop_kill_A");\n`;
const BEFORE = `  check("兩人都拿到經驗（伺服器結算，擊殺只結算一次）"`;
const OLD_RESPAWN = `    if (rA2 && rB2 && rA2.hp === rA2.maxHp && rB2.hp === rB2.maxHp && rA2.state !== "dead" && rB2.state !== "dead") break;\n`;
const NEW_RESPAWN = `    // [mp-old-e2e-knockdown-recover] 等兩邊畫面都離開 death／dead／respawn 才比對位置（原本只排除 dead）
    if (rA2 && rB2 && rA2.hp === rA2.maxHp && rB2.hp === rB2.maxHp && ![rA2.state, rB2.state].some((x) => x === "dead" || x === "death" || x === "respawn")) break;\n`;
const ADD = `  // [mp-old-e2e-knockdown-recover] 合作戰鬥結束時被打倒的人：等舊前端把他送回星芽村，再走南門回原野（之後的步驟需要兩人都在原野）
  results.samples.knockdownRecover = [];
  for (const [P, f] of [[A, fldA], [B, fldB]]) {
    if (!(f?.self?.down === true || f?.self?.hp === 0)) continue;
    const t0 = Date.now();
    P.recording = false;
    await waitVillage(P);
    await toSouth(P);
    await waitField(P);
    const back = await finfo(P);
    // 和舊測試第一次進原野時一樣：路線從營地傳送陣開始記（回營地時倒著走）
    P.trail = [{ x: -56, z: -64 }, { x: back.pos[0], z: back.pos[2] }];
    P.recording = true;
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
  if (s.split(OLD_RESPAWN).length !== 2) throw new Error(`${p}：找不到（或不只一處）怪物重生的等待條件`);
  writeFileSync(p, s.replace(ANCHOR, () => ADD + ANCHOR).replace(OLD_RESPAWN, () => NEW_RESPAWN));
  console.log(`${p}：已補上被打倒後回原野的步驟（含路線記錄重設）、怪物重生等到兩邊都離開倒下狀態`);
}
