// Stage 8.8-P2-R1：公開網址「能不能真的進入遊戲」自動驗證（CI 的 Chromium／WebKit；WebKit＋iPhone 模擬不是 iPhone 實機）。
// 對每一組情境：實際開啟公開網址 → 創角或讀存檔 → 等到可操作 → 移動 → 攻擊 →（可選）換地圖，
// 同時收集 Console 錯誤、未捕捉例外、未處理的 Promise、失敗的請求與 4xx/5xx、WebGL context lost、WebSocket 訊框，失敗時保留截圖與 Playwright Trace。
// 用法：node tests/e2e/run-public-entry-diag.mjs <輸出資料夾> [cases.json]
// 環境變數：BASE（預設 https://scottlien2002-sys.github.io/starwish-online）、MP_SERVER（預設 wss://starwish-mp-test.onrender.com/ws）
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadPlaywright } from "./static-server.mjs";
import { VillageRouteFollower } from "./village-route.ts";
import { serverOrigins, wakeServer } from "./server-wake.ts";

const outDir = (process.argv[2] ?? "test-results/public-entry").replace(/\/?$/, "/");
mkdirSync(outDir, { recursive: true });
const BASE = process.env.BASE ?? "https://scottlien2002-sys.github.io/starwish-online";
const MP_SERVER = process.env.MP_SERVER ?? "wss://starwish-mp-test.onrender.com/ws";
const pw = await loadPlaywright();

const DEFAULT_CASES = [
  // id, 預覽路徑, 畫質, 額外參數, 多人, 瀏覽器, 裝置, 存檔（new＝全新、existing＝同一個瀏覽器資料再進一次）
  { id: "p2-high-mp-iphone-land", path: "preview-stage88-perf2", quality: "high", mp: true, browser: "webkit", device: "iphone-land", save: "new+existing", travel: true, junkyard: true },
  { id: "p2-high-mp-iphone-port", path: "preview-stage88-perf2", quality: "high", mp: true, browser: "webkit", device: "iphone-port", save: "new" },
  { id: "p2-high-sp-iphone-land", path: "preview-stage88-perf2", quality: "high", mp: false, browser: "webkit", device: "iphone-land", save: "new+existing", travel: true },
  { id: "p2-medium-mp-iphone-land", path: "preview-stage88-perf2", quality: "medium", mp: true, browser: "webkit", device: "iphone-land", save: "new" },
  { id: "p2-legacy-mp-iphone-land", path: "preview-stage88-perf2", quality: "high", extra: "&wq=legacy", mp: true, browser: "webkit", device: "iphone-land", save: "new" },
  { id: "p1-high-mp-iphone-land", path: "preview-stage88-perf", quality: "high", mp: true, browser: "webkit", device: "iphone-land", save: "new+existing", travel: true, junkyard: true },
  { id: "p1-high-sp-iphone-land", path: "preview-stage88-perf", quality: "high", mp: false, browser: "webkit", device: "iphone-land", save: "new" },
  { id: "p2-high-mp-chromium", path: "preview-stage88-perf2", quality: "high", mp: true, browser: "chromium", device: "mobile-land", save: "new+existing", travel: true, junkyard: true },
  { id: "p1-high-mp-chromium", path: "preview-stage88-perf", quality: "high", mp: true, browser: "chromium", device: "mobile-land", save: "new" },
];
const CASES = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], "utf8")) : DEFAULT_CASES;

function contextOptions(c) {
  if (c.device === "iphone-port" || c.device === "iphone-land") {
    const d = pw.devices["iPhone 13"];
    const land = c.device === "iphone-land";
    return { ...d, viewport: land ? { width: d.viewport.height, height: d.viewport.width } : d.viewport, screen: land ? { width: d.screen.height, height: d.screen.width } : d.screen };
  }
  return { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false };
}

const INIT = () => {
  window.__diag = { rejections: [], contextLost: 0, contextRestored: 0, errors: [] };
  window.addEventListener("unhandledrejection", (e) => window.__diag.rejections.push(String(e.reason?.stack ?? e.reason).slice(0, 400)));
  window.addEventListener("error", (e) => window.__diag.errors.push(String(e.message).slice(0, 300)));
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (...a) {
    if (!this.__diagHooked) {
      this.__diagHooked = true;
      this.addEventListener("webglcontextlost", () => window.__diag.contextLost++);
      this.addEventListener("webglcontextrestored", () => window.__diag.contextRestored++);
    }
    return orig.apply(this, a);
  };
};

const snapshot = (page) =>
  page.evaluate(() => {
    const w = window.__starwishWorld;
    const p = window.__starwishPlay;
    let v = null;
    try {
      if (w?.ready) {
        const i = w.info();
        v = { api: "world", map: "village", mp: i.mp?.state ?? null, pid: i.mp?.pid ?? null, room: i.mp?.room ?? null, pos: i.pos?.map((n) => Math.round(n * 10) / 10), art: i.art };
      } else if (p?.ready) {
        const i = p.info();
        v = { api: "play", map: p.world?.info?.().map ?? null, mp: i.mp?.state ?? null, pid: i.mp?.pid ?? null, room: i.mp?.room ?? null, pos: i.pos?.map?.((n) => Math.round(n * 10) / 10) ?? i.pos, gameTime: i.gameTime, hp: i.hp };
      }
    } catch (e) {
      v = { infoError: String(e) };
    }
    const create = !!document.querySelector(".char-create");
    const vis = (el) => !!el && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden" && el.getBoundingClientRect().height > 0;
    const overlays = [...document.querySelectorAll("[class*=load],[id*=load],[class*=overlay],[class*=boot]")].filter(vis).map((e) => `${e.tagName}.${String(e.className).slice(0, 40)}#${e.id}:${(e.textContent ?? "").trim().slice(0, 60)}`).slice(0, 6);
    return { v, create, overlays, diag: window.__diag, title: document.title, text: document.body.innerText.slice(0, 160).replace(/\s+/g, " ") };
  });

async function waitPlayable(page, c, ms) {
  const t0 = Date.now();
  let last = null;
  const boot = [];
  let lastBoot = "";
  while (Date.now() - t0 < ms) {
    last = await snapshot(page).catch((e) => ({ evalError: String(e) }));
    // 開機畫面文字的時間軸（例如「連線多人伺服器…（N 秒；免費測試主機休眠中…）」→ 判斷伺服器喚醒時間）
    const bt = await page.evaluate(() => document.getElementById("boot-status")?.textContent ?? "").catch(() => "");
    const key = bt.replace(/[0-9]+ 秒/, "N 秒");
    if (key !== lastBoot) { boot.push({ ms: Date.now() - t0, text: bt.slice(0, 80) }); lastBoot = key; }
    if (last) last.bootTimeline = boot;
    const v = last?.v;
    if (v && !v.infoError && (!c.mp || v.mp === "online")) return { ok: true, ms: Date.now() - t0, snap: last };
    if (last?.create) return { ok: false, create: true, ms: Date.now() - t0, snap: last };
    await page.waitForTimeout(500);
  }
  return { ok: false, ms: Date.now() - t0, snap: last };
}

// ---- 多人換地圖：實際走進傳送門（伺服器決定換地圖），座標用 __mpWorld.client.local
const mst = (page) =>
  page.evaluate(() => { const c = window.__mpWorld?.client; return c ? { state: c.state, map: c.map?.id ?? null, x: c.local.x, z: c.local.z } : null; }).catch(() => null);
const drive = (page, x, z) => page.evaluate(([x, z]) => { if (window.__mpWorld) window.__mpWorld.driveOverride = x === 0 && z === 0 ? null : { x, z }; }, [x, z]).catch(() => {});
// Stage 9.2x-2(a)：在星芽村裡沿繞行點走（village-route.ts；例如高台 → 石階 → 南門）。原本的直線走法從北側高台出發時會在斜向高台邊緣來回卡住
//（run 50870968319、51028380396 fe-new_srv-new_webkit 停在 (14.63, 17.76) 300 秒；純邏輯重現：tests/unit/village-route.test.ts）。其他地圖維持原本的走法。
const routeLogs = [];
async function walkInto(page, tx, tz, to, ms, r = 0.3) {
  const t0 = Date.now();
  let best = Infinity;
  let bestAt = Date.now();
  let side = 1;
  let follower = null;
  while (Date.now() - t0 < ms) {
    const s = await mst(page);
    if (s?.map === to) break;
    if (!s) { await page.waitForTimeout(300).catch(() => {}); continue; }
    const dx = tx - s.x, dz = tz - s.z, l = Math.hypot(dx, dz) || 1;
    if (to === null && l < r) break;
    if (s.map === "village") {
      if (!follower) { follower = new VillageRouteFollower(tx, tz); routeLogs.push({ from: [+s.x.toFixed(2), +s.z.toFixed(2)], to: [tx, tz], log: follower.log }); }
      const a = follower.aim(s.x, s.z, Date.now());
      await drive(page, a.x, a.z);
      await page.waitForTimeout(a.holdMs);
      continue;
    }
    if (l < best - 0.3) { best = l; bestAt = Date.now(); }
    else if (Date.now() - bestAt > 3000) { await drive(page, (-dz / l) * side, (dx / l) * side); await page.waitForTimeout(900); side = -side; best = Infinity; bestAt = Date.now(); continue; }
    await drive(page, dx / l, dz / l);
    await page.waitForTimeout(100);
  }
  await drive(page, 0, 0);
  return Date.now() - t0;
}
const waitWild = (page, map, ms) =>
  page.waitForFunction((m) => window.__starwishPlay?.ready === true && window.__starwishPlay.info().mp?.state === "online" && window.__starwishPlay.world?.info().map === m && window.__starwishPlay.info().gameTime > 0.5, map, { timeout: ms }).then(() => true).catch(() => false);
async function wildChecks(page, c, label, step) {
  // 已知問題（交接 D）：原野重新整理後偶發又被送回村莊；檢查前先確認 1.5 秒內仍在同一張野外地圖，否則留下證據而不是丟例外
  await page.waitForTimeout(1500);
  const still = await page.evaluate(() => ({ play: !!window.__starwishPlay?.ready, map: window.__starwishPlay?.world?.info().map ?? window.__starwishWorld?.info?.().map ?? null, href: location.href.replace(/server=[^&]*/, "server=…") })).catch((e) => ({ error: String(e).slice(0, 200) }));
  if (!still.play) {
    await page.waitForTimeout(5000);
    step(`${label}：重新整理後仍停在${label}（沒有被送回其他地圖）`, false, { still, after: await mst(page) });
    await page.screenshot({ path: `${outDir}${c.id}_bounce.png` }).catch(() => {});
    return;
  }
  const a = await mst(page);
  // P2-R2（D 的建議）：抵達點離傳送陣只有幾公尺；往「鏡頭前方」走 4 秒可能走進傳送陣，那是測試自己換了地圖，不是錯誤。
  // 改成往遠離最近傳送陣的方向走 3 m（多人用 driveOverride，世界座標），判定（移動 > 0.5 m、仍在同一張地圖）不變。
  const portals = await page.evaluate(() => window.__starwishPlay?.world?.info?.().portals?.map((q) => ({ id: q.id, x: q.x, z: q.z })) ?? []).catch(() => []);
  const near = a ? portals.map((q) => ({ ...q, d: Math.hypot(q.x - a.x, q.z - a.z) })).sort((u, v) => u.d - v.d)[0] : null;
  let b = null;
  if (a && c.mp && near) {
    const ux = (a.x - near.x) / (near.d || 1), uz = (a.z - near.z) / (near.d || 1);
    await walkInto(page, a.x + ux * 3, a.z + uz * 3, null, 8000, 0.5);
    await drive(page, 0, 0);
    b = await mst(page);
  } else {
    await page.evaluate(() => window.__starwishPlay.setMove(0, 1));
    await page.waitForTimeout(4000);
    await page.evaluate(() => window.__starwishPlay.setMove(0, 0));
    b = await mst(page);
  }
  step(`${label}：移動（仍在${label}）`, !!a && !!b && b.map === a.map && Math.hypot(b.x - a.x, b.z - a.z) > 0.5, { from: a && [a.x, a.z], to: b && [b.x, b.z], map: b?.map, nearestPortal: near && { id: near.id, d: Math.round(near.d * 10) / 10 } });
  // 鎖定最近的怪物並攻擊：伺服器回應（扣血或拒絕原因）都算有反應；不能有例外
  const r = await page.evaluate(async () => {
    const p = window.__starwishPlay;
    const locked = p.lockNearest?.() ?? null;
    const before = p.lockState?.().current ?? null;
    p.press("attack");
    await new Promise((r) => setTimeout(r, 2500));
    const ls = p.lockState?.();
    return { locked: JSON.stringify(locked)?.slice(0, 80) ?? null, target: before, rejects: ls?.rejects?.slice(-3) ?? null, field: p.info().mp?.field ? JSON.stringify(p.info().mp.field).slice(0, 200) : null };
  }).catch((e) => ({ error: String(e) }));
  step(`${label}：攻擊（送出、沒有例外）`, !r.error, r);
  await page.screenshot({ path: `${outDir}${c.id}_${label}.png` }).catch(() => {});
}
async function mpTravel(page, c, step, url) {
  // 走路用低畫質（CI 幀數高一點、比較快通過 Boss 場；Lv1 在 CI 慢速下常被打倒），到每張地圖再用「這一組的畫質」重新整理（既有存檔直接進該地圖）
  const low = url.replace(/quality=[a-z]+/, "quality=low").replace(/&wq=legacy/, "");
  const reloadAs = async (u, map) => {
    await page.goto(u, { waitUntil: "load" });
    return map === "village" ? page.waitForFunction(() => window.__starwishWorld?.ready === true && window.__starwishWorld.info().mp?.state === "online", null, { timeout: 300000 }).then(() => true).catch(() => false) : waitWild(page, map, 300000);
  };
  await reloadAs(low, "village");
  // 村莊南門 (0, −44) → 原野營地
  const nav1 = page.waitForNavigation({ timeout: 360000 }).catch(() => null);
  const w1 = await walkInto(page, 0, -44.5, "starsprout", 300000);
  await nav1;
  const f = await waitWild(page, "starsprout", 300000);
  step("多人：村莊 → 原野（走進南門）", f, { walkMs: w1, s: await mst(page), route: routeLogs.at(-1) ?? null });
  if (!f) { await page.screenshot({ path: `${outDir}${c.id}_stuck_field.png` }).catch(() => {}); return; }
  const fh = await reloadAs(url, "starsprout");
  step(`多人：在原野以本組畫質（${c.quality}${c.extra ?? ""}）重新整理 → 直接進原野`, fh, await mst(page));
  if (fh) await wildChecks(page, c, "原野", step).catch(async (e) => {
    // 檢查進行中頁面換掉（已知：原野重新整理後偶發被送回村莊，交接 D）→ 記錄證據，算失敗
    await page.waitForTimeout(5000);
    step("原野：重新整理後的檢查途中頁面被換掉（沒有停在原野）", false, { error: String(e).slice(0, 160), after: await mst(page), href: page.url().replace(/server=[^&]*/, "server=…") });
    await page.screenshot({ path: `${outDir}${c.id}_bounce.png` }).catch(() => {});
  });
  if (!c.junkyard) return;
  await reloadAs(low, "starsprout");
  // 原野北端傳送門 → 垃圾場
  const fn = await page.evaluate(() => window.__starwishPlay.world.info().portals.find((q) => q.id === "field-north")).catch(() => null);
  // 沿原野主路線（src/maps/starsprout/layout.ts MAIN_ROUTE；B1 橋座標由 layout 公式計算）走到北端，直線會被地形擋住
  const ROUTE = [[-48, -55], [-38, -42], [-46, -26], [-29.3, -12.9], [-25.6, -7.0], [-18.4, 5.0], [-15.2, 10.1], [2, -2], [24, 4], [36, 16], [8, 20], [-30, 30], [-14, 44], [0, 42], [0, 44], [0, 54], [0, 66]];
  // P2-R2：把「傳送」和「戰鬥死亡」分開驗證。
  // Lv1 測試角色在 CI 低幀數下走過 Boss 場，可能被怪物打倒（這是正常遊戲規則，不改數值）。
  // 被打倒時另外驗證「死亡 → 回村莊復活、仍在線」，再從村莊重走一次；傳送判定不變：必須真的走進北端傳送門到垃圾場。最多 3 次。
  let j = false, w2 = 0, sj = null;
  const deaths = [];
  for (let attempt = 1; attempt <= 3 && !j; attempt++) {
    const t2 = Date.now();
    for (const [x, z] of ROUTE) {
      await walkInto(page, x, z, null, 150000, 2);
      const s2 = await mst(page);
      if (s2?.map !== "starsprout") break;
    }
    if ((await mst(page))?.map === "starsprout") {
      const nav2 = page.waitForNavigation({ timeout: 600000 }).catch(() => null);
      w2 = (await walkInto(page, fn?.x ?? 0, fn?.z ?? 82, "junkyard", 300000)) + (Date.now() - t2);
      await nav2;
      j = await waitWild(page, "junkyard", 60000);
    }
    sj = await mst(page);
    if (j) break;
    if (sj?.map === "village") {
      // 戰鬥死亡流程（另計）：回到村莊、伺服器仍在線
      const okVillage = await page.waitForFunction(() => window.__starwishWorld?.ready === true && window.__starwishWorld.info().mp?.state === "online", null, { timeout: 120000 }).then(() => true).catch(() => false);
      deaths.push({ attempt, at: sj, okVillage });
      step(`戰鬥：傳送途中被打倒 → 回村莊、仍在線（第 ${attempt} 次；死亡流程另外驗證）`, okVillage, { s: await mst(page) });
      if (!okVillage) break;
      // 從村莊重走：南門 → 原野營地
      const navR = page.waitForNavigation({ timeout: 360000 }).catch(() => null);
      await walkInto(page, 0, -44.5, "starsprout", 300000);
      await navR;
      if (!(await waitWild(page, "starsprout", 300000))) break;
    } else {
      break; // 不是死亡（卡住、斷線…）→ 不重試，直接算傳送失敗
    }
  }
  step("多人：原野 → 垃圾場（走進北端傳送門）", j, { walkMs: w2, portal: fn && [fn.x, fn.z], s: sj, deaths });
  if (!j) { await page.screenshot({ path: `${outDir}${c.id}_stuck_junkyard.png` }).catch(() => {}); return; }
  // 既有存檔在垃圾場：用本組畫質重新整理後直接進垃圾場
  const j2 = await reloadAs(url, "junkyard");
  step(`多人：在垃圾場以本組畫質（${c.quality}${c.extra ?? ""}）重新整理 → 直接進垃圾場`, j2, await mst(page));
  if (j2) await wildChecks(page, c, "垃圾場", step);
  else await page.screenshot({ path: `${outDir}${c.id}_stuck_junkyard_reload.png` }).catch(() => {});
}

const report = { startedAt: new Date().toISOString(), base: BASE, server: MP_SERVER, note: "CI 的 Chromium／WebKit；iPhone 是 Playwright 裝置模擬（WebKit），不是 iPhone 實機", cases: [] };
let fail = 0;

// 2026-12-26：開始前先喚醒這一批情境會連到的多人伺服器（Render 免費主機閒置後休眠）。冷啟動是主機端的狀況，
// 獨立成一項檢查：300 秒內有回應＝合格，並記下喚醒秒數；沒有回應＝這一項不合格（整個閘門不合格）。
// 各組「資源沒有 4xx／5xx、沒有失敗的請求」的判定沒有改。
report.serverWake = [];
let wakeFail = 0;
for (const origin of serverOrigins(CASES, MP_SERVER)) {
  const w = await wakeServer(origin, { limitMs: Number(process.env.WAKE_LIMIT_MS ?? 300000) });
  report.serverWake.push(w);
  if (!w.ok) wakeFail++;
  console.log(`${w.ok ? "PASS" : "FAIL"} 多人伺服器喚醒 ${origin}：${w.ok ? `${(w.wakeMs / 1000).toFixed(1)} 秒有回應（HTTP ${w.status}，${w.attempts} 次請求${w.coldStart ? "；冷啟動" : ""}）` : `${(w.wakeMs / 1000).toFixed(0)} 秒內沒有回應（最後：${w.status ?? w.lastError}）`}`);
}

for (const c of CASES) {
  const browser = await pw[c.browser].launch();
  const ctx = await browser.newContext({ ...contextOptions(c), ...(c.sw === "block" ? { serviceWorkers: "block" } : {}) });
  await ctx.addInitScript(INIT);
  await ctx.tracing.start({ screenshots: true, snapshots: true });
  const page = await ctx.newPage();
  // P2-R1 故障注入：讓指定分塊回 503 指定次數，驗證自動重新載入（例：{"fail503":{"match":"StarsproutVegetation","times":1}}）
  let injected = 0;
  let seenMatch = 0;
  if (c.fail503) {
    await ctx.route((u) => u.pathname.includes(c.fail503.match) && u.pathname.endsWith(".js"), (r) => {
      // skip：前幾次照常放行（例如第一輪先讓 Service Worker 安裝好，第二輪才注入）
      if ((c.fail503.skip ?? 0) > seenMatch++) return r.continue();
      if (injected < c.fail503.times) {
        injected++;
        return r.fulfill({ status: 503, body: "injected 503" });
      }
      return r.continue();
    });
  }
  const log = { console: [], pageErrors: [], requestFailed: [], badResponses: [], ws: [], wsClosed: [] };
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") log.console.push(`${m.type()}: ${m.text().slice(0, 300)}`);
  });
  page.on("pageerror", (e) => log.pageErrors.push(String(e.stack ?? e).slice(0, 600)));
  page.on("requestfailed", (r) => log.requestFailed.push(`${r.failure()?.errorText} ${r.url().slice(0, 200)}`));
  page.on("response", (r) => {
    if (r.status() >= 400) log.badResponses.push(`${r.status()} ${r.url().slice(0, 200)}`);
  });
  // 不保存憑證：token、角色 id 一律遮蔽
  const redact = (t) => t.replace(/"(token|cid|resume|pass(word)?|key)":"[^"]*"/g, '"$1":"***"');
  page.on("websocket", (ws) => {
    log.ws.push(`open ${ws.url()}`);
    ws.on("framesent", (f) => {
      const s = String(f.payload);
      if (log.ws.length < 80 && !/"t":"(in|input|ping)"/.test(s)) log.ws.push(`→ ${redact(s).slice(0, 160)}`);
    });
    ws.on("framereceived", (f) => {
      const s = String(f.payload);
      if (log.ws.length < 80 && /welcome|hello|error|kick|map|replaced|refuse|version|proto/.test(s.slice(0, 60))) log.ws.push(`← ${redact(s).slice(0, 200)}`);
    });
    ws.on("close", () => log.wsClosed.push(Date.now()));
    ws.on("socketerror", (e) => log.ws.push(`socketerror ${e}`));
  });
  const url = `${BASE}/${c.path}/?play=world&quality=${c.quality}&lod=hq${c.extra ?? ""}${c.mp ? `&mp=1&server=${c.server ?? MP_SERVER}` : ""}`;
  const r = { ...c, url, steps: [], ok: true };
  const step = (name, ok, detail) => {
    r.steps.push({ name, ok, detail });
    if (!ok) r.ok = false;
    console.log(`  ${ok ? "PASS" : "FAIL"} ${c.id} ${name}${detail ? ` ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
  };
  try {
    const rounds = c.save === "new+existing" ? ["new", "existing"] : [c.save ?? "new"];
    for (const round of rounds) {
      const t0 = Date.now();
      await page.goto(url + (round === "new" ? "&newgame=1" : ""), { waitUntil: "load", timeout: 120000 });
      if (round === "new" && !c.mp) {
        // 單機新存檔 → 創角畫面；多人模式的角色由伺服器建立（設計如此，沒有創角畫面）
        const cc = await page.waitForSelector(".char-create", { timeout: 90000 }).then(() => true).catch(() => false);
        step(`[${round}] 出現創角畫面`, cc, cc ? null : await snapshot(page).catch(() => null));
        if (cc) {
          await page.fill("#cc-name", "驗證");
          await page.click(`button[data-g="male"]`);
          await page.click("#cc-go");
        }
      }
      const pl = await waitPlayable(page, c, 240000);
      step(`[${round}] 進入可操作狀態${c.mp ? "（多人 online）" : ""}`, pl.ok, { ms: pl.ms, loadTotalMs: Date.now() - t0, snap: pl.snap });
      // 開機畫面：同一則沒有秒數的訊息不可停超過 8 秒（伺服器喚醒時要看得出還在等，不像當機）
      const tl = pl.snap?.bootTimeline ?? [];
      const frozen = tl.map((e, i) => ({ text: e.text, s: Math.round(((tl[i + 1]?.ms ?? pl.ms) - e.ms) / 1000) })).filter((e) => e.text && !/秒/.test(e.text) && e.s > 8);
      step(`[${round}] 開機訊息沒有超過 8 秒不動`, frozen.length === 0, { frozen, timeline: tl });
      if (!pl.ok) {
        await page.screenshot({ path: `${outDir}${c.id}_${round}_stuck.png` }).catch(() => {});
        break;
      }
      // 地圖美術載入期間 CI 只有不到 1 FPS：等「地圖就緒」再測移動（有階段資料的版本；沒有就等 8 秒）
      const mr = await page
        .waitForFunction(() => { const a = window.__starwishWorld?.ready ? window.__starwishWorld : window.__starwishPlay; const d = a?.diag?.(); return d ? d.phases?.marksMs?.mapReady != null : null; }, null, { timeout: 180000, polling: 1000 })
        .then(() => true)
        .catch(() => false);
      if (!mr) await page.waitForTimeout(8000);
      const s0 = (await snapshot(page)).v ?? pl.snap.v;
      // 移動 2 秒
      const api = s0.api === "world" ? "__starwishWorld" : "__starwishPlay";
      // 前、後、左、右輪流試：第二輪通常站在噴泉邊，往前會被噴泉擋住（那是正常的碰撞，不是不能動）
      let moved = 0;
      let s1 = null;
      const tried = [];
      for (const [mx, my] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const a0 = (await snapshot(page)).v;
        await page.evaluate(([a, x, y]) => window[a].setMove(x, y), [api, mx, my]);
        await page.waitForTimeout(4000);
        await page.evaluate((a) => window[a].setMove(0, 0), api);
        s1 = (await snapshot(page)).v;
        const d = a0?.pos && s1?.pos ? Math.hypot(s1.pos[0] - a0.pos[0], s1.pos[2] - a0.pos[2]) : 0;
        tried.push({ dir: [mx, my], from: a0?.pos, to: s1?.pos, moved: Math.round(d * 100) / 100 });
        moved = Math.max(moved, d);
        if (d > 0.5) break;
      }
      step(`[${round}] 移動`, moved > 0.5, { tried });
      // 攻擊（原野、垃圾場）；村莊沒有戰鬥 → 確認介面按鈕存在
      if (s0.api === "play") {
        const before = await page.evaluate(() => window.__starwishPlay.info().combat ?? null).catch(() => null);
        await page.evaluate(() => window.__starwishPlay.press("attack"));
        await page.waitForTimeout(1500);
        const errs = log.pageErrors.length;
        step(`[${round}] 攻擊（送出、沒有例外）`, errs === 0, { before: before && JSON.stringify(before).slice(0, 120) });
      }
      await page.screenshot({ path: `${outDir}${c.id}_${round}_${s0.map}.png` }).catch(() => {});
      if (c.travel && c.mp && round === rounds[rounds.length - 1] && s0.api === "world") await mpTravel(page, c, step, url);
      // 換地圖：村莊 → 原野（單機）
      if (c.travel && !c.mp && round === rounds[rounds.length - 1] && s0.api === "world") {
        await page.evaluate(() => window.__starwishWorld.toField());
        const pf = await page
          .waitForFunction((mp) => window.__starwishPlay?.ready === true && window.__starwishPlay.info().gameTime > 0.5 && (!mp || window.__starwishPlay.info().mp?.state === "online"), c.mp, { timeout: 240000 })
          .then(() => true)
          .catch(() => false);
        const sf = await snapshot(page).catch(() => null);
        step("村莊 → 原野", pf, sf?.v);
        if (pf) {
          await page.evaluate(() => window.__starwishPlay.setMove(0, 1));
          await page.waitForTimeout(2500);
          await page.evaluate(() => window.__starwishPlay.setMove(0, 0));
          const s2 = await snapshot(page);
          step("原野移動", s2.v?.pos && sf.v?.pos ? Math.hypot(s2.v.pos[0] - sf.v.pos[0], s2.v.pos[2] - sf.v.pos[2]) > 0.5 : false, { from: sf.v?.pos, to: s2.v?.pos });
          await page.screenshot({ path: `${outDir}${c.id}_field.png` }).catch(() => {});
        }
      }
    }
  } catch (e) {
    step("例外", false, String(e).slice(0, 400));
  }
  const fin = await snapshot(page).catch(() => null);
  r.final = fin;
  r.log = log;
  const fatal = log.pageErrors.length + (fin?.diag?.rejections?.length ?? 0) + (fin?.diag?.contextLost ?? 0);
  step("沒有未捕捉例外、未處理 Promise、WebGL context lost", fatal === 0, { pageErrors: log.pageErrors.slice(0, 3), rejections: fin?.diag?.rejections?.slice(0, 3), contextLost: fin?.diag?.contextLost });
  if (c.fail503) step(`故障注入：${c.fail503.match} 回 503 共 ${c.fail503.times} 次，之後自動重新載入並進入遊戲`, injected === c.fail503.times && r.steps.every((x) => x.ok || /資源沒有/.test(x.name)), { injected });
  // 只排除「本測試自己注入」的 503，其餘 4xx／5xx 照常算失敗
  let skip = injected;
  const bad = log.badResponses.filter((x) => !/favicon/.test(x) && !(skip > 0 && x.startsWith("503 ") && c.fail503 && x.includes(c.fail503.match) && skip--));
  // 本測試注入 503 的那幾個請求，瀏覽器另外會報「取消／ERR_ABORTED」；同樣只排除注入的次數
  let skipF = injected;
  const failed = log.requestFailed.filter((x) => !(skipF > 0 && c.fail503 && x.includes(c.fail503.match) && skipF--));
  step("資源沒有 4xx／5xx、沒有失敗的請求", bad.length === 0 && failed.length === 0, { bad: bad.slice(0, 5), failed: failed.slice(0, 5) });
  if (!r.ok) {
    fail++;
    await ctx.tracing.stop({ path: `${outDir}${c.id}_trace.zip` }).catch(() => {});
    await page.screenshot({ path: `${outDir}${c.id}_final.png` }).catch(() => {});
  } else await ctx.tracing.stop().catch(() => {});
  report.cases.push(r);
  console.log(`${r.ok ? "PASS" : "FAIL"} ${c.id}`);
  await browser.close();
}
report.finishedAt = new Date().toISOString();
writeFileSync(`${outDir}report.json`, JSON.stringify(report, null, 2));
console.log(fail ? `FAIL ${fail}/${CASES.length} 組` : `PASS ${CASES.length}/${CASES.length} 組`);
if (report.serverWake.length) console.log(wakeFail ? `FAIL 多人伺服器喚醒 ${wakeFail}/${report.serverWake.length} 台沒有回應` : `PASS 多人伺服器喚醒 ${report.serverWake.length}/${report.serverWake.length} 台`);
process.exit(fail || wakeFail ? 1 : 0);
