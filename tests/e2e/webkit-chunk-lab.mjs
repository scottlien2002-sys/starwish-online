// Stage 8.8-P2-R2：WebKit 分塊 503 實驗室（不用 Playwright 攔截；由本機伺服器真的回 503）
// 目的：分清楚「WebKit 沿用失敗的模組」是瀏覽器行為還是 Playwright 攔截造成，並驗證 Service Worker 能否擋下 503。
// 用法：node tests/e2e/webkit-chunk-lab.mjs <dist> <outDir> [scenarios.json]
// 這是 CI 上的 Playwright WebKit（iPhone 13 參數模擬），不是 iPhone 實機。
import { createServer } from "node:http";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { loadPlaywright } from "./static-server.mjs";

const [, , distArg = "dist", outArg = "test-results/chunk-lab", scenArg] = process.argv;
const root = resolve(distArg);
const outDir = resolve(outArg);
await mkdir(outDir, { recursive: true });
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".glb": "model/gltf-binary", ".png": "image/png", ".wasm": "application/wasm", ".ktx2": "image/ktx2", ".webp": "image/webp" };

// ── 可控的故障伺服器 ──
let arm = null; // { match, times, headers }
let log = [];
let docLoads = 0;
let noStore = false;
let labFail = 0;
const server = createServer(async (req, res) => {
  const u = new URL(req.url ?? "/", "http://x");
  if (u.pathname === "/__lab/log") return res.end(JSON.stringify(log));
  const p = decodeURIComponent(u.pathname);
  if (p === "/" || p.endsWith("/index.html")) docLoads++;
  const hit = arm && p.includes(arm.match) && arm.times > 0;
  const entry = { t: Date.now(), path: p + u.search, status: 0, sw: req.headers["service-worker"] ?? null, cacheCtl: req.headers["cache-control"] ?? null, inm: req.headers["if-none-match"] ?? null };
  if (arm && p.includes(arm.match)) log.push(entry);
  if (hit) {
    arm.times--;
    entry.status = arm.status ?? 503;
    res.writeHead(entry.status, { "content-type": "text/html", ...(arm.headers ?? {}) });
    return res.end(`<h1>${entry.status} injected</h1>`);
  }
  try {
    let file = normalize(join(root, p));
    if (!file.startsWith(root)) return res.writeHead(403).end();
    const s = await stat(file).catch(() => null);
    if (s?.isDirectory()) file = join(file, "index.html");
    const body = await readFile(file);
    entry.status = 200;
    // 模擬 GitHub Pages：max-age=600 與 ETag
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": noStore ? "no-store" : "max-age=600", etag: `"${s?.mtimeMs ?? 0}-${body.length}"` });
    res.end(body);
  } catch {
    entry.status = 404;
    res.writeHead(404).end("not found");
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const pw = await loadPlaywright();
const browser = await pw.webkit.launch();
const chromium = await pw.chromium.launch();
const dev = pw.devices["iPhone 13 landscape"] ?? pw.devices["iPhone 13"];

const DEFAULT = [
  { id: "S1-nosw-503x1", sw: false, steps: [{ arm: { match: "StarsproutVegetation", times: 1 } }, { goto: "?play=world&quality=high&g=male" }, { wait: 150 }] },
  { id: "S2-nosw-503x1-nostore", sw: false, steps: [{ arm: { match: "StarsproutVegetation", times: 1, headers: { "cache-control": "no-store" } } }, { goto: "?play=world&quality=high&g=male" }, { wait: 150 }] },
  { id: "S3-nosw-probe", sw: false, steps: [{ arm: { match: "StarsproutVegetation", times: 1 } }, { goto: "?play=world&quality=high&g=male&lr=0" }, { wait: 20 }, { probe: "StarsproutVegetation" }] },
  { id: "S4-sw-2nd-visit-503x2", sw: true, steps: [{ goto: "?play=world&quality=high&g=male" }, { wait: 150 }, { arm: { match: "StarsproutVegetation", times: 2 } }, { goto: "?play=world&quality=high&g=male" }, { wait: 150 }] },
  { id: "S5-sw-1st-visit-503x1", sw: true, steps: [{ arm: { match: "StarsproutVegetation", times: 1 } }, { goto: "?play=world&quality=high&g=male" }, { wait: 150 }] },
  { id: "S6-sw-2nd-visit-shader-503x2", sw: true, steps: [{ goto: "?play=world&quality=high&g=male" }, { wait: 150 }, { arm: { match: "default.fragment", times: 2 } }, { goto: "?play=world&quality=high&g=male" }, { wait: 150 }] },
];
const scenarios = scenArg ? JSON.parse(await readFile(scenArg, "utf8")) : DEFAULT;
const results = [];

async function outcome(page) {
  return page.evaluate(() => ({
    create: !!document.querySelector(".char-create"),
    play: !!(window.__starwishPlay?.ready || window.__starwishWorld?.ready),
    main: !!window.__starwishMainStarted,
    boot: document.getElementById("boot-status")?.textContent?.slice(0, 120) ?? null,
    reloadBtn: !!document.getElementById("boot-reload"),
    sw: navigator.serviceWorker?.controller ? "controlled" : "none",
    retry: sessionStorage.getItem("starwish.loadRetry"),
    href: location.search,
  })).catch((e) => ({ evalError: String(e).slice(0, 120) }));
}

for (const sc of scenarios) {
  const br = sc.browser === "chromium" ? chromium : browser;
  const ctxOpts = { ...dev, serviceWorkers: sc.sw ? "allow" : "block" };
  let ctx = await br.newContext(ctxOpts);
  let page = await ctx.newPage();
  const r = { id: sc.id, steps: [], console: [], requestsSeenByPage: [] };
  const hook = (pg) => {
    pg.on("console", (m) => r.console.push(`${m.type()}: ${m.text().slice(0, 300)}`));
    pg.on("pageerror", (e) => r.console.push(`pageerror: ${String(e).slice(0, 300)}`));
    pg.on("request", (q) => { if (/StarsproutVegetation|default\.fragment|decalFragment/.test(q.url())) r.requestsSeenByPage.push({ t: Date.now(), url: q.url().replace(BASE, "/") }); });
  };
  hook(page);
  log = [];
  docLoads = 0;
  noStore = !!sc.noStore;
  arm = null;
  try {
    for (const st of sc.steps) {
      if (st.arm) { arm = { ...st.arm }; r.steps.push({ arm: st.arm }); }
      if (st.goto) { await page.goto(BASE + st.goto, { waitUntil: "load", timeout: 60000 }).catch((e) => r.steps.push({ gotoError: String(e).slice(0, 160) })); r.steps.push({ goto: st.goto }); }
      if (st.wait) {
        const t0 = Date.now();
        let o = null;
        while (Date.now() - t0 < st.wait * 1000) {
          o = await outcome(page);
          if (o.play || (o.reloadBtn && Date.now() - t0 > 12000)) break;
          await page.waitForTimeout(500);
        }
        r.steps.push({ waited: Math.round((Date.now() - t0) / 1000), outcome: o, entered: !!o?.play });
      }
      if (st.fetchReload || st.importSame || st.importQuery) {
        const m = st.fetchReload || st.importSame || st.importQuery;
        const url = r.requestsSeenByPage.map((x) => x.url).find((u) => u.includes(m));
        const full = url ? BASE.replace(/\/$/, "") + url : null;
        const res = full ? await page.evaluate(async ({ u, kind }) => {
          try {
            if (kind === "fetch") { const f = await fetch(u, { cache: "reload" }); return { fetch: f.status }; }
            if (kind === "same") { await import(u); return { importSame: "ok" }; }
            await import(u + "?lab=" + Date.now()); return { importQuery: "ok" };
          } catch (e) { return { error: String(e).slice(0, 160) }; }
        }, { u: full, kind: st.fetchReload ? "fetch" : st.importSame ? "same" : "query" }).catch((e) => ({ evalError: String(e).slice(0, 160) })) : { noUrl: m };
        r.steps.push({ [st.fetchReload ? "fetchReload" : st.importSame ? "importSame" : "importQuery"]: res, url });
      }
      if (st.evalReload) { await page.evaluate(() => location.reload()).catch(() => {}); await page.waitForLoadState("load").catch(() => {}); r.steps.push({ evalReload: true }); }
      if (st.newContext) {
        // 同一份存檔（localStorage）換新的瀏覽器環境：避開前一頁的記憶體快取，讓注入的 503 真的被請求到
        await page.goto("about:blank").catch(() => {});
        const state = await ctx.storageState();
        await ctx.close();
        ctx = await br.newContext({ ...ctxOpts, storageState: state });
        page = await ctx.newPage();
        hook(page);
        r.steps.push({ newContext: true, origins: state.origins?.length ?? 0 });
      }
      if (st.click) { await page.click(st.click, { timeout: 5000 }).catch((e) => r.steps.push({ clickError: String(e).slice(0, 120) })); await page.waitForLoadState("load").catch(() => {}); r.steps.push({ click: st.click }); }
      if (st.sleep) { await page.waitForTimeout(st.sleep * 1000); }
      if (st.save) { r.steps.push({ save: st.save, value: await page.evaluate(() => { try { const v = JSON.parse(localStorage.getItem("starwish.stage7.save.v1") ?? "null"); return v ? { createdAt: v.createdAt ?? null, gender: v.character?.gender ?? null, map: v.character?.map ?? null, x: v.character?.x ?? null, z: v.character?.z ?? null } : null; } catch (e) { return { error: String(e) }; } }).catch((e) => ({ evalError: String(e).slice(0, 100) })) }); }
      if (st.setGold) { await page.evaluate((g) => { const api = window.__starwishPlay ?? window.__starwishWorld; try { api?.debugSetGold?.(g); } catch {} }, st.setGold).catch(() => {}); }
      if (st.reload) { await page.reload({ waitUntil: "load" }).catch((e) => r.steps.push({ reloadError: String(e).slice(0, 120) })); r.steps.push({ reload: true }); }
      if (st.probe) {
        // 失敗後的同一頁：分別試 fetch（略過快取）、同網址 import、加參數 import，看伺服器有沒有收到
        const res = await page.evaluate(async (m) => {
          const names = performance.getEntriesByType("resource").filter((e) => e.name.includes(m)).map((e) => ({ name: e.name, status: e.responseStatus ?? "n/a", transfer: e.transferSize, decoded: e.decodedBodySize }));
          const url = names[0]?.name;
          const out = { entries: names };
          if (!url) return out;
          try { const f = await fetch(url, { cache: "reload" }); out.fetchReload = f.status; } catch (e) { out.fetchReload = String(e); }
          try { await import(url); out.importSame = "ok"; } catch (e) { out.importSame = String(e).slice(0, 120); }
          try { await import(url + "?lab=1"); out.importQuery = "ok"; } catch (e) { out.importQuery = String(e).slice(0, 120); }
          return out;
        }, st.probe).catch((e) => ({ error: String(e).slice(0, 200) }));
        r.steps.push({ probe: res });
      }
    }
  } catch (e) {
    r.error = String(e).slice(0, 300);
  }
  r.docLoads = docLoads;
  r.server = log.map((x) => ({ ...x, t: x.t - (log[0]?.t ?? 0) }));
  r.final = await outcome(page);
  await page.screenshot({ path: join(outDir, `${sc.id}.png`) }).catch(() => {});
  results.push(r);
  // 有 expect 的情境（永久檢查用）：enter＝必須進入遊戲；button＝不可無限重整，最後要顯示「重新載入」，文件載入次數 ≤ maxDocLoads
  if (sc.expect) {
    const saves = r.steps.filter((x) => x.save);
    const keep = sc.expectSaveKept ? saves.length === 2 && saves[0].value?.createdAt != null && saves[0].value.createdAt === saves[1].value?.createdAt : true;
    r.pass = (sc.expect === "enter" ? !!r.final?.play : !r.final?.play && !!r.final?.reloadBtn && r.docLoads <= (sc.maxDocLoads ?? 3)) && keep;
    if (!r.pass) labFail++;
    console.log(`${r.pass ? "PASS" : "FAIL"} expect=${sc.expect}${sc.expectSaveKept ? "+save" : ""} ${sc.id}`);
  }
  console.log(`${r.final?.play ? "ENTERED" : "STUCK  "} ${sc.id} final=${JSON.stringify(r.final)} server=${JSON.stringify(r.server.map((x) => `${x.status}${x.sw ? "(sw)" : ""}${x.cacheCtl ? "[" + x.cacheCtl + "]" : ""}`))} pageReq=${r.requestsSeenByPage.length} docLoads=${r.docLoads} saves=${JSON.stringify(r.steps.filter((x) => x.save).map((x) => [x.save, x.value?.createdAt, x.value?.map, x.value?.gender]))}`);
  await ctx.close();
}
await writeFile(join(outDir, "report.json"), JSON.stringify({ note: "CI Playwright WebKit（iPhone 13 參數模擬），不是 iPhone 實機", results }, null, 1));
await browser.close();
await chromium.close();
server.close();
if (labFail) { console.log(`FAIL ${labFail} 組`); process.exitCode = 1; }
