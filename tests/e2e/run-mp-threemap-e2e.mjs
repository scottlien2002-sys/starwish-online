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
//  4c／5b／6c. Stage 9.4c 補測（2026-12-25）：4c 其他玩家在 14 m 以外（遠距離模型）坐下；5b 地上的裝備——伺服器 E2E 掛鉤 dev_eq 放一件
//      → B 的畫面出現 → 走近自動撿起 → 裝備背包塞滿（40 件）撿不起來、留在地上並提示 → 騰出空位後撿得起來；
//      2 的合作目標用掛鉤設成「這一隻必掉裝備」（實際打倒怪物 → 掉落事件 → 兩人的畫面）；6c 多人的鑑定與出售（鐵匠鋪視窗）。
//      dev_eq 只在 MP_E2E_HOOKS=1 的測試伺服器有效（multiplayer/tests/equip-hooks.test.ts）。
//  6d. Stage 9.3x 多人模式的藥水（2026-12-27；在 7 之後執行）：A 在星願商會買小治療藥水、小魔力藥水（伺服器扣金幣）→ 走南門到原野 →
//      生命不滿時按藥水鍵喝治療藥水、冷卻中不能用、冷卻後魔力不足時喝魔力藥水；多人模式魔力是 0 時放技能 → 提示「魔力不足」。
//      用到伺服器 E2E 掛鉤 dev_hp、dev_mp、dev_eq（只有測試伺服器有效）。
//  6e. Stage 9.6 第 5 段 多人模式的任務（2026-12-28；在 6d 買完藥水之後、去原野之前）：伺服器給的第一個主線 → 和商會掌櫃互動（qtalk）
//      → 任務分頁領取獎勵（qclaim；伺服器發小治療藥水 ×3）→ 換成下一個任務。
//  6f. Stage 9.6 補測 多人模式的任務在原野（2026-12-28；在 6d 的藥水之後）：真的打倒星露啵啵 → 伺服器記進度、提示、任務追蹤；
//      伺服器 E2E 掛鉤 dev_quest 把進度設成 4/5（不能直接設成完成）→ 再打倒一隻 → 完成橫幅 → 真的點任務追蹤領獎（qclaim）。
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

/** Stage 9.4c 補測：伺服器 E2E 掛鉤 dev_eq（給金幣、放裝備掉落物、塞滿裝備背包、下一隻怪必掉）；回傳伺服器的結果 */
const devEq = (p, payload) =>
  E(p, (q) => window.__mpWorld.client.request("dev_eq", q).then((r) => ({ ok: r.ok, err: r.err ?? null, data: r.data ?? null })), payload).catch((e) => ({ ok: false, err: String(e).slice(0, 200), data: null }));
/** 戰鬥地圖：裝備背包件數、身上件數、畫面看過／撿到幾件裝備掉落物、地上還有哪些裝備、最近被拒絕的指令 */
const eqField = (p) =>
  E(p, () => {
    const q = window.__starwishPlay?.world?.mpEquip?.() ?? null;
    const f = window.__starwishPlay?.info().mp?.field ?? null;
    const c = window.__mpWorld.client;
    return {
      bag: q ? q.bag.length : null,
      bagItems: q ? q.bag.map((x) => ({ uid: x.uid, def: x.def, appraised: x.appraised })) : null,
      worn: q ? q.worn.filter((w) => w.item).map((w) => w.item.def) : null,
      seen: f?.equipLootSeen ?? null,
      picked: f?.equipPicked ?? null,
      lastReject: f?.lastReject ?? null,
      views: f?.loot ?? null,
      eqLoot: [...c.loot.values()].filter((l) => l.eq).map((l) => ({ uid: l.uid, def: l.defId, mine: l.ownerPid === c.pid, d: +Math.hypot(l.x - c.local.x, l.z - c.local.z).toFixed(2) })),
      toasts: (window.__e2eToasts ?? []).slice(-8),
      level: c.self?.level ?? null,
      down: c.self?.down ?? null,
    };
  }).catch(() => null);
/** 提示文字只顯示 1.4 秒（CI 一圈可能更久）→ 在頁面裡把出現過的提示記下來 */
const watchToasts = (p) =>
  E(p, () => {
    const el = document.querySelector(".hud-toast");
    window.__e2eToasts = [];
    if (!el || window.__e2eToastObs) return !!el;
    window.__e2eToastObs = new MutationObserver(() => {
      const t = el.textContent;
      if (t && window.__e2eToasts.at(-1) !== t) window.__e2eToasts.push(t);
    });
    window.__e2eToastObs.observe(el, { childList: true, characterData: true, subtree: true });
    return true;
  }).catch(() => false);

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

  // ---------- 4b-2. Stage 9.5 第 3 段：多人技能魔力（伺服器的魔力不夠 → 技能鍵變灰；回復後恢復）----------
  // 技能冷卻比回復慢，正常施放耗不完 → 用伺服器 E2E 掛鉤 dev_mp 把 A 的魔力壓在 0（每 0.4 秒設一次；伺服器每秒回 2），
  // 讀畫面上技能鍵的狀態（data-nomp、灰階、透明度）。放開之後由伺服器的回復讓技能鍵恢復。
  // 還沒有驗證：魔力不足時按技能出現「魔力不足」提示（伺服器先檢查目標再檢查魔力，要在戰鬥裡才測得到；伺服器的回覆在 multiplayer/tests/skill-mp.test.ts）。
  {
    const feat = a.build?.features ?? [];
    const readBar = () =>
      E(A, () => {
        const c = window.__mpWorld.client;
        return {
          mp: c.self?.mp ?? null,
          maxMp: c.self?.maxMp ?? null,
          bar: window.__starwishPlay.info().mp.skillBar.map((x) => ({ id: x.id, noMp: x.noMp })),
          dom: [...document.querySelectorAll(".sw-skillbar [data-skill]")].map((el) => ({ id: el.dataset.skill, nomp: el.dataset.nomp ?? null, filter: el.style.filter, opacity: el.style.opacity })),
        };
      }).catch((e) => ({ error: String(e).slice(0, 200) }));
    await A.page.waitForFunction(() => { const s = window.__mpWorld.client.self; return !!s && s.maxMp > 0 && s.mp >= s.maxMp; }, null, { timeout: 60000 }).catch(() => null);
    const full = await readBar();
    check("多人技能魔力：伺服器有 skillMp 功能旗標；魔力滿的時候六個技能鍵都不是灰的", feat.includes("skillMp") && full.maxMp > 0 && full.mp === full.maxMp && full.bar?.length === 6 && full.bar.every((x) => !x.noMp), { feat, full });
    const low = await E(A, async () => {
      const c = window.__mpWorld.client;
      const t0 = Date.now();
      let sets = 0;
      let lastRes = null;
      while (Date.now() - t0 < 120000) {
        lastRes = await c.request("dev_mp", { mp: 0 }).then((r) => ({ ok: r.ok, err: r.err ?? null })).catch((e) => ({ ok: false, err: String(e).slice(0, 120) }));
        sets++;
        if (!lastRes.ok && lastRes.err !== "timeout") break;
        await new Promise((r) => setTimeout(r, 400));
        const bar = window.__starwishPlay.info().mp.skillBar;
        if ((c.self?.mp ?? 99) < 2 && bar.length === 6 && bar.every((x) => x.noMp)) {
          const dom = [...document.querySelectorAll(".sw-skillbar [data-skill]")].map((el) => ({ id: el.dataset.skill, nomp: el.dataset.nomp ?? null, filter: el.style.filter, opacity: el.style.opacity }));
          return { ok: true, ms: Date.now() - t0, sets, mp: c.self.mp, dom };
        }
      }
      return { ok: false, ms: Date.now() - t0, sets, lastRes, mp: c.self?.mp ?? null, bar: window.__starwishPlay.info().mp.skillBar.map((x) => ({ id: x.id, noMp: x.noMp })) };
    }).catch((e) => ({ ok: false, error: String(e).slice(0, 200) }));
    results.samples.skillMpGrey = { full, low };
    check("多人技能魔力：伺服器的魔力是 0 → 六個技能鍵都變灰（灰階＋透明度 0.45）", low.ok === true && low.dom.length === 6 && low.dom.every((x) => x.nomp === "1" && x.filter === "grayscale(1)" && x.opacity === "0.45"), low);
    if (low.ok) {
      // 放開：伺服器每秒回 2。魔法彈（2）最先恢復、星隕術（8）最後
      const back = await A.page.waitForFunction(() => { const c = window.__mpWorld.client; const bar = window.__starwishPlay.info().mp.skillBar; return (c.self?.mp ?? 0) >= 8 && bar.every((x) => !x.noMp); }, null, { timeout: 120000 }).then(() => true).catch(() => false);
      const after = await readBar();
      results.samples.skillMpGrey.after = after;
      check("多人技能魔力：伺服器回復到 8 以上 → 六個技能鍵都恢復（不灰）", back && after.dom?.every((x) => x.nomp === "0" && x.filter === "" && x.opacity !== "0.45"), after);
    }
    // 還原：魔力設回上限（後面的合作戰鬥會用到技能）
    const mx = full.maxMp ?? 40;
    await E(A, (v) => window.__mpWorld.client.request("dev_mp", { mp: v }).then((r) => r.ok), mx).catch(() => null);
  }

  // ---------- 4c. Stage 9.4c 補測：其他玩家在 14 m 以外（遠距離模型）坐下 ----------
  // 遠近切換看的是鏡頭距離（14 m；只換畫面）。B 往旁邊走開（最近的怪物出生點離入口 45 m 以上），A 再坐下一次。
  // 走不到 14 m 以外、或伺服器不讓 A 坐下 → 記為沒有驗證（不算通過）。
  {
    const seenA = () => E(B, () => { const r = window.__mpWorld.remoteInfo().find((x) => x.name === "阿星"); return r ? { lod: r.lod, rest: r.rest, sitWeight: +r.sitWeight.toFixed(3), label: r.label, loaded: r.loaded } : null; }).catch(() => null);
    const a0 = await st(A);
    let lod = null;
    const tried = [];
    for (const dir of [-1, 1]) {
      await walkTo(B, a0.x + dir * 18, a0.z, { r: 1.5, ms: 60000 });
      await B.page.waitForFunction(() => window.__mpWorld.remoteInfo().find((x) => x.name === "阿星")?.lod === "far", null, { timeout: 15000 }).catch(() => null);
      const bNow = await st(B);
      lod = (await seenA())?.lod ?? null;
      tried.push({ dir, b: bNow ? [+bNow.x.toFixed(1), +bNow.z.toFixed(1), bNow.map] : null, d: bNow ? +Math.hypot(bNow.x - a0.x, bNow.z - a0.z).toFixed(1) : null, lod });
      if (lod === "far" || bNow?.map !== "junkyard") break;
    }
    results.samples.farSit = { a: [a0.x, a0.z], tried };
    if (lod !== "far") skip(`遠距離模型的坐姿：B 走不到離 A 14 m 以外（${JSON.stringify(tried)}）→ 沒有驗證`);
    else {
      await A.page.dispatchEvent(".skill-rest", "pointerdown").catch(() => null);
      await A.page.dispatchEvent(".skill-rest", "pointerup").catch(() => null);
      const sat = await A.page.waitForFunction(() => window.__mpWorld.client.self?.rest === true, null, { timeout: 30000 }).then(() => true).catch(() => false);
      if (!sat) skip("遠距離模型的坐姿：伺服器 30 秒內沒有讓 A 再坐下 → 沒有驗證");
      else {
        await B.page.waitForFunction(() => { const r = window.__mpWorld.remoteInfo().find((x) => x.name === "阿星"); return !!r && r.rest && r.sitWeight > 0.9; }, null, { timeout: 90000 }).catch(() => null);
        const far = await seenA();
        results.samples.farSit.seen = far;
        check("多人坐下（遠距離模型，鏡頭 14 m 以外）：B 的畫面上 A 是坐姿（坐姿權重 > 0.9）、名牌顯示「休息中」", far?.lod === "far" && far.rest === true && far.sitWeight > 0.9 && /休息中/.test(far.label ?? ""), far);
        // A 往北走一步站起來（4b 是往南；不要一直往入口傳送陣靠近）
        await drive(A, 0, 1);
        await A.page.waitForFunction(() => window.__mpWorld.client.self?.rest === false, null, { timeout: 30000 }).catch(() => null);
        await drive(A, 0, 0);
        await B.page.waitForFunction(() => { const r = window.__mpWorld.remoteInfo().find((x) => x.name === "阿星"); return !!r && !r.rest && r.sitWeight < 0.05; }, null, { timeout: 90000 }).catch(() => null);
        const up = await seenA();
        check("多人坐下（遠距離模型）：A 站起來之後 B 的畫面恢復站姿", up?.rest === false && (up?.sitWeight ?? 1) < 0.05, up);
      }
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

  // ---------- 5b. Stage 9.4c 補測：地上的裝備（多人；撿取、背包滿）----------
  // B 在垃圾場入口附近（沒有怪物）。掉落物用伺服器 E2E 掛鉤放在 B 旁邊：事件、歸屬、撿取（pick → grantEquip）都和怪物掉落同一條路。
  // 之後 B 的裝備背包留 1 格空位、身上穿鞋子與褲子（只加防禦，生命上限不變）。
  {
    await watchToasts(B);
    const e0 = await eqField(B);
    const b0 = await st(B);
    if (!e0 || e0.bag !== 0 || b0?.map !== "junkyard" || e0.down) skip(`地上的裝備（多人）：B 的狀態不適合測（${JSON.stringify({ e0, map: b0?.map })}）→ 沒有驗證`);
    else {
      const waitB = (fn, arg, ms) => B.page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false);
      // 走到掉落物上；走不到 1.2 m 內就回報（地形擋住）
      const stepOn = async (spot) => {
        await walkTo(B, spot.x, spot.z, { r: 0.6, ms: 60000 });
        const s = await st(B);
        return s ? +Math.hypot(s.x - spot.x, s.z - spot.z).toFixed(2) : null;
      };
      // 第二次 CI（run 51746864029 webkit 41/43，第一次結果保留在 QA_REPORT）的兩個不合格都是這一步的測試流程：
      //  (a) 「A 的畫面也收到」是在 B 一看到就立刻讀 A → A 的頁面還沒收到那一筆事件（讀到 null）。改成等 A 也收到再讀。
      //  (b) 第二件掉落物放在 B 原本站的位置，離 A 只有 1.1 m；背包滿的檢查做完時已經過了 30 秒的歸屬時間，
      //      A（背包是空的）照遊戲規則把它撿走了（之後 A 的背包多 1 件）→ 「B 騰出空位後撿起來」等不到。
      //      遊戲的行為是對的（30 秒後任何人可撿）。改成兩件都往遠離 A 的方向放（離 A 至少 2.5 m）。
      const aPos = await st(A);
      const away = !aPos || b0.x >= aPos.x ? 1 : -1;
      const farFromA = (spot) => (aPos && spot ? +Math.hypot(spot.x - aPos.x, spot.z - aPos.z).toFixed(2) : null);
      // (1) 放一件在 2.5 m 外（自動撿取範圍 1.5 m 之外）→ 兩人的畫面都出現、還沒被撿
      const d1 = await devEq(B, { op: "drop", d: "t1_pants", dx: 2.5 * away, dz: 0 });
      await waitB((u) => window.__mpWorld.client.loot.has(u) && (window.__starwishPlay.info().mp?.field?.equipLootSeen ?? 0) >= 1, d1.data?.uid ?? "", 20000);
      await A.page.waitForFunction((u) => window.__mpWorld.client.loot.has(u), d1.data?.uid ?? "", { timeout: 20000 }).catch(() => null);
      const e1 = await eqField(B);
      const aSees = await E(A, (u) => { const l = window.__mpWorld.client.loot.get(u); return l ? { eq: !!l.eq, mine: l.ownerPid === window.__mpWorld.client.pid } : null; }, d1.data?.uid ?? "").catch(() => null);
      check("多人裝備掉落物：伺服器放一件 → B 的畫面出現（裝備掉落物 +1、歸 B、還沒撿）；A 的畫面也收到、不是 A 的", d1.ok && e1?.seen === e0.seen + 1 && e1.eqLoot.some((l) => l.uid === d1.data.uid && l.mine && l.def === "t1_pants") && e1.bag === 0 && aSees?.eq === true && aSees.mine === false, { d1, e1, aSees });
      // (2) 走近 → 自動撿起
      const near1 = d1.ok ? await stepOn(d1.data) : null;
      const got = await waitB(() => window.__starwishPlay.world.mpEquip()?.bag.length === 1 && (window.__starwishPlay.info().mp?.field?.equipPicked ?? 0) >= 1, null, 60000);
      const e2 = await eqField(B);
      if (!d1.ok) skip("地上的裝備（多人）：掛鉤沒有放成功（上一項已經不合格）→ 撿取與背包滿沒有做");
      else if (!got && (near1 === null || near1 > 1.2)) skip(`地上的裝備（多人）：B 走不到掉落物旁邊（還差 ${near1} m；地形）→ 撿取與背包滿沒有驗證`);
      else {
        check("多人裝備掉落物：走近自動撿起 → 伺服器的裝備背包多一件未鑑定、地上那一件消失、提示「撿到 …（未鑑定）」", got && e2?.bag === 1 && e2.bagItems[0].def === "t1_pants" && e2.bagItems[0].appraised === false && e2.picked === e0.picked + 1 && !e2.eqLoot.some((l) => l.uid === d1.data.uid) && e2.toasts.some((t) => /撿到.*未鑑定/.test(t)), { near1, e2 });
        // (3) 塞到 40 件（已有 1 件 → 再放 39 件）→ 再放一件、走上去 → 撿不起來
        const fill = await devEq(B, { op: "fill", d: "t1_shoes", n: 39 });
        await waitB(() => window.__starwishPlay.world.mpEquip()?.bag.length === 40, null, 30000);
        const d2 = await devEq(B, { op: "drop", d: "t1_headwear", dx: 2.5 * away, dz: 0 });
        results.samples.eqDropFromA = [farFromA(d1.data), farFromA(d2.data)];
        const near2 = d2.ok ? await stepOn(d2.data) : null;
        const told = d2.ok ? await waitB(() => (window.__e2eToasts ?? []).some((t) => /裝備背包已滿/.test(t)), null, 60000) : false;
        const e3 = await eqField(B);
        // 第一次 CI（run 51740464603 webkit）：這裡的裝備代號寫錯（t1_head；頭飾是 t1_headwear）→ 掛鉤回 bad_def，卻被記成「走不到」沒有驗證。
        // 掛鉤本身失敗是測試流程的錯，要算不合格，不能當成沒有驗證。
        if (!fill.ok || !d2.ok) check("多人裝備背包滿了：前置（掛鉤塞滿背包、再放一件掉落物）", false, { fill, d2 });
        else if (!told && (near2 === null || near2 > 1.2)) skip(`裝備背包滿了（多人）：B 走不到第二件掉落物旁邊（還差 ${near2} m；${JSON.stringify(d2)}）→ 沒有驗證`);
        else {
          check("多人裝備背包滿了（40 件）：走到掉落物上 → 伺服器拒絕（bag_full）、提示「裝備背包已滿，撿不起來」、掉落物留在地上、背包仍是 40 件", fill.ok && fill.data?.granted === 39 && told && e3?.bag === 40 && e3.lastReject === "pick:bag_full" && e3.eqLoot.some((l) => l.uid === d2.data?.uid), { fill, d2, near2, e3 });
          // (4) 騰出空位（穿上鞋子與褲子：Lv.5 的裝備 → 先用等級掛鉤設成 Lv.5）→ 站在原地，同一件掉落物撿得起來
          await E(B, () => window.__mpWorld.client.command("dev_level", { lv: 5 })).catch(() => null);
          await waitB(() => window.__mpWorld.client.self?.level === 5, null, 15000);
          const wear = [];
          for (const def of ["t1_shoes", "t1_pants"]) {
            const uid = (await eqField(B))?.bagItems.find((x) => x.def === def)?.uid ?? null;
            wear.push(uid ? await E(B, (u) => window.__starwishPlay.world.equipCmd("wear", u), uid).catch((e) => ({ ok: false, fail: String(e).slice(0, 120) })) : { ok: false, fail: "not_in_bag" });
          }
          // 撿取被拒之後前端 6 秒（遊戲時間）再試一次；CI 的 WebKit 遊戲時鐘很慢 → 等久一點
          const again = await waitB((u) => !window.__mpWorld.client.loot.has(u) && window.__starwishPlay.world.mpEquip()?.bag.some((x) => x.def === "t1_headwear"), d2.data?.uid ?? "", 240000);
          const e4 = await eqField(B);
          check("多人裝備背包：穿上兩件騰出空位 → 留在地上的那一件自動撿起（背包 39 件、身上 2 件）", wear.every((w) => w?.ok === true) && again && e4?.bag === 39 && e4.worn.length === 2 && e4.picked === e0.picked + 2, { wear, fromA: results.samples.eqDropFromA, aBag: (await eqField(A))?.bag ?? null, e4: e4 ? { ...e4, bagItems: undefined } : null });
        }
      }
    }
    results.samples.eqFieldB = await eqField(B).then((x) => (x ? { ...x, bagItems: undefined } : null));
  }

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
  // Stage 9.4c 補測：這個房間下一隻被打倒的怪物（就是合作目標）一定掉裝備——掉落的擲骰、事件、歸屬都是正常流程，只有「掉不掉」固定
  const eqC0 = [await eqField(A), await eqField(B)];
  results.samples.coopEqForce = await devEq(B, { op: "force" });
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
  // Stage 9.4c 補測：實際打倒怪物掉的裝備（上面的 dev_eq force）→ 兩人的畫面都出現；歸屬的人在 1.5 m 內就會自動撿（背包滿了留在地上）
  {
    const eqC1 = [await eqField(A), await eqField(B)];
    results.samples.coopEq = { force: results.samples.coopEqForce, before: eqC0.map((x) => (x ? { seen: x.seen, picked: x.picked, bag: x.bag } : null)), after: eqC1.map((x) => (x ? { seen: x.seen, picked: x.picked, bag: x.bag, eqLoot: x.eqLoot, toasts: x.toasts, lastReject: x.lastReject } : null)) };
    if (!coop.ok) skip("合作目標沒有打倒 → 實際打怪掉裝備（多人）沒有驗證");
    else if (!results.samples.coopEqForce?.ok) check("實際打怪掉裝備（多人）：E2E 掛鉤 dev_eq force 設定成功", false, results.samples.coopEqForce);
    else if (eqC0.some((x) => !x || x.seen === null) || eqC1.some((x) => !x || x.seen === null)) skip("打倒目標之後有玩家的頁面已經離開垃圾場（被打倒回村）→ 實際打怪掉裝備（多人）沒有驗證");
    else {
      check("實際打怪掉裝備（多人）：打倒 M008 → 伺服器掉一件裝備，兩人的畫面都出現裝備掉落物", eqC1.every((x, i) => x.seen >= eqC0[i].seen + 1), results.samples.coopEq);
      const who = eqC1.findIndex((x, i) => x.picked === eqC0[i].picked + 1);
      if (who >= 0) check("實際打怪掉裝備（多人）：歸屬的玩家自動撿起 → 伺服器的裝備背包多一件", eqC1[who].bag === eqC0[who].bag + 1, { who: who === 0 ? "A" : "B", bag: [eqC0[who].bag, eqC1[who].bag] });
      else skip(`實際打怪掉的裝備這次沒有被撿起（歸屬的人不在 1.5 m 內或還在等）：${JSON.stringify(eqC1.map((x) => x.eqLoot))} → 撿取以 5b 的結果為準`);
    }
  }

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
  // 2026-12-25（run 51740464603 webkit，第一次結果保留在 QA_REPORT）：A 在合作戰鬥的最後被 M008 打倒，走到這裡時頁面還在垃圾場
  // （倒地後要等幾秒才回村）。原本只看「地圖是不是垃圾場」→ 把 A 當成還站著、用掛鉤再倒地一次（伺服器回 already_down），
  // 判定又多扣一次死亡懲罰（實際只倒地一次）。已經倒地就等牠回村，之後照「合作時已經被打倒」的路徑判定。
  if (aNow?.map === "junkyard" && aNow.self?.down === true) {
    results.samples.downAtStep6 = { ...aNow.self };
    await waitVillage(A).catch(() => null);
    aNow = await st(A);
  }
  if (!aNow || aNow.map !== "junkyard") {
    await waitVillage(A).catch(() => null);
    aNow = await st(A);
  }
  const naturalDown = aNow?.map === "village";
  results.samples.naturalDown = naturalDown;
  // Stage 9.4c 補測：A 離開垃圾場前伺服器的裝備背包有幾件（合作目標掉的那一件可能被 A 撿走）；已經在村莊就讀不到（null）
  const aBagJy = naturalDown ? null : ((await eqField(A))?.bag ?? null);
  results.samples.aBagBeforeVillage = aBagJy;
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
    const eq0 = await E(A, () => { const e = window.__starwishWorld.equip(); return { active: e.active, remote: e.remote, bag: e.bag.length, uids: e.bag.map((x) => x.uid), worn: e.worn.filter((w) => w.item).length, offers: e.offers.length, stats: e.stats, smith: !!e.smith }; });
    // 2026-12-25：合作目標現在一定掉一件裝備（dev_eq force），A 是歸屬的人而且站在旁邊時會撿走 → A 的背包一開始是 0 或 1 件（離開垃圾場前讀到的件數）
    const bagOk = aBagJy === null ? eq0.bag <= 1 : eq0.bag === aBagJy && aBagJy <= 1;
    const s0 = (await st(A)).self;
    check("多人裝備：伺服器有 equip 功能 → 村莊的鐵匠鋪營業、裝備資料來自伺服器（身上沒有裝備；背包只有在垃圾場撿到的 0～1 件）", eq0.active === true && eq0.remote === true && eq0.smith === true && bagOk && eq0.worn === 0 && eq0.offers === 28, { ...eq0, aBagJy });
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
      await A.page.waitForFunction((n) => window.__starwishWorld.equip().bag.length === n, eq0.bag + 1, { timeout: 20000 }).catch(() => null);
      // bag＝這次新買的（不含原本就在背包裡的）
      const eq1 = await E(A, (old) => { const e = window.__starwishWorld.equip(); return { total: e.bag.length, bag: e.bag.filter((x) => !old.includes(x.uid)).map((x) => ({ uid: x.uid, def: x.def, text: x.text, wearFail: x.wearFail, appraised: x.appraised })), gold: window.__mpWorld.client.inventory?.gold ?? null }; }, eq0.uids);
      check(`多人裝備：走到鐵匠 → 購買 ${def}（伺服器扣 ${price} 金幣、背包多一件未鑑定）`, bought.last?.ok === true && bought.last?.cost === price && eq1.total === eq0.bag + 1 && eq1.bag.length === 1 && eq1.bag[0].def === def && eq1.bag[0].appraised === false && eq1.gold === s0.gold - price, { last: bought.last, msg: bought.msg, eq1, gold0: s0.gold, walk: results.samples.smithWalk });
      await E(A, () => window.__starwishWorld.smith("close"));
      if (eq1.bag.length === 1) {
        const worn = await E(A, (u) => window.__starwishWorld.equipCmd("wear", u), eq1.bag[0].uid);
        const want = def === "t1_back" ? s0.maxHp + 15 : s0.maxHp;
        await A.page.waitForFunction((m) => window.__mpWorld.client.self?.maxHp === m && window.__starwishWorld.equip().worn.some((w) => w.item), want, { timeout: 20000 }).catch(() => null);
        const eq2 = await E(A, () => { const e = window.__starwishWorld.equip(); return { bag: e.bag.length, worn: e.worn.filter((w) => w.item).map((w) => [w.slot, w.item.def]), stats: e.stats, self: { ...window.__mpWorld.client.self } }; });
        const statOk = def === "t1_back" ? eq2.self.maxHp === s0.maxHp + 15 && eq2.stats.maxHp === eq0.stats.maxHp + 15 : eq2.stats.defense === eq0.stats.defense + 2;
        check("多人裝備：穿上 → 伺服器的裝備欄更新；伺服器的生命上限（披風 +15）或前端顯示的防禦（鞋子 +2）跟著變", worn?.ok === true && eq2.bag === eq0.bag && eq2.worn.length === 1 && eq2.worn[0][1] === def && statOk, { worn, eq2, before: { maxHp: s0.maxHp, stats: eq0.stats } });
        // 重新整理（重新登入）後裝備還在（資料在伺服器，不在這台瀏覽器）
        await A.page.reload({ waitUntil: "load" });
        await waitVillage(A);
        await A.page.waitForFunction(() => window.__starwishWorld.equip().worn.some((w) => w.item), null, { timeout: 30000 }).catch(() => null);
        const eq3 = await E(A, () => { const e = window.__starwishWorld.equip(); return { worn: e.worn.filter((w) => w.item).map((w) => [w.slot, w.item.def]), maxHp: window.__mpWorld.client.self?.maxHp ?? null }; });
        check("多人裝備：重新整理後裝備還穿著（伺服器保存）", eq3.worn.length === 1 && eq3.worn[0][1] === def && (def !== "t1_back" || eq3.maxHp === s0.maxHp + 15), eq3);
      }
    }
  }

  // ---------- 6c. Stage 9.4c 補測：多人的鑑定與出售（鐵匠鋪視窗；伺服器權威）----------
  // 鑑定要金幣（A 買完披風只剩 0）→ 用伺服器 E2E 掛鉤給 200。買一雙鞋子（80）→ 鑑定（20，詞條由伺服器擲、只能一次）→ 賣掉（商店價 3 成＝24）。
  {
    const SMITH = NPC_SPOTS.find((n) => n.id === "smith");
    const ready = await E(A, () => { const e = window.__starwishWorld?.equip?.(); return !!e && e.active === true && e.remote === true; }).catch(() => false);
    if (!ready) skip("多人的鑑定與出售：A 的村莊畫面沒有多人裝備 → 沒有驗證");
    else {
      await A.page.waitForFunction(() => !!window.__starwishWorld.equip().smith, null, { timeout: 180000 }).catch(() => null);
      const g0 = (await st(A)).self.gold;
      const give = await devEq(A, { op: "gold", n: 200 });
      await A.page.waitForFunction((g) => window.__mpWorld.client.inventory?.gold === g, g0 + 200, { timeout: 20000 }).catch(() => null);
      await walkTo(A, SMITH.x, SMITH.z, { r: 3.5, ms: 300000 });
      const view = () => E(A, () => { const e = window.__starwishWorld.equip(); return { bag: e.bag.map((x) => ({ uid: x.uid, def: x.def, text: x.text, appraised: x.appraised })), worn: e.worn.filter((w) => w.item).map((w) => ({ uid: w.item.uid, def: w.item.def })), gold: window.__mpWorld.client.inventory?.gold ?? null }; });
      const v0 = await view();
      await E(A, () => window.__starwishWorld.smith("open"));
      const bought = await E(A, () => window.__starwishWorld.smith("buy", "t1_shoes"));
      await A.page.waitForFunction((n) => window.__starwishWorld.equip().bag.length === n, v0.bag.length + 1, { timeout: 20000 }).catch(() => null);
      const v1 = await view();
      const shoe = v1.bag.find((x) => x.def === "t1_shoes" && !v0.bag.some((o) => o.uid === x.uid)) ?? null;
      if (!give.ok || bought.last?.ok !== true || !shoe) check("多人的鑑定與出售：前置（掛鉤給金幣、買一雙鞋子）", false, { give, last: bought.last, msg: bought.msg, v0, v1 });
      else {
        await E(A, () => window.__starwishWorld.smith("tab", "appraise"));
        const ap = await E(A, (u) => window.__starwishWorld.smith("appraise", u), shoe.uid);
        await A.page.waitForFunction((u) => window.__starwishWorld.equip().bag.find((x) => x.uid === u)?.appraised === true, shoe.uid, { timeout: 20000 }).catch(() => null);
        const v2 = await view();
        const s2 = v2.bag.find((x) => x.uid === shoe.uid) ?? null;
        check("多人鑑定：鐵匠鋪視窗鑑定 → 伺服器扣 20 金幣、擲出一條詞條（背包那一件變成已鑑定，視窗顯示結果）", ap.last?.ok === true && ap.last.cost === 20 && s2?.appraised === true && s2.text !== shoe.text && v2.gold === v1.gold - 20 && /鑑定結果/.test(ap.msg ?? ""), { last: ap.last, msg: ap.msg, before: shoe, after: s2, gold: [v1.gold, v2.gold] });
        const ap2 = await E(A, (u) => window.__starwishWorld.smith("appraise", u), shoe.uid);
        const v3 = await view();
        check("多人鑑定：同一件再鑑定一次 → 伺服器拒絕（already_appraised），金幣與詞條不變", ap2.last?.ok === false && ap2.last.fail === "already_appraised" && v3.gold === v2.gold && v3.bag.find((x) => x.uid === shoe.uid)?.text === s2?.text, { last: ap2.last, msg: ap2.msg, gold: [v2.gold, v3.gold] });
        await E(A, () => window.__starwishWorld.smith("tab", "sell"));
        // 穿在身上的不能賣（要先脫下）
        if (v3.worn[0]) {
          const sw = await E(A, (u) => window.__starwishWorld.smith("sell", u), v3.worn[0].uid);
          const v4 = await view();
          check("多人出售：穿在身上的裝備 → 伺服器拒絕（worn），金幣不變、還穿著", sw.last?.ok === false && sw.last.fail === "worn" && v4.gold === v3.gold && v4.worn.length === v3.worn.length, { last: sw.last, msg: sw.msg });
        }
        const sold = await E(A, (u) => window.__starwishWorld.smith("sell", u), shoe.uid);
        await A.page.waitForFunction((u) => !window.__starwishWorld.equip().bag.some((x) => x.uid === u), shoe.uid, { timeout: 20000 }).catch(() => null);
        const v5 = await view();
        check("多人出售：賣掉鑑定過的鞋子 → 伺服器入帳 24 金幣（商店價 80 的 3 成，鑑定過不加價）、背包少一件", sold.last?.ok === true && sold.last.paid === 24 && v5.gold === v3.gold + 24 && !v5.bag.some((x) => x.uid === shoe.uid) && v5.bag.length === v0.bag.length, { last: sold.last, msg: sold.msg, gold: [v3.gold, v5.gold], bag: [v0.bag.length, v5.bag.length] });
      }
      await E(A, () => window.__starwishWorld.smith("close")).catch(() => null);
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

  // ---------- 6d. Stage 9.3x：多人模式的藥水（星願商會購買 → 原野使用；伺服器權威）＋多人模式「魔力不足」提示 ----------
  // A 在星芽村的鐵匠旁（Lv.11）。金幣用伺服器 E2E 掛鉤補到夠買；商會視窗的「購買道具」和玩家按的是同一條路（guild 指令 shopBuy）。
  // 買完走南門到星芽原野（營地，沒有主動攻擊的怪物）：生命、魔力用伺服器 E2E 掛鉤 dev_hp／dev_mp 設定（只有測試伺服器有效），
  // 藥水鍵走的是和玩家按鍵相同的函式（usePotionQuick）。這一步自己包一層：出錯只算這一步不合格，不影響前面的結果。
  // 放在重複登入之後：不改變前面各步驟的時間。
  try {
    const GUILD = NPC_SPOTS.find((n) => n.id === "guild");
    const feat = (await stR(A))?.build?.features ?? [];
    const inVillage = (await st(A))?.map === "village";
    if (!inVillage || !feat.includes("shop")) skip(`多人藥水：A 不在村莊或伺服器沒有 shop 功能（地圖 ${(await st(A))?.map}；${feat.join(",")}）→ 沒有驗證`);
    else {
      const bagOf = (P) => E(P, () => ({ ...window.__mpWorld.itemCounts() })).catch(() => null);
      const goldOf = (P) => E(P, () => window.__mpWorld.client.inventory?.gold ?? window.__mpWorld.client.self?.gold ?? null).catch(() => null);
      const g00 = await goldOf(A);
      const give = await devEq(A, { op: "gold", n: 100 });
      await A.page.waitForFunction((g) => window.__mpWorld.client.inventory?.gold === g, g00 + 100, { timeout: 20000 }).catch(() => null);
      const g0 = await goldOf(A);
      const bag0 = await bagOf(A);
      // 離掌櫃太遠（A 在鐵匠旁，兩個 NPC 相距 30 m 以上）→ 伺服器拒絕，不扣金幣
      const p0 = await st(A);
      const d0 = Math.hypot(p0.x - GUILD.x, p0.z - GUILD.z);
      await E(A, () => window.__starwishWorld.guild("open"));
      const shop0 = await E(A, () => window.__starwishWorld.guild("go:shop"));
      const offer = (id) => shop0.offers?.find((o) => o.id === id) ?? null;
      check(
        "多人藥水：商會的「購買道具」列出伺服器販售的四種藥水（小／中治療 10／25、小／中魔力 10／25 金幣；伺服器有 shop、manaPotion 功能旗標）",
        give.ok === true && g0 === g00 + 100 && feat.includes("manaPotion") && offer("shop:hp_potion_s")?.price === 10 && offer("shop:hp_potion_m")?.price === 25 && offer("shop:mp_potion_s")?.price === 10 && offer("shop:mp_potion_m")?.price === 25,
        { give, gold: [g00, g0], feat, offers: shop0.offers?.map((o) => [o.id, o.price]) },
      );
      if (d0 > 7.5) {
        const far = await E(A, () => window.__starwishWorld.guild("shopBuy:shop:hp_potion_s"));
        check("多人藥水：離商會掌櫃太遠 → 伺服器拒絕（提示走近一點），金幣與藥水數量不變", far.last?.action === "buyShop" && far.last.ok === false && /太遠/.test(far.msg ?? "") && (await goldOf(A)) === g0 && ((await bagOf(A))?.hp_potion_s ?? 0) === (bag0?.hp_potion_s ?? 0), { d0, last: far.last, msg: far.msg });
      } else skip(`多人藥水：A 離商會掌櫃只有 ${d0.toFixed(1)} m →「太遠不能買」沒有驗證（伺服器測試 shop.test.ts 有）`);
      await E(A, () => window.__starwishWorld.guild("close"));
      await walkTo(A, GUILD.x, GUILD.z, { r: 3.5, ms: 300000 });
      const at = await st(A);
      results.samples.guildWalk = { to: [GUILD.x, GUILD.z], at: [at.x, at.z], d: Math.hypot(at.x - GUILD.x, at.z - GUILD.z) };
      await E(A, () => window.__starwishWorld.guild("open"));
      await E(A, () => window.__starwishWorld.guild("go:shop"));
      const buyH = await E(A, () => window.__starwishWorld.guild("shopBuy:shop:hp_potion_s*2"));
      await A.page.waitForFunction((n) => (window.__mpWorld.itemCounts().hp_potion_s ?? 0) === n, (bag0?.hp_potion_s ?? 0) + 2, { timeout: 20000 }).catch(() => null);
      const g1 = await goldOf(A);
      const bag1 = await bagOf(A);
      check("多人藥水：走到掌櫃 → 買 2 瓶小治療藥水（伺服器扣 20 金幣、伺服器的背包多 2 瓶）", buyH.last?.action === "buyShop" && buyH.last.ok === true && g1 === g0 - 20 && (bag1?.hp_potion_s ?? 0) === (bag0?.hp_potion_s ?? 0) + 2, { last: buyH.last, msg: buyH.msg, gold: [g0, g1], bag: [bag0, bag1], walk: results.samples.guildWalk });
      const buyM = await E(A, () => window.__starwishWorld.guild("shopBuy:shop:mp_potion_s*2"));
      await A.page.waitForFunction((n) => (window.__mpWorld.itemCounts().mp_potion_s ?? 0) === n, (bag0?.mp_potion_s ?? 0) + 2, { timeout: 20000 }).catch(() => null);
      const g2 = await goldOf(A);
      let bag2 = await bagOf(A);
      check("多人藥水：買 2 瓶小魔力藥水（伺服器扣 20 金幣、伺服器的背包多 2 瓶；治療藥水數量不變）", buyM.last?.action === "buyShop" && buyM.last.ok === true && g2 === g1 - 20 && (bag2?.mp_potion_s ?? 0) === (bag0?.mp_potion_s ?? 0) + 2 && bag2?.hp_potion_s === bag1?.hp_potion_s, { last: buyM.last, msg: buyM.msg, gold: [g1, g2], bag: bag2 });
      await E(A, () => window.__starwishWorld.guild("close"));
      // ---------- 6e. Stage 9.6 第 5 段：多人模式的任務（2026-12-28；任務狀態、進度、獎勵都在伺服器） ----------
      // A 這時站在商會掌櫃附近、背包剛買完藥水。新角色的第一個主線是「和商會掌櫃說話」：
      //   互動用的是和互動鍵相同的函式（__starwishWorld.activate）→ 前端送 qtalk → 伺服器檢查距離後記進度 → quest 訊息回到前端；
      //   領獎按的是選單「任務」分頁的領取鍵（用 DOM 的 click() 觸發按鈕的處理函式，不是模擬觸控）→ qclaim → 伺服器發小治療藥水 ×3。
      // 自己包一層：出錯只算這一步不合格。做完重新讀一次背包（後面原野的檢查要用領獎之後的數量）。
      try {
        if (!feat.includes("quest")) skip(`多人任務：伺服器沒有 quest 功能（${feat.join(",")}）→ 沒有驗證`);
        else {
          const qd = () => E(A, () => window.__starwishWorld.quests()).catch(() => null);
          const sq = () => E(A, () => (window.__mpWorld.client.quests ? JSON.parse(JSON.stringify(window.__mpWorld.client.quests)) : null)).catch(() => null);
          await A.page.waitForFunction(() => !!window.__mpWorld.client.quests, null, { timeout: 20000 }).catch(() => null);
          const q0 = await qd();
          const s0 = await sq();
          // 追蹤區每秒量一次位置：等它排好再讀
          await sleep(1500);
          const hud0 = await E(A, () => window.__starwishWorld.questHud()).catch(() => null);
          const barRect = await E(A, () => { const b = document.querySelector(".mp-bar")?.getBoundingClientRect(); return b ? [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] : null; }).catch(() => null);
          const hr = hud0?.rect ?? null;
          const overlap = !!(hr && barRect && hr[0] < barRect[0] + barRect[2] && hr[0] + hr[2] > barRect[0] && hr[1] < barRect[1] + barRect[3] && hr[1] + hr[3] > barRect[1]);
          results.samples.mpQuest = { q0: q0 && { enabled: q0.enabled, mp: q0.mp, active: q0.active?.map((x) => [x.id, x.claimable]), tracker: q0.tracker, marks: q0.marks }, s0, hud0: hud0 && { shown: hud0.shown ?? null, quest: hud0.quest ?? null, title: hud0.title ?? null, rect: hr }, barRect, overlap };
          check(
            "多人任務：伺服器給新角色第一個主線「星願商會的招呼」（前端的任務資料與 HUD 任務追蹤顯示的是伺服器的狀態；還不能領；商會掌櫃是要找的 NPC）",
            q0?.enabled === true && q0.mp === true && q0.active?.length === 1 && q0.active[0].id === "m01" && q0.active[0].claimable === false && q0.marks?.includes("guild") && q0.tracker?.[0]?.text === "和商會掌櫃說話" && hud0?.shown === true && hud0.quest === "m01" && JSON.stringify(s0?.active) === JSON.stringify({ m01: [0] }) && s0.done.length === 0,
            results.samples.mpQuest,
          );
          check("多人任務：HUD 任務追蹤沒有和多人連線狀態列疊在一起（排在它下面；CI 的畫面尺寸，不是 iPhone 實機）", !!hr && !!barRect && hr[2] > 0 && hr[3] > 0 && overlap === false, { hud: hr, bar: barRect, overlap });
          // 走近到互動鍵出現（互動半徑 3 m；買藥水只要 6 m 內）
          let target = await E(A, () => window.__starwishWorld.info().interact?.target ?? null);
          if (target !== "npc:guild") {
            await walkTo(A, GUILD.x, GUILD.z, { r: 2.2, ms: 120000, until: async () => (await E(A, () => window.__starwishWorld.info().interact?.target ?? null)) === "npc:guild" }).catch(() => null);
            await A.page.waitForFunction(() => window.__starwishWorld.info().interact?.target === "npc:guild", null, { timeout: 20000 }).catch(() => null);
            target = await E(A, () => window.__starwishWorld.info().interact?.target ?? null);
          }
          await watchToasts(A);
          const act = await E(A, () => window.__starwishWorld.activate());
          await A.page.waitForFunction(() => window.__mpWorld.client.quests?.active?.m01?.[0] === 1, null, { timeout: 30000 }).catch(() => null);
          await E(A, () => window.__starwishWorld.guild("close")).catch(() => null);
          const q1 = await qd();
          const s1 = await sq();
          const at1 = await st(A);
          results.samples.mpQuest.talk = { target, act, d: Math.hypot(at1.x - GUILD.x, at1.z - GUILD.z), s1, claimable: q1?.claimable, stats: q1?.stats };
          check(
            "多人任務：和商會掌櫃互動 → 前端送 qtalk、伺服器記進度（伺服器的狀態 m01 1/1）→ 前端顯示可以領取",
            target === "npc:guild" && s1?.active?.m01?.[0] === 1 && q1?.claimable === 1 && q1.active[0]?.claimable === true && q1.stats?.talksSent === 1 && q1.stats.talkFails === 0,
            results.samples.mpQuest.talk,
          );
          // 2026-12-28（第 14 輪）：說話這一類目標完成時的提示原本是「…說話（完成）（完成！打開選單領取獎勵）」——「完成」重複；改成只出現一次
          await A.page.waitForFunction(() => (window.__e2eToasts ?? []).some((t) => t.includes("任務 和商會掌櫃說話")), null, { timeout: 15000 }).catch(() => null);
          const talkToasts = await E(A, () => (window.__e2eToasts ?? []).filter((t) => t.includes("任務 "))).catch(() => []);
          results.samples.mpQuest.talkToasts = talkToasts;
          check("多人任務：說話完成的提示是「任務 和商會掌櫃說話（完成！打開選單領取獎勵）」（「完成」只出現一次）", talkToasts.includes("任務 和商會掌櫃說話（完成！打開選單領取獎勵）") && !talkToasts.some((t) => t.includes("（完成）")), talkToasts);
          // 領獎：選單 → 任務分頁 → 領取獎勵
          const bagQ0 = await bagOf(A);
          const lv0 = await E(A, () => ({ level: window.__mpWorld.client.self?.level ?? null, gold: window.__mpWorld.client.inventory?.gold ?? null }));
          const ui = await E(A, async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const out = { opened: false, tab: false, card: null, btn: null, clicked: false };
            if (!document.querySelector(".wp.open")) document.querySelector(".map-toggle")?.click();
            for (let i = 0; i < 40 && !document.querySelector(".wp.open"); i++) await sleep(100);
            out.opened = !!document.querySelector(".wp.open");
            const tab = document.querySelector('.wp.open [data-tab="quest"]');
            out.tab = !!tab;
            tab?.click();
            for (let i = 0; i < 40 && !document.querySelector('.wp.open [data-a="quest-claim:m01"]'); i++) await sleep(100);
            const b = document.querySelector('.wp.open [data-a="quest-claim:m01"]');
            out.card = document.querySelector('.wp.open [data-quest="m01"]')?.textContent ?? null;
            out.btn = b ? { disabled: b.disabled } : null;
            if (b && !b.disabled) {
              b.click();
              out.clicked = true;
            }
            return out;
          }).catch((e) => ({ error: String(e).slice(0, 200) }));
          await A.page.waitForFunction(() => window.__mpWorld.client.quests?.done?.includes("m01") === true, null, { timeout: 30000 }).catch(() => null);
          await A.page.waitForFunction((n) => (window.__mpWorld.itemCounts().hp_potion_s ?? 0) === n, (bagQ0?.hp_potion_s ?? 0) + 3, { timeout: 20000 }).catch(() => null);
          await A.page.waitForFunction(() => (window.__e2eToasts ?? []).some((t) => t.includes("任務完成：星願商會的招呼")), null, { timeout: 20000 }).catch(() => null);
          const q2 = await qd();
          const s2 = await sq();
          const bagQ1 = await bagOf(A);
          const lv1 = await E(A, () => ({ level: window.__mpWorld.client.self?.level ?? null, gold: window.__mpWorld.client.inventory?.gold ?? null }));
          const toasts = await E(A, () => [...(window.__e2eToasts ?? [])]);
          const ui2 = await E(A, () => ({ next: !!document.querySelector('.wp.open [data-quest="m02"]'), old: !!document.querySelector('.wp.open [data-quest="m01"]') })).catch(() => null);
          await E(A, () => document.querySelector(".wp.open .wp-x")?.click()).catch(() => null);
          results.samples.mpQuest.claim = { ui, ui2, s2, bag: [bagQ0?.hp_potion_s ?? 0, bagQ1?.hp_potion_s ?? 0], lv: [lv0, lv1], toasts: toasts.slice(-6), active: q2?.active?.map((x) => [x.id, x.objectives?.[0]?.text]), stats: q2?.stats };
          check(
            "多人任務：任務分頁按「領取獎勵」→ 伺服器發小治療藥水 ×3（伺服器的背包 +3、金幣不變）、任務換成下一個「第一場戰鬥」、提示「任務完成」",
            ui?.opened === true && ui.tab === true && /星願商會的招呼/.test(ui.card ?? "") && ui.clicked === true && s2?.done?.includes("m01") === true && JSON.stringify(s2.active) === JSON.stringify({ m02: [0] }) && (bagQ1?.hp_potion_s ?? 0) === (bagQ0?.hp_potion_s ?? 0) + 3 && lv1.gold === lv0.gold && q2?.active?.[0]?.id === "m02" && q2.stats?.claimed === 1 && q2.stats.claimFails === 0 && toasts.some((t) => t.includes("任務完成：星願商會的招呼")) && ui2?.next === true && ui2.old === false,
            results.samples.mpQuest.claim,
          );
        }
      } catch (e) {
        results.samples.step6eError = String(e?.stack ?? e).slice(0, 800);
        check("多人任務（6e）：流程沒有例外", false, results.samples.step6eError.slice(0, 500));
        await A?.page.screenshot({ path: join(outDir, `${browserName}_error_6e_A.png`) }).catch(() => {});
        await E(A, () => { document.querySelector(".wp.open .wp-x")?.click(); return window.__starwishWorld.guild("close"); }).catch(() => null);
      }
      // 6e 的獎勵（小治療藥水 ×3）之後重新讀一次背包：原野的檢查拿「離開村莊時」的數量比
      bag2 = (await bagOf(A)) ?? bag2;
      const bought = bag2?.hp_potion_s >= 1 && bag2?.mp_potion_s >= 1;
      if (!bought) skip("多人藥水：沒有買到藥水 → 原野的使用沒有驗證");
      else {
        // 走南門到星芽原野（伺服器判定傳送）
        await through(A, { x: 0, z: -44.5 }, "starsprout");
        await sleep(2000);
        await watchToasts(A);
        const pot = () => E(A, () => { const q = window.__starwishPlay.world.potions(); const s = window.__mpWorld.client.self; return { bag: q.bag, cd: +q.cooldownLeft.toFixed(2), button: q.button, count: q.buttonCount, hp: s?.hp ?? null, maxHp: s?.maxHp ?? null, mp: s?.mp ?? null, maxMp: s?.maxMp ?? null, toasts: (window.__e2eToasts ?? []).slice(-6) }; });
        await A.page.waitForFunction(() => window.__starwishPlay.world.potions().button === true, null, { timeout: 60000 }).catch(() => null);
        const f0 = await pot();
        // 2026-12-27（run 51990381770 webkit，第一次結果保留在 QA_REPORT）：這裡原本把伺服器背包裡「所有道具」的數量加起來（含新手武器、裝備 → 8），
        // 和藥水鍵上的數字（4）比 → 不合格。藥水鍵顯示的是藥水的總數（遊戲是對的）；改成只加四種藥水。
        const total = ["hp_potion_s", "hp_potion_m", "mp_potion_s", "mp_potion_m"].reduce((s, k) => s + (bag2[k] ?? 0), 0);
        check("多人藥水：到原野後右下角有藥水鍵，數量＝伺服器背包裡的藥水（換地圖後還在）", f0.button === true && f0.bag.hp_potion_s === bag2.hp_potion_s && f0.bag.mp_potion_s === bag2.mp_potion_s && f0.count === String(total), { f0, total });
        // --- 治療藥水：生命少 100（掛鉤），魔力是滿的 → 藥水鍵選小治療藥水 ---
        const hpTarget = f0.maxHp - 100;
        const setHp = await E(A, (v) => window.__mpWorld.client.request("dev_hp", { hp: v }).then((r) => ({ ok: r.ok, err: r.err ?? null })), hpTarget).catch((e) => ({ ok: false, err: String(e).slice(0, 120) }));
        await A.page.waitForFunction((v) => window.__mpWorld.client.self?.hp === v, hpTarget, { timeout: 20000 }).catch(() => null);
        const f1 = await pot();
        const use1 = await E(A, () => window.__starwishPlay.world.usePotion());
        await A.page.waitForFunction((n) => (window.__mpWorld.itemCounts().hp_potion_s ?? 0) === n && window.__starwishPlay.world.potions().cooldownLeft > 0, f0.bag.hp_potion_s - 1, { timeout: 30000 }).catch(() => null);
        await A.page.waitForFunction((v) => window.__mpWorld.client.self?.hp === v, hpTarget + 60, { timeout: 20000 }).catch(() => null);
        const f2 = await pot();
        check(
          "多人藥水：生命少 100 → 按藥水鍵喝小治療藥水：伺服器補 60 生命、扣 1 瓶、進入 20 秒冷卻、提示「生命 +60」；魔力藥水沒有動",
          setHp.ok === true && f1.hp === hpTarget && use1.ok === true && use1.pending === true && f2.hp === hpTarget + 60 && f2.bag.hp_potion_s === f0.bag.hp_potion_s - 1 && f2.bag.mp_potion_s === f0.bag.mp_potion_s && f2.cd > 0 && f2.cd <= 20 && f2.toasts.some((t) => /小治療藥水：生命 \+60/.test(t)),
          { setHp, use1, before: f1, after: f2 },
        );
        // 冷卻中再按：前端就擋下（不送指令、不扣瓶）
        if (f2.cd > 3) {
          const use2 = await E(A, () => window.__starwishPlay.world.usePotion());
          await sleep(1200);
          const f3 = await pot();
          check("多人藥水：冷卻中再按藥水鍵 → 不能用（不扣瓶、生命不變）", use2.ok === false && use2.reason === "cooldown" && f3.bag.hp_potion_s === f2.bag.hp_potion_s && f3.bag.mp_potion_s === f2.bag.mp_potion_s && f3.hp === f2.hp, { use2, f3 });
        } else skip(`多人藥水：讀到結果時冷卻只剩 ${f2.cd} 秒 →「冷卻中不能用」沒有驗證（伺服器測試 shop.test.ts 有）`);
        // --- 多人模式「魔力不足」提示：魔力設成 0 之後立刻放旋風斬（以自己為中心、不需要目標；伺服器的檢查順序 冷卻 → 目標 → 魔力）---
        const noMp = await E(A, async () => {
          const c = window.__mpWorld.client;
          const api = window.__starwishPlay;
          const f = () => api.info().mp.field;
          const before = { skillsSent: f().skillsSent, skillsOk: f().skillsOk, casts: c.cooldownStats.fromCast };
          const set = await c.request("dev_mp", { mp: 0 }).then((r) => ({ ok: r.ok, err: r.err ?? null })).catch((e) => ({ ok: false, err: String(e).slice(0, 120) }));
          const r = api.skill("whirlwind");
          const t0 = Date.now();
          while (Date.now() - t0 < 15000 && !(window.__e2eToasts ?? []).some((t) => t.includes("魔力不足")) && f().skillsOk === before.skillsOk) await new Promise((ok) => setTimeout(ok, 100));
          // 多等一下：如果伺服器其實讓它施放了，cast 事件會到
          await new Promise((ok) => setTimeout(ok, 800));
          return { set, r, before, after: { skillsSent: f().skillsSent, skillsOk: f().skillsOk, casts: c.cooldownStats.fromCast, lastReject: f().lastReject ?? null }, cdLeft: (api.info().mp.skillBar.find((b) => b.id === "whirlwind") ?? {}).left ?? null, mp: c.self?.mp ?? null, toasts: (window.__e2eToasts ?? []).slice(-6) };
        }).catch((e) => ({ error: String(e).slice(0, 300) }));
        results.samples.mpNoMpToast = noMp;
        check(
          "多人技能魔力：伺服器的魔力是 0 時放旋風斬 → 伺服器拒絕（no_mp）、畫面提示「魔力不足」、沒有施放、不進入冷卻",
          noMp.set?.ok === true && noMp.r?.ok === true && noMp.after?.skillsSent === noMp.before.skillsSent + 1 && noMp.after.skillsOk === noMp.before.skillsOk && noMp.after.casts === noMp.before.casts && noMp.after.lastReject === "sk:no_mp" && noMp.toasts.some((t) => t.includes("魔力不足")) && !(noMp.cdLeft > 0),
          noMp,
        );
        // --- 魔力藥水：等共用冷卻結束；生命補滿、魔力壓在 0（掛鉤；伺服器每秒回 2）→ 藥水鍵選小魔力藥水 ---
        const cdDone = await A.page.waitForFunction(() => window.__starwishPlay.world.potions().cooldownLeft <= 0, null, { timeout: 90000 }).then(() => true).catch(() => false);
        const prep = await E(A, async () => {
          const c = window.__mpWorld.client;
          const hp = await c.request("dev_hp", { hp: c.self.maxHp }).then((r) => ({ ok: r.ok, err: r.err ?? null })).catch((e) => ({ ok: false, err: String(e).slice(0, 120) }));
          const t0 = Date.now();
          let mp = null;
          while (Date.now() - t0 < 60000) {
            mp = await c.request("dev_mp", { mp: 0 }).then((r) => ({ ok: r.ok, err: r.err ?? null })).catch((e) => ({ ok: false, err: String(e).slice(0, 120) }));
            if (!mp.ok && mp.err !== "timeout") break;
            await new Promise((ok) => setTimeout(ok, 300));
            // 前端看到的生命是滿的、魔力少於 10（回復中）→ 這時按藥水鍵會選魔力藥水
            if (c.self.hp === c.self.maxHp && c.self.mp < 10) {
              const before = { hp: c.self.hp, mp: c.self.mp, at: c.serverNow() };
              return { ok: true, hp, mp, before, use: window.__starwishPlay.world.usePotion() };
            }
          }
          return { ok: false, hp, mp, self: { hp: c.self.hp, maxHp: c.self.maxHp, mp: c.self.mp } };
        }).catch((e) => ({ ok: false, error: String(e).slice(0, 300) }));
        await A.page.waitForFunction((n) => (window.__mpWorld.itemCounts().mp_potion_s ?? 0) === n && window.__starwishPlay.world.potions().cooldownLeft > 0, f0.bag.mp_potion_s - 1, { timeout: 30000 }).catch(() => null);
        await A.page.waitForFunction(() => (window.__e2eToasts ?? []).some((t) => t.includes("小魔力藥水：魔力 +")), null, { timeout: 20000 }).catch(() => null);
        // 2026-12-27（run 51990381770 webkit，第一次結果保留）：背包數量與提示先到，伺服器的魔力要等下一次狀態更新才到前端——
        // 原本馬上讀 → 讀到使用前的 0（提示已經是「魔力 +30」）。和治療藥水那一步一樣，等前端看到伺服器的新數值再讀（等不到＝不合格）。
        await A.page.waitForFunction(() => (window.__mpWorld.client.self?.mp ?? 0) >= 30, null, { timeout: 20000 }).catch(() => null);
        const f4 = await pot();
        results.samples.mpManaPotion = { cdDone, prep, after: f4 };
        // 補的量由伺服器決定：魔力上限 90、使用時不到 10 → 一定補滿 30（提示的數字是伺服器回覆的 restored）；之後的魔力＝30＋期間自然回復的量
        check(
          "多人魔力藥水：生命是滿的、魔力接近 0 → 按藥水鍵喝小魔力藥水：伺服器補 30 魔力（生命不變）、扣 1 瓶、和治療藥水共用冷卻、提示「魔力 +30」",
          cdDone && prep.ok === true && prep.use?.ok === true && prep.use.pending === true && f4.bag.mp_potion_s === f0.bag.mp_potion_s - 1 && f4.bag.hp_potion_s === f0.bag.hp_potion_s - 1 && f4.hp === f4.maxHp && f4.mp >= 30 && f4.cd > 0 && f4.cd <= 20 && f4.toasts.some((t) => /小魔力藥水：魔力 \+30/.test(t)),
          { cdDone, prep, after: f4 },
        );
      }
      // ---------- 6f. Stage 9.6 補測：多人模式在原野打怪的任務進度 → 完成橫幅 → 點左上的任務追蹤領獎（2026-12-28） ----------
      // 6e 領完 m01 之後，A 進行中的任務是 m02「第一場戰鬥」（星露啵啵 0/5；進度只由伺服器的打倒事件增加）。
      //   1) 真的打倒一隻星露啵啵 → 伺服器 1/5、畫面提示「任務 星露啵啵 1/5」、追蹤區的文字跟著變；
      //   2) 伺服器 E2E 掛鉤 dev_quest 把進度設成 4/5（只有測試伺服器有效；**不能直接設成完成**）→ 追蹤區變成 4/5（沒有提示）；
      //   3) 再真的打倒一隻 → 伺服器 5/5（完成來自真正的打倒事件）→ 完成橫幅 → 真的點左上的任務追蹤 → 前端送 qclaim →
      //      伺服器發經驗 40、金幣 30、換成 m03。
      // 走路與攻擊都在頁面裡每 100 ms 決定一次（測試這邊一圈可能 3 秒以上，會走過頭）。自己包一層：出錯只算這一步不合格。
      try {
        const sq = () => E(A, () => (window.__mpWorld.client.quests ? JSON.parse(JSON.stringify(window.__mpWorld.client.quests)) : null)).catch(() => null);
        const fq = () => E(A, () => ({ q: window.__starwishPlay.world.quests(), hud: window.__starwishPlay.world.questHud() })).catch(() => null);
        const sf0 = await sq();
        if (!feat.includes("quest")) skip(`多人任務（6f）：伺服器沒有 quest 功能（${feat.join(",")}）→ 沒有驗證`);
        else if (JSON.stringify(sf0?.active) !== JSON.stringify({ m02: [0] })) skip(`多人任務（6f）：A 進行中的任務不是「第一場戰鬥 0/5」（${JSON.stringify(sf0)}；6e 沒有走完）→ 原野的任務進度沒有驗證`);
        else {
          if ((await st(A))?.map !== "starsprout") {
            await through(A, { x: 0, z: -44.5 }, "starsprout");
            await sleep(2000);
          }
          await A.page.waitForFunction(() => window.__starwishPlay?.world?.questHud?.()?.shown === true, null, { timeout: 60000 }).catch(() => null);
          // 提示文字、完成橫幅的變化記在頁面裡（CI 很慢時等測試這邊來讀，提示可能已經被「撿到…」蓋掉、橫幅可能已經收起）
          await E(A, () => {
            const rec = (window.__e2eQuestF = { toasts: [], bannerShown: 0, bannerClaimed: false, bannerText: null });
            const t = document.querySelector(".hud-toast");
            if (t) new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) if (n.textContent) rec.toasts.push(n.textContent); }).observe(t, { childList: true });
            const b = document.querySelector(".hud-quest-banner");
            if (b) new MutationObserver(() => {
              if (b.classList.contains("show") && !rec.bannerText) { rec.bannerShown++; rec.bannerText = b.textContent; }
              if (b.classList.contains("claimed")) rec.bannerClaimed = true;
            }).observe(b, { attributes: true, attributeFilter: ["class"] });
          });
          // 頁面內：走到最近的一隻活著的星露啵啵旁邊、連續按攻擊直到牠倒下（等於玩家按住攻擊鍵；傷害、命中由伺服器決定）
          const killBobo = (limitMs) =>
            E(A, async (limitMs) => {
              const api = window.__starwishPlay;
              const w = window.__mpWorld;
              const c = w.client;
              const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
              const setDrive = (x, z) => { w.driveOverride = x === 0 && z === 0 ? null : { x, z }; };
              const alive = (m) => !!m && m.hp > 0 && m.state !== "death" && m.state !== "dead";
              const out = { id: null, d0: null, end: null, presses: 0, detours: 0, ms: 0, hp: null, trace: [] };
              const t0 = performance.now();
              const i0 = api.info();
              const cands = i0.monsters.filter((m) => m.kind === "star_dew_bobo" && alive(m)).map((m) => ({ id: m.id, d: Math.hypot(m.x - i0.pos[0], m.z - i0.pos[2]) })).sort((a, b) => a.d - b.d);
              if (!cands.length) return { ...out, end: "no_bobo", kinds: [...new Set(i0.monsters.map((m) => m.kind))] };
              out.id = cands[0].id;
              out.d0 = +cands[0].d.toFixed(1);
              let best = Infinity, bestAt = t0, side = 1, detourUntil = 0, lastPress = 0, ticks = 0;
              try {
                while (performance.now() - t0 < limitMs) {
                  const now = performance.now();
                  ticks++;
                  if (c.self?.down) { out.end = "self_down"; break; }
                  if (c.map?.id !== "starsprout") { out.end = "left_map"; break; }
                  const i = api.info();
                  const m = i.monsters.find((x) => x.id === out.id);
                  if (!alive(m)) { out.end = m ? "dead" : "gone"; break; }
                  const dx = m.x - i.pos[0], dz = m.z - i.pos[2], d = Math.hypot(dx, dz);
                  if (out.trace.length < 40 && ticks % 10 === 1) out.trace.push([+((now - t0) / 1000).toFixed(1), +i.pos[0].toFixed(1), +i.pos[2].toFixed(1), +d.toFixed(1), m.hp]);
                  if (now >= detourUntil) {
                    if (d < best - 0.3) { best = d; bestAt = now; }
                    if (d > 1.7 && now - bestAt > 3000) {
                      setDrive((-dz / d) * side, (dx / d) * side);
                      detourUntil = now + 900;
                      side = -side;
                      out.detours++;
                      best = Infinity;
                      bestAt = now + 900;
                    } else if (d > 1.7) setDrive(dx / d, dz / d);
                    else {
                      setDrive(0, 0);
                      if (now - lastPress >= 300) {
                        lastPress = now;
                        api.lockTarget(m.id);
                        api.press("attack");
                        out.presses++;
                      }
                    }
                  }
                  await sleep(100);
                }
              } finally {
                setDrive(0, 0);
              }
              out.end ??= "timeout";
              out.ms = Math.round(performance.now() - t0);
              out.hp = c.self ? [c.self.hp, c.self.maxHp] : null;
              out.trace = out.trace.filter((_, k, all) => k < 6 || k >= all.length - 6);
              return out;
            }, limitMs).catch((e) => ({ end: "error", error: String(e).slice(0, 300) }));
          const f0 = await fq();
          // --- 1) 第一隻：真的打倒 ---
          const k1 = await killBobo(240000);
          await A.page.waitForFunction(() => window.__mpWorld.client.quests?.active?.m02?.[0] === 1, null, { timeout: 30000 }).catch(() => null);
          await A.page.waitForFunction(() => (window.__e2eQuestF?.toasts ?? []).some((t) => t.includes("任務 星露啵啵 1/5")) && /1\/5/.test(window.__starwishPlay.world.questHud()?.text ?? ""), null, { timeout: 20000 }).catch(() => null);
          const s1 = await sq();
          const f1 = await fq();
          const rec1 = await E(A, () => JSON.parse(JSON.stringify(window.__e2eQuestF))).catch(() => null);
          results.samples.mpQuestField = { before: { server: sf0, tracker: f0?.q?.tracker, hud: f0?.hud && { quest: f0.hud.quest, text: f0.hud.text } }, kill1: k1, after1: { server: s1, hudText: f1?.hud?.text ?? null, claimable: f1?.q?.claimable ?? null, toasts: rec1?.toasts?.slice(-8) } };
          check(
            "多人任務（原野）：A 打倒一隻星露啵啵 → 伺服器記進度（m02 1/5）、畫面提示「任務 星露啵啵 1/5」、左上的任務追蹤變成 1/5；還不能領",
            (k1.end === "dead" || k1.end === "gone") && JSON.stringify(s1?.active) === JSON.stringify({ m02: [1] }) && (rec1?.toasts ?? []).some((t) => t.includes("任務 星露啵啵 1/5")) && f1?.hud?.quest === "m02" && /星露啵啵 1\/5/.test(f1.hud.text ?? "") && f1.hud.claimable === false && f1.q?.claimable === 0 && rec1?.bannerShown === 0,
            results.samples.mpQuestField,
          );
          // --- 2) 掛鉤：進度設成 4/5（直接設成 5 會被伺服器拒絕）---
          const hook = await E(A, async () => {
            const c = window.__mpWorld.client;
            const r = (p) => c.request("dev_quest", p).then((x) => ({ ok: x.ok, err: x.err ?? null, data: x.data ?? null })).catch((e) => ({ ok: false, err: String(e).slice(0, 120), data: null }));
            const full = await r({ q: "m02", o: 0, n: 5 });
            const set = await r({ q: "m02", o: 0, n: 4 });
            return { full, set };
          }).catch((e) => ({ error: String(e).slice(0, 200) }));
          await A.page.waitForFunction(() => window.__mpWorld.client.quests?.active?.m02?.[0] === 4 && /4\/5/.test(window.__starwishPlay.world.questHud()?.text ?? ""), null, { timeout: 30000 }).catch(() => null);
          const s2 = await sq();
          const f2 = await fq();
          const rec2 = await E(A, () => JSON.parse(JSON.stringify(window.__e2eQuestF))).catch(() => null);
          results.samples.mpQuestField.hook = { hook, server: s2, hudText: f2?.hud?.text ?? null, claimable: f2?.q?.claimable ?? null, bannerShown: rec2?.bannerShown ?? null };
          check(
            "多人任務（原野）：測試掛鉤把進度設成 4/5（直接設成 5/5 被伺服器拒絕）→ 伺服器推送新狀態、任務追蹤變成 4/5；還不能領、沒有完成橫幅",
            hook.full?.ok === false && hook.full.err === "bad_amount" && hook.set?.ok === true && JSON.stringify(s2?.active) === JSON.stringify({ m02: [4] }) && /星露啵啵 4\/5/.test(f2?.hud?.text ?? "") && f2.hud.claimable === false && f2.q?.claimable === 0 && rec2?.bannerShown === 0,
            results.samples.mpQuestField.hook,
          );
          // --- 3) 再真的打倒一隻 → 5/5（完成）→ 完成橫幅 ---
          const k2 = hook.set?.ok === true ? await killBobo(240000) : { end: "not_run" };
          await A.page.waitForFunction(() => window.__mpWorld.client.quests?.active?.m02?.[0] === 5, null, { timeout: 30000 }).catch(() => null);
          // 橫幅：沒有視窗開著 → 0.4 秒後出現（8 秒後自己收起；出現過就記在頁面裡）
          await A.page.waitForFunction(() => (window.__e2eQuestF?.bannerShown ?? 0) >= 1 && window.__starwishPlay.world.questHud()?.claimable === true, null, { timeout: 30000 }).catch(() => null);
          const s3 = await sq();
          const f3 = await fq();
          const rec3 = await E(A, () => JSON.parse(JSON.stringify(window.__e2eQuestF))).catch(() => null);
          await A.page.screenshot({ path: join(outDir, `${browserName}_6f_quest_banner_A.png`) }).catch(() => {});
          results.samples.mpQuestField.kill2 = { k2, server: s3, hud: f3?.hud && { quest: f3.hud.quest, text: f3.hud.text, claimable: f3.hud.claimable, banner: f3.hud.banner, stats: f3.hud.stats }, claimable: f3?.q?.claimable ?? null, rec: rec3 };
          check(
            "多人任務（原野）：再打倒一隻 → 伺服器 5/5、可以領取；提示「任務 星露啵啵 5/5（完成！打開選單領取獎勵）」；完成橫幅出現（任務完成　第一場戰鬥）；任務追蹤變成「點一下領取獎勵」",
            (k2.end === "dead" || k2.end === "gone") && JSON.stringify(s3?.active) === JSON.stringify({ m02: [5] }) && !s3.done.includes("m02") && f3?.q?.claimable === 1 && f3.hud?.quest === "m02" && f3.hud.claimable === true && f3.hud.text === "點一下領取獎勵" && rec3?.bannerShown >= 1 && /任務完成/.test(rec3.bannerText ?? "") && /第一場戰鬥/.test(rec3.bannerText ?? "") && (rec3.toasts ?? []).some((t) => t.includes("任務 星露啵啵 5/5（完成！打開選單領取獎勵）")),
            results.samples.mpQuestField.kill2,
          );
          // --- 4) 真的點左上的任務追蹤（不是呼叫測試指令）→ qclaim → 伺服器發獎勵 ---
          // 先等地上的金幣撿完（站在掉落物旁邊會自動撿；金幣只比「至少多 30」，經驗比「剛好多 40」——這段時間沒有再打怪）
          await sleep(3000);
          const self = () => E(A, () => { const s = window.__mpWorld.client.self; return s ? { level: s.level, exp: s.exp, gold: s.gold, down: s.down } : null; }).catch(() => null);
          const me0 = await self();
          const tTap = Date.now();
          const tapErr = await A.page.click(".hud-quest").then(() => null, (e) => String(e).slice(0, 1200));
          const tapMs = Date.now() - tTap;
          await A.page.waitForFunction(() => window.__mpWorld.client.quests?.done?.includes("m02") === true, null, { timeout: 30000 }).catch(() => null);
          await A.page.waitForFunction((e0) => { const s = window.__mpWorld.client.self; return !!s && (s.exp !== e0.exp || s.level !== e0.level); }, me0, { timeout: 20000 }).catch(() => null);
          await A.page.waitForFunction(() => (window.__e2eQuestF?.toasts ?? []).some((t) => t.includes("任務完成：第一場戰鬥")), null, { timeout: 20000 }).catch(() => null);
          await A.page.waitForFunction(() => window.__starwishPlay.world.questHud()?.quest === "m03", null, { timeout: 20000 }).catch(() => null);
          const s4 = await sq();
          const f4q = await fq();
          const me1 = await self();
          const rec4 = await E(A, () => JSON.parse(JSON.stringify(window.__e2eQuestF))).catch(() => null);
          const expOk = !!me0 && !!me1 && (me1.level > me0.level || (me1.level === me0.level && me1.exp === me0.exp + 40));
          results.samples.mpQuestField.claim = { tapErr, tapMs, server: s4, me: [me0, me1], hud: f4q?.hud && { quest: f4q.hud.quest, title: f4q.hud.title, claimable: f4q.hud.claimable, stats: f4q.hud.stats }, qStats: [f3?.q?.stats ?? null, f4q?.q?.stats ?? null], toasts: rec4?.toasts?.slice(-8), bannerClaimed: rec4?.bannerClaimed ?? null };
          check(
            "多人任務（原野）：點左上的任務追蹤 → 先提示「正在向伺服器領取獎勵…」、前端送一次 qclaim、伺服器發獎勵（經驗 +40、金幣至少 +30）；m02 完成、接到 m03「有備無患」；提示「任務完成：第一場戰鬥」",
            tapErr === null && s4?.done?.join() === "m01,m02" && JSON.stringify(s4.active) === JSON.stringify({ m03: [0] }) && expOk && me1.gold >= me0.gold + 30 && f4q?.hud?.quest === "m03" && f4q.hud.claimable === false && f4q.q?.stats?.claimed === (f3?.q?.stats?.claimed ?? 0) + 1 && f4q.q.stats.claimsSent === (f3?.q?.stats?.claimsSent ?? 0) + 1 && f4q.q.stats.claimFails === (f3?.q?.stats?.claimFails ?? 0) && (rec4?.toasts ?? []).some((t) => t.includes("正在向伺服器領取獎勵")) && (rec4?.toasts ?? []).some((t) => t.includes("任務完成：第一場戰鬥")),
            results.samples.mpQuestField.claim,
          );
        }
      } catch (e) {
        results.samples.step6fError = String(e?.stack ?? e).slice(0, 800);
        check("多人任務（6f）：流程沒有例外", false, results.samples.step6fError.slice(0, 500));
        await A?.page.screenshot({ path: join(outDir, `${browserName}_error_6f_A.png`) }).catch(() => {});
        await E(A, () => { if (window.__mpWorld) window.__mpWorld.driveOverride = null; }).catch(() => null);
      }
    }
  } catch (e) {
    results.samples.step6dError = String(e?.stack ?? e).slice(0, 800);
    check("多人藥水（6d）：流程沒有例外", false, results.samples.step6dError.slice(0, 500));
    await A?.page.screenshot({ path: join(outDir, `${browserName}_error_6d_A.png`) }).catch(() => {});
  }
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
