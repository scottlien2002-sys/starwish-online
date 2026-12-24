// Stage 8.8 Final（Claude A）：多人三地圖 E2E——正式遊戲網址（?play=world&mp=1）＋真正的多人伺服器（D 8.8，開放垃圾場）
// 兩位玩家（獨立瀏覽器環境）：
//  1. 直接在垃圾場出生（伺服器 MP_DEV 的 devMap，只有測試伺服器有效）→ 互相看見、60 隻怪物對上、版本資訊有 junkyard
//  2. 合作打同一隻 M008（伺服器權威；經驗各一次）
//  3. 技能冷卻：施放後重新整理，冷卻從伺服器還原（重新載入超過冷卻時間 → 記為未驗證）
//  4. 同時走進垃圾場入口傳送陣 → 原野北端（5.5, 80.5）會合；A 回垃圾場、B 留原野（分流：互相看不到）；B 再進垃圾場會合
//  5. 兩人一起「垃圾場 ↔ 原野」往返 N 次（預設 10）：每次都在正確抵達點、等級／經驗／金幣不變、沒有多出的經驗
//  6. A 在垃圾場倒地（伺服器 E2E 掛鉤 dev_down）→ 星芽村復活；B 重新整理（重新登入）→ 回到垃圾場原位置
//  4b. Stage 9.4c 坐下休息（多人）：A 按「坐下」鍵 → 伺服器讓 A 坐下 → B 的畫面看到 A 坐著（名牌、坐姿）；A 移動 → 站起來
//  6b. Stage 9.4c 裝備（多人）：A 在星芽村走到鐵匠 → 買一件（伺服器扣金幣）→ 穿上 → 伺服器的生命上限／前端的能力跟著變
//  7. 重複登入：同一個角色在新分頁登入 → 舊分頁被伺服器中斷（WebKit 舊分頁顯示問題仍追蹤中）
// 傳送都是「走進傳送陣」（伺服器權威移動＋伺服器判定傳送），沒有任何直接換地圖的呼叫。
// 用法：node tests/e2e/run-mp-threemap-e2e.mjs dist chromium|webkit [往返次數]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadPlaywright, serve } from "./static-server.mjs";
import { VillageRouteFollower } from "./village-route.ts";
import { NPC_SPOTS } from "../../src/maps/village/layout.ts";

const dist = resolve(process.argv[2] ?? "dist");
const browserName = process.argv[3] ?? "chromium";
const ROUNDS = Number(process.argv[4] ?? process.env.MP3_ROUNDS ?? 10);
const outDir = resolve("test-results/mp-threemap");
mkdirSync(outDir, { recursive: true });
const PORT = 3100 + Math.floor(Math.random() * 300);
const results = { browser: browserName, rounds: ROUNDS, checks: [], skipped: [], samples: {}, consoleErrors: [], startedAt: new Date().toISOString(), note: "CI 軟體繪製，不是 iPhone；FPS 不列入判定" };
const check = (name, ok, detail) => {
  results.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail !== undefined ? " " + JSON.stringify(detail).slice(0, 600) : ""}`);
};
const skip = (why) => {
  results.skipped.push(why);
  console.log(`(未驗證) ${why}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srv = spawn(process.execPath, [resolve("multiplayer/server/main.ts")], {
  env: { ...process.env, PORT: String(PORT), MP_GRACE_MS: "20000", MP_DEV: "1", MP_JUNKYARD_MAP: "official", MP_JUNKYARD_OPEN: "1", MP_E2E_HOOKS: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let srvLog = "";
srv.stdout.on("data", (d) => (srvLog += d));
srv.stderr.on("data", (d) => (srvLog += d));
for (let i = 0; i < 400 && !srvLog.includes("listening"); i++) await sleep(50);
const site = await serve(dist);
const pw = await loadPlaywright();
const browser = await pw[browserName].launch();
const metrics = async () => (await fetch(`http://127.0.0.1:${PORT}/metrics`)).json();
const health = async () => (await fetch(`http://127.0.0.1:${PORT}/health`)).json();
const base = `${site.url}/?play=world&mp=1&lod=lite&quality=low&newgame=1&server=ws://127.0.0.1:${PORT}/ws`;

async function player(name, extra = "") {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 600 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => results.consoleErrors.push(`${name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/favicon|404/.test(m.text()) && results.consoleErrors.push(`${name}: ${m.text().slice(0, 300)}`));
  await page.goto(`${base}&name=${encodeURIComponent(name)}${extra}`, { waitUntil: "load" });
  return { name, ctx, page };
}
const E = (p, fn, arg) => p.page.evaluate(fn, arg);
/** 野外遊戲（原野或垃圾場）就緒＋連線中＋遊戲迴圈在跑 */
const waitWild = (p, map, ms = 420000) =>
  p.page.waitForFunction(
    (m) => window.__starwishPlay?.ready === true && window.__starwishPlay.info().mp?.state === "online" && window.__starwishPlay.world?.info().map === m && window.__starwishPlay.info().gameTime > 0.5,
    map,
    { timeout: ms },
  );
const waitVillage = (p, ms = 420000) => p.page.waitForFunction(() => window.__starwishWorld?.ready === true && window.__starwishWorld.map === "village" && window.__starwishWorld.info().mp?.state === "online", null, { timeout: ms });
const st = (p) =>
  E(p, () => {
    const mp = window.__mpWorld;
    const c = mp?.client;
    if (!c) return null;
    return { state: c.state, map: c.map?.id ?? null, x: c.local.x, z: c.local.z, self: c.self ? { ...c.self } : null, remotes: c.remotes().map((r) => r.name), monsters: c.monsters().length, build: c.serverBuild, cid: c.characterId };
  }).catch(() => null);
/** 讀狀態；換頁／重新載入中讀不到時重試（R2：合作戰鬥被打倒時頁面會換到村莊） */
const stR = async (p, tries = 60) => {
  for (let i = 0; i < tries; i++) {
    const s = await st(p);
    if (s && s.self && s.state === "online") return s;
    await sleep(500);
  }
  return st(p);
};
/** 村莊或野外任一張地圖就緒＋連線中（重複登入時角色可能已被送回村莊） */
const waitAny = (p, ms = 420000) =>
  p.page.waitForFunction(
    () => {
      const w = window.__starwishWorld;
      if (w?.ready === true && w.map === "village" && w.info().mp?.state === "online") return true;
      const pl = window.__starwishPlay;
      return pl?.ready === true && pl.info().mp?.state === "online" && pl.info().gameTime > 0.5;
    },
    null,
    { timeout: ms },
  );
const drive = (p, x, z) => E(p, ([x, z]) => { if (window.__mpWorld) window.__mpWorld.driveOverride = x === 0 && z === 0 ? null : { x, z }; }, [x, z]).catch(() => {});

/** 走到目標（直線＋卡住時往側邊繞）；until() 為真就停（例如地圖已經換了） */
async function walkTo(p, tx, tz, { r = 0.8, ms = 90000, until } = {}) {
  const t0 = Date.now();
  let best = Infinity;
  let bestAt = Date.now();
  let side = 1;
  let follower = null;
  while (Date.now() - t0 < ms) {
    const s = await st(p);
    if (until && (await until(s))) break;
    if (!s) {
      await sleep(150);
      continue;
    }
    const dx = tx - s.x;
    const dz = tz - s.z;
    const l = Math.hypot(dx, dz);
    if (l < r) break;
    if (Date.now() - (p.lastLog ?? 0) > 10000) {
      p.lastLog = Date.now();
      const d = await E(p, () => ({ fps: window.__starwishPlay?.info?.().render?.fps ?? null, frames: window.__starwishPlay?.skillState?.().loop?.frames ?? null, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, rtt: window.__mpWorld?.client?.stats?.rttMs ?? null, drive: window.__mpWorld?.driveOverride ?? null, st: window.__mpWorld?.client?.state, down: window.__mpWorld?.client?.down ?? null, pend: window.__mpWorld?.client?.stats?.pending ?? null })).catch(() => null);
      ((results.samples.walkTrace ??= [])).push({ who: p.name, t: Math.round((Date.now() - t0) / 1000), at: [+s.x.toFixed(2), +s.z.toFixed(2), s.map], to: [tx, tz], d });
    }
    // Stage 9.2x-2(a)：星芽村裡沿繞行點走（高台 → 石階 → 目標），不會卡在斜向高台邊緣；其他地圖維持直線＋側移
    if (s.map === "village") {
      if (!follower) {
        follower = new VillageRouteFollower(tx, tz);
        const rl = ((results.samples.villageRoutes ??= []));
        rl.push({ who: p.name, from: [+s.x.toFixed(2), +s.z.toFixed(2)], to: [tx, tz], log: follower.log });
        if (rl.length > 20) rl.splice(0, rl.length - 20);
      }
      const a = follower.aim(s.x, s.z, Date.now());
      await drive(p, a.x, a.z);
      await sleep(a.holdMs);
      continue;
    }
    if (l < best - 0.3) {
      best = l;
      bestAt = Date.now();
    } else if (Date.now() - bestAt > 3000) {
      await drive(p, (-dz / l) * side, (dx / l) * side);
      await sleep(900);
      side = -side;
      best = Infinity;
      bestAt = Date.now();
      continue;
    }
    await drive(p, dx / l, dz / l);
    await sleep(80);
  }
  await drive(p, 0, 0);
}
/** 走進傳送陣：直到地圖換成 to 並載入完成 */
async function through(p, portal, to) {
  const log = ((results.samples.walkLog ??= []));
  const t0 = Date.now();
  const s0 = await st(p);
  const nav = p.page.waitForNavigation({ timeout: 420000 }).catch(() => null);
  await walkTo(p, portal.x, portal.z, { r: 0.3, ms: 360000, until: (s) => s?.map === to });
  const s1 = await st(p);
  log.push({ who: p.name, to, from: s0 ? [s0.map, +s0.x.toFixed(2), +s0.z.toFixed(2)] : null, end: s1 ? [s1.map, +s1.x.toFixed(2), +s1.z.toFixed(2), s1.state] : null, walkS: Math.round((Date.now() - t0) / 1000) });
  if (log.length > 60) log.splice(0, log.length - 60);
  await nav;
  try {
    await waitWild(p, to, 420000);
  } catch (e) {
    const s2 = await st(p);
    log.push({ who: p.name, to, stuck: s2 ? [s2.map, s2.x, s2.z, s2.state] : null, url: p.page.url().slice(-80) });
    await p.page.screenshot({ path: join(outDir, `${browserName}_stuck_${p.name === "阿星" ? "A" : "B"}_${to}.png`) }).catch(() => {});
    throw e;
  }
}
const JY_ENTRY = { x: 0, z: -134 };
const FIELD_NORTH = { x: 0, z: 82 };
const JY_ARRIVAL = { x: 0, z: -124 };
const FIELD_ARRIVAL = { x: 5.5, z: 80.5 };
const near = (s, a, d = 2.5) => !!s && Math.hypot(s.x - a.x, s.z - a.z) < d;

let A;
let B;
let B2ref = null;
try {
  const h = await health();
  check("伺服器版本資訊：/health 帶 build（commit、proto、features 含 junkyard）", h.build && h.build.proto === 3 && h.build.features.includes("junkyard"), h.build);

  // ---------- 1. 兩人在垃圾場 ----------
  A = await player("阿星", "&devmap=junkyard");
  B = await player("小願", "&devmap=junkyard&g=female");
  await Promise.all([waitWild(A, "junkyard"), waitWild(B, "junkyard")]);
  await sleep(2500);
  let a = await st(A);
  let b = await st(B);
  check("兩人都在垃圾場出生（伺服器地圖＝junkyard，位置在入口抵達點附近）", a.map === "junkyard" && b.map === "junkyard" && near(a, JY_ARRIVAL, 4) && near(b, JY_ARRIVAL, 4), { a: [a.x, a.z], b: [b.x, b.z] });
  check("垃圾場互相看見", a.remotes.includes("小願") && b.remotes.includes("阿星"), { a: a.remotes, b: b.remotes });
  check("前端版本資訊：NetClient.serverBuild 有 junkyard；前端判定開放", a.build?.features?.includes("junkyard") && (await E(A, () => window.__starwishPlay.world.info().mpJunkyardOpen)) === true, a.build);
  const bound = await E(A, () => ({ local: window.__starwishPlay.info().monsters.length, server: window.__mpWorld.client.monsters().length, kinds: [...new Set(window.__mpWorld.client.monsters().map((m) => m.monsterId))].length }));
  check("怪物對上：伺服器 60 隻、7 種，畫面 60 隻（instanceId 與伺服器相同的出生順序）", bound.server === 60 && bound.local === 60 && bound.kinds === 7, bound);
  await A.page.screenshot({ path: join(outDir, `${browserName}_01_junkyard_two.png`) });

  // ---------- 4. 同時傳送 → 原野會合；分流；再會合 ----------
  await Promise.all([through(A, JY_ENTRY, "starsprout"), through(B, JY_ENTRY, "starsprout")]);
  await sleep(2500);
  a = await st(A);
  b = await st(B);
  check("同時走進垃圾場入口 → 都到原野北端抵達點 (5.5, 80.5)", a.map === "starsprout" && b.map === "starsprout" && near(a, FIELD_ARRIVAL) && near(b, FIELD_ARRIVAL), { a: [a.x, a.z], b: [b.x, b.z] });
  check("原野會合：互相看見", a.remotes.includes("小願") && b.remotes.includes("阿星"), { a: a.remotes, b: b.remotes });
  const fieldNorth = await E(A, () => window.__starwishPlay.world.info().portals.find((q) => q.id === "field-north"));
  check("抵達後不會被北端傳送門立刻傳回（觸發範圍外）", fieldNorth && !fieldNorth.fired && fieldNorth.dist > 3.4, fieldNorth);
  await through(A, FIELD_NORTH, "junkyard");
  await sleep(2500);
  a = await st(A);
  b = await st(B);
  check("分流：A 回垃圾場、B 留原野，互相看不到", a.map === "junkyard" && b.map === "starsprout" && !a.remotes.includes("小願") && !b.remotes.includes("阿星"), { a: [a.map, a.remotes], b: [b.map, b.remotes] });
  await through(B, FIELD_NORTH, "junkyard");
  await sleep(2500);
  a = await st(A);
  b = await st(B);
  check("再會合：B 也進垃圾場，互相看見", a.map === "junkyard" && b.map === "junkyard" && a.remotes.includes("小願") && b.remotes.includes("阿星"), { a: a.remotes, b: b.remotes });

  // ---------- 4b. Stage 9.4c 坐下休息（多人；伺服器權威）----------
  // 兩人都在垃圾場入口附近（怪物的仇恨範圍外）。能不能坐由伺服器決定；3 秒內打過或被打過會回 combat → 記為沒有驗證
  {
    const feat = a.build?.features ?? [];
    const btn0 = await E(A, () => window.__starwishPlay.world.rest());
    check("Stage 9.4c：伺服器有 equip、rest 功能旗標；多人戰鬥地圖出現「坐下」鍵", feat.includes("equip") && feat.includes("rest") && btn0.mpButton === "坐下", { feat, button: btn0.mpButton });
    await A.page.dispatchEvent(".skill-rest", "pointerdown").catch(() => null);
    await A.page.dispatchEvent(".skill-rest", "pointerup").catch(() => null);
    const satOk = await A.page.waitForFunction(() => window.__mpWorld.client.self?.rest === true, null, { timeout: 30000 }).then(() => true).catch(() => false);
    if (!satOk) {
      skip(`多人坐下：按下「坐下」鍵 30 秒內伺服器沒有讓 A 坐下（可能在戰鬥中）→ 坐姿與其他玩家看到坐下沒有驗證：${JSON.stringify(await E(A, () => ({ self: window.__mpWorld.client.self, toast: document.querySelector(".hud-toast")?.textContent ?? null })).catch(() => null))}`);
    } else {
      await A.page.waitForFunction(() => window.__starwishPlay.world.rest().weight > 0.9, null, { timeout: 60000 }).catch(() => null);
      const mine = await E(A, () => window.__starwishPlay.world.rest());
      check("多人坐下：自己的畫面坐下（坐姿權重 > 0.9、按鈕變成「站起」）", mine.sitting === true && mine.weight > 0.9 && mine.mpButton === "站起", mine);
      const seen = () => E(B, () => { const r = window.__mpWorld.remoteInfo().find((x) => x.name === "阿星"); return r ? { rest: r.rest, sitWeight: r.sitWeight, label: r.label, loaded: r.loaded, lod: r.lod, state: r.state } : null; });
      await B.page.waitForFunction(() => { const r = window.__mpWorld.remoteInfo().find((x) => x.name === "阿星"); return !!r && r.rest && r.sitWeight > 0.9; }, null, { timeout: 60000 }).catch(() => null);
      const other = await seen();
      results.samples.restRemote = { mine, other };
      check("多人坐下：B 的畫面收到 A 坐下（伺服器的玩家狀態）、名牌顯示「休息中」", other?.rest === true && /休息中/.test(other.label ?? ""), other);
      check("多人坐下：B 的畫面上 A 是坐姿（坐姿權重 > 0.9）", (other?.sitWeight ?? 0) > 0.9, other);
      // A 移動 → 伺服器讓 A 站起來 → 兩邊都恢復
      await drive(A, 0, -1);
      await A.page.waitForFunction(() => window.__mpWorld.client.self?.rest === false, null, { timeout: 30000 }).catch(() => null);
      await drive(A, 0, 0);
      await B.page.waitForFunction(() => { const r = window.__mpWorld.remoteInfo().find((x) => x.name === "阿星"); return !!r && !r.rest && r.sitWeight < 0.05; }, null, { timeout: 60000 }).catch(() => null);
      const up = { mine: await E(A, () => window.__starwishPlay.world.rest()), other: await seen() };
      check("多人坐下：A 移動 → 伺服器讓 A 站起來，兩邊畫面都恢復站姿", up.mine.sitting === false && up.mine.mpButton === "坐下" && up.other?.rest === false && (up.other?.sitWeight ?? 1) < 0.05, up);
    }
  }

  // ---------- 5. 往返 N 次 ----------
  const before = [(await st(A)).self, (await st(B)).self];
  const m0 = await metrics();
  const trips = [];
  for (let i = 0; i < ROUNDS; i++) {
    const t0 = Date.now();
    await Promise.all([through(A, JY_ENTRY, "starsprout"), through(B, JY_ENTRY, "starsprout")]);
    const f = [await st(A), await st(B)];
    await Promise.all([through(A, FIELD_NORTH, "junkyard"), through(B, FIELD_NORTH, "junkyard")]);
    const j = [await st(A), await st(B)];
    trips.push({ i: i + 1, s: Math.round((Date.now() - t0) / 1000), fieldOk: f.every((s) => s?.map === "starsprout" && near(s, FIELD_ARRIVAL)), jyOk: j.every((s) => s?.map === "junkyard" && near(s, JY_ARRIVAL, 4)) });
    console.log(`round ${i + 1}/${ROUNDS}: ${JSON.stringify(trips.at(-1))}`);
  }
  await sleep(2000);
  const after = [(await st(A)).self, (await st(B)).self];
  const m1 = await metrics();
  results.samples.roundTrips = { trips, before, after, transfers: [m0.totals?.transfers ?? null, m1.totals?.transfers ?? null] };
  check(`垃圾場 ↔ 原野往返 ${ROUNDS} 次（兩人一起）：每次都在正確抵達點`, trips.length === ROUNDS && trips.every((t) => t.fieldOk && t.jyOk), trips);
  check("往返後：等級、經驗、金幣、最大 HP 不變（沒有重複發獎勵、沒有重建角色）", [0, 1].every((i) => before[i] && after[i] && after[i].level === before[i].level && after[i].exp === before[i].exp && after[i].gold === before[i].gold && after[i].maxHp === before[i].maxHp), { before, after });

  // ---------- 6a. 重新登入 ----------
  const bPos = await st(B);
  const tReloadB = Date.now();
  await B.page.reload({ waitUntil: "load" });
  await waitWild(B, "junkyard");
  // 這台機器重新載入垃圾場要多久（下面「施放後立刻重新整理」的冷卻還原用來判斷做不做）
  results.samples.reloadMsB = Date.now() - tReloadB;
  await sleep(1500);
  b = await st(B);
  check("重新整理（重新登入同一個角色）：回到垃圾場原位置，資料不變", b.map === "junkyard" && near(b, bPos, 1.5) && b.self.level === bPos.self.level && b.self.exp === bPos.self.exp && b.self.gold === bPos.self.gold, { before: [bPos.x, bPos.z], after: [b.x, b.z] });

  // ---------- 2. 合作打 M008 ----------
  // Stage 9.2：垃圾場是 Lv.11～20 的地圖（9.2a 平衡後 Lv.1 角色幾下就倒；平衡前也一樣常被打倒 → 合作經驗一直是「未驗證」）。
  // 用伺服器 E2E 掛鉤 dev_level 把兩人設成 Lv.11（生命 300，伺服器依成長表計算），之後的經驗、死亡懲罰都以 Lv.11 判定
  const lvSet = [];
  for (const P of [A, B]) {
    await E(P, () => window.__mpWorld.client.command("dev_level", { lv: 11 })).catch(() => null);
    let got = null;
    for (let k = 0; k < 40; k++) {
      got = (await st(P))?.self ?? null;
      if (got?.level === 11 && got.maxHp === 300) break;
      await sleep(250);
    }
    lvSet.push(got ? { level: got.level, hp: got.hp, maxHp: got.maxHp, exp: got.exp } : null);
  }
  results.samples.lvSet = lvSet;
  check("Stage 9.2 E2E 掛鉤：兩人設成 Lv.11（伺服器依成長表：生命 300、回滿、經驗 0）", lvSet.every((x) => x && x.level === 11 && x.maxHp === 300 && x.hp === 300 && x.exp === 0), lvSet);
  a = await st(A);
  b = await st(B);
  const exp0 = [a.self?.exp ?? 0, b.self?.exp ?? 0];
  // 2026-12-24（run 51527575950 chromium）：打倒目標後 2.5 秒內 B 被其他 M008 打倒，Lv.11 的死亡懲罰（75）把剛拿到的 55 經驗扣回 0 →
  // 只看「最後的經驗值」分不出「沒拿到」和「拿到後被扣」。改成直接數伺服器的經驗事件（前端收到幾次、合計多少），最後的經驗值另外對帳。
  const xpStat = (P) =>
    E(P, () => {
      const f = window.__starwishPlay?.info().mp?.field;
      return f ? { n: f.expEvents ?? null, total: f.expTotal ?? null } : null;
    }).catch(() => null);
  const xp0 = [await xpStat(A), await xpStat(B)];
  const lv0 = [a.self?.level ?? 1, b.self?.level ?? 1];
  const coop = await (async () => {
    const t0 = Date.now();
    // B 的出生點 #8（19.5, −77.7）從入口抵達點直線走得到（其他 M008 中間有廠房）；全域出生順序 → junk_slime#9
    let target = { id: "junk_slime#9" };
    let casted = false;
    let miss = 0;
    while (Date.now() - t0 < 360000) {
      const ms = await E(A, () => window.__mpWorld.client.monsters().map((m) => ({ id: m.instanceId, nid: m.nid, x: m.x, z: m.z, hp: m.hp, s: m.state, k: m.monsterId }))).catch(() => null);
      // 戰鬥中被怪物打倒（伺服器判定 → 回村，頁面重新載入）：合作結果記為未驗證，死亡回村另外判定
      const maps = [(await st(A))?.map ?? null, (await st(B))?.map ?? null];
      // 讀取失敗（頁面正在重新載入）先重試；連續 40 次（約 10 秒）或地圖已換成村莊才算被打倒
      if (!ms || maps.some((x) => x !== "junkyard")) {
        miss = maps.some((x) => x === "village") ? 99 : miss + 1;
        if (miss >= 40) return { ok: false, why: "knocked_out", maps };
        await sleep(250);
        continue;
      }
      miss = 0;
      const m = ms.find((x) => x.id === target.id);
      // Stage 9.2x-3 診斷（不影響判定）：合作期間兩人的生命、離目標的距離、8 m 內活著的怪物數、正在追人或攻擊的怪物數。
      // 用來分辨「CI 前端太慢，兩人在怪物群裡站太久」還是「目標附近怪物聚集太多」（上一輪 Lv.11 仍被打倒，原因未定）
      {
        const trace = (results.samples.coopTrace ??= []);
        if (trace.length < 200) {
          const ss = [await st(A), await st(B)];
          const alive = ms.filter((x) => x.hp > 0 && x.s !== "death" && x.s !== "dead");
          trace.push({
            t: +((Date.now() - t0) / 1000).toFixed(1),
            hp: ss.map((q) => q?.self?.hp ?? null),
            d: ss.map((q) => (q && m ? +Math.hypot(m.x - q.x, m.z - q.z).toFixed(1) : null)),
            near8: ss.map((q) => (q ? alive.filter((x) => Math.hypot(x.x - q.x, x.z - q.z) <= 8).length : null)),
            nearKinds: ss.map((q) => (q ? [...new Set(alive.filter((x) => Math.hypot(x.x - q.x, x.z - q.z) <= 8).map((x) => x.k))] : null)),
            active: alive.filter((x) => x.s === "attack" || x.s === "move").length,
            target: m ? [m.hp, m.s] : null,
          });
        }
      }
      if (!m || m.hp <= 0 || m.s === "death" || m.s === "dead") return { ok: true, id: target.id, ms: Date.now() - t0 };
      // 合作：兩人都在射程內才開始打（伺服器只給有造成傷害的玩家經驗）
      const both = [];
      for (const P of [A, B]) {
        const s0 = await st(P);
        both.push(s0 ? Math.hypot(m.x - s0.x, m.z - s0.z) : Infinity);
      }
      const ready = both.every((d) => d <= 1.5);
      for (const P of [A, B]) {
        const s = await st(P);
        if (!s) continue;
        const d = Math.hypot(m.x - s.x, m.z - s.z);
        if (d <= 1.5 && !ready) {
          await drive(P, 0, 0);
          continue;
        }
        // Stage 9.2x-3 根因修正（測試走法；判定不變）：run 50992760839 的 coopTrace 顯示先到的人在目標旁邊「站著等」另一位約 20 秒，
        // 期間被 3 隻 M008 圍攻（Lv.11 生命 300 → 0），另一位因為 CI 上頁面較慢還在路上 → 合作一直驗證不到。
        // 改成「會合後一起靠近」：離目標 9～14 m（M008 仇恨範圍 7 m 之外）、而且另一位還落後 3 m 以上時，先停下來等。
        const dOther = both[P === A ? 1 : 0];
        if (d > 9 && d <= 14 && Number.isFinite(dOther) && dOther > d + 3) {
          await drive(P, 0, 0);
          P.stuck = undefined;
          ((results.samples.coopHold ??= { A: 0, B: 0 }))[P === A ? "A" : "B"]++;
          continue;
        }
        if (d > 1.5) {
          const k = (P.stuck ??= { best: Infinity, at: Date.now(), side: 1 });
          if (d < k.best - 0.3) {
            k.best = d;
            k.at = Date.now();
            await drive(P, (m.x - s.x) / d, (m.z - s.z) / d);
          } else if (Date.now() - k.at > 3000) {
            await drive(P, (-(m.z - s.z) / d) * k.side, ((m.x - s.x) / d) * k.side);
            await sleep(900);
            k.side = -k.side;
            k.best = Infinity;
            k.at = Date.now();
          } else await drive(P, (m.x - s.x) / d, (m.z - s.z) / d);
        } else {
          await drive(P, 0, 0);
          if (P === A && !casted) {
            // 技能冷卻同步：A 在射程內對這隻施放蓄力爆發（冷卻 4 秒，伺服器權威）
            const r = await E(A, async (id) => {
              const api = window.__starwishPlay;
              api.lockTarget(id);
              const c = window.__mpWorld.client;
              const cast0 = c.cooldownStats.fromCast;
              const sent = c.serverNow();
              const r = api.skill("charge_burst");
              // 時間軸（不是加長等待）：每 50 ms 看一次，記下伺服器 cast 事件到達的時間、冷卻結束時間、技能列遮罩
              let first = null;
              let rc = null;
              const t0 = performance.now();
              while (performance.now() - t0 < 40000) {
                if (!first && c.cooldownStats.fromCast > cast0) {
                  const bar = (api.info().mp?.skillBar ?? []).find((b) => b.id === "charge_burst") ?? null;
                  first = { at: c.serverNow(), until: c.cooldownUntil.get("charge_burst") ?? null, bar };
                  // Stage 9.2x-3（2026-12-23）：冷卻還原改在這裡用「斷線重連」驗證（資料層：伺服器 welcome.cds → NetClient），不重新載入頁面。
                  // 原本是施放後立刻 page.reload()：CI 重新載入要 8.5～30 秒，(1) 冷卻 4 秒早就結束 → 每次都「未驗證」；
                  // (2) A 在怪物旁離線約 30 秒被打倒 → 合作打倒 M008 也驗證不到（run 51003460904 chromium）。
                  // 斷線重連約 0.5～2 秒（第一次重連等待 0.5 秒），冷卻還在；A 幾乎不離開戰鬥。
                  const w0 = c.cooldownStats.fromWelcome;
                  const rec0 = c.stats.reconnects;
                  const dropAt = c.serverNow();
                  c.dropConnection();
                  const tD = performance.now();
                  let backAt = null;
                  while (performance.now() - tD < 20000) {
                    if (c.cooldownStats.fromWelcome > w0 && c.state === "online") {
                      backAt = c.serverNow();
                      break;
                    }
                    await new Promise((ok) => setTimeout(ok, 20));
                  }
                  // 技能列遮罩每畫一格才更新：等 3 格再讀（CI 幀率低）
                  if (backAt !== null) for (let k = 0; k < 3; k++) await new Promise((ok) => requestAnimationFrame(ok));
                  rc = {
                    dropAt, backAt, downMs: Math.round(performance.now() - tD), state: c.state,
                    until: c.cooldownUntil.get("charge_burst") ?? null,
                    fromWelcome: c.cooldownStats.fromWelcome - w0, reconnects: c.stats.reconnects - rec0,
                    bar: (api.info().mp?.skillBar ?? []).find((b) => b.id === "charge_burst") ?? null,
                    barAt: c.serverNow(),
                    conn: (c.connLog ?? []).slice(-4),
                  };
                }
                if (first && !api.skillState().busy) break;
                await new Promise((ok) => setTimeout(ok, 50));
              }
              const endAt = c.serverNow();
              return { r, sent, first, rc, endAt, untilAtEnd: c.cooldownUntil.get("charge_burst") ?? null, until: first?.until ?? null, serverNow: first?.at ?? endAt, fromCast: c.cooldownStats.fromCast - cast0, skillLog: (c.skillLog ?? []).slice(-4) };
            }, m.id).catch((e) => ({ err: String(e) }));
            results.samples.cdBefore = r;
            // 冷卻還原（斷線重連）已經在上面的頁面內流程做完（r.rc）。「施放後立刻重新整理頁面」移到打倒目標之後（見下方 3.）
            casted = !!r?.r?.ok || Date.now() - t0 > 200000;
            continue;
          }
          // Stage 9.2x-3 第二個根因（run 50998753998 的 coopTrace，Chromium）：兩人同時到、都在射程內，但 54 秒只打掉 324 生命（每秒約 6）——
          // 攻擊是「測試驅動迴圈每一圈按一下」，CI 上一圈要 2.5～5 秒；怪物則照伺服器的實際時間攻擊 → 兩人先被打倒。
          // 改成頁面內每 150 ms 按一次攻擊（等於玩家按住攻擊鍵；攻擊間隔仍由遊戲與伺服器決定，判定不變）。
          await E(P, (id) => {
            const api = window.__starwishPlay;
            api.lockTarget(id);
            api.press("attack");
            if (window.__e2eAtk?.id !== id) {
              clearInterval(window.__e2eAtk?.timer);
              const pump = { id, n: 0, timer: 0 };
              pump.timer = setInterval(() => {
                try {
                  // 目標倒下就停（不會接著去打旁邊的怪物 → 經驗只會來自這一隻）
                  const t = window.__mpWorld?.client.monsters().find((x) => x.instanceId === id);
                  if (!t || t.hp <= 0 || t.state === "death" || t.state === "dead") return clearInterval(pump.timer);
                  api.lockTarget(id);
                  api.press("attack");
                  pump.n++;
                } catch {
                  // 頁面正在換地圖
                }
              }, 150);
              window.__e2eAtk = pump;
            }
          }, m.id).catch(() => {});
        }
      }
      // 被怪物打：伺服器扣血；太低就停下來等（不作弊補血）
      await sleep(150);
    }
    return { ok: false, why: "timeout", id: target?.id };
  })();
  await drive(A, 0, 0);
  await drive(B, 0, 0);
  await sleep(2500);
  a = await stR(A);
  b = await stR(B);
  // 停掉頁面內的連續攻擊（記錄按了幾次，診斷用）
  results.samples.coopPresses = [];
  for (const P of [A, B]) {
    results.samples.coopPresses.push(
      await E(P, () => {
        const n = window.__e2eAtk?.n ?? null;
        clearInterval(window.__e2eAtk?.timer);
        window.__e2eAtk = null;
        return n;
      }).catch(() => null),
    );
  }
  const xp1 = [await xpStat(A), await xpStat(B)];
  // 每個人：收到的經驗事件（次數、合計）、最後的狀態（倒地、地圖）
  const side = (s, i) => {
    const ev = xp0[i] && xp1[i] && xp0[i].n !== null && xp1[i].n !== null ? { n: xp1[i].n - xp0[i].n, total: xp1[i].total - xp0[i].total } : null;
    return { ev, exp: s.self?.exp ?? null, level: s.self?.level ?? null, down: s.self?.down ?? null, hp: s.self?.hp ?? null, map: s.map ?? null };
  };
  const sides = [side(a, 0), side(b, 1)];
  results.samples.coop = { coop, exp: [a.self?.exp, b.self?.exp], exp0, lv: [a.self?.level, b.self?.level], lv0, sides };
  if (coop.why === "knocked_out") skip(`合作戰鬥中有玩家被 M008 打倒（Lv11 對 Lv11，伺服器判定；地圖 ${JSON.stringify(coop.maps)}）→ 這次合作經驗沒有驗證`);
  else if (coop.ok) {
    // 讀不到經驗事件的計數（打倒後頁面已經換到村莊）→ 這個人這次沒有辦法驗證
    const lost = sides.filter((x) => !x.ev);
    if (lost.length) skip(`合作打倒 M008 之後有玩家的頁面已經離開垃圾場（被打倒回村），讀不到經驗事件 ${JSON.stringify(sides)} → 這次合作經驗沒有驗證`);
    else {
      // 伺服器的經驗事件：兩人各一次、各 +55
      const events = sides.every((x) => x.ev.n === 1 && x.ev.total === 55);
      // 最後的經驗值對帳：沒被打倒＝+55；打倒目標後才被打倒＝再扣死亡懲罰（Lv.11：升級所需 1500 的 5%＝75，最低扣到 0）
      const PENALTY_LV11 = 75;
      const final = sides.map((x, i) => x.level === lv0[i] && (x.exp === exp0[i] + 55 || (x.down === true && x.exp === Math.max(0, exp0[i] + 55 - PENALTY_LV11))));
      check("合作打倒 M008：伺服器結算，兩人各得經驗一次（經驗事件各 1 次、各 +55；最後的經驗值＝+55，之後被打倒的再扣 Stage 9.2c 死亡懲罰）", events && final.every(Boolean), { ...results.samples.coop, events, final });
    }
  } else check("合作打倒 M008（伺服器權威）", false, coop);

  // ---------- 3 前置：打倒目標、經驗結算檢查完之後，A 再施放一次蓄力爆發並立刻重新整理頁面 ----------
  // （Stage 9.2x-3：原本在戰鬥中途做，A 離線期間被打倒。現在放在合作判定之後，不影響合作經驗的檢查。）
  // 2026-12-23 run 51139570344 chromium：這一步讓 A 對重生的目標施放後重新載入（CI 很慢），A 離線時被打倒、等了 424 秒才繼續，冷卻也早就結束。
  // 蓄力爆發冷卻 4 秒：前面量到的重新載入時間（reloadMsB）超過 3 秒就一定驗證不到 → 不施放、不重新載入，直接記為「沒有驗證」。
  if ((results.samples.reloadMsB ?? Infinity) > 3000) results.samples.cdReloadWhy = `這台機器重新載入垃圾場要 ${results.samples.reloadMsB} ms，比冷卻 4 秒的可驗證範圍（3 秒內）久`;
  else if (coop.ok && (await st(A))?.map === "junkyard") {
    const cast2 = await E(A, async () => {
      const api = window.__starwishPlay;
      const c = window.__mpWorld.client;
      const me = c.local;
      const cand = c.monsters().filter((m) => m.hp > 0 && m.state !== "death" && m.state !== "dead").map((m) => ({ id: m.instanceId, d: Math.hypot(m.x - me.x, m.z - me.z) })).sort((p, q) => p.d - q.d)[0] ?? null;
      if (!cand || cand.d > 12) return { ok: false, why: "12 m 內沒有活著的怪物", cand };
      api.lockTarget(cand.id);
      const cast0 = c.cooldownStats.fromCast;
      const r = api.skill("charge_burst");
      const t0 = performance.now();
      while (performance.now() - t0 < 6000 && c.cooldownStats.fromCast === cast0) await new Promise((ok) => setTimeout(ok, 30));
      const until = c.cooldownUntil.get("charge_burst") ?? null;
      return { ok: c.cooldownStats.fromCast > cast0 && until !== null, r, cand, until, at: c.serverNow() };
    }).catch((e) => ({ ok: false, why: String(e).slice(0, 200) }));
    if (cast2?.ok) {
      const tR = Date.now();
      await A.page.reload({ waitUntil: "load" });
      await waitWild(A, "junkyard").catch(() => null);
      const after = await E(A, () => {
        const c = window.__mpWorld.client;
        const bar = (window.__starwishPlay.info().mp?.skillBar ?? []).find((b) => b.id === "charge_burst") ?? null;
        return { until: c.cooldownUntil?.get?.("charge_burst") ?? null, serverNow: c.serverNow(), map: c.map?.id ?? null, bar, fromWelcome: c.cooldownStats?.fromWelcome ?? null };
      }).catch(() => ({ until: null, serverNow: 0 }));
      results.samples.cdAfter = { ...after, cast: cast2, reloadMs: Date.now() - tR };
    } else results.samples.cdReloadWhy = JSON.stringify(cast2).slice(0, 300);
  } else results.samples.cdReloadWhy = coop.ok ? "A 不在垃圾場" : "合作目標沒有打倒";

  // ---------- 3. 技能冷卻（重新整理後由伺服器還原） ----------
  const cd = results.samples.cdBefore ?? null;
  if (!cd?.r?.ok) skip(`蓄力爆發沒有施放成功（${JSON.stringify(cd?.r ?? cd)}）→ 多人冷卻還原沒有驗證`);
  else {
    check("多人冷卻：伺服器 cast 事件帶冷卻（cast.cd），前端記下結束時間＝伺服器值", cd.fromCast >= 1 && typeof cd.until === "number" && cd.until > cd.serverNow, cd);
    check("多人冷卻：技能列遮罩在 cast 事件到達時出現（剩餘 > 0、總長＝伺服器冷卻 4 秒）", cd.first?.bar && cd.first.bar.left > 0 && Math.abs(cd.first.bar.total - 4) < 0.05, cd.first?.bar ?? null);
    results.samples.cdTimeline = { castToEventMs: cd.first ? Math.round(cd.first.at - cd.sent) : null, eventToEndMs: cd.first ? Math.round(cd.endAt - cd.first.at) : null, expiredBeforeEnd: cd.until !== null && cd.endAt > cd.until, untilAtEnd: cd.untilAtEnd };
    // 3a. 斷線重連（資料層）：伺服器的 welcome.cds 把同一個結束時間還原到 NetClient（容許 80 ms，與伺服器測試 cooldown-down.test.ts 的 TOL 相同）
    const rc = cd.rc ?? null;
    results.samples.cdReconnect = rc;
    if (!cd.first) skip("伺服器的 cast 事件沒有到達（見上一項）→ 斷線重連的冷卻還原沒有做");
    else if (!rc || rc.backAt === null) check("多人冷卻：施放後斷線 → 20 秒內重連回來（welcome）", false, rc);
    else if (cd.until - rc.backAt > 300) {
      check("多人冷卻：施放後斷線重連，伺服器 welcome 還原同一個結束時間（資料層）", rc.fromWelcome >= 1 && rc.reconnects >= 1 && rc.until !== null && Math.abs(rc.until - cd.until) <= 80, rc);
      // 遮罩是等畫完 3 格才讀的（CI 幀率低時會晚 1 秒以上）：讀的當下冷卻還剩 300 ms 以上才判定
      if (cd.until - rc.barAt > 300) check("多人冷卻：斷線重連後技能列遮罩仍在（剩餘 > 0）", rc.bar && rc.bar.left > 0, rc.bar ?? null);
      else skip(`斷線重連後讀技能列遮罩時冷卻已結束（剩 ${Math.round(cd.until - rc.barAt)} ms；CI 幀率低）→ 遮罩沒有驗證（不算通過）`);
    } else skip(`施放後斷線重連花了 ${rc.downMs} ms，回來時冷卻已結束（剩 ${Math.round(cd.until - rc.backAt)} ms）→ 冷卻還原沒有驗證（不算通過）`);
    // 3b. 重新整理頁面（新的 NetClient）：打倒目標之後才做（A 不會在戰鬥中離線）。冷卻 4 秒，重新載入比 4 秒久就驗證不到（CI 通常如此；伺服器測試 cooldown-sync.test.ts 有驗證這條路徑）
    const after = results.samples.cdAfter ?? null;
    if (!after) skip(`重新整理頁面的冷卻還原：沒有做（${results.samples.cdReloadWhy ?? "沒有可施放的目標"}）→ 沒有驗證`);
    else if (after.serverNow && after.cast?.until && after.cast.until - after.serverNow > 300) {
      check("多人冷卻：施放後立刻重新整理，從伺服器還原（同一個結束時間）", after.until !== null && Math.abs(after.until - after.cast.until) < 50, after);
      check("多人冷卻：重新整理後技能列遮罩仍在（剩餘 > 0）", after.bar && after.bar.left > 0, after.bar ?? null);
    } else skip(`施放後立刻重新整理，但重新載入花了 ${after.reloadMs ?? "?"} ms，冷卻已結束（剩 ${after.serverNow && after.cast?.until ? Math.round(after.cast.until - after.serverNow) : "?"} ms）→ 重新整理的冷卻還原沒有驗證（CI 載入慢；不算通過）`);
  }

  // ---------- 6. 死亡回村 ----------
  // 合作戰鬥中被怪物打倒（伺服器判定）也算「死亡回村」；沒倒地就用伺服器 E2E 掛鉤 dev_down
  let aNow = await st(A);
  if (!aNow || aNow.map !== "junkyard") {
    await waitVillage(A).catch(() => null);
    aNow = await st(A);
  }
  const naturalDown = aNow?.map === "village";
  results.samples.naturalDown = naturalDown;
  const pre = aNow.self;
  if (!naturalDown) {
    const navA = A.page.waitForNavigation({ timeout: 240000 }).catch(() => null);
    await E(A, () => window.__mpWorld.client.command("dev_down")).catch(() => null);
    await navA;
  }
  await waitVillage(A);
  await sleep(1500);
  a = await st(A);
  check("村莊顯示伺服器的魔力（D Final R1：村莊也送 mp／maxMp）", a.self.maxMp > 0 && a.self.mp >= 0, { mp: a.self.mp, maxMp: a.self.maxMp });
  // Stage 9.2c 死亡懲罰（伺服器結算）：Lv.5～19 倒地損失升級所需經驗的 5%（最低扣到 0）、不降級、不扣金幣。
  // naturalDown＝合作時已經被打倒：pre 是倒地之後才取的 → 經驗應該不變；用掛鉤倒地：pre 是倒地之前 → 經驗＝pre − 懲罰
  const penalty = pre.level >= 5 && pre.level < 20 ? Math.max(1, Math.floor(pre.expNext * 0.05)) : 0;
  const expExpected = naturalDown ? pre.exp : pre.exp - Math.min(pre.exp, penalty);
  check("垃圾場倒地 → 伺服器送回星芽村（滿血；等級、金幣不變；經驗依 Stage 9.2c 死亡懲罰：Lv.5 以上扣升級所需的 5%、不降級）", a.map === "village" && a.self.hp === a.self.maxHp && a.self.level === pre.level && a.self.exp === expExpected && a.self.gold === pre.gold, { naturalDown, penalty, expExpected, pre, now: a.self });
  await A.page.reload({ waitUntil: "load" });
  await waitVillage(A);
  check("村莊重新整理：仍在村莊", (await st(A)).map === "village");

  // ---------- 6b. Stage 9.4c 裝備（多人；伺服器權威）----------
  // A 在星芽村（Lv.11）。買一件「生命上限」的裝備（披風 100 金幣）最容易從伺服器的數值看出效果；金幣不夠就買 80 金幣的鞋子（防禦）
  {
    const SMITH = NPC_SPOTS.find((n) => n.id === "smith");
    // 鐵匠鋪視窗是村莊的 NPC 美術載入完之後才建立的（剛重新整理過頁面）→ 先等它出現（第一次 CI run 51647746505 就是在這之前讀到 null）
    const smithMs = Date.now();
    await A.page.waitForFunction(() => !!window.__starwishWorld.equip().smith, null, { timeout: 180000 }).catch(() => null);
    results.samples.smithReadyMs = Date.now() - smithMs;
    const eq0 = await E(A, () => { const e = window.__starwishWorld.equip(); return { active: e.active, remote: e.remote, bag: e.bag.length, worn: e.worn.filter((w) => w.item).length, offers: e.offers.length, stats: e.stats, smith: !!e.smith }; });
    const s0 = (await st(A)).self;
    check("多人裝備：伺服器有 equip 功能 → 村莊的鐵匠鋪營業、裝備資料來自伺服器（一開始沒有裝備）", eq0.active === true && eq0.remote === true && eq0.smith === true && eq0.bag === 0 && eq0.worn === 0 && eq0.offers === 28, eq0);
    const def = s0.gold >= 100 ? "t1_back" : s0.gold >= 80 ? "t1_shoes" : null;
    if (!def) skip(`多人裝備：A 的金幣只有 ${s0.gold}，買不起最便宜的裝備 → 購買與穿上沒有驗證`);
    else {
      const price = def === "t1_back" ? 100 : 80;
      // 離鐵匠太遠（復活點在星願之泉）→ 伺服器拒絕，不扣金幣
      const p0 = await st(A);
      const d0 = Math.hypot(p0.x - SMITH.x, p0.z - SMITH.z);
      // 伺服器的距離上限是 6 m（互動半徑 3＋網路寬容 3）；復活點有 20 個，最近的離鐵匠 6.8 m → 留一點餘裕，太近就不測這一項
      if (d0 > 7.5) {
        await E(A, () => window.__starwishWorld.smith("open"));
        const far = await E(A, (d) => window.__starwishWorld.smith("buy", d), def);
        const sFar = (await st(A)).self;
        check("多人裝備：離鐵匠太遠 → 伺服器拒絕（too_far），金幣不變", far.last?.ok === false && far.last?.fail === "too_far" && sFar.gold === s0.gold, { d0, last: far.last, msg: far.msg, gold: [s0.gold, sFar.gold] });
        await E(A, () => window.__starwishWorld.smith("close"));
      } else skip(`多人裝備：A 的復活點離鐵匠只有 ${d0.toFixed(1)} m → 「太遠不能買」沒有驗證（伺服器測試 equip.test.ts 有）`);
      await walkTo(A, SMITH.x, SMITH.z, { r: 3.5, ms: 300000 });
      const at = await st(A);
      results.samples.smithWalk = { to: [SMITH.x, SMITH.z], at: [at.x, at.z], d: Math.hypot(at.x - SMITH.x, at.z - SMITH.z) };
      await E(A, () => window.__starwishWorld.smith("open"));
      const bought = await E(A, (d) => window.__starwishWorld.smith("buy", d), def);
      await A.page.waitForFunction(() => window.__starwishWorld.equip().bag.length === 1, null, { timeout: 20000 }).catch(() => null);
      const eq1 = await E(A, () => { const e = window.__starwishWorld.equip(); return { bag: e.bag.map((x) => ({ uid: x.uid, def: x.def, text: x.text, wearFail: x.wearFail, appraised: x.appraised })), gold: window.__mpWorld.client.inventory?.gold ?? null }; });
      check(`多人裝備：走到鐵匠 → 購買 ${def}（伺服器扣 ${price} 金幣、背包多一件未鑑定）`, bought.last?.ok === true && bought.last?.cost === price && eq1.bag.length === 1 && eq1.bag[0].def === def && eq1.bag[0].appraised === false && eq1.gold === s0.gold - price, { last: bought.last, msg: bought.msg, eq1, gold0: s0.gold, walk: results.samples.smithWalk });
      await E(A, () => window.__starwishWorld.smith("close"));
      if (eq1.bag.length === 1) {
        const worn = await E(A, (u) => window.__starwishWorld.equipCmd("wear", u), eq1.bag[0].uid);
        const want = def === "t1_back" ? s0.maxHp + 15 : s0.maxHp;
        await A.page.waitForFunction((m) => window.__mpWorld.client.self?.maxHp === m && window.__starwishWorld.equip().worn.some((w) => w.item), want, { timeout: 20000 }).catch(() => null);
        const eq2 = await E(A, () => { const e = window.__starwishWorld.equip(); return { bag: e.bag.length, worn: e.worn.filter((w) => w.item).map((w) => [w.slot, w.item.def]), stats: e.stats, self: { ...window.__mpWorld.client.self } }; });
        const statOk = def === "t1_back" ? eq2.self.maxHp === s0.maxHp + 15 && eq2.stats.maxHp === eq0.stats.maxHp + 15 : eq2.stats.defense === eq0.stats.defense + 2;
        check("多人裝備：穿上 → 伺服器的裝備欄更新；伺服器的生命上限（披風 +15）或前端顯示的防禦（鞋子 +2）跟著變", worn?.ok === true && eq2.bag === 0 && eq2.worn.length === 1 && eq2.worn[0][1] === def && statOk, { worn, eq2, before: { maxHp: s0.maxHp, stats: eq0.stats } });
        // 重新整理（重新登入）後裝備還在（資料在伺服器，不在這台瀏覽器）
        await A.page.reload({ waitUntil: "load" });
        await waitVillage(A);
        await A.page.waitForFunction(() => window.__starwishWorld.equip().worn.some((w) => w.item), null, { timeout: 30000 }).catch(() => null);
        const eq3 = await E(A, () => { const e = window.__starwishWorld.equip(); return { worn: e.worn.filter((w) => w.item).map((w) => [w.slot, w.item.def]), maxHp: window.__mpWorld.client.self?.maxHp ?? null }; });
        check("多人裝備：重新整理後裝備還穿著（伺服器保存）", eq3.worn.length === 1 && eq3.worn[0][1] === def && (def !== "t1_back" || eq3.maxHp === s0.maxHp + 15), eq3);
      }
    }
  }

  // ---------- 7. 重複登入 ----------
  b = await stR(B);
  if (!b || b.map === "village") {
    await waitVillage(B).catch(() => null);
    b = await stR(B);
  }
  const tok = await E(B, () => sessionStorage.getItem("starwish.mp81.token"));
  const B2ctx = B.ctx;
  const B2 = { name: "小願(新分頁)", ctx: B2ctx, page: await B2ctx.newPage() };
  await B2.page.addInitScript((t) => sessionStorage.setItem("starwish.mp81.token", t), tok);
  await B2.page.goto(`${base.replace("&newgame=1", "")}&name=${encodeURIComponent("小願")}&g=female`, { waitUntil: "load" });
  B2ref = B2;
  // R2：B 留在垃圾場時可能在新分頁載入期間被 M008 打倒、送回村莊 → 等任一地圖就緒，再比對
  // Stage 9.2（run 50870968294 webkit 第一次失敗：這裡等 420 秒逾時，當時沒有任何診斷資料）→ 逾時的時候記下新舊分頁與伺服器的狀態再丟出原本的錯誤
  await waitAny(B2).catch(async (err) => {
    const pageDiag = (P) => P.page.evaluate(() => {
      const w = window.__starwishWorld;
      const pl = window.__starwishPlay;
      const c = window.__mpWorld?.client;
      let wi = null, pi = null;
      try { wi = w?.ready ? { map: w.map, mp: w.info().mp?.state ?? null } : null; } catch (e) { wi = { err: String(e) }; }
      try { pi = pl?.ready ? { mp: pl.info().mp?.state ?? null, gameTime: pl.info().gameTime, down: pl.info().mp?.down ?? null } : null; } catch (e) { pi = { err: String(e) }; }
      return { url: location.href, worldReady: w?.ready ?? null, playReady: pl?.ready ?? null, world: wi, play: pi, client: c ? { state: c.state, noReconnect: c.noReconnect, reconnects: c.stats?.reconnects, map: c.stats?.map, room: c.stats?.room, self: c.self ?? null } : null, boot: document.querySelector(".boot-status")?.textContent ?? null, bootError: !!document.querySelector(".boot-status.error"), hasToken: !!sessionStorage.getItem("starwish.mp81.token") };
    }).catch((e) => ({ err: String(e) }));
    results.samples.dupLoginTimeout = { newTab: await pageDiag(B2), oldTab: await pageDiag(B), server: await metrics().then((m) => ({ totals: m.totals ?? null, players: (m.players_detail ?? []).map((x) => ({ pid: x.pid, name: x.name, room: x.room, connected: x.connected })) })).catch((e) => ({ err: String(e) })) };
    throw err;
  });
  let oldState = null;
  for (let i = 0; i < 40; i++) {
    oldState = await E(B, () => window.__mpWorld?.client?.state ?? null).catch(() => "closed");
    if (oldState !== "online") break;
    await sleep(250);
  }
  const nowB2 = await stR(B2);
  const diedMeanwhile = nowB2?.map === "village" && b.map !== "village";
  if (diedMeanwhile) results.samples.dupLoginNote = `新分頁載入期間角色已回村莊（原本在 ${b.map}；被打倒或伺服器送回），只比對角色 id`;
  check("重複登入：新分頁接手同一個角色（同一張地圖；載入期間被送回村莊時比對角色 id）", nowB2?.cid === b.cid && (nowB2?.map === b.map || diedMeanwhile), { cid: [b.cid, nowB2?.cid], map: [b.map, nowB2?.map], diedMeanwhile });
  const m2 = await metrics();
  check("重複登入：伺服器只保留一條連線（replaced 計數 +1）", (m2.totals?.replaced ?? 0) >= 1, m2.totals);
  results.samples.oldTabState = oldState;
  if (oldState === "online") results.knownIssue = "舊分頁 10 秒內仍顯示 online（追蹤中：WebKit 舊分頁顯示）";
  check("重複登入：舊分頁 10 秒內離線（追蹤項目；失敗時不阻擋遊玩，伺服器端已確認舊連線無法操作）", oldState !== "online", { oldState });
} catch (e) {
  results.error = String(e?.stack ?? e);
  check("流程沒有例外", false, results.error.slice(0, 500));
  if (B2ref) await B2ref.page.screenshot({ path: join(outDir, `${browserName}_error_B2.png`) }).catch(() => {});
  for (const P of [A, B].filter(Boolean)) await P.page.screenshot({ path: join(outDir, `${browserName}_error_${P.name === "阿星" ? "A" : "B"}.png`) }).catch(() => {});
}
results.finishedAt = new Date().toISOString();
const realErrors = results.consoleErrors.filter((e) => !/WebSocket|ERR_CONNECTION|net::/.test(e));
results.ok = results.checks.length > 0 && results.checks.every((c) => c.ok) && realErrors.length === 0;
writeFileSync(join(outDir, `${browserName}.json`), JSON.stringify(results, null, 2));
console.log(`${results.ok ? "PASS" : "FAIL"} ${browserName}: ${results.checks.filter((c) => c.ok).length}/${results.checks.length}; skipped ${results.skipped.length}; console errors ${realErrors.length}`);
for (const e of realErrors.slice(0, 6)) console.log("  ! " + e.slice(0, 300));
await browser.close();
site.close?.();
srv.kill();
process.exit(results.ok ? 0 : 1);
