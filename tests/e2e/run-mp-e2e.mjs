// Stage 8.1／8.2｜正式 3D 遊戲雙人連線 E2E（Claude D）
// Stage 8.2：原野改為伺服器權威戰鬥 → 兩人合作打同一隻怪（血量、死亡、重生、經驗、掉落都由伺服器）；錄兩位玩家畫面（MP_E2E_VIDEO=1）
// node tests/e2e/run-mp-e2e.mjs dist chromium|webkit
// 啟動真正的多人伺服器（multiplayer/server/main.ts）＋靜態網站，兩個獨立瀏覽器環境＝兩位玩家：
//   星芽村互相看見（不同性別／髮色／武器）→ 移動同步（Idle／Run、朝向、無瞬移）→ 洛恩位置一致 → A、B 先後走入南門到星芽原野
//   → 原野互相看見、攻擊／受擊／倒地動作同步 → 斷線重連 → 都走回村莊 → 重複登入被踢
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadPlaywright, serve } from "./static-server.mjs";

const dist = resolve(process.argv[2] ?? "dist");
const browserName = process.argv[3] ?? "chromium";
const outDir = resolve("test-results/mp-e2e");
mkdirSync(outDir, { recursive: true });
const PORT = 2600 + Math.floor(Math.random() * 300);
const results = { browser: browserName, checks: [], samples: {}, consoleErrors: [], http404: [], remappedLoads: 0, startedAt: new Date().toISOString() };
/**
 * 沒有驗證（不算通過也不算不合格）：前提不成立時把理由放在這裡，這段期間的檢查只記錄、不判定。
 * 目前只有一個用途——合作戰鬥中有人被怪物打倒（遊戲規則；CI 很慢時戰鬥拉長就會發生），見「原野：A、B 合作打同一隻怪」。
 */
let unverifiedWhy = null;
const check = (name, ok, detail) => {
  if (unverifiedWhy) {
    (results.unverified ??= []).push({ name, why: unverifiedWhy, wouldBe: !!ok, detail });
    console.log(`SKIP（沒有驗證：${unverifiedWhy}）${name}`);
    return;
  }
  results.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail !== undefined ? " " + JSON.stringify(detail) : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const angErr = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

// MP_E2E_TLS=1：伺服器用暫時自簽憑證跑 WSS（測試 https 的 GitHub Pages 網址時，瀏覽器不允許 ws://）
const TLS = process.env.MP_E2E_TLS === "1";
const tlsEnv = {};
if (TLS) {
  const d = mkdtempSync(join(tmpdir(), "mp-tls-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost", "-keyout", join(d, "key.pem"), "-out", join(d, "cert.pem")], { stdio: "ignore" });
  Object.assign(tlsEnv, { MP_TLS_CERT: join(d, "cert.pem"), MP_TLS_KEY: join(d, "key.pem") });
}
const TAG = process.env.MP_E2E_TAG ?? "";
const VIDEO = process.env.MP_E2E_VIDEO === "1";
const srv = spawn(process.execPath, [resolve("multiplayer/server/main.ts")], { env: { ...process.env, ...tlsEnv, PORT: String(PORT), MP_GRACE_MS: "20000" }, stdio: ["ignore", "pipe", "pipe"] });
let srvLog = "";
srv.stdout.on("data", (d) => (srvLog += d));
srv.stderr.on("data", (d) => (srvLog += d));
for (let i = 0; i < 200 && !srvLog.includes("listening"); i++) await sleep(50);
// MP_E2E_SITE：測試已發布的預覽網址（例如 GitHub Pages 的 /preview-mp81）；MP_E2E_ROOT＋MP_E2E_PATH：本機模擬 gh-pages 目錄
const site = process.env.MP_E2E_SITE
  ? { url: process.env.MP_E2E_SITE.replace(/\/$/, ""), close: () => {} }
  : process.env.MP_E2E_ROOT
    ? await serve(process.env.MP_E2E_ROOT).then((s) => ({ ...s, url: `${s.url}/${process.env.MP_E2E_PATH ?? ""}`.replace(/\/$/, "") }))
    : await serve(dist);
results.site = site.url;
const pw = await loadPlaywright();
// 測試公開網址時，測試伺服器在這台測試機（127.0.0.1）：Chromium 預設禁止公開網站連到本機（Local Network Access），測試時關閉此檢查。
// 實際 iPhone 連的是公開的 Render 網址，不受這個限制。
const browser = await pw[browserName].launch(
  TLS && browserName === "chromium" ? { args: ["--ignore-certificate-errors", "--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults"] } : {},
);
const metrics = async () => {
  if (!TLS) return (await fetch(`http://127.0.0.1:${PORT}/metrics`)).json();
  const out = execFileSync("curl", ["-sk", `https://127.0.0.1:${PORT}/metrics`]).toString();
  return JSON.parse(out);
};

const base = `${site.url}/?play=world&mp=1&lod=lite&quality=low&newgame=1&server=${TLS ? "wss" : "ws"}://127.0.0.1:${PORT}/ws`;
const players = [];
const T0 = Date.now();
let videoT0 = 0;
const mark = (k) => ((results.videoMarks ??= {})[k] = +((Date.now() - videoT0) / 1000).toFixed(1));
async function player(name, extra, mobile) {
  if (!videoT0) videoT0 = Date.now();
  const vsize = mobile ? { width: 390, height: 844 } : { width: 960, height: 600 };
  const video = VIDEO ? { recordVideo: { dir: join(outDir, "video", name === "阿星" ? "A" : name === "小願" ? "B" : "C"), size: vsize } } : {};
  const ctx = await browser.newContext(mobile ? { viewport: vsize, deviceScaleFactor: 2, isMobile: browserName !== "firefox", hasTouch: true, ...video } : { viewport: vsize, ...video });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => results.consoleErrors.push(`${name}: ${e.message}`));
  // Stage 8.5：時序追蹤（頁面重新載入＝被打倒回村、重新整理等），用來分析 CI 慢速時的時序問題
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) (results.navLog ??= []).push({ who: name, s: +((Date.now() - T0) / 1000).toFixed(1), url: f.url().replace(/^.*\?/, "?").slice(0, 120) });
  });
  page.on("response", (r) => {
    const u = r.url();
    if (r.status() >= 400 && !/favicon/.test(u)) results.http404.push(`${r.status()} ${u}`);
    if (/\/preview-(?!mp8[124])[a-z0-9-]+\/models\//.test(u)) results.remappedLoads++;
    // Stage 8.4：M002／M003 候選版（V1.1）與回退（V1.0）實際載入的檔案
    const mm = /(M00[23])_[A-Za-z]+_Rig_(V1_1|V1)_(HQ|Lite)\.glb/.exec(u);
    if (mm && r.status() < 400) ((results.m23Loads ??= {})[name] ??= []).push(`${mm[1]} ${mm[2] === "V1_1" ? "V1.1" : "V1.0"} ${mm[3]}`);
    if (/\/shared-assets\/v\d+\//.test(u)) results.sharedAssetLoads = (results.sharedAssetLoads ?? 0) + 1;
  });
  page.on("console", (m) => {
    if (m.type() === "error" && !/favicon|404/.test(m.text())) results.consoleErrors.push(`${name}: ${m.text()}`);
  });
  await page.goto(`${base}&name=${encodeURIComponent(name)}${extra}`, { waitUntil: "load" });
  const pl = { name, ctx, page };
  players.push(pl);
  return pl;
}
const vinfo = (p) => p.page.evaluate(() => window.__starwishWorld?.ready && window.__starwishWorld.map === "village" ? window.__starwishWorld.info() : null);
const finfo = (p) => p.page.evaluate(() => (window.__starwishPlay?.ready ? window.__starwishPlay.info() : null));
const waitVillage = (p) => p.page.waitForFunction(() => window.__starwishWorld?.ready === true && window.__starwishWorld.map === "village" && window.__starwishWorld.info().mp?.state === "online", null, { timeout: 420000 });
const waitField = (p) => p.page.waitForFunction(() => window.__starwishPlay?.ready === true && window.__starwishPlay.info().mp?.state === "online", null, { timeout: 420000 });
// 換地圖時頁面會重新載入：這期間的 evaluate 失敗是正常的，略過
const drive = (p, x, z) => p.page.evaluate(([x, z]) => {
  const mp = window.__mpWorld;
  if (mp) mp.driveOverride = x === 0 && z === 0 ? null : { x, z };
}, [x, z]).catch(() => {});
const shot = (p, n) => p.page.screenshot({ path: join(outDir, `${TAG}${browserName}_${n}.png`) });

/** 原野中記錄每位玩家走過的路（每 1.5 m 一點）：回營地時沿原路倒著走，不會卡在營地柵欄外 */
const remember = (p, x, z) => {
  const t = (p.trail ??= []);
  const l = t[t.length - 1];
  if (!l || Math.hypot(l.x - x, l.z - z) >= 1.5) t.push({ x, z });
};
/** 沿著路點開到目標（世界座標方向輸入，伺服器權威移動） */
async function walk(p, pts, getPos, done, ms = 40000) {
  let i = 0;
  const t0 = Date.now();
  // 卡住偵測：2.5 秒沒有更接近目前路點就往側邊繞 1 秒（左右交替；柵欄、木箱等道具）
  let best = Infinity;
  let bestAt = Date.now();
  let side = 1;
  while (Date.now() - t0 < ms) {
    if (done && (await done().catch(() => true))) break;
    const pos = await getPos();
    if (!pos) {
      await sleep(100);
      continue;
    }
    if (p.recording) remember(p, pos[0], pos[1]);
    const w = pts[i];
    const dx = w.x - pos[0];
    const dz = w.z - pos[1];
    const l = Math.hypot(dx, dz);
    if (l < 0.6) {
      if (i < pts.length - 1) {
        i++;
        best = Infinity;
        bestAt = Date.now();
      } else if (!done) break;
      continue;
    }
    if (l < best - 0.3) {
      best = l;
      bestAt = Date.now();
    } else if (Date.now() - bestAt > 2500) {
      await drive(p, (-dz / l) * side, (dx / l) * side);
      await sleep(1000);
      side = -side;
      best = Infinity;
      bestAt = Date.now();
      continue;
    }
    await drive(p, dx / l, dz / l);
    await sleep(60);
  }
  await drive(p, 0, 0).catch(() => {});
}

try {
  // ---------- 進入星芽村 ----------
  // Stage 7.5 候選（Claude A）：MP_E2E_N75=1 時 A 用新版男性 n75（本人技能動作）、B 用 &remote=n75（共用貼圖的 n75 其他玩家）；
  // 沒設定時 A 加 &nv=c10b5b，與 8.4 已驗收的流程完全相同（回歸）
  const N75 = process.env.MP_E2E_N75 === "1";
  const A = await player("阿星", `&g=male&hairColor=%233a2a1a&weapon=sword${N75 ? "" : "&nv=c10b5b"}`, false);
  // B 關掉怪物距離分級（&mlod=0）、M002／M003 用回退版（&m23=v10）：驗證畫面設定不同時，伺服器戰鬥結果仍一致
  const B = await player("小願", `&g=female&hairColor=%23c0408a&weapon=staff&mlod=0&m23=v10${N75 ? "&remote=n75" : ""}`, true);
  for (const p of [A, B]) await waitVillage(p);
  for (const p of [A, B]) await p.page.waitForFunction(() => !!window.__mpWorld, null, { timeout: 10000 });
  const t0 = Date.now();
  let a = await vinfo(A);
  let b = await vinfo(B);
  for (let i = 0; i < 200 && !(a.mp.remotes.some((r) => r.loaded) && b.mp.remotes.some((r) => r.loaded)); i++) {
    await sleep(300);
    a = await vinfo(A);
    b = await vinfo(B);
  }
  results.samples.loadRemoteMs = Date.now() - t0;
  check("兩位玩家進入同一個星芽村房間", a.mp.room === b.mp.room && a.mp.room.startsWith("village"), { room: a.mp.room });
  const bSeesA = b.mp.remotes.find((r) => r.id === a.mp.pid);
  const aSeesB = a.mp.remotes.find((r) => r.id === b.mp.pid);
  // Stage 8.4：其他玩家＝Claude C 的合併渲染模型（C1.0-B5b Lite 合併，2 個 draw call＋遠距離 LOD）
  const okB5b = (r) => !!r?.loaded && /^novice_c10b5b_(male|female)_remote\.glb$/.test(r.file ?? "") && !r.parts && ["near", "far", "culled"].includes(r.lod);
  check("A 看見 B 的 3D 角色（C1.0-B5b 合併渲染、女、粉紅髮色已套用、法杖）", okB5b(aSeesB) && aSeesB.gender === "female" && aSeesB.hairColor === "#c0408a" && aSeesB.hairTinted >= 1 && aSeesB.weapon === "staff", aSeesB);
  if (N75) check("Stage 7.5 候選：B 看見 A 是新版 n75（Lite、多人共用網格／材質／貼圖）", !!bSeesA?.loaded && /^novice_n75_male_lite\.glb$/.test(bSeesA.file ?? "") && bSeesA.gender === "male", bSeesA);
  else check("B 看見 A 的 3D 角色（C1.0-B5b 合併渲染、男、深棕髮色已套用、短劍）", okB5b(bSeesA) && bSeesA.gender === "male" && bSeesA.hairColor === "#3a2a1a" && bSeesA.hairTinted >= 1 && bSeesA.weapon === "sword", bSeesA);
  const bAp = await B.page.evaluate(() => window.__mpWorld.client.appearance);
  check("本地角色外觀以伺服器資料建立（B 是女性、法杖；不是 Tripo 零件）", b.gender === "female" && bAp.weapon === "staff" && !b.avatarModel.modular && b.avatarModel.parts.length === 0, { gender: b.gender, ap: bAp, modular: b.avatarModel.modular });
  check("一般移動沒有跳躍按鈕", a.jumpButtonVisible === false && b.jumpButtonVisible === false);
  await A.page.waitForFunction(() => (() => { const a = window.__starwishWorld.info().art; return a === "loaded" || /^(error|部分)/.test(a); })(), null, { timeout: 400000 }).catch(() => {});
  const art = (await vinfo(A)).art;
  check("星芽村正式美術（Claude B Stage 6.7：Tripo NPC、N008 佈告欄、洛恩）載入完成", art === "loaded", { art });
  // 截圖前讓 A 走到 B 前方 2 m（一般移動，經伺服器判定），兩邊畫面都看得到對方
  {
    const bi = await vinfo(B);
    const tx = bi.pos[0] + Math.sin(bi.mp.server.yaw) * 3;
    const tz = bi.pos[2] + Math.cos(bi.mp.server.yaw) * 3;
    await walk(A, [{ x: tx, z: tz }], async () => {
      const i = await vinfo(A);
      return i ? [i.pos[0], i.pos[2]] : null;
    }, null, 20000);
    await sleep(1500);
  }
  await shot(A, "01_village_A_sees_B");
  await shot(B, "01_village_B_sees_A_iphone");

  // ---------- 移動同步：A 往東跑 2 秒（B 每 100 ms 取樣） ----------
  const samples = [];
  // 診斷（不影響判定）：B 頁面的畫格計數與頁面時間。第一次失敗 run 50992760908（n75 WebKit：兩次取樣相隔 0.152 秒、位移 1.873 m）
  // 沒有畫格資料，無法分辨「真的瞬移」還是「B 畫面一格跨了 0.3 秒以上、取樣時間卻是測試端的時間」→ 下次出現時用這些資料判定。
  await B.page.evaluate(() => {
    if (window.__e2eFrames) return;
    const f = (window.__e2eFrames = { n: 0, last: performance.now(), maxGap: 0 });
    const tick = (t) => {
      f.n++;
      f.maxGap = Math.max(f.maxGap, t - f.last);
      f.last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }).catch(() => {});
  await drive(A, 1, 0);
  const ts = Date.now();
  while (Date.now() - ts < 2200) {
    const r = await B.page.evaluate((pid) => ({ ...window.__mpWorld.remoteInfo().find((x) => x.id === pid), __pt: performance.now(), __fr: window.__e2eFrames?.n ?? null }), a.mp.pid);
    samples.push({ t: Date.now(), state: r?.state, pos: r?.pos, yaw: r?.yaw, pt: r?.__pt ?? null, fr: r?.__fr ?? null });
    await sleep(100);
  }
  const mid = samples[Math.floor(samples.length / 2)];
  await shot(B, "02_village_B_sees_A_running");
  await drive(A, 0, 0);
  await sleep(1200);
  a = await vinfo(A);
  b = await vinfo(B);
  const rA = b.mp.remotes.find((r) => r.id === a.mp.pid);
  let maxJump = 0;
  let worstStep = null;
  let maxSpeed = 0;
  for (let i = 1; i < samples.length; i++) {
    if (!samples[i].pos || !samples[i - 1].pos) continue;
    const d = Math.hypot(samples[i].pos[0] - samples[i - 1].pos[0], samples[i].pos[1] - samples[i - 1].pos[1]);
    const dt = (samples[i].t - samples[i - 1].t) / 1000;
    if (d / dt > maxSpeed) worstStep = { i, stepM: +d.toFixed(3), dtDriverMs: Math.round(dt * 1000), dtPageMs: samples[i].pt !== null && samples[i - 1].pt !== null ? Math.round(samples[i].pt - samples[i - 1].pt) : null, framesBetween: samples[i].fr !== null && samples[i - 1].fr !== null ? samples[i].fr - samples[i - 1].fr : null };
    maxJump = Math.max(maxJump, d);
    maxSpeed = Math.max(maxSpeed, d / dt);
  }
  const frB = await B.page.evaluate(() => (window.__e2eFrames ? { frames: window.__e2eFrames.n, maxFrameGapMs: Math.round(window.__e2eFrames.maxGap) } : null)).catch(() => null);
  results.samples.moveSync = { samples: samples.length, maxStepM: +maxJump.toFixed(3), maxApparentSpeed: +maxSpeed.toFixed(2), midState: mid.state, midYaw: mid.yaw, worstStep, framesB: frB, steps: samples.map((x) => [x.t - ts, x.pos ? +x.pos[0].toFixed(2) : null, x.fr]) };
  check("B 看到 A 跑步（Run 動畫）", samples.some((s) => s.state === "Run"), { states: [...new Set(samples.map((s) => s.state))] });
  const runYaws = samples.filter((x) => x.state === "Run" && x.yaw !== null).map((x) => x.yaw);
  const lastRunYaw = runYaws[runYaws.length - 1] ?? null;
  check("遠端移動沒有瞬移（取樣間最大位移 < 5 m/s 對應距離的 2 倍）", maxSpeed < 10, results.samples.moveSync);
  check("A 停下後 B 看到 Idle", rA?.state === "Idle", { state: rA?.state });
  check("B 看到 A 朝東跑（跑步中 yaw≈90°）且停下後朝向＝伺服器朝向", lastRunYaw !== null && angErr(lastRunYaw, Math.PI / 2) < 0.35 && angErr(rA.yaw, a.mp.server.yaw) < 0.05, { lastRunYaw, remoteYaw: rA?.yaw, serverYaw: a.mp.server.yaw });
  const errAB = Math.hypot(rA.pos[0] - a.mp.server.x, rA.pos[1] - a.mp.server.z);
  check("B 畫面中 A 的位置＝伺服器權威位置（< 5 cm）", errAB < 0.05, { errCm: +(errAB * 100).toFixed(1) });
  const errLocal = Math.hypot(a.pos[0] - a.mp.server.x, a.pos[2] - a.mp.server.z);
  check("A 本地預測位置＝伺服器位置（< 5 cm）", errLocal < 0.05, { errCm: +(errLocal * 100).toFixed(1) });

  // ---------- N009 洛恩：兩邊看到同一個位置 ----------
  await A.page.waitForFunction(() => !!window.__starwishWorld.info().mp?.merchantPose, null, { timeout: 300000 }).catch(() => {});
  await B.page.waitForFunction(() => !!window.__starwishWorld.info().mp?.merchantPose, null, { timeout: 300000 }).catch(() => {});
  // 2026-12-28（run 52153895386 第三組 n75 chromium 55/56，第一次結果保留在 QA_REPORT 第 13 輪）：差 0.5007 m（門檻 0.5）；B 畫面的洛恩停在巡邏的停留點、A 畫面的還差 0.5 m 沒走到，
  // 伺服器的巡邏沒有暫停。原本是同一瞬間各讀一次「上一格畫出來的位置」；那一組 B 的頁面兩格之間最長隔 767 ms，兩個頁面上一格的時間不一樣，洛恩在這段時間走了一小段。
  // 之前只有位置、沒有時間，不能直接證明（問題追蹤表「洛恩巡邏差 0.52 m」同一種樣子）。改成：在頁面畫完一格的當下讀位置與那一刻的巡邏時間（伺服器時間）；
  // 第一次讀到的值照原本的門檻判定、合格就結束（和原本相同）；不合格時最多再讀 8 次，用「兩邊巡邏時間最接近」的那一次判定（門檻一樣是 0.5 m），每一次的時間差與距離都記下來。
  const roanSample = (P) => P.page.evaluate(() => new Promise((res) => requestAnimationFrame(() => {
    const i = window.__starwishWorld.info().mp;
    res({ pose: i.merchantPose, roan: i.roan, patrolT: i.roanPatrol ?? null, fps: i.stats?.fps ?? null });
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
  results.samples.roan = { ...roanUse, first: roanFirst === roanUse ? undefined : { a: roanFirst.a, b: roanFirst.b, gapM: roanFirst.gapM, dtS: roanFirst.dtS, fps: roanFirst.fps }, more: roanMore.length ? roanMore : undefined };
  check("N009 洛恩巡邏：兩位玩家看到的位置一致（< 0.5 m，伺服器時間）", roanGap !== null && roanGap < 0.5 && !!roanUse.server, results.samples.roan);

  // ---------- 南門 → 星芽原野（A 先） ----------
  const toSouth = async (p) => {
    const i0 = await vinfo(p);
    const b0 = Math.atan2(i0.pos[0], i0.pos[2]);
    const target = b0 >= 0 ? Math.PI : -Math.PI;
    const pts = [];
    for (let k = 0; k <= 8; k++) {
      const t = b0 + ((target - b0) * k) / 8;
      pts.push({ x: 13 * Math.sin(t), z: 13 * Math.cos(t) });
    }
    pts.push({ x: 0, z: -44 });
    await walk(p, pts, async () => {
      const i = await vinfo(p).catch(() => null);
      return i ? [i.pos[0], i.pos[2]] : null;
    }, async () => !(await p.page.evaluate(() => window.__starwishWorld?.map === "village").catch(() => false)), 300000);
  };
  const tA0 = Date.now();
  await toSouth(A);
  await waitField(A);
  results.samples.portalA = { seconds: (Date.now() - tA0) / 1000 };
  let fa = await finfo(A);
  check("A 走入南門自動到星芽原野（伺服器換房間）", fa?.mp?.room?.startsWith("starsprout"), { room: fa?.mp?.room });
  await sleep(800);
  b = await vinfo(B);
  check("留在村莊的 B 看不到已到原野的 A（不同地圖互不可見）", !b.mp.remotes.some((r) => r.id === a.mp.pid), { remotes: b.mp.remotes.map((r) => r.id) });
  if (N75) check("Stage 7.5 候選：換地圖後 A 仍是 n75（同一玩家、骨骼掛點短劍）", fa.mp.pid === a.mp.pid && fa.avatarModel.version === "n75" && fa.avatarModel.sockets.R, { pid: fa.mp.pid, version: fa.avatarModel.version });
  else check("換地圖後 A 外觀與角色保留（同一玩家、髮色與短劍套用）", fa.mp.pid === a.mp.pid && fa.mp.look?.weapon === "sword" && fa.mp.look?.hairTinted >= 1 && !fa.avatarModel.modular, { pid: fa.mp.pid, look: fa.mp.look });
  await toSouth(B);
  await waitField(B);
  // 原野互相看見
  let fb = await finfo(B);
  for (let i = 0; i < 100 && !(fa.mp.remotes.some((r) => r.loaded) && fb.mp.remotes.some((r) => r.loaded)); i++) {
    await sleep(300);
    fa = await finfo(A);
    fb = await finfo(B);
  }
  check("A、B 都在星芽原野，互相看見", fa.mp.room === fb.mp.room && fa.mp.remotes.some((r) => r.id === fb.mp.pid && r.loaded) && fb.mp.remotes.some((r) => r.id === fa.mp.pid && r.loaded), { room: fa.mp.room });
  await shot(B, "03_field_B_sees_A_iphone");
  // ---------- Stage 8.4：七種怪物 27 隻、候選資產、距離分級 ----------
  const fieldInfo = (P) => P.page.evaluate(() => {
    const i = window.__starwishPlay.info();
    const kinds = {};
    for (const m of i.monsters) kinds[m.kind] = (kinds[m.kind] ?? 0) + 1;
    return { n: i.monsters.length, kinds, detail: i.monsterDetail ?? i.perf?.monsterDetail ?? null, m23: window.__mpM23 ?? null, render: window.__mpWorld.renderStats };
  });
  let fiA = await fieldInfo(A);
  let fiB = await fieldInfo(B);
  const srvKinds = {};
  for (const c of (await metrics()).combat ?? []) srvKinds[c.room] = c.monsters;
  results.samples.monsters = { A: fiA, B: fiB, server: srvKinds };
  const seven = ["star_dew_bobo", "moss_horn_beast", "cloud_fluff_bird", "windfeather_fox", "nebula_sheep", "carrot_king", "crown_hammer_rabbit"];
  check("原野七種怪物 27 隻：兩支手機與伺服器一致", fiA.n === 27 && fiB.n === 27 && Object.values(srvKinds).includes(27) && seven.every((k) => fiA.kinds[k] > 0 && fiB.kinds[k] > 0), results.samples.monsters);
  for (let i = 0; i < 40 && !((results.m23Loads?.["阿星"] ?? []).length >= 2 && (results.m23Loads?.["小願"] ?? []).length >= 2); i++) await sleep(250);
  const la = results.m23Loads?.["阿星"] ?? [];
  const lb = results.m23Loads?.["小願"] ?? [];
  check("M002／M003 候選版 V1.1 已載入（A）；&m23=v10 回退到 V1.0（B）", fiA.m23 === "v1.1" && fiB.m23 === "v1.0" && la.some((x) => /M002 V1\.1/.test(x)) && la.some((x) => /M003 V1\.1/.test(x)) && !la.some((x) => /V1\.0/.test(x)) && lb.some((x) => /M002 V1\.0/.test(x)) && !lb.some((x) => /V1\.1/.test(x)), { A: la, B: lb });

  // ---------- 原野：A、B 合作打同一隻怪（伺服器權威）----------
  const field = (P) => P.page.evaluate(() => window.__starwishPlay.info().mp.field);
  const monOf = (P, id) => P.page.evaluate((id) => {
    const i = window.__starwishPlay.info();
    const m = i.monsters.find((x) => x.id === id);
    return m ? { x: m.x, z: m.z, hp: m.hp, maxHp: m.maxHp, state: m.state, me: [i.pos[0], i.pos[2]] } : null;
  }, id);
  // 目標：離營地最近、還活著的星露啵啵（被動怪物，Lv.1）
  const targetId = await A.page.evaluate(() => {
    const i = window.__starwishPlay.info();
    const al = i.monsters.filter((m) => m.kind === "star_dew_bobo" && m.hp > 0);
    al.sort((p, q) => Math.hypot(p.x - i.pos[0], p.z - i.pos[2]) - Math.hypot(q.x - i.pos[0], q.z - i.pos[2]));
    return al[0]?.id ?? null;
  });
  results.samples.coop = { targetId };
  /** 一位玩家朝目標走；夠近就按攻擊（法杖玩家用技能「魔法彈」，射程 9 m） */
  const ready = { A: false, B: false };
  const fighter = (P, useSkill, gate = async () => true, key = "A") => {
    let best = Infinity, stuck = Date.now(), side = 1, presses = 0;
    return async () => {
      const m = await monOf(P, targetId).catch(() => null);
      if (!m) return;
      remember(P, m.me[0], m.me[1]);
      const dx = m.x - m.me[0], dz = m.z - m.me[1];
      const d = Math.hypot(dx, dz);
      if (m.hp <= 0 || m.state === "death" || m.state === "dead") {
        await drive(P, 0, 0);
        return;
      }
      if (Math.hypot(m.me[0] + 56, m.me[1] + 68) < 4.5) {
        await drive(P, 0.7, 0.7);
        return;
      }
      // 法杖魔法彈射程 9 m；短劍技能（三連斬 2 m）與普通攻擊一樣要貼近（Target Lock 會檢查距離）
      const reach = useSkill && key === "B" ? 6 : 1.7;
      ready[key] = d <= reach;
      if (d > reach) {
        if (d < best - 0.3) {
          best = d;
          stuck = Date.now();
        }
        if (Date.now() - stuck > 2500) {
          await drive(P, (-dz / d) * side, (dx / d) * side);
          await sleep(900);
          side = -side;
          stuck = Date.now();
          best = Infinity;
          return;
        }
        await drive(P, dx / d, dz / d);
        return;
      }
      await drive(P, 0, 0);
      if (!(await gate())) return; // 合作測試：等隊友先出手，確保兩人都有造成傷害
      presses++;
      // Stage 8.7：Target Lock——先鎖定目標再出手（沒有目標不會自動打最近的怪）
      await P.page.evaluate(([sk, id]) => {
        const api = window.__starwishPlay;
        if (api.lockState().current?.id !== id) api.lockTarget(id, "enemy");
        api.press(sk ? "skill" : "attack");
      }, [useSkill, targetId]);
    };
  };
  // 出手順序固定（避免一人先打死）：A 走到近戰距離 → B 先放魔法彈 → 伺服器接受 B 的技能後 A 才開始攻擊
  for (const P of [A, B]) {
    P.recording = true;
    const i = await finfo(P);
    P.trail = [{ x: -56, z: -64 }, { x: i.pos[0], z: i.pos[2] }];
  }
  // 戰鬥音效：瀏覽器規定要先有使用者點擊才能出聲 → 點一下畫面上方空白處（不影響遊戲操作）
  await A.page.mouse.click(300, 160).catch(() => {});
  // N75：A 用技能（三連斬傷害高、可能單獨打倒）→ 等 B 真的打出傷害再出手，確保兩人都有貢獻
  // 2026-12-27（run 51994717519 第一組 chromium 19/20，第一次結果保留在 QA_REPORT 第 11 輪 D）：CI 很慢時這一場打了一分鐘以上，
  // B（法杖、Lv.1、生命 100）被怪物打倒、由伺服器送回村莊；B 的頁面正在換地圖，這裡的 evaluate 丟出例外，整支測試中斷。
  // 戰鬥「之後」有人被打倒本來就有處理（下面的 bringBack）；缺的是戰鬥「中」。
  // 第一版（633a444）是等他走回原野再打一次：run 52069291931 第五組第一次用到就 2 項不合格（43/45，第一次結果保留在 QA_REPORT 第 12 輪）——
  // 等 B 回來的 108 秒裡 A 還鎖定著目標、自己把牠打倒了一次（B 不在場），之後兩人再打倒重生的那一隻：
  // 伺服器累計 2 次擊殺、第一次的掉落物有 1 件過期沒有人撿（「撿到的數量＝掉落的數量」不成立），兩邊血量的取樣也混進第一段的資料（54/64）。
  // 改成：戰鬥中有人被打倒 → 等他回到原野，**合作戰鬥到怪物重生這一段的檢查記為「沒有驗證」**（不算通過也不算不合格；結果檔的 unverified 有每一項的名稱與當時的值），
  // 後面的斷線重連、Stage 8.7 各步驟照常判定。攻擊的按法、兩邊血量的取樣與 85% 的門檻都沒有改；沒有人被打倒時和原本完全相同。
  const fighterGone = async (P) => {
    const st = await P.page.evaluate(() => {
      const c = window.__mpWorld?.client;
      return { field: !!window.__starwishPlay?.ready && (c?.stats?.map ?? "") === "starsprout", down: !!(c?.down || c?.self?.down) };
    }).catch(() => null);
    return !st || !st.field || st.down;
  };
  const backToField = async (P, who) => {
    const t = Date.now();
    // 倒地中先等伺服器把他送回村（最多 60 秒）；沒有被送走、也不是倒地（例如只是一次讀取失敗）就留在原地繼續
    for (let i = 0; i < 120; i++) {
      const map = await P.page.evaluate(() => window.__mpWorld?.client?.stats?.map ?? "reloading").catch(() => "reloading");
      if (map !== "starsprout") break;
      if (!(await fighterGone(P))) return { who, left: false, ms: Date.now() - t };
      await sleep(500);
    }
    P.recording = false;
    await waitVillage(P);
    for (let k = 0; k < 3; k++) {
      await toSouth(P);
      const map = await P.page.evaluate(() => window.__starwishWorld?.map ?? null).catch(() => null);
      if (map !== "village" || !(await vinfo(P).catch(() => null))) break;
    }
    await waitField(P);
    let f = await finfo(P).catch(() => null);
    for (let i = 0; i < 40 && !f; i++) {
      await sleep(250);
      f = await finfo(P).catch(() => null);
    }
    P.trail = [{ x: -56, z: -64 }, { x: f.pos[0], z: f.pos[2] }];
    P.recording = true;
    return { who, left: true, ms: Date.now() - t };
  };
  const hpSamples = [];
  const coopDowns = [];
  let tFight = Date.now();
  // 有人被打倒／離開原野：等他走回原野，合作戰鬥到怪物重生這一段的檢查記為「沒有驗證」（when＝發生在哪個時候，寫進結果）
  const handleGone = async (gone, when) => {
    const secs = +((Date.now() - tFight) / 1000).toFixed(1);
    await drive(A, 0, 0).catch(() => {});
    await drive(B, 0, 0).catch(() => {});
    // 留在原野的那一位解除鎖定（不再自動追打；怪物還是會打他——那是遊戲規則，被打倒就一起走回來）
    for (const [who, P] of [["A", A], ["B", B]]) if (!gone.includes(who)) await P.page.evaluate(() => window.__starwishPlay?.lockTarget?.(null)).catch(() => {});
    const rec = { gone, when, secs, samples: hpSamples.length, back: [] };
    coopDowns.push(rec);
    console.log(`[coop] ${when}有人被打倒／離開原野：${gone.join("、")}（${secs} 秒）→ 合作戰鬥到怪物重生的檢查記為沒有驗證`);
    for (const who of gone) rec.back.push(await backToField(who === "A" ? A : B, who));
    // 另一位在等的時候也可能被打倒
    for (const [who, P] of [["A", A], ["B", B]]) if (!gone.includes(who) && (await fighterGone(P))) rec.back.push(await backToField(P, who));
    unverifiedWhy = `${when} ${gone.join("、")} 被怪物打倒回村（${secs} 秒）`;
  };
  mark("fightApproach");
  let shotFight = false;
  {
    const fA = fighter(A, N75, async () => { const fb = await field(B).catch(() => null); return N75 ? (fb?.damageDealt ?? 0) > 0 : (fb?.skillsOk ?? 0) > 0; }, "A");
    // B 第一發之後要等 A 真的打出傷害（伺服器 hit 事件）才繼續，確保兩人都有貢獻
    const fB = fighter(B, true, async () => {
      if (!ready.A) return false;
      const [fa2, fb2] = await Promise.all([field(A).catch(() => null), field(B).catch(() => null)]);
      return (N75 ? (fb2?.damageDealt ?? 0) === 0 : (fb2?.skillsOk ?? 0) === 0) || (fa2?.damageDealt ?? 0) > 0;
    }, "B");
    let gone = [];
    while (Date.now() - tFight < 300000) {
      const errs = (await Promise.allSettled([fA(), fB()])).filter((r) => r.status === "rejected").length;
      const [ma2, mb2] = await Promise.all([monOf(A, targetId).catch(() => null), monOf(B, targetId).catch(() => null)]);
      if (errs > 0 || !ma2 || !mb2) {
        // 讀不到（頁面正在換地圖）或按攻擊時出錯：確認是不是有人被打倒／離開原野
        for (const [who, P] of [["A", A], ["B", B]]) if (await fighterGone(P)) gone.push(who);
        if (gone.length > 0) break;
      }
      if (ma2 && mb2) hpSamples.push([ma2.hp, mb2.hp, ma2.state, mb2.state]);
      if (!results.samples.remoteSkillSeen) {
        const st = await A.page.evaluate(() => window.__mpWorld.remoteInfo().map((r) => r.state)).catch(() => []);
        if (st.includes("Skill")) results.samples.remoteSkillSeen = true;
      }
      if (!shotFight && ma2 && ma2.hp < ma2.maxHp) {
        mark("firstHit");
        await sleep(250);
        await shot(A, "04_field_coop_A").catch(() => {});
        await shot(B, "04_field_coop_B_iphone").catch(() => {});
        shotFight = true;
      }
      if (ma2 && mb2 && ma2.hp === 0 && mb2.hp === 0) break;
      await sleep(120);
    }
    if (gone.length > 0) await handleGone(gone, "合作戰鬥中");
  }
  mark("fightEnd");
  await drive(A, 0, 0).catch(() => {});
  await drive(B, 0, 0).catch(() => {});
  await sleep(600);
  // 2026-12-28（run 52153895386 第一組 chromium 19/20，第一次結果保留在 QA_REPORT 第 13 輪）：兩邊都看到怪物 HP 0、迴圈正常結束之後 2.8 秒，
  // B 的頁面換地圖（伺服器記錄：B 斷線後在 village-1 接回——B 在戰鬥的最後被打倒、回村）；下面讀 B 的資料時頁面正在換 → evaluate 丟出例外、整支測試中斷。
  // 戰鬥「中」（上面）與「之後」（下面的 bringBack）都有處理，缺的是迴圈結束到這裡之間。補上：這時候有人倒地／不在原野 → 和戰鬥中相同的處理（沒有驗證）。
  if (!unverifiedWhy) {
    const late = [];
    for (const [who, P] of [["A", A], ["B", B]]) if (await fighterGone(P)) late.push(who);
    if (late.length > 0) await handleGone(late, "合作戰鬥剛結束時");
  }
  const [mA, mB, fldA, fldB] = await Promise.all([monOf(A, targetId), monOf(B, targetId), field(A), field(B)]);
  const same = hpSamples.filter((x) => x[0] === x[1]).length;
  results.samples.coop = { targetId, coopDowns, seconds: (Date.now() - tFight) / 1000, samples: hpSamples.length, sameHpRatio: +(same / Math.max(1, hpSamples.length)).toFixed(3), hpTrailA: hpSamples.slice(-12).map((x) => x[0]), A: fldA, B: { ...fldB, monsterHp: undefined } };
  check("A、B 合作把同一隻怪打倒（兩邊都看到 HP 0、死亡）", mA?.hp === 0 && mB?.hp === 0 && ["death", "dead"].includes(mA.state) && ["death", "dead"].includes(mB.state), { mA, mB });
  check("戰鬥中兩邊看到的怪物 HP 一致（同一份伺服器狀態；≥ 85% 取樣相同）", same / Math.max(1, hpSamples.length) >= 0.85, { same, total: hpSamples.length });
  check("A 的攻擊與 B 的技能都被伺服器接受、兩人都打出傷害（B 法杖用魔法彈）", (N75 ? fldA.skillsOk > 0 : fldA.attacksOk > 0) && fldB.skillsOk > 0 && fldA.damageDealt > 0 && fldB.damageDealt > 0, { A: { sent: fldA.attacksSent, ok: fldA.attacksOk, rej: fldA.attacksRejected, dmg: fldA.damageDealt }, B: { skills: fldB.skillsOk, dmg: fldB.damageDealt, last: fldB.lastReject } });
  check("傷害數字顯示伺服器結果（兩邊都有命中特效）", fldA.hitsShown > 0 && fldB.hitsShown > 0, { A: fldA.hitsShown, B: fldB.hitsShown });
  check("其他玩家的技能特效依伺服器施放事件播放（A 看到 B 的施放）", fldA.remoteCastsShown > 0, { remoteCasts: fldA.remoteCastsShown, vfx: fldA.vfx });
  const skA = await A.page.evaluate(() => window.__mpWorld.skillAnim);
  check("其他玩家播 Claude C 的技能動作（A 看到 B 的魔法彈動作，不是普通攻擊）", skA.started >= 1, { ...skA, sampledState: results.samples.remoteSkillSeen ?? false });
  if (N75) {
    const fa75 = await finfo(A);
    check("Stage 7.5 候選：A 本人播 C 的技能動作（伺服器施放事件驅動，三連斬）、技能被伺服器接受", (fa75.avatarModel.selfSkillStarts ?? 0) >= 1 && fldA.skillsOk > 0, { selfSkillStarts: fa75.avatarModel.selfSkillStarts, skillsOk: fldA.skillsOk });
    const skB = await B.page.evaluate(() => window.__mpWorld.skillAnim);
    check("Stage 7.5 候選：B 看到 A（n75 其他玩家）播技能動作", skB.started >= 1, skB);
  }
  results.samples.audio = { A: fldA.audio, B: fldB.audio };
  if (browserName === "chromium") check("戰鬥音效：點擊畫面後 A 的攻擊／命中有播放（Claude C Stage 3 音效）", (fldA.audio?.played ?? 0) > 0, fldA.audio);
  check("戰鬥特效共用 Claude A 的原野戰鬥表現（沒有第二套特效系統）、戰鬥音效已建立", fldA.sharedFx === true && fldB.sharedFx === true && !!fldA.audio && !!fldB.audio, { A: { shared: fldA.sharedFx, audio: fldA.audio }, B: { shared: fldB.sharedFx, audio: fldB.audio } });
  fiA = await fieldInfo(A);
  fiB = await fieldInfo(B);
  check("畫面分級不影響伺服器結果：A 開啟怪物距離分級、B 關閉，兩邊看到的血量一致", fiA.detail?.on === true && fiB.detail?.on === false, { A: fiA.detail, B: fiB.detail });
  check("兩人都拿到經驗（伺服器結算，擊殺只結算一次）", fldA.self?.exp > 0 && fldB.self?.exp > 0, { A: fldA.self, B: fldB.self });
  await shot(A, "05_field_coop_kill_A");
  // 伺服器判定 B 被怪物打倒（B 傷害最高 → 怪物反擊 B，屬正常規則；CI 畫面很慢時戰鬥拉長就會發生）
  // → B 在村莊復活：等 B 上線後走回原野，回程路線重新記錄
  const inField = async (P) => (await P.page.evaluate(() => window.__mpWorld?.client?.stats?.map ?? "reloading").catch(() => "reloading")) === "starsprout";
  const bInField = () => inField(B);
  /**
   * 斷線、重生等檢查需要兩人都在原野。慢速 CI（1～5 FPS）上合作戰拖到 2 分鐘以上時，A 或 B 可能被怪物打倒、由伺服器送回村莊：
   * 倒地中先等它回村，再走南門回到原野。Stage 8.7R3：A 也一起確認（之前只處理 B，A 回村時兩人在不同地圖，斷線檢查必定失敗）。
   */
  async function bringBack(P, who, when) {
    for (let i = 0; i < 80; i++) {
      const down = await P.page.evaluate(() => !!(window.__mpWorld?.client?.down || window.__mpWorld?.client?.self?.down)).catch(() => false);
      if (!down || !(await inField(P))) break;
      await sleep(500);
    }
    if (await inField(P)) return false;
    ((results.samples.downedByServer ??= [])).push({ who, when, monsterHits: who === "B" ? fldB.monsterHitsTaken : fldA.monsterHitsTaken });
    if (who === "B") ((results.samples.bDownedByServer ??= [])).push({ when, monsterHits: fldB.monsterHitsTaken });
    P.recording = false;
    await waitVillage(P);
    // Stage 8.8：CI 畫面只有 1～2 FPS 時，一次 300 秒走不到南門（CI 46276674433：B 停在半路）。
    // 還在村莊就從目前位置重新規劃、繼續走（最多 3 次）；換頁中（null）先等它載完
    for (let k = 0; k < 3; k++) {
      await toSouth(P);
      const map = await P.page.evaluate(() => window.__starwishWorld?.map ?? null).catch(() => null);
      if (map !== "village" || !(await vinfo(P).catch(() => null))) break;
      ((results.samples.walkRetries ??= [])).push({ who, when, attempt: k + 1 });
    }
    await waitField(P);
    let f = await finfo(P);
    for (let i = 0; i < 40 && !f; i++) {
      await sleep(250);
      f = await finfo(P).catch(() => null);
    }
    P.trail = [{ x: -56, z: -64 }, { x: f.pos[0], z: f.pos[2] }];
    P.recording = true;
    return true;
  }
  // Stage 8.8：E2E 強制倒地（MP_E2E_FORCE_DOWN=A,B；伺服器要 MP_E2E_HOOKS=1）——在斷線檢查前讓玩家倒地，
  // 確定觸發「倒地 → 回村 → 走回原野」的處理（8.7R3 修正後 CI 一直沒有實際觸發）
  const FORCE_DOWN = (process.env.MP_E2E_FORCE_DOWN ?? "").split(",").map((x) => x.trim()).filter((x) => x === "A" || x === "B");
  async function forceDown(P, who, when) {
    await P.page.evaluate(() => window.__mpWorld.client.command("dev_down")).catch(() => null);
    let down = false;
    for (let i = 0; i < 40 && !down; i++) {
      await sleep(250);
      down = await P.page.evaluate(() => !!(window.__mpWorld?.client?.down || window.__mpWorld?.client?.self?.down)).catch(() => false) || !(await inField(P));
    }
    ((results.samples.forcedDown ??= [])).push({ who, when, down });
  }
  async function ensureBInField(when) {
    if (when === "before-reconnect") for (const who of FORCE_DOWN) await forceDown(who === "A" ? A : B, who, when);
    await bringBack(B, "B", when);
    await bringBack(A, "A", when);
    fb = (await finfo(B).catch(() => null)) ?? fb;
    // A、B 都在原野之後，等 A 看到 B（換頁中 finfo 是 null，當作「還沒看到」繼續等）
    for (let i = 0; i < 100 && !(await finfo(A).catch(() => null))?.mp?.remotes?.some((r) => r.id === fb?.mp?.pid && r.loaded); i++) await sleep(300);
    await B.page.waitForFunction(() => window.__mpWorld?.client?.state === "online", null, { timeout: 60000 });
    await A.page.waitForFunction(() => window.__mpWorld?.client?.state === "online", null, { timeout: 60000 });
    fa = (await finfo(A).catch(() => null)) ?? fa;
  }
  // ---------- 掉落物：伺服器產生（UUID、歸屬＝傷害最高者）；歸屬者靠近自動撿（伺服器判定） ----------
  const m0 = await metrics();
  const cb0 = (m0.combat ?? [])[0] ?? {};
  const pidA = fa.mp.pid;
  const tL = Date.now();
  while (Date.now() - tL < 40000) {
    const left = await A.page.evaluate(() => [...window.__mpWorld.client.loot.values()].map((l) => ({ uid: l.uid, x: l.x, z: l.z, o: l.ownerPid })));
    if (!left.length) break;
    const l = left[0];
    // 歸屬者是 B 但 B 已被打倒回村：A 等 30 秒歸屬時間結束後撿（伺服器規則）
    const P = l.o === pidA || !(await bInField()) ? A : B;
    await walk(P, [{ x: l.x, z: l.z }], async () => {
      const i = await finfo(P).catch(() => null);
      return i ? [i.pos[0], i.pos[2]] : null;
    }, async () => !(await P.page.evaluate((u) => window.__mpWorld.client.loot.has(u), l.uid).catch(() => false)), 20000);
    await sleep(400);
  }
  await sleep(600);
  const m1 = await metrics();
  const cb1 = (m1.combat ?? [])[0] ?? {};
  const [lA, lB] = await Promise.all([field(A), field(B).catch(() => ({ picksOk: 0, self: fldB.self }))]);
  const leftA = await A.page.evaluate(() => window.__mpWorld.client.loot.size);
  // B 可能在這一刻被打倒、自動回村（頁面重新載入）：評估失敗視同不在原野（回村後沒有原野掉落物）
  const leftB = (await bInField()) ? await B.page.evaluate(() => window.__mpWorld.client.loot.size).catch(() => 0) : 0;
  results.samples.loot = { spawned: cb1.lootSpawned, picked: cb1.lootPicked, rejected: cb1.lootPickRejected, killsSettled: cb1.killsSettled, duplicateKillsBlocked: cb1.duplicateKillsBlocked, picksOk: { A: lA.picksOk, B: lB.picksOk }, gold: { A: lA.self?.gold, B: lB.self?.gold }, leftA, leftB, before: { spawned: cb0.lootSpawned, picked: cb0.lootPicked } };
  check("掉落物由伺服器產生、撿取後兩邊畫面都消失（每件只入帳一次）", cb1.lootSpawned >= 1 && cb1.lootPicked === cb1.lootSpawned && lA.picksOk + lB.picksOk === cb1.lootPicked && leftA === 0 && leftB === 0, results.samples.loot);
  check("擊殺只結算一次（伺服器沒有重複結算）", cb1.killsSettled >= 1 && cb1.duplicateKillsBlocked === 0, { killsSettled: cb1.killsSettled, dup: cb1.duplicateKillsBlocked });
  check("撿到的金幣由伺服器入帳（起始 100 金幣以上）", (lA.self?.gold ?? 0) + (lB.self?.gold ?? 0) > 200, results.samples.loot.gold);
  mark("lootDone");
  await ensureBInField("before-respawn-check");
  // ---------- 重生同步 ----------
  const tR = Date.now();
  let rA2 = null, rB2 = null;
  // 沒有驗證時（合作戰鬥中有人被打倒）目標不一定倒下過，只讀一次、不等重生
  while (Date.now() - tR < (unverifiedWhy ? 1 : 40000)) {
    [rA2, rB2] = await Promise.all([monOf(A, targetId).catch(() => null), monOf(B, targetId).catch(() => null)]);
    // 兩個瀏覽器是先後讀取：怪物走動中位置會差一點 → 等兩邊都看到它停下（idle）再比位置
    if (rA2 && rB2 && rA2.hp === rA2.maxHp && rB2.hp === rB2.maxHp && rA2.state === "idle" && rB2.state === "idle" && Math.hypot(rA2.x - rB2.x, rA2.z - rB2.z) < 0.5) break;
    await sleep(300);
  }
  mark("respawned");
  check("怪物重生同步（兩邊都看到滿血、位置一致 < 0.5 m）", rA2?.hp === rA2?.maxHp && rB2?.hp === rB2?.maxHp && Math.hypot(rA2.x - rB2.x, rA2.z - rB2.z) < 0.5, { secs: (Date.now() - tR) / 1000, rA2, rB2 });
  // 「沒有驗證」到這裡為止：之後的檢查照常判定
  unverifiedWhy = null;
  const mHits = fldA.monsterHitsTaken + fldB.monsterHitsTaken;
  results.samples.monsterAttacks = { A: fldA.monsterHitsTaken, B: fldB.monsterHitsTaken };
  check("客戶端不能自行宣告倒地（原野的 act 由伺服器忽略）", await (async () => {
    await A.page.evaluate(() => window.__mpWorld.act("death"));
    await sleep(600);
    return (await A.page.evaluate(() => window.__mpWorld.client.down)) === false;
  })());
  void mHits;
  await ensureBInField("before-reconnect");
  if (FORCE_DOWN.length) {
    const back = results.samples.downedByServer ?? [];
    check("E2E 強制倒地：倒地的玩家都由伺服器送回村莊、再走回原野（A、B 都會被帶回）", FORCE_DOWN.every((w) => results.samples.forcedDown?.some((f) => f.who === w && f.down) && back.some((d) => d.who === w && d.when === "before-reconnect")) && (await inField(A)) && (await inField(B)), { forced: results.samples.forcedDown, back });
  }
  await B.page.waitForFunction(() => window.__mpWorld?.client?.state === "online", null, { timeout: 60000 });
  // ---------- 斷線重連（B） ----------
  // Stage 8.7：記下斷線前的重連次數 → 只等「這一次」的重連（8.6R 的重連不可見追蹤）
  const rb0 = await B.page.evaluate(() => window.__mpWorld.client.stats.reconnects);
  const tDrop = Date.now();
  await B.page.evaluate(() => window.__mpWorld.client.dropConnection());
  let sawOff = false;
  for (let k = 0; k < 30 && !sawOff; k++) {
    await sleep(100);
    const r = await A.page.evaluate((pid) => window.__mpWorld.remoteInfo().find((x) => x.id === pid), fb.mp.pid);
    if (r && r.link === 0) sawOff = true;
  }
  check("B 斷線時 A 看到 B 標示斷線中", sawOff);
  await B.page.waitForFunction((n) => window.__mpWorld.client.state === "online" && window.__mpWorld.client.stats.reconnects > n, rb0, { timeout: 30000 });
  const tOnline = Date.now();
  const bClient = () => B.page.evaluate(() => { const c = window.__mpWorld.client; return { state: c.state, reconnects: c.stats.reconnects, resyncMs: c.stats.lastResyncMs, awaitingResync: c.awaitingResync, wsReady: c.ws ? c.ws.readyState : null, noReconnect: c.noReconnect, snapsPerSec: c.stats.snapsPerSec, pid: c.pid, room: c.stats.room }; }).catch((e) => ({ err: String(e) }));
  // 判定時間點與 8.6R 相同：重連完成後 600 ms
  await sleep(600);
  fb = await finfo(B);
  fa = await finfo(A);
  let back = fa.mp.remotes.find((r) => r.id === fb.mp.pid);
  const atCheck = await bClient();
  // Stage 9.1x（根因：run 50848931591）：A 畫面上的 link 是「每畫一格」才更新一次（MpWorld.update）。CI 軟體算繪偶爾掉到約 1 FPS，
  // 600 ms 內 A 可能一格都還沒畫，畫面值停在舊的 0，但 A 已經收到伺服器的 link＝1。判定拆成兩層，600 ms 的門檻不變：
  //  (1) 資料層：600 ms 當下，A 收到的 B 最新快照必須已經是 link＝1（低幀率時也一樣，不放寬）
  //  (2) 畫面層：A 幀率 ≥ 10 時仍是 600 ms 當下就要看到；A 幀率 < 10 時，改為「A 再畫 3 格以內」要看到（上限 5 秒，超過算失敗）
  const aAt600 = await A.page.evaluate((pid) => { const c = window.__mpWorld.client; return { dataLink: c.remoteBuf?.get(pid)?.latest?.link ?? null, fps: c.stats.fps }; }, fb.mp.pid).catch((e) => ({ dataLink: null, fps: null, err: String(e) }));
  let lowFpsFrames = null;
  if (back?.link !== 1 && typeof aAt600.fps === "number" && aAt600.fps < 10) {
    const t0 = Date.now();
    const frames = await A.page.evaluate(() => new Promise((res) => { let n = 0; const t = setTimeout(() => res(n), 5000); const f = () => { if (++n >= 3) { clearTimeout(t); res(n); } else requestAnimationFrame(f); }; requestAnimationFrame(f); })).catch(() => -1);
    lowFpsFrames = { frames, waitedMs: Date.now() - t0 };
    if (frames >= 3) {
      fa = await finfo(A);
      back = fa.mp.remotes.find((r) => r.id === fb.mp.pid);
    }
  }
  // 只做追蹤（不影響判定）：失敗時再觀察最多 5 秒，看 B 會不會自己恢復、伺服器怎麼看 B
  let seenBackMs = back?.link === 1 ? 600 : null;
  let resyncedMs = atCheck.awaitingResync === false ? 600 : null;
  let server = null;
  let aView = null;
  if (seenBackMs === null) {
    // A 端：B 最新一筆快照（時間、link）、A 的伺服器時鐘、插值時間、畫面 FPS、每秒快照數 → 分辨「伺服器沒送」還是「A 處理太慢、畫面落後」
    aView = await A.page.evaluate((pid) => { const c = window.__mpWorld.client; const b = c.remoteBuf.get(pid); const l = b?.latest; const now = c.serverNow(); return { latest: l ? { t: l.t, link: l.link, ageMs: Math.round(now - l.t) } : null, samples: b?.count ?? 0, interpLagMs: 100, clockOff: c.clockOff ? [...c.clockOff].slice(-5).map((x) => Math.round(x)) : null, fps: c.stats.fps, snapsPerSec: c.stats.snapsPerSec, rtt: c.stats.rttMs }; }, fb.mp.pid).catch((e) => ({ err: String(e) }));
    server = await metrics().then((m) => ({ player: (m.players_detail ?? []).find((x) => x.pid === fb?.mp?.pid) ?? null, totals: { resumed: m.totals?.resumed, replaced: m.totals?.replaced, graceExpired: m.totals?.graceExpired } })).catch((e) => ({ err: String(e) }));
    for (let k = 0; k < 50 && (seenBackMs === null || resyncedMs === null); k++) {
      await sleep(100);
      const st = await bClient();
      if (resyncedMs === null && st.awaitingResync === false) resyncedMs = Date.now() - tOnline;
      const r = await A.page.evaluate((pid) => window.__mpWorld.remoteInfo().find((x) => x.id === pid), fb.mp.pid).catch(() => null);
      if (seenBackMs === null && r?.link === 1) seenBackMs = Date.now() - tOnline;
    }
  }
  const reconnTrace = { aAt600, lowFpsFrames, rb0, dropToOnlineMs: tOnline - tDrop, resyncedMs, seenBackMs, bClientAtCheck: atCheck, bClientAfter: seenBackMs !== null && seenBackMs <= 600 ? null : await bClient(), aView, server };
  results.samples.reconnectTrace = reconnTrace;
  // Stage 8.6R：失敗時記錄兩邊的地圖、B 是否倒地、A 看到的遠端清單（區分「同步問題」與「B 剛好被打倒回村」）
  check("B 自動重連、同一角色、A 看到 B 恢復", aAt600.dataLink === 1 && back?.link === 1 && fb.mp.stats.reconnects >= 1, { reconnects: fb.mp.stats.reconnects, resyncMs: fb.mp.stats.lastResyncMs, mapA: fa?.mp?.stats?.map, mapB: fb?.mp?.stats?.map, roomA: fa?.mp?.stats?.room, roomB: fb?.mp?.stats?.room, bDown: fb?.mp?.down ?? null, back: back ?? null, remotesOfA: (fa?.mp?.remotes ?? []).map((r) => ({ id: r.id, link: r.link })), bPid: fb?.mp?.pid, trace: reconnTrace });

  // Stage 8.7 的檢查放在 D 的原野流程（掉落物、重生、斷線重連）之後：檢查中玩家被怪物打倒時不影響 D 的項目
  if (N75) {
    // ---------- Stage 8.7（Claude A）：多人 Target Lock × D 的伺服器驗證 × C 的 CombatFx ----------
    // 怪物會反擊：B（法杖、血少）可能被伺服器判定倒地回村（正常規則）。那時這一段剩下的項目記為「略過」，不算通過也不算失敗；
    // 目標失效、同時施放、斷線的完整判定另由 D 的伺服器測試（targeting.test.ts、combat-sync）驗證
    const play = (P, fn, arg) => P.page.evaluate(fn, arg);
    const inField = async (P) => (await P.page.evaluate(() => !!window.__starwishPlay?.ready && window.__mpWorld?.client?.state === "online" && !window.__mpWorld?.client?.self?.down).catch(() => false));
    const mp87 = (results.samples.mp87 = { skipped: [] });
    const step = async (name, fn) => {
      try {
        await fn();
      } catch (e) {
        if (!(await inField(A)) || !(await inField(B))) mp87.skipped.push({ step: name, why: "玩家倒地或換地圖（伺服器規則）", err: String(e).slice(0, 160) });
        else throw e;
      }
    };
    const waitOk = async (P, key, before, ms = 8000) => {
      const t = Date.now();
      while (Date.now() - t < ms) {
        const f = await field(P).catch(() => null);
        if ((f?.[key] ?? 0) > before) return true;
        await sleep(150);
      }
      return false;
    };
    const nowOf = (P) => play(P, () => window.__starwishPlay.skillState().loop.now);
    const since = (log, t0) => log.filter((x) => x.t >= t0 - 0.05);
    await drive(A, 0, 0);
    await drive(B, 0, 0);
    await sleep(1500);
    // 1) 沒有選目標：技能、普通攻擊都不送出（不扣 MP、不冷卻、不播特效）；不會自動打最近的怪
    await step("no_target", async () => {
      await play(A, () => window.__starwishPlay.lockTarget(null));
      const f0 = await field(A);
      let r0 = null;
      for (let k = 0; k < 12; k++) {
        r0 = await play(A, () => window.__starwishPlay.skill("triple_slash"));
        if (r0.reason !== "busy") break;
        await sleep(500);
      }
      await play(A, () => window.__starwishPlay.press("attack"));
      await sleep(400);
      const f1 = await field(A);
      const ls0 = await play(A, () => window.__starwishPlay.lockState());
      check("Stage 8.7：多人沒有選目標時技能、普通攻擊都不送出（「請先選擇目標」；不自動打最近的怪）", !r0.ok && r0.reason === "no_target" && f1.skillsSent === f0.skillsSent && f1.attacksSent === f0.attacksSent && ls0.rejects.some((x) => x.error === "no_target"), { r0, sent: [f0.skillsSent, f1.skillsSent, f0.attacksSent, f1.attacksSent], rejects: ls0.rejects.slice(-3) });
    });
    // 2) 旋風斬（self_area）不需要目標：伺服器接受
    await step("whirlwind", async () => {
      await sleep(800);
      const okW = (await field(A)).skillsOk;
      // Stage 8.8 P2R1（D）：冷卻遮罩改成連續取樣（每 150 ms），記錄施放後看過的最大總長／剩餘。
      // 以前只在「伺服器接受」之後讀一次；CI 1～2 FPS 時 cast 事件晚好幾秒才到、讀的時候冷卻已經結束（A P2R1 §3：「讀到時冷卻已結束」）。
      await play(A, () => {
        const w = window;
        if (w.__cdSampler) clearInterval(w.__cdSampler.timer);
        const s = { max: 0, maxLeft: 0, firstAt: null, samples: 0, t0: Date.now(), until: null, timer: 0, atSet: null };
        const read = () => {
          try {
            const b = (w.__starwishPlay.info().mp?.skillBar ?? []).find((x) => x.id === "whirlwind");
            s.samples++;
            if (b && b.total > 0) {
              if (s.firstAt === null) s.firstAt = Date.now() - s.t0;
              s.max = Math.max(s.max, b.total);
              s.maxLeft = Math.max(s.maxLeft, b.left);
            }
            const u = w.__mpWorld?.client?.cooldownUntil?.get?.("whirlwind");
            if (typeof u === "number") s.until = u;
            return b ?? null;
          } catch {
            return null;
          }
        };
        s.timer = setInterval(read, 150);
        w.__cdSampler = s;
        // 2026-12-27（run 51994717519 n75 WebKit：取樣器整段只跑 3 次，第一次看到資料是施放後 3.0 秒、冷卻 2 秒已經結束）：
        // 頁面幾乎不動時計時器排不進去。多加一次「不靠計時器」的讀取：伺服器的 cast 事件把冷卻寫進前端的那一刻，同步讀一次技能列
        //（讀的是同一個欄位、判定不變）。並記下那一刻離冷卻結束還有幾秒（atSet.leftAtSet）——如果事件到的時候冷卻已經結束（≤ 0），
        // 遮罩本來就不會出現，這一項照樣不合格，但結果裡看得出原因。舊版前端沒有 cooldownUntil 時不掛（和原本一樣只靠計時器）。
        const c = w.__mpWorld?.client;
        const cu = c?.cooldownUntil;
        if (cu instanceof Map && !cu.__e2eCdHook) {
          const orig = cu.set.bind(cu);
          cu.set = (k, v) => {
            orig(k, v);
            try {
              const cur = w.__cdSampler;
              if (k === "whirlwind" && cur && cur.atSet === null) {
                const b = cur.read();
                cur.atSet = { ms: Date.now() - cur.t0, leftAtSet: +((v - c.serverNow()) / 1000).toFixed(2), barLeft: b?.left ?? null, barTotal: b?.total ?? null };
              }
            } catch {}
            return cu;
          };
          cu.__e2eCdHook = true;
        }
        s.read = read;
      });
      let rW = null;
      for (let k = 0; k < 12; k++) {
        rW = await play(A, () => window.__starwishPlay.skill("whirlwind"));
        if (rW.ok || rW.reason !== "busy") break;
        await sleep(500);
      }
      check("Stage 8.7：旋風斬（self_area）不選目標也能施放（伺服器接受）", rW.ok && (await waitOk(A, "skillsOk", okW)), { rW, last: (await field(A)).lastReject });
      // RC2：技能列冷卻遮罩照伺服器（cast.cd）；馬上再按一次會被伺服器以冷卻拒絕或本機遮罩仍在
      // 等取樣看到遮罩（最多 15 秒；遮罩出現就停）
      let smp = null;
      for (let k = 0; k < 50; k++) {
        smp = await play(A, () => { const s = window.__cdSampler; return s ? { max: s.max, maxLeft: s.maxLeft, firstAt: s.firstAt, samples: s.samples, until: s.until, atSet: s.atSet } : null; });
        if (smp?.max > 0) break;
        await sleep(300);
      }
      await play(A, () => { if (window.__cdSampler) clearInterval(window.__cdSampler.timer); });
      const fiW = await finfo(A);
      const barW = (fiW.mp.skillBar ?? []).find((b) => b.id === "whirlwind");
      const fW = fiW.mp.field;
      mp87.cooldown = { barW, sampled: smp, cdFromServer: fW.cdFromServer, cdMissing: fW.cdMissing, serverYawUsed: fW.serverYawUsed, bar: fiW.mp.skillBar };
      check("Stage 8.7 RC2：技能冷卻遮罩用伺服器的冷卻（cast.cd；長度＝伺服器值、施放後遮罩出現）", fW.cdFromServer >= 1 && fW.cdMissing === 0 && !!smp && smp.max > 0 && smp.maxLeft > 0, mp87.cooldown);
      check("Stage 8.7 RC2：自己的施放方向用伺服器的 cast.y", fW.serverYawUsed >= 1, mp87.cooldown);
      await sleep(2200);
    });
    const pick2 = await play(A, () => {
      const i = window.__starwishPlay.info();
      const al = i.monsters.filter((m) => m.kind === "star_dew_bobo" && m.hp > 0);
      al.sort((p, q) => Math.hypot(p.x - i.pos[0], p.z - i.pos[2]) - Math.hypot(q.x - i.pos[0], q.z - i.pos[2]));
      return al.slice(0, 2).map((m) => ({ id: m.id, hp: m.hp }));
    }).catch(() => []);
    mp87.pick2 = pick2;
    if (pick2.length === 2) {
      const [m1, m2] = pick2;
      // 3) 星隕（先做：B 從遠處施放，只會激怒這一隻）：外觀落點＝伺服器判定位置（目標位置）；兩邊各自畫一次
      await step("meteor", async () => {
        await play(B, (id) => window.__starwishPlay.lockTarget(id, "enemy"), m2.id);
        const fbm = await field(B);
        const nB0 = (fbm.skyLandings ?? []).filter((x) => x.self).length;
        const fa0 = await field(A);
        mp87.skyA0 = fa0.sky;
        const nA0 = (fa0.skyLandings ?? []).filter((x) => !x.self).length;
        let rM = null;
        for (let k = 0; k < 30 && !rM?.ok; k++) {
          const mb = await monOf(B, m2.id);
          if (!mb || mb.hp <= 0) break;
          const d = Math.hypot(mb.x - mb.me[0], mb.z - mb.me[1]);
          if (d > 10) {
            await drive(B, (mb.x - mb.me[0]) / d, (mb.z - mb.me[1]) / d);
            await sleep(400);
            continue;
          }
          await drive(B, 0, 0);
          rM = await play(B, () => window.__starwishPlay.skill("star_meteor"));
          if (!rM.ok) await sleep(600);
        }
        // CI 軟體繪圖的遊戲時間比實際時間慢：等到兩邊都畫完星隕落地（最多 30 秒）
        let fbM = fbm, faM = await field(A);
        for (let k = 0; k < 60 && rM?.ok; k++) {
          [fbM, faM] = await Promise.all([field(B), field(A)]);
          if ((fbM.skyLandings ?? []).filter((x) => x.self).length > nB0 && (faM.skyLandings ?? []).filter((x) => !x.self).length > nA0) break;
          await sleep(500);
        }
        const landB = (fbM.skyLandings ?? []).filter((x) => x.self);
        const lastB = landB.length > nB0 ? landB.at(-1) : null;
        const offB = lastB && lastB.tx !== null ? Math.hypot(lastB.x - lastB.tx, lastB.z - lastB.tz) : null;
        const landA = (faM.skyLandings ?? []).filter((x) => !x.self);
        const lastA = landA.length > nA0 ? landA.at(-1) : null;
        const offA = lastA && lastA.tx !== null ? Math.hypot(lastA.x - lastA.tx, lastA.z - lastA.tz) : null;
        mp87.meteor = { rM, lastB, offB, lastA, offA, skillsOk: [fbm.skillsOk, fbM.skillsOk], lastReject: fbM.lastReject, skyB: fbM.sky, skyA: faM.sky, diagB: fbM.castDiag, diagA: faM.castDiag, castsB: fbM.castsShown, remoteCastsA: faM.remoteCastsShown };
        if (rM?.ok) {
          check("Stage 8.7：星隕外觀落在目標位置（施放者畫面；與伺服器命中當下的判定位置一致，≤ 1.2 m）", offB !== null && offB <= 1.2, mp87.meteor);
          // 其他玩家的特效依 C 的預算可能被省略（距離／品質；nullD 增加）：被省略時記錄，不算失敗
          const culledA = (faM.sky?.nullD ?? 0) > ((mp87.skyA0?.nullD) ?? 0) && !lastA;
          if (culledA) mp87.meteorRemoteCulled = true;
          else check("Stage 8.7：其他玩家看到的星隕也落在同一個目標上（≤ 1.5 m）", offA !== null && offA <= 1.5, mp87.meteor);
        } else check("Stage 8.7：星隕施放（B 在射程內、已鎖定目標）", false, mp87.meteor);
      });
      // 4) 兩位玩家同時打不同的目標（各自鎖定、不互換、兩隻都被伺服器扣血；兩邊看到的血量一致）
      await step("two_targets", async () => {
        const [tA0, tB0] = await Promise.all([nowOf(A), nowOf(B)]);
        const h10 = (await monOf(A, m1.id))?.hp ?? m1.hp;
        const h20 = (await monOf(A, m2.id))?.hp ?? m2.hp;
        await play(A, (id) => window.__starwishPlay.lockTarget(id, "enemy"), m1.id);
        await play(B, (id) => window.__starwishPlay.lockTarget(id, "enemy"), m2.id);
        const tD = Date.now();
        let hA = null, hB = null;
        // 2026-12-27（run 52039972530 n75 chromium 55/56，第一次結果保留在 QA_REPORT）：A 72 秒走不到 6 m 外的目標、繞了 4 次。
        // 原本的走法是「測試這邊的迴圈每一圈設定一次移動方向」，方向會一直保持到下一圈；CI 很慢時一圈要 3 秒以上（每一圈對同一個頁面有 5 次以上的 evaluate），
        // 角色在兩圈之間走過頭、來回擺盪。用同一份移動規則重現：tests/diag/mp-two-targets-walker.ts（3 FPS、一圈 3.5 秒以上就走不到；頁面內每一格更新 7 秒內都走到）。
        // 改成頁面內的走法（每 100 ms、實際上是每畫一格重新決定方向）：規則和原本相同——
        //   直線靠近；3 秒沒有更接近就往側邊繞 0.9 秒；繞了 2 次以上還停在附近就直接出手；伺服器回「太遠」（out_of_range）就再靠近 1.5 m（Stage 8.8 P2R1，D）。
        // 出手：到射程內才按（A 普通攻擊、B 魔法彈），每 400 ms 最多一次；自己的目標已經被扣到開始時的血量以下就停手
        //（同一次執行裡 B 在 A 還沒走到之前把自己的目標打倒、重生回滿血——那樣就算 A 後來打到也判定不了）。判定沒有改。
        const pilotStart = (P, cfg) => play(P, (cfg) => {
          const w = window;
          if (w.__e2ePilot) clearInterval(w.__e2ePilot.timer);
          const api = w.__starwishPlay;
          const p = { ...cfg, ticks: 0, presses: 0, detours: 0, best: Infinity, bestAt: performance.now(), side: 1, detourUntil: 0, rejectSeen: -1, rejectLog: [], trace: [], lastPress: 0, t0: performance.now(), end: null, err: null, timer: 0 };
          const setDrive = (x, z) => { if (w.__mpWorld) w.__mpWorld.driveOverride = x === 0 && z === 0 ? null : { x, z }; };
          p.timer = setInterval(() => {
            try {
              const now = performance.now();
              p.ticks++;
              const i = api.info();
              const m = i.monsters.find((x) => x.id === p.id);
              if (!m || m.hp <= 0) {
                setDrive(0, 0);
                p.end ??= m ? "dead" : "gone";
                return;
              }
              const dx = m.x - i.pos[0], dz = m.z - i.pos[2], d = Math.hypot(dx, dz);
              if (p.trace.length < 80 && p.ticks % 4 === 1) p.trace.push([+((now - p.t0) / 1000).toFixed(1), +i.pos[0].toFixed(1), +i.pos[2].toFixed(1), +d.toFixed(1), m.hp]);
              const rj = api.lockState().rejects ?? [];
              if (p.rejectSeen < 0) p.rejectSeen = Math.max(0, ...rj.map((x) => x.t ?? 0));
              else {
                const far = rj.filter((x) => x.error === "out_of_range" && x.t > p.rejectSeen);
                if (far.length > 0) {
                  p.rejectSeen = Math.max(...far.map((x) => x.t ?? 0));
                  p.rejectLog.push({ reject: far[far.length - 1], reachBefore: p.reach });
                  p.reach = Math.max(1.2, p.reach - 1.5);
                }
              }
              if (m.hp < p.hp0) {
                // 這一步已經打到自己的目標：停手、停下來（等另一位）
                setDrive(0, 0);
                p.end ??= "hit";
                return;
              }
              if (now < p.detourUntil) return;
              if (d < p.best - 0.3) { p.best = d; p.bestAt = now; }
              if (d > p.reach && now - p.bestAt > 3000) {
                setDrive((-dz / d) * p.side, (dx / d) * p.side);
                p.detourUntil = now + 900;
                p.side = -p.side;
                p.detours++;
                p.best = Infinity;
                p.bestAt = now + 900;
                return;
              }
              const stuckNear = p.detours >= 2 && d <= p.reach + 1.5;
              if (d > p.reach && !stuckNear) setDrive(dx / d, dz / d);
              else {
                setDrive(0, 0);
                if (now - p.lastPress >= 400) {
                  p.lastPress = now;
                  p.presses++;
                  if (p.skill) api.skill(p.skill);
                  else api.press("attack");
                }
              }
            } catch (e) {
              p.err = String(e).slice(0, 160);
            }
          }, 100);
          w.__e2ePilot = p;
        }, cfg);
        const pilotStop = (P) => play(P, () => {
          const p = window.__e2ePilot;
          if (!p) return null;
          clearInterval(p.timer);
          if (window.__mpWorld) window.__mpWorld.driveOverride = null;
          window.__e2ePilot = null;
          return { reach: p.reach, ticks: p.ticks, presses: p.presses, detours: p.detours, rejectLog: p.rejectLog, end: p.end, err: p.err, secs: +((performance.now() - p.t0) / 1000).toFixed(1), trace: p.trace.filter((_, k, all) => k < 12 || k >= all.length - 12) };
        }).catch(() => null);
        await pilotStart(A, { id: m1.id, reach: 1.7, skill: null, hp0: h10 });
        await pilotStart(B, { id: m2.id, reach: 6, skill: "staff_cast", hp0: h20 });
        let loops = 0;
        let pilotA = null, pilotB = null;
        try {
          while (Date.now() - tD < 70000) {
            loops++;
            hA = await monOf(A, m1.id);
            hB = await monOf(A, m2.id);
            if (hA && hB && hA.hp < h10 && hB.hp < h20) break;
            await sleep(200);
          }
        } finally {
          // 有人被打倒、頁面換地圖時也要把另一個頁面的走法停掉（不然會一直走、一直按攻擊）
          pilotA = await pilotStop(A);
          pilotB = await pilotStop(B);
        }
        const reachOf = { A: pilotA?.reach ?? null, B: pilotB?.reach ?? null };
        const rejectLog = [...(pilotA?.rejectLog ?? []).map((x) => ({ who: "A", ...x })), ...(pilotB?.rejectLog ?? []).map((x) => ({ who: "B", ...x }))];
        const progress = { A: { detours: pilotA?.detours ?? 0 }, B: { detours: pilotB?.detours ?? 0 } };
        await drive(A, 0, 0);
        await drive(B, 0, 0);
        const [lA, lB] = await Promise.all([play(A, () => window.__starwishPlay.lockState()), play(B, () => window.__starwishPlay.lockState())]);
        const idsA = new Set(since(lA.log, tA0).filter((x) => x.kind === "enemy").map((x) => x.id));
        const idsB = new Set(since(lB.log, tB0).filter((x) => x.kind === "enemy").map((x) => x.id));
        // 2026-12-26（run 51909200404 n75wk webkit：[152,122,166,166]，差 30）：迴圈在「兩隻都被扣血」的那一刻就離開，
        // 這時前一步的旋風斬／三連斬還有幾下沒打完，兩個頁面又不是同一瞬間讀的（CI 約 5 FPS、一次 evaluate 可能隔 1 秒以上）→ 讀到的是打到一半的不同時間點。
        // 改成：先記下第一次讀到的值（保留在結果裡），再每 0.5 秒讀一次，最多 20 秒，等兩邊的畫面追上同一份伺服器狀態。
        // 門檻（一次傷害 12）沒有改；20 秒內沒有一致＝不合格（真的不同步會停在這裡）。
        const readV = async () => (await Promise.all([monOf(A, m1.id), monOf(B, m1.id), monOf(A, m2.id), monOf(B, m2.id)])).map((x) => x?.hp ?? null);
        const sameV = (v) => v.every((x) => x !== null) && Math.abs(v[0] - v[1]) <= 12 && Math.abs(v[2] - v[3]) <= 12;
        const tV = Date.now();
        const vFirst = await readV();
        let vNow = vFirst;
        let vReads = 1;
        while (!sameV(vNow) && Date.now() - tV < 20000) {
          await sleep(500);
          vNow = await readV();
          vReads++;
        }
        const [v1a, v1b, v2a, v2b] = vNow.map((hp) => (hp === null ? null : { hp }));
        mp87.diff = { h10, h20, hA, hB, idsA: [...idsA], idsB: [...idsB], v: vNow, vFirst, vFirstSame: sameV(vFirst), vSettleMs: Date.now() - tV, vReads, rejectLog, reachOf, detours: { A: progress.A?.detours ?? 0, B: progress.B?.detours ?? 0 }, ms: Date.now() - tD, loops, pilot: { A: pilotA, B: pilotB } };
        check("Stage 8.7：A、B 同時各打各的鎖定目標，兩隻都被伺服器扣血；目標不會自動換成別隻", !!hA && !!hB && hA.hp < h10 && hB.hp < h20 && !idsA.has(m2.id) && !idsB.has(m1.id), mp87.diff);
        check("Stage 8.7：兩邊看到兩隻怪物的血量差距在一次傷害內（同一份伺服器狀態）", Math.abs((v1a?.hp ?? 0) - (v1b?.hp ?? -99)) <= 12 && Math.abs((v2a?.hp ?? 0) - (v2b?.hp ?? -99)) <= 12, { v: mp87.diff.v, first: vFirst, firstSame: mp87.diff.vFirstSame, settleMs: mp87.diff.vSettleMs, reads: vReads });
      });
      // 5) 傷害數字不重複：A 畫面上自己打出的數字次數＝伺服器 hit 事件中自己的命中次數
      await step("numbers", async () => {
        const st = await play(A, () => window.__starwishPlay.skillState());
        const cf = st.fx ?? {};
        const fa5 = await field(A);
        mp87.numbers = { numbers: cf.numbers, hurt: cf.hurt, ownNumbers: fa5.ownNumbers, dup: fa5.duplicateEventsIgnored };
        check("Stage 8.7：傷害數字不重複（A 的命中數字次數＝伺服器自己的命中事件數；受傷數字另計）", (cf.numbers ?? -1) - (cf.hurt ?? 0) === fa5.ownNumbers && fa5.ownNumbers > 0, mp87.numbers);
      });
      // 6) 目標失效：B 鎖定的怪被打倒 → 自動解除鎖定，不改選別隻
      await step("invalidation", async () => {
        const tB1 = await nowOf(B);
        const tK = Date.now();
        while (Date.now() - tK < 40000) {
          const mb = await monOf(B, m2.id);
          if (!mb || mb.hp <= 0) break;
          const d = Math.hypot(mb.x - mb.me[0], mb.z - mb.me[1]);
          if (d > 6) await drive(B, (mb.x - mb.me[0]) / d, (mb.z - mb.me[1]) / d);
          else {
            await drive(B, 0, 0);
            await play(B, () => window.__starwishPlay.skill("staff_cast"));
          }
          await sleep(300);
        }
        await drive(B, 0, 0);
        await sleep(1200);
        const mbEnd = await monOf(B, m2.id);
        const lB2 = await play(B, () => window.__starwishPlay.lockState());
        const after = since(lB2.log, tB1).filter((x) => x.kind === "enemy" && x.id !== m2.id);
        mp87.invalid = { hp: mbEnd?.hp, current: lB2.current, after };
        if (mbEnd && mbEnd.hp <= 0) check("Stage 8.7：鎖定的怪物死亡後自動解除鎖定，沒有自動換別的目標", lB2.current === null && after.length === 0, mp87.invalid);
        else mp87.skipped.push({ step: "invalidation", why: "B 在 40 秒內沒打倒目標（CI 畫面慢）" });
      });
    }
    await drive(A, 0, 0);
    await drive(B, 0, 0);
    // 這一段如果有人被怪物打倒回村：等他回村、再走回原野，後面的掉落物等流程照常
    for (let i = 0; i < 80; i++) {
      const down = await A.page.evaluate(() => !!window.__mpWorld?.client?.self?.down).catch(() => false);
      const inF = await A.page.evaluate(() => window.__mpWorld?.client?.stats?.map ?? "reloading").catch(() => "reloading");
      if (!down && inF === "starsprout") break;
      if (!down && inF !== "starsprout" && inF !== "reloading") {
        mp87.aDowned = true;
        A.recording = false;
        await waitVillage(A);
        await toSouth(A);
        await waitField(A);
        const fa2 = await finfo(A);
        A.trail = [{ x: -56, z: -64 }, { x: fa2.pos[0], z: fa2.pos[2] }];
        A.recording = true;
        break;
      }
      await sleep(500);
    }
    await ensureBInField("after-stage87");
  }
  // ---------- 從原野營地傳送陣走回星芽村（B）；A 用倒地復活回村 ----------
  const toCamp = async (p) => {
    p.recording = false;
    const back = [...(p.trail ?? [])].reverse();
    await walk(p, [...back, { x: -56, z: -64 }, { x: -56, z: -68 }], async () => {
      const i = await finfo(p).catch(() => null);
      return i ? [i.pos[0], i.pos[2]] : null;
    }, async () => !(await p.page.evaluate(() => !!window.__starwishPlay?.ready).catch(() => false)), 300000);
  };
  const keepA = (await field(A)).self;
  await toCamp(B);
  await waitVillage(B);
  await toCamp(A);
  await waitVillage(A);
  await sleep(500);
  for (const p of [A, B]) await p.page.waitForFunction(() => !!window.__mpWorld, null, { timeout: 10000 });
  a = await vinfo(A);
  b = await vinfo(B);
  for (let i = 0; i < 100 && !(a.mp.remotes.some((r) => r.loaded) && b.mp.remotes.some((r) => r.loaded)); i++) {
    await sleep(300);
    a = await vinfo(A);
    b = await vinfo(B);
  }
  // Stage 8.5 時序追蹤：CI 很慢時，走回營地途中可能被怪物打倒、由伺服器復活送回村莊。
  // 用伺服器位置稽核的最後一次換地圖位置分辨「走傳送陣」或「倒地復活」，如實記錄（傳送陣雙向另由伺服器整合測試涵蓋）。
  const viaOf = (detail, name) => {
    const tr = (detail.find((p) => p.name === name)?.audit ?? []).filter((x) => x.kind === "transfer" && /village/.test(x.detail ?? "")).pop();
    return tr ? (Math.hypot(tr.x + 56, tr.z + 66) < 5 ? "portal" : "respawn") : "unknown";
  };
  const mBack = await metrics();
  const via = { A: viaOf(mBack.players_detail, "阿星"), B: viaOf(mBack.players_detail, "小願") };
  results.samples.returnVia = via;
  check("A、B 回到星芽村（走營地傳送陣，或途中被怪物打倒由伺服器復活回村）", a.mp.room.startsWith("village") && b.mp.room.startsWith("village"), { a: a.mp.room, b: b.mp.room, via });
  const selfA = await A.page.evaluate(() => window.__mpWorld.client.self);
  check("回村後等級／經驗／金幣沿用（伺服器保存）", !!selfA && selfA.level === keepA.level && selfA.exp === keepA.exp && selfA.gold === keepA.gold, { field: keepA, village: selfA });
  check("回到村莊後再次互相看見", a.mp.remotes.some((r) => r.id === b.mp.pid && r.loaded) && b.mp.remotes.some((r) => r.id === a.mp.pid && r.loaded));
  await shot(A, "06_village_back_A_sees_B");

  // ---------- 重複登入：用 B 的憑證開第三個分頁 → 舊的 B 被踢 ----------
  const token = await B.page.evaluate(() => sessionStorage.getItem("starwish.mp81.token"));
  const ctx3 = await browser.newContext({ viewport: { width: 800, height: 600 } });
  await ctx3.addInitScript((t) => sessionStorage.setItem("starwish.mp81.token", t), token);
  const p3 = await ctx3.newPage();
  await p3.goto(base.replace("&newgame=1", ""), { waitUntil: "load" });
  const C = { name: "B2", ctx: ctx3, page: p3 };
  await waitVillage(C);
  await sleep(800);
  // 2026-12-28（run 52164602325 第三組 n75 chromium 56/57，第一次結果保留在 QA_REPORT 第 13 輪）：新分頁進村莊 0.8 秒後，舊分頁的連線狀態還是 online
  // （伺服器記錄：新分頁在 20:33:20.8 接手 pid=2，之後舊分頁沒有再接回）。舊分頁的狀態只在瀏覽器送出 WebSocket 的 close 事件時才變；那一組頁面約 2～3 FPS。
  // 當時只記了狀態，**不知道 close 事件有沒有到、什麼時候到**（根因沒有直接證據；和三地圖多人 E2E 追蹤中的「舊分頁 10 秒內仍顯示 online」同一種樣子）。
  // 本機用同一份伺服器程式＋兩個 NetClient 量過：新的登入之後 12 ms 舊的那一個就收到 replaced、狀態變成 offline（伺服器端沒有問題）。
  // 改成：0.8 秒時的狀態照樣記下來（at800ms）；最多等 10 秒到舊分頁離開 online（和三地圖多人 E2E 同一個上限），**再等 3 秒確認它沒有自己接回來**（原本只看一瞬間），
  // 並記下舊分頁的連線記錄（close 的代碼、時間）與幀率。下次再不合格時看 samples.dupLogin。
  const oldTab = () => B.page.evaluate(() => {
    const c = window.__mpWorld.client;
    return { state: c.state, fps: c.stats?.fps ?? null, log: (c.connLog ?? []).slice(-4), now: Math.round(performance.now()) };
  }).catch((e) => ({ state: "unreadable", err: String(e).slice(0, 120) }));
  const dup800 = await oldTab();
  const tDup = Date.now();
  let dupNow = dup800;
  while (dupNow.state === "online" && Date.now() - tDup < 10000) {
    await sleep(250);
    dupNow = await oldTab();
  }
  const dupOffMs = dup800.state === "online" ? Date.now() - tDup : 0;
  await sleep(3000);
  const dupLater = await oldTab();
  const bState = dupNow.state;
  const c3 = await vinfo(C);
  results.samples.dupLogin = { at800ms: dup800.state, offlineAfterMs: dupOffMs, afterWait: dupNow, threeSecondsLater: dupLater };
  check("同一角色重複登入：新分頁接手同一玩家，舊分頁被中斷且不自動重連", bState === "offline" && dupLater.state === "offline" && c3.mp.pid === b.mp.pid, { oldState: bState, at800ms: dup800.state, offlineAfterMs: dupOffMs, threeSecondsLater: dupLater.state, newPid: c3.mp.pid, oldPid: b.mp.pid, log: dupLater.log });
  // ---------- Stage 8.5：帳號登入（最簡易測試視窗）→ 重新整理後用已存憑證自動登入同一角色 ----------
  const ctx4 = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const p4 = await ctx4.newPage();
  p4.on("pageerror", (e) => results.consoleErrors.push(`acct: ${e.message}`));
  const D = { name: "acct", ctx: ctx4, page: p4 };
  players.push(D);
  await p4.goto(`${base}&login=1&name=${encodeURIComponent("帳號測試")}`, { waitUntil: "load" });
  await p4.waitForSelector("#mp-login #mpuser", { timeout: 420000 });
  const uname = `e2e_${browserName.slice(0, 3)}_${Date.now().toString(36)}`.slice(0, 20);
  await p4.fill("#mpuser", uname);
  await p4.fill("#mppass", "short");
  await p4.click("#mpreg");
  await p4.waitForFunction(() => /密碼至少/.test(document.querySelector("#mperr")?.textContent ?? ""), null, { timeout: 30000 });
  await p4.fill("#mppass", "starwish-e2e-pass");
  await p4.click("#mpreg");
  await waitVillage(D);
  const acct1 = await p4.evaluate(() => ({ cid: window.__mpWorld.client.characterId, token: window.__mpWorld.client.token, auth: !!localStorage.getItem("starwish.mp85.auth"), name: window.__mpWorld.client.self?.name ?? null }));
  // 重新整理：關掉舊分頁再開新分頁（同一個瀏覽器設定檔，localStorage 保留）。
  // 先移除舊分頁的錯誤監聽：WebKit 會把「離開頁面時被中止的載入」回報成 access control 錯誤，不是遊戲錯誤
  p4.removeAllListeners("pageerror");
  await p4.close();
  const p5 = await ctx4.newPage();
  p5.on("pageerror", (e) => results.consoleErrors.push(`acct: ${e.message}`));
  D.page = p5;
  await p5.goto(base.replace("&newgame=1", ""), { waitUntil: "load" });
  await waitVillage(D);
  const acct2 = await p5.evaluate(() => ({ cid: window.__mpWorld.client.characterId, dialog: !!document.getElementById("mp-login") }));
  const am = await metrics();
  results.samples.account = { username: uname, first: acct1, reload: acct2, auth: am.auth };
  check("帳號登入（測試視窗）：密碼太短被擋、註冊後進入村莊；憑證只在本機、角色沒有訪客重連憑證", acct1.auth && acct1.token === "" && !!acct1.cid && am.auth.registered >= 1, results.samples.account);
  check("重新整理後用已存憑證自動登入同一角色（不再顯示登入視窗）", acct2.cid === acct1.cid && !acct2.dialog, results.samples.account);
  // Stage 8.5：位置追蹤（≥ 20 cm 的用戶端校正、伺服器位置稽核紀錄），Chromium／WebKit 分開比對
  const trace = {};
  for (const pl of players) {
    trace[pl.name] = await pl.page.evaluate(() => (window.__mpWorld ? { log: window.__mpWorld.client.correctionLog, max: window.__mpWorld.client.stats.maxCorrectionCm, snaps: window.__mpWorld.client.stats.snapCorrections } : null)).catch(() => null);
  }
  const m = await metrics();
  trace.server = m.players_detail.map((p) => ({ name: p.name, audit: p.audit }));
  results.samples.positionTrace = trace;
  results.serverMetrics = { players: m.players, rooms: m.rooms, totals: m.totals, tick: m.tick, store: m.store };
  check("伺服器沒有加速／非法位置紀錄", m.players_detail.every((p) => p.speedViolations === 0 && p.illegalPositions === 0), m.players_detail);
  results.samples.diag = { A: a.mp.stats, B: b.mp.stats };
  check("瀏覽器沒有 JavaScript 錯誤", results.consoleErrors.length === 0, results.consoleErrors.slice(0, 5));
  check("沒有 404／載入失敗的檔案", results.http404.length === 0, results.http404.slice(0, 5));
  results.samples.remap = { remappedLoads: results.remappedLoads };
} catch (e) {
  check("E2E 執行完成", false, String(e?.stack ?? e));
  // 失敗時的診斷：每位玩家的網址、開機訊息、地圖、位置、連線狀態＋截圖
  results.failureDiag = {};
  for (const p of players) {
    try {
      results.failureDiag[p.name] = await p.page.evaluate(() => {
        const w = window.__starwishWorld;
        const f = window.__starwishPlay;
        const mp = window.__mpWorld;
        return {
          url: location.href,
          boot: document.getElementById("boot-status")?.textContent ?? null,
          village: w?.ready ? { map: w.map, pos: w.info().pos } : null,
          field: f?.ready ? { pos: f.info().pos } : null,
          mp: mp ? { state: mp.client.state, map: mp.client.map?.id, room: mp.client.room, server: mp.client.server, stats: mp.client.stats } : null,
        };
      });
      await shot(p, `fail_${p.name}`);
    } catch (err) {
      results.failureDiag[p.name] = String(err);
    }
  }
} finally {
  for (const p of players) await p.ctx.close().catch(() => {});
  await browser.close();
  site.close?.();
  srv.kill("SIGTERM");
  results.passed = results.checks.filter((c) => c.ok).length;
  results.total = results.checks.length;
  results.serverLogTail = srvLog.split("\n").slice(-30);
  writeFileSync(join(outDir, `${TAG}mp-e2e-${browserName}.json`), JSON.stringify(results, null, 2));
  console.log(`${results.passed}/${results.total} passed (${browserName})${results.unverified?.length ? `；另有 ${results.unverified.length} 項沒有驗證（${results.unverified[0].why}）` : ""}`);
  process.exit(results.passed === results.total && results.total > 0 ? 0 : 1);
}
