// Stage 8.8 三地圖可玩版：單機完整遊玩流程（?play=world，正式遊戲網址，不用任何測試頁）
// 創角（名稱、性別、髮色）→ 星芽村星願之泉出生 → 重新整理 → 南門 → 星芽原野 → 北端傳送門 → 星廢垃圾場
// → 打 M008（經驗、掉落、撿取）→ 重新整理（垃圾場位置、等級、經驗、HP 保留）→ 技能冷卻跨重新整理（男性 n75）
// → 入口傳送陣回原野北端 → 再進垃圾場 → 戰死 → 星芽村星願之泉復活 → 資料全部保留
// 傳送陣一律「一步一步走進去」（每步 0.8 m，和玩家走路一樣觸發），不呼叫直接換地圖的測試函式。
// 用法：node tests/e2e/run-playthrough-e2e.mjs dist chromium,webkit [輸出資料夾]
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "chromium").split(",");
const outDir = (process.argv[4] ?? new URL("../../test-results/playthrough/", import.meta.url).pathname).replace(/\/?$/, "/");
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
// 第一個參數是 http(s) 網址時，直接測已發布的網站（例如 GitHub Pages 的 /preview-stage88-playable/）
const server = /^https?:\/\//.test(distDir) ? { url: distDir.replace(/\/$/, ""), close: async () => {} } : await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪製（不是 iPhone）；FPS 不列入判定", runs: [] };
let failures = 0;

for (const name of browsers) {
  // 每個瀏覽器測一種性別（Chromium 男性 n75、WebKit 女性 C1.0-B5b），兩種都涵蓋
  const g = name === "webkit" ? "female" : "male";
  const run = { browser: name, gender: g, checks: {}, errors: [], screenshots: [], results: {}, skipped: [] };
  const check = (k, ok, detail) => (run.checks[k] = { ok: !!ok, detail });
  let browser;
  try {
    browser = await pw[name].launch();
  } catch (e) {
    run.errors.push(`無法啟動瀏覽器：${e.message}`);
    report.runs.push(run);
    failures++;
    continue;
  }
  const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => run.errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && run.errors.push(`console: ${m.text().slice(0, 300)}`));
  const shot = async (label) => {
    const f = `${name}_${label}.png`;
    await page.screenshot({ path: outDir + f }).catch(() => {});
    run.screenshots.push(f);
  };
  const wait = (ms) => page.waitForTimeout(ms);
  const V = (fn, arg) => page.evaluate(fn, arg);
  const waitVillage = () => page.waitForFunction(() => window.__starwishWorld?.ready === true && !!window.__starwishWorld.info().interact, null, { timeout: 240000 });
  // 遊戲迴圈開始跑之後才算進入地圖（傳送陣在第一格判定「是否在陣外出生」；迴圈還沒跑就移動會被當成在陣內出生）
  const waitField = () => page.waitForFunction(() => window.__starwishPlay?.ready === true && !!window.__starwishPlay.world && window.__starwishPlay.info().gameTime > 0.5, null, { timeout: 240000 });
  const fieldInfo = () => V(() => {
    const w = window.__starwishPlay.world.info();
    const stack = Object.values(w.items ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
    return { ...w, owned: w.bag + stack, play: (({ pos, hp, maxHp, kills, gender, file, picked, loot }) => ({ pos, hp, maxHp, kills, gender, file, picked, loot }))(window.__starwishPlay.info()) };
  });
  /** 野外地圖：一步一步走進傳送陣 */
  const walkInto = async (id, steps) => {
    const nav = page.waitForNavigation({ timeout: 120000 }).catch(() => null);
    let fired = false;
    for (const [x, z] of steps) {
      fired = await V(
        ([pid, x, z]) => {
          const api = window.__starwishPlay;
          const p = api.world.info().portals.find((q) => q.id === pid);
          if (p?.fired) return true;
          api.teleport(x, z);
          return false;
        },
        [id, x, z],
      ).catch(() => true);
      if (fired) break;
      await wait(400);
    }
    await nav;
    return fired;
  };
  const line = (x0, z0, x1, z1, n) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
  try {
    // ---------- 1. 創角 ----------
    await page.goto(`${server.url}/?play=world&newgame=1&seed=88`, { waitUntil: "load" });
    await page.waitForSelector(".char-create", { timeout: 60000 });
    await shot("01_create");
    await page.fill("#cc-name", "小星");
    await page.click(`button[data-g="${g}"]`);
    await page.click(`button[data-c="#e08bb5"]`);
    await page.click("#cc-go");
    await waitVillage();
    let vi = await V(() => window.__starwishWorld.info());
    run.results.created = { map: vi.map, gender: vi.gender, name: vi.name, appearance: vi.appearance, pos: vi.pos, level: vi.level, job: vi.job, hairTinted: vi.hairTinted };
    check("創角：名稱、性別、髮型、髮色寫進存檔；職業＝初心者", vi.name === "小星" && vi.gender === g && vi.appearance?.hair === "hair01" && vi.appearance?.hairColor === "#e08bb5" && vi.job === "novice", run.results.created);
    check("創角後在星芽村星願之泉旁出生（離泉水中心 < 20 m）", vi.map === "village" && Math.hypot(vi.pos[0], vi.pos[2]) < 20, { pos: vi.pos });
    if (g === "female") check("髮色：女性 C1.0-B5b 頭髮材質已染色", vi.hairTinted > 0, vi.hairTinted);
    else run.skipped.push("男性 n75 是單一網格，沒有獨立頭髮材質 → 髮色只保存、不染色（不算通過）");
    await shot("02_village_spawn");
    // ---------- 2. 重新整理：不再出現創角、資料保留 ----------
    await page.goto(`${server.url}/?play=world&seed=88`, { waitUntil: "load" });
    await waitVillage();
    const noForm = (await page.$(".char-create")) === null;
    vi = await V(() => window.__starwishWorld.info());
    check("重新整理：不會再創角，名稱、外觀、地圖保留", noForm && vi.name === "小星" && vi.appearance?.hairColor === "#e08bb5" && vi.map === "village", { noForm, name: vi.name });
    // ---------- 2b. Stage 9.3：星願商會買藥水（和商會視窗用同一個服務；扣款與給物同時成功） ----------
    const shop = await V(async () => {
      const g = window.__starwishWorld.guildService();
      const gold0 = (await g.gold()).data;
      const cat = await g.shopCatalog();
      const buy = await g.buyFromShop("shop:hp_potion_s", 3, "e2e-potion-1");
      const again = await g.buyFromShop("shop:hp_potion_s", 3, "e2e-potion-1");
      // 第一次 CI（run 50992760839）這裡用 99 瓶當「金幣不足」的案例，但已經有 3 瓶 → 3＋99 超過持有上限 99，規格是先回「持有上限」
      // （單元測試 stage93 定義的檢查順序）；遊戲行為正確、是這個檢查寫錯案例。改成兩個案例分開驗：8 瓶＝80 金幣 > 70 → 金幣不足；99 瓶 → 持有上限。
      const tooMany = await g.buyFromShop("shop:hp_potion_s", 8, "e2e-potion-2");
      const over = await g.buyFromShop("shop:hp_potion_s", 99, "e2e-potion-4");
      const mid = await g.buyFromShop("shop:hp_potion_m", 1, "e2e-potion-3");
      return { gold0, offers: cat.ok ? cat.data.map((o) => [o.offerId, o.price]) : null, buy: buy.ok, again: again.ok, tooMany: tooMany.ok ? "ok" : tooMany.reason, over: over.ok ? "ok" : over.message, mid: mid.ok ? "ok" : mid.message, gold1: (await g.gold()).data };
    });
    run.results.shop = shop;
    check(
      "星願商會（Stage 9.3）：商品有小／中治療藥水（10／25 金幣）；買 3 瓶小治療藥水扣 30 金幣；重送同一個請求不重複扣款；金幣不足、超過持有上限、等級不足（中瓶 Lv.11）被拒絕且金幣不變",
      !!shop.offers?.some((o) => o[0] === "shop:hp_potion_s" && o[1] === 10) && !!shop.offers?.some((o) => o[0] === "shop:hp_potion_m" && o[1] === 25) && shop.buy && shop.again && shop.gold1 === shop.gold0 - 30 && shop.tooMany === "notEnoughGold" && shop.over === "已經到持有上限。" && shop.mid === "等級不足，還不能購買。",
      shop,
    );
    vi = await V(() => window.__starwishWorld.info());
    const goldStart = vi.gold;
    const bagStart = vi.bag.length;

    // ---------- 3. 星芽村南門 → 星芽原野 ----------
    const navF = page.waitForNavigation({ timeout: 120000 }).catch(() => null);
    for (const z of [-39.8, -40.6, -41.4, -42.2, -43.0]) {
      const fired = await V((zz) => {
        const w = window.__starwishWorld;
        if (w.info().portal.fired) return true;
        w.teleport(0, zz, Math.PI);
        return false;
      }, z).catch(() => true);
      if (fired) break;
      await wait(400);
    }
    await navF;
    await waitField();
    let fi = await fieldInfo();
    check("南門 → 星芽原野營地（抵達在傳送陣外）", fi.map === "starsprout" && Math.hypot(fi.pos.x + 56, fi.pos.z + 64) < 1.5, fi.pos);
    const north = fi.portals.find((p) => p.id === "field-north");
    check("星芽原野：北端傳送門開放、通往星廢垃圾場；營地傳送陣通往星芽村", !!north && north.open && north.to === "junkyard" && fi.portals.some((p) => p.id === "field-camp" && p.open && p.to === "village"), fi.portals);
    check("切換地圖：名稱、金幣、背包保留", fi.name === "小星" && fi.gold === goldStart && fi.bag === bagStart, { name: fi.name, gold: fi.gold, bag: fi.bag });

    // ---------- 3b. 天空方向（鏡頭直直往上看：頭頂應該是天頂藍，不是地平線以下的粉白） ----------
    const skyAt = async (label) => {
      await V(() => window.__starwishPlay.world.skyPeek(true));
      await wait(1200);
      const buf = await page.screenshot();
      await V(() => window.__starwishPlay.world.skyPeek(false));
      const px = await page.evaluate(async (b64) => {
        const img = new Image();
        img.src = "data:image/png;base64," + b64;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext("2d");
        g.drawImage(img, 0, 0);
        const d = g.getImageData(Math.floor(img.width / 2) - 20, Math.floor(img.height * 0.3), 40, 40).data;
        let r = 0, gg = 0, bb = 0;
        for (let i = 0; i < d.length; i += 4) {
          r += d[i];
          gg += d[i + 1];
          bb += d[i + 2];
        }
        const n = d.length / 4;
        return [Math.round(r / n), Math.round(gg / n), Math.round(bb / n)];
      }, buf.toString("base64"));
      run.results[`sky_${label}`] = px;
      return px;
    };
    const skyF = await skyAt("field");
    check("星芽原野天空方向：頭頂是藍色（藍 − 紅 > 40；修正前是粉白）", skyF[2] - skyF[0] > 40, skyF);

    // ---------- 3c. 原野打星露啵啵：測試掉落、撿取（垃圾場不掉落，拾取在原野驗證） ----------
    const pick = await V(
      () =>
        new Promise((res) => {
          const api = window.__starwishPlay;
          const t0 = performance.now();
          const owned = () => {
            const w = api.world.info();
            return w.bag + Object.values(w.items ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
          };
          const own0 = owned();
          const gold0 = api.world.info().gold;
          const picked0 = api.info().picked;
          const kills0 = api.info().kills;
          // Stage 9.2a（run 50870968294 webkit 第一次失敗：240 秒內只打倒 2 隻）：星露啵啵生命 60 → 240，而 CI 的 WebKit 軟體算繪讓遊戲時鐘比真實時間慢約 10 倍。
          // 等待上限改用「遊戲時間」計算（與幀率無關）：3 隻約需 25 秒遊戲時間 → 上限 90 秒；真實時間 960 秒只用來防止卡死（原本 240 秒 × 生命 4 倍）
          const g0 = api.info().gameTime;
          const GAME_BUDGET = 90, WALL_CAP = 960000;
          let target = null;
          let kills = 0;
          const step = () => {
            const i = api.info();
            const w = api.world.info();
            if (i.hp < i.maxHp * 0.6) api.world.setHp(i.maxHp);
            kills = i.kills - kills0;
            const gameSec = i.gameTime - g0;
            const enough = kills >= 3;
            if (!enough) {
              const m = i.monsters.find((x) => x.id === target && x.hp > 0 && x.state !== "death");
              if (!m) {
                const s = i.monsters.filter((x) => x.kind === "star_dew_bobo" && x.hp > 0 && x.state !== "death").sort((a, b) => Math.hypot(a.x - i.pos[0], a.z - i.pos[2]) - Math.hypot(b.x - i.pos[0], b.z - i.pos[2]));
                target = s[0]?.id ?? null;
              } else {
                if (Math.hypot(m.x - i.pos[0], m.z - i.pos[2]) > 1.4) api.teleport(m.x + 0.9, m.z);
                api.lockTarget(m.id);
                api.press("attack");
              }
            } else if (w.loot.length) api.teleport(w.loot[0].x, w.loot[0].z);
            const over = gameSec > GAME_BUDGET || performance.now() - t0 > WALL_CAP;
            const done = enough && (w.loot.length === 0 || gameSec > GAME_BUDGET - 15);
            if (done || over) {
              const w2 = api.world.info();
              res({ kills, picked: api.info().picked - picked0, owned: owned() - own0, gold: w2.gold - gold0, goldPicked: w2.goldPicked, lootLeft: w2.loot.length, gameSec: Math.round(gameSec * 10) / 10, wallSec: Math.round((performance.now() - t0) / 1000) });
            } else setTimeout(step, 120);
          };
          api.toZone01?.();
          setTimeout(step, 1500);
        }),
    );
    run.results.fieldPickup = pick;
    check("原野：打倒星露啵啵 3 隻，掉落（道具＋金幣）全部撿起、地上沒有剩下", pick.kills >= 3 && pick.lootLeft === 0 && pick.picked >= 1, pick);
    // ---------- 3d. Stage 9.3：在原野使用藥水（村莊買的 3 瓶換地圖後還在；藥水鍵、冷卻、版面） ----------
    const pot = await V(() => {
      const w = window.__starwishPlay.world;
      const p0 = w.potions();
      w.setHp(p0.maxHp);
      const full = w.usePotion();
      w.setHp(30);
      const use = w.usePotion();
      const p1 = w.potions();
      w.setHp(30);
      const again = w.usePotion();
      const p2 = w.potions();
      w.setHp(p0.maxHp);
      const items = [...document.querySelectorAll("[data-layout]")].map((el) => ({ id: el.dataset.layout, r: el.getBoundingClientRect() })).filter((i) => i.r.width > 0 && i.r.height > 0);
      const b = items.find((i) => i.id === "btn-potion");
      const overlaps = b ? items.filter((i) => i !== b && !(i.r.right + 4 <= b.r.left || b.r.right + 4 <= i.r.left || i.r.bottom + 4 <= b.r.top || b.r.bottom + 4 <= i.r.top)).map((i) => i.id) : ["(沒有藥水鍵)"];
      const inside = !!b && b.r.left >= 0 && b.r.top >= 0 && b.r.right <= window.innerWidth && b.r.bottom <= window.innerHeight;
      return { p0: { bag: p0.bag, button: p0.button, buttonCount: p0.buttonCount }, full, use, hpAfter: p1.hp, bag1: p1.bag, cd1: p1.cooldownLeft, btn1: p1.buttonCount, again, hpAgain: p2.hp, bag2: p2.bag, size: b ? [Math.round(b.r.width), Math.round(b.r.height)] : null, overlaps, inside };
    });
    run.results.potion = pot;
    check("藥水（Stage 9.3）：村莊買的 3 瓶帶到原野；藥水鍵顯示數量", pot.p0.bag?.hp_potion_s === 3 && pot.p0.button === true && pot.p0.buttonCount === "3", pot.p0);
    check("藥水：生命已滿不能用（不扣瓶）；生命 30 時使用 → +60、剩 2 瓶、進入 20 秒冷卻；冷卻中再按不能用（不扣瓶、不補血）", pot.full.ok === false && pot.full.reason === "hp_full" && pot.use.ok === true && pot.use.healed === 60 && pot.hpAfter === 90 && pot.bag1?.hp_potion_s === 2 && pot.btn1 === "2" && pot.cd1 > 18 && pot.cd1 <= 20 && pot.again.ok === false && pot.again.reason === "cooldown" && pot.hpAgain === 30 && pot.bag2?.hp_potion_s === 2, pot);
    check("藥水鍵版面：在畫面內、觸控範圍 ≥ 44px、和其他 HUD 元件不重疊（間距 ≥ 4px）", pot.inside && pot.overlaps.length === 0 && !!pot.size && pot.size[0] >= 44 && pot.size[1] >= 44, { size: pot.size, overlaps: pot.overlaps, inside: pot.inside });
    const goldNow = (await fieldInfo()).gold;
    const bagNow = (await fieldInfo()).bag;
    await V(() => window.__starwishPlay.teleport(-56, -64));
    await wait(600);

    // ---------- 4. 原野北端傳送門 → 星廢垃圾場 ----------
    await V(() => window.__starwishPlay.teleport(0, 77));
    await wait(800);
    await shot("03_field_north_portal");
    const f1 = await walkInto("field-north", line(0, 77.8, 0, 82, 6));
    await waitField();
    await page.waitForFunction(() => window.__starwishPlay.info().monsters.length > 0, null, { timeout: 180000 }).catch(() => {});
    await wait(1500);
    fi = await fieldInfo();
    const jyArrive = fi;
    run.results.junkyardArrive = { pos: fi.pos, map: fi.map, portals: fi.portals };
    check("北端傳送門：走進去直接傳送到星廢垃圾場入口北側（不是測試網址）", f1 && fi.map === "junkyard" && Math.hypot(fi.pos.x - 0, fi.pos.z + 124) < 1.5 && !page.url().includes("map=junkyard"), { pos: fi.pos, url: page.url() });
    const entry = fi.portals.find((p) => p.id === "junkyard-entry");
    check("垃圾場：入口傳送陣開放、抵達後啟用但不會自動觸發", !!entry && entry.open && entry.to === "starsprout" && !entry.fired && entry.dist > 3.4, entry);
    check("切換到垃圾場：名稱、等級、經驗、金幣、背包、外觀保留", fi.name === "小星" && fi.gold === goldNow && fi.bag === bagNow && fi.appearance?.hairColor === "#e08bb5", { level: fi.level, gold: fi.gold, bag: fi.bag, goldNow, bagNow });
    const skyJ = await skyAt("junkyard");
    check("星廢垃圾場天空方向：頭頂是藍色（藍 − 紅 > 40）", skyJ[2] - skyJ[0] > 40, skyJ);
    const pi = await V(() => window.__starwishPlay.info());
    const kinds = {};
    for (const m of pi.monsters) kinds[m.kind] = (kinds[m.kind] ?? 0) + 1;
    run.results.junkyardMonsters = { count: pi.monsters.length, kinds, status: pi.fieldMonsters };
    check("垃圾場怪物：M008～M014 七種都出現在 B 的出生區（60 隻；C 的模型、預設 HQ＝不減面）", pi.monsters.length === 60 && Object.keys(kinds).length === 7 && pi.fieldMonsters.every((x) => x.delivered && x.count > 0 && /HQ/.test(x.status)), run.results.junkyardMonsters);
    const lvOk = pi.monsters.every((m) => m.level >= 11 && m.aggressive === true);
    check("垃圾場怪物：Lv11～20、全部主動攻擊（測試設定數值）", lvOk, Object.fromEntries(pi.monsters.map((m) => [m.kind, m.level])));
    check("垃圾場：同一個角色模型（沒有因換地圖重建成其他版本）", pi.file === jyArrive.play.file && pi.gender === g, { file: pi.file });
    await shot("04_junkyard_arrive");

    // ---------- 5. 打 M008：經驗、掉落、撿取 ----------
    const fight = await V(
      () =>
        new Promise((res) => {
          const api = window.__starwishPlay;
          const t0 = performance.now();
          const exp0 = api.world.info().exp;
          const lv0 = api.world.info().level;
          const kills0 = api.info().kills;
          const owned = () => {
            const w = api.world.info();
            return w.bag + Object.values(w.items ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
          };
          const bag0 = owned();
          const gold0 = api.world.info().gold;
          const picked0 = api.info().picked;
          // Stage 9.2a：等待上限改用遊戲時間（M008 生命 160 → 470；Lv.1 角色約 12 秒遊戲時間）→ 上限 90 秒；真實時間 960 秒只防卡死
          const g0 = api.info().gameTime;
          const GAME_BUDGET = 90, WALL_CAP = 960000;
          let target = null;
          let killedAt = null;
          const step = () => {
            const i = api.info();
            const w = api.world.info();
            if (i.hp < i.maxHp * 0.6) api.world.setHp(i.maxHp);
            if (i.kills > kills0 && killedAt === null) killedAt = i.gameTime;
            if (killedAt === null) {
              if (!target) {
                const s = i.monsters.filter((m) => m.kind === "junk_slime" && m.hp > 0 && m.state !== "death").sort((a, b) => Math.hypot(a.x - i.pos[0], a.z - i.pos[2]) - Math.hypot(b.x - i.pos[0], b.z - i.pos[2]));
                target = s[0]?.id ?? null;
              }
              const m = i.monsters.find((x) => x.id === target);
              if (m) {
                if (Math.hypot(m.x - i.pos[0], m.z - i.pos[2]) > 1.6) api.teleport(m.x + 1.1, m.z);
                api.lockTarget(m.id);
                api.press("attack");
              }
            } else if (w.loot.length) {
              api.teleport(w.loot[0].x, w.loot[0].z);
            }
            // 擊倒後撿掉落：最多再等 8 秒遊戲時間
            const done = killedAt !== null && (w.loot.length === 0 || i.gameTime - killedAt > 8);
            if (done || i.gameTime - g0 > GAME_BUDGET || performance.now() - t0 > WALL_CAP) {
              const w2 = api.world.info();
              res({ kills: api.info().kills - kills0, expBefore: exp0, levelBefore: lv0, expAfter: w2.exp, levelAfter: w2.level, expGained: w2.expGained, bagBefore: bag0, bagAfter: owned(), picked: api.info().picked - picked0, lootLeft: w2.loot.length, gold0, goldAfter: w2.gold, goldDrops: (w2.ledger ?? []).filter((l) => l.kind === "monsterDrop" && l.ref === "junk_slime").map((l) => l.amount) });
            } else setTimeout(step, 120);
          };
          step();
        }),
    );
    run.results.fight = fight;
    check("垃圾場：擊敗 M008 垃圾史萊姆，得到經驗 55（Stage 9.1 成長曲線，單機與伺服器相同）", fight.kills >= 1 && fight.expGained === 55 * fight.kills, fight);
    // Stage 9.2b（規格變更）：垃圾場原本不掉落 → 現在只掉金幣（M008 垃圾史萊姆 18–26，economy.json；與多人伺服器一致），仍然不掉寵物道具
    check("垃圾場掉落（Stage 9.2b）：只掉金幣（M008：18–26）並撿起入帳；不掉寵物道具（背包不變）", fight.picked === 0 && fight.lootLeft === 0 && fight.bagAfter === fight.bagBefore && fight.goldDrops.length >= 1 && fight.goldDrops.every((g) => g >= 18 && g <= 26) && fight.goldAfter - fight.gold0 === fight.goldDrops.reduce((a, b) => a + b, 0), fight);
    await shot("05_junkyard_fight");

    // ---------- 6. 技能冷卻（男性 n75 有技能）＋ 重新整理：垃圾場位置、等級、經驗、HP 保留 ----------
    let cdBefore = null;
    if (g === "male") {
      cdBefore = await V(async () => {
        const api = window.__starwishPlay;
        const i = api.info();
        const m = i.monsters.filter((x) => x.hp > 0 && x.state !== "death").sort((a, b) => Math.hypot(a.x - i.pos[0], a.z - i.pos[2]) - Math.hypot(b.x - i.pos[0], b.z - i.pos[2]))[0];
        if (m) {
          api.teleport(m.x, m.z - 1.4, 0);
          api.lockTarget(m.id);
        }
        api.heal();
        const r = api.skill("charge_burst");
        // 冷卻在技能結束時開始：等施放結束
        const t0 = performance.now();
        while (api.skillState().busy && performance.now() - t0 < 20000) await new Promise((ok) => setTimeout(ok, 100));
        return { cast: r, cds: api.skillState().cooldowns, at: Date.now() };
      });
      run.results.cooldownBefore = cdBefore;
    } else run.skipped.push("女性 C1.0-B5b 沒有技能動作（技能只接在男性 n75）→ 冷卻跨地圖保存只在 Chromium 男性驗證");
    // 重新整理前站到安全位置（抵達點附近 30 m 內沒有怪物），避免重新整理途中被主動怪攻擊而改變 HP
    await V(() => {
      window.__starwishPlay.teleport(0.8, -123.2);
      window.__starwishPlay.world.setHp(Math.round(window.__starwishPlay.info().maxHp * 0.7));
    });
    await wait(1500);
    const beforeReload = await fieldInfo();
    const savedCd = await V(() => {
      window.dispatchEvent(new Event("pagehide"));
      const raw = localStorage.getItem("starwish.stage7.save.v1");
      return raw ? JSON.parse(raw).character.cooldowns ?? null : null;
    });
    run.results.savedCooldowns = savedCd;
    await page.reload({ waitUntil: "load" });
    await waitField();
    await page.waitForFunction(() => window.__starwishPlay.info().monsters.length > 0, null, { timeout: 180000 }).catch(() => {});
    const afterReload = await fieldInfo();
    run.results.reload = { before: { pos: beforeReload.pos, hp: beforeReload.play.hp, level: beforeReload.level, exp: beforeReload.exp }, after: { pos: afterReload.pos, hp: afterReload.play.hp, level: afterReload.level, exp: afterReload.exp, map: afterReload.map } };
    check("重新整理（垃圾場）：仍在垃圾場、位置（< 1.5 m）、等級、經驗、HP、名稱保留", afterReload.map === "junkyard" && Math.hypot(afterReload.pos.x - beforeReload.pos.x, afterReload.pos.z - beforeReload.pos.z) < 1.5 && afterReload.level === beforeReload.level && afterReload.exp === beforeReload.exp && Math.abs(afterReload.play.hp - beforeReload.play.hp) <= 1 && afterReload.name === "小星", run.results.reload);
    if (g === "male") {
      const cdAfter = await V(() => ({ cds: window.__starwishPlay.skillState().cooldowns, now: Date.now() }));
      run.results.cooldownAfter = cdAfter;
      const castOk = cdBefore?.cast?.ok === true;
      const until = savedCd?.charge_burst ?? null;
      if (!castOk) run.skipped.push(`蓄力爆發沒有施放成功（${JSON.stringify(cdBefore?.cast)}）→ 冷卻還原沒有驗證（不算通過）`);
      else {
        check("技能冷卻：離開頁面時寫進存檔（冷卻結束的實際時間）", typeof until === "number" && until > cdBefore.at, { until, castAt: cdBefore.at, cdAtSave: cdBefore.cds.charge_burst });
        const expect = until ? Math.max(0, (until - cdAfter.now) / 1000) : null;
        if (expect !== null && expect > 0.3) check("技能冷卻：重新整理後依存檔還原（剩餘秒數＝存檔結束時間 − 現在，誤差 0.5 秒內）", Math.abs(cdAfter.cds.charge_burst - expect) < 0.5 && cdAfter.cds.charge_burst > 0, { restored: cdAfter.cds.charge_burst, expect });
        else run.skipped.push(`重新整理花的時間超過冷卻 4 秒（剩 ${expect}）→ 還原後的剩餘冷卻沒有驗證（CI 載入慢；不算通過）`);
      }
    }

    // ---------- 7. 垃圾場入口傳送陣 → 原野北端 ----------
    await V(() => window.__starwishPlay.teleport(0, -129));
    await wait(600);
    const f2 = await walkInto("junkyard-entry", line(0, -129.8, 0, -134, 6));
    await waitField();
    fi = await fieldInfo();
    check("垃圾場入口傳送陣 → 星芽原野北端抵達點 (5.5, 80.5)（B world-links-88；在傳送門外、不在 Boss 戰鬥場內）", f2 && fi.map === "starsprout" && Math.hypot(fi.pos.x - 5.5, fi.pos.z - 80.5) < 1.5 && !fi.portals.find((p) => p.id === "field-north")?.fired, fi.pos);
    check("回到原野：等級、經驗、金幣、背包保留", fi.level === afterReload.level && fi.exp === afterReload.exp && fi.bag === afterReload.bag && fi.gold === afterReload.gold, { level: fi.level, exp: fi.exp });
    await shot("06_field_from_junkyard");

    // ---------- 8. 再進垃圾場 → 戰死 → 星芽村星願之泉復活 ----------
    const f3 = await walkInto("field-north", line(0, 77.8, 0, 82, 6));
    await waitField();
    await page.waitForFunction(() => window.__starwishPlay.info().monsters.length > 0, null, { timeout: 180000 }).catch(() => {});
    const beforeDeath = await fieldInfo();
    // Stage 9.5 補測（2026-12-27）：倒地之前把魔力設成 3（上限 40 以上）→ 復活後應該回滿（一般傳送是保留，裝備 E2E 有測）
    const manaBeforeDeath = await V(() => { const w = window.__starwishPlay.world; w.setMp(3); const m = w.mana(); return { active: m.active, mp: m.mp, maxMp: m.maxMp }; }).catch(() => null);
    const navD = page.waitForNavigation({ timeout: 240000 }).catch(() => null);
    const death = await V(
      () =>
        new Promise((res) => {
          const api = window.__starwishPlay;
          const t0 = performance.now();
          let seen = false;
          const step = () => {
            let i;
            let w;
            try {
              i = api.info();
              w = api.world.info();
            } catch {
              return res({ seen, navigated: true });
            }
            if (w.down) seen = true;
            if (!w.down && !seen) {
              if (i.hp > 1) api.world.setHp(1);
              const m = i.monsters.filter((x) => x.kind === "junk_slime" && x.hp > 0 && x.state !== "death").sort((a, b) => Math.hypot(a.x - i.pos[0], a.z - i.pos[2]) - Math.hypot(b.x - i.pos[0], b.z - i.pos[2]))[0];
              if (m && Math.hypot(m.x - i.pos[0], m.z - i.pos[2]) > 1.2) api.teleport(m.x + 0.9, m.z);
            }
            if (seen || performance.now() - t0 > 180000) res({ seen });
            else setTimeout(step, 150);
          };
          step();
        }),
    ).catch(() => ({ seen: true, navigated: true }));
    await navD;
    await waitVillage();
    vi = await V(() => window.__starwishWorld.info());
    run.results.respawn = { death, f3, pos: vi.pos, deaths: vi.deaths, map: vi.map, level: vi.level, exp: vi.exp, gold: vi.gold, name: vi.name };
    check("垃圾場戰死 → 星芽村星願之泉復活（死亡次數 +1）", f3 && death.seen && vi.map === "village" && vi.deaths === beforeDeath.deaths + 1 && Math.hypot(vi.pos[0], vi.pos[2]) < 20, run.results.respawn);
    check("復活後：名稱、外觀、等級、經驗、金幣、背包保留（Stage 9.2c：這個角色低於 Lv.5，新手保護沒有死亡懲罰）", vi.name === "小星" && vi.appearance?.hairColor === "#e08bb5" && vi.level === beforeDeath.level && vi.exp === beforeDeath.exp && vi.gold === beforeDeath.gold && vi.bag.length === beforeDeath.bag, { vi: { level: vi.level, exp: vi.exp, gold: vi.gold, bag: vi.bag.length }, before: { level: beforeDeath.level, exp: beforeDeath.exp, gold: beforeDeath.gold, bag: beforeDeath.bag } });
    // Stage 9.5 補測：村莊讀到的魔力＝目前的值 − 這個頁面到現在自然回復的量（回滿的話回復量是 0）
    {
      const vm = vi.mana ?? null;
      const loaded = vm ? vm.mp - vm.regen : null;
      run.results.respawnMana = { before: manaBeforeDeath, village: vm, loaded };
      check("9.5 倒地復活後魔力回滿（倒地前是 3；村莊讀到的值＝上限，不是靠自然回復補上來的）", manaBeforeDeath?.active === true && manaBeforeDeath.mp <= 3.5 && manaBeforeDeath.maxMp >= 40 && vm?.active === true && vm.maxMp === manaBeforeDeath.maxMp && loaded !== null && loaded >= vm.maxMp - 0.01 && vm.mp === vm.maxMp, run.results.respawnMana);
    }
    // Stage 8.8-P3：死亡回村可以獨立量測（效能報告標記「倒地回村」，有載入時間與階段）
    const ph = await V(() => window.__starwishWorld.diag?.()?.phases ?? null).catch(() => null);
    if (ph !== null) {
      run.results.respawnPhases = { arrival: ph.arrival, loadMs: ph.loadMs, marks: ph.marksMs };
      check("死亡回村：效能報告標記為倒地回村，記錄載入階段", ph.arrival?.reason === "death" && ph.arrival?.to === "village" && typeof ph.marksMs?.playable === "number" && typeof ph.marksMs?.firstFrame === "number", run.results.respawnPhases);
    }
    await shot("07_village_respawn");

    // ---------- 9. 連續往返三張地圖：村莊 → 原野 → 垃圾場 → 原野 → 村莊（每次都走進傳送陣） ----------
    const rounds = Number(process.env.PT_ROUNDS ?? (name === "chromium" ? 10 : 2));
    const snap0 = await V(() => {
      const i = window.__starwishWorld.info();
      return { level: i.level, exp: i.exp, gold: i.gold, bag: i.bag.length, name: i.name, deaths: i.deaths };
    });
    const trips = [];
    const villageToField = async () => {
      const nav = page.waitForNavigation({ timeout: 120000 }).catch(() => null);
      for (const z of [-39.8, -40.6, -41.4, -42.2, -43.0]) {
        const fired = await V((zz) => {
          const w = window.__starwishWorld;
          if (w.info().portal.fired) return true;
          w.teleport(0, zz, Math.PI);
          return false;
        }, z).catch(() => true);
        if (fired) break;
        await wait(400);
      }
      await nav;
      await waitField();
    };
    for (let r = 0; r < rounds; r++) {
      const t0 = Date.now();
      const legs = [];
      await villageToField();
      let x = await fieldInfo();
      legs.push(x.map === "starsprout" && Math.hypot(x.pos.x + 56, x.pos.z + 64) < 1.5);
      await V(() => window.__starwishPlay.teleport(0, 77));
      await wait(500);
      await walkInto("field-north", line(0, 77.8, 0, 82, 6));
      await waitField();
      x = await fieldInfo();
      legs.push(x.map === "junkyard" && Math.hypot(x.pos.x, x.pos.z + 124) < 1.5);
      await V(() => window.__starwishPlay.teleport(0, -129));
      await wait(500);
      await walkInto("junkyard-entry", line(0, -129.8, 0, -134, 6));
      await waitField();
      x = await fieldInfo();
      legs.push(x.map === "starsprout" && Math.hypot(x.pos.x - 5.5, x.pos.z - 80.5) < 1.5);
      await V(() => window.__starwishPlay.teleport(-56, -64));
      await wait(500);
      await walkInto("field-camp", line(-56, -64.8, -56, -68, 5));
      await waitVillage();
      const v = await V(() => window.__starwishWorld.info());
      legs.push(v.map === "village");
      trips.push({ r: r + 1, s: Math.round((Date.now() - t0) / 1000), legs, data: { level: v.level, exp: v.exp, gold: v.gold, bag: v.bag.length, name: v.name, deaths: v.deaths } });
      console.log(`${name} round ${r + 1}/${rounds}: ${JSON.stringify(trips.at(-1))}`);
    }
    run.results.roundTrips = { rounds, snap0, trips };
    check(`連續往返三張地圖 ${rounds} 次（村莊 → 原野 → 垃圾場 → 原野 → 村莊）：每一段都到正確地圖與抵達點`, trips.length === rounds && trips.every((t) => t.legs.length === 4 && t.legs.every(Boolean)), trips.map((t) => t.legs));
    check("往返後：名稱、等級、經驗、金幣、背包、死亡次數不變（沒有重複發獎勵、沒有重建角色）", trips.every((t) => JSON.stringify(t.data) === JSON.stringify(snap0)), { snap0, last: trips.at(-1)?.data });
  } catch (e) {
    run.errors.push(`例外：${e.stack ?? e.message}`);
    await shot("error");
  }
  const bad = Object.entries(run.checks).filter(([, c]) => !c.ok);
  const realErrors = run.errors.filter((e) => !/favicon|net::ERR_ABORTED|Failed to load resource/.test(e));
  run.ok = bad.length === 0 && realErrors.length === 0 && Object.keys(run.checks).length >= 20;
  run.failed = bad.map(([k]) => k);
  if (!run.ok) failures++;
  report.runs.push(run);
  await browser.close();
}
report.finishedAt = new Date().toISOString();
report.ok = failures === 0;
writeFileSync(outDir + "report.json", JSON.stringify(report, null, 2));
for (const r of report.runs) {
  console.log(`${r.ok ? "PASS" : "FAIL"} ${r.browser}/${r.gender}: ${Object.values(r.checks).filter((c) => c.ok).length}/${Object.keys(r.checks).length} checks`);
  for (const [k, c] of Object.entries(r.checks)) if (!c.ok) console.log(`  ✗ ${k}: ${JSON.stringify(c.detail).slice(0, 400)}`);
  for (const s of r.skipped) console.log(`  (未驗證) ${s}`);
  for (const e of r.errors.slice(0, 8)) console.log(`  ! ${e.slice(0, 300)}`);
}
await server.close();
process.exit(failures ? 1 : 0);
