// Stage 9.4b 裝備（單機，?play=world）端對端測試：
// 新存檔 → 星芽村鐵匠鋪（真的按視窗上的按鈕：購買、鑑定、出售；重送同一個請求不重複扣款）→ 背包選單穿上（等級不足時按鈕不能按）
// → 重新整理（裝備、詞條、穿著保留）→ 星芽原野（戰鬥能力套用裝備；地上的裝備走近撿起；脫下後能力還原）。
// CI 軟體繪製（Chromium＋WebKit iPhone 尺寸模擬），不是 iPhone 實機。
// 用法：node tests/e2e/run-equip-e2e.mjs dist chromium,webkit,webkit:male [輸出資料夾]
// 每一組是「瀏覽器」或「瀏覽器:male／female」。沒有寫性別時 chromium 用男性（n75，有技能動作）、webkit 用女性（C1.0-B5b，沒有技能動作）。
// 2026-12-27：多一組 webkit:male——技能扣魔力、技能相關的檢查原本只有 Chromium 驗證得到。
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";
import { NPC_SPOTS } from "../../src/maps/village/layout.ts";
import { EXP_TABLE } from "../../src/core/progression.ts";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "chromium").split(",");
const outDir = (process.argv[4] ?? new URL("../../test-results/equip-e2e/", import.meta.url).pathname).replace(/\/?$/, "/");
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = /^https?:\/\//.test(distDir) ? { url: distDir.replace(/\/$/, ""), close: async () => {} } : await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪製（不是 iPhone 實機）", runs: [] };
let failures = 0;
const smithSpot = NPC_SPOTS.find((n) => n.id === "smith");
const guildSpot = NPC_SPOTS.find((n) => n.id === "guild");
const ARMOR_AFFIX = { defense: [5, 10, 15, 20], maxHp: [25, 50, 75, 100], blockRate: [2, 4, 6, 8], attackSpeed: [4, 6, 8, 10] };

for (const spec of browsers) {
  const [engine, gSpec] = spec.split(":");
  const g = gSpec === "male" || gSpec === "female" ? gSpec : engine === "webkit" ? "female" : "male";
  // 名稱用在截圖檔名與報告（沒有寫性別的兩組維持原本的名稱）
  const name = gSpec ? `${engine}-${g}` : engine;
  const run = { browser: name, engine, gender: g, checks: {}, errors: [], screenshots: [], results: {} };
  const check = (k, ok, detail) => (run.checks[k] = { ok: !!ok, detail });
  let browser;
  try {
    browser = await pw[engine].launch();
  } catch (e) {
    run.errors.push(`無法啟動瀏覽器：${e.message}`);
    report.runs.push(run);
    failures++;
    continue;
  }
  // iPhone 直向尺寸（鐵匠鋪視窗要在直向也能操作）
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true });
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
  const waitField = () => page.waitForFunction(() => window.__starwishPlay?.ready === true && !!window.__starwishPlay.world && window.__starwishPlay.info().gameTime > 0.5, null, { timeout: 240000 });
  const E = () => V(() => ({ ...window.__starwishWorld.equip(), gold: window.__starwishWorld.info().gold, level: window.__starwishWorld.info().level }));
  try {
    // ---------- 1. 新存檔 ----------
    await page.goto(`${server.url}/?play=world&newgame=1&g=${g}&seed=21`, { waitUntil: "load" });
    await waitVillage();
    await page.goto(`${server.url}/?play=world&seed=21`, { waitUntil: "load" });
    await waitVillage();
    let e = await E();
    run.results.start = { active: e.active, bag: e.bag.length, offers: e.offers.length, legacy: e.legacy, stats: e.stats, gold: e.gold };
    check("新存檔：裝備背包是空的、身上 7 格都沒穿、鐵匠鋪有 28 種商品（4 階 × 武器＋6 件）", e.active === true && e.bag.length === 0 && e.worn.length === 7 && e.worn.every((w) => w.item === null) && e.offers.length === 28 && Object.values(e.legacy).every((v) => v === null), run.results.start);
    const stats0 = e.stats;

    // ---------- 2. 走到鐵匠旁邊 → 互動按鈕 → 鐵匠鋪視窗 ----------
    await V(([x, z, yaw]) => window.__starwishWorld.teleport(x + Math.sin(yaw) * 2, z + Math.cos(yaw) * 2, yaw + Math.PI), [smithSpot.x, smithSpot.z, smithSpot.yaw]);
    await page.waitForFunction(() => window.__starwishWorld.info().interact?.target === "npc:smith", null, { timeout: 30000 }).catch(() => {});
    const target = await V(() => window.__starwishWorld.info().interact?.target);
    const btnText = await V(() => document.querySelector(".vi-btn")?.textContent ?? "");
    await page.click(".vi-btn").catch(() => {});
    await wait(300);
    let sm = await V(() => window.__starwishWorld.equip().smith);
    run.results.smithOpen = { target, btnText, sm: { open: sm?.open, tab: sm?.tab, closeBtn: sm?.closeBtn, hScroll: sm?.hScroll } };
    check("鐵匠：走到巴爾克旁邊出現互動按鈕，按下去開啟鐵匠鋪（購買分頁）", target === "npc:smith" && /鐵匠/.test(btnText) && sm?.open === true && sm.tab === "buy", run.results.smithOpen);
    check("鐵匠鋪視窗（直向 393×852）：關閉鍵在畫面內、至少 44 px、畫面沒有橫向捲動", !!sm && sm.closeBtn.inView && sm.closeBtn.w >= 44 && sm.closeBtn.h >= 44 && sm.hScroll <= 0, sm?.closeBtn);
    const busy = await V(() => window.__starwishWorld.info().interact.busy);
    check("鐵匠鋪開著的時候角色不能移動（和其他視窗相同）", busy === true, busy);
    await shot("01_smith_buy");

    // ---------- 3. 購買（真的按按鈕）；金幣不足時按鈕不能按；重送同一個請求不重複扣款 ----------
    const poor = await V(() => window.__starwishWorld.equip().smith.buttons.find((b) => b.a === "buy:t1_weapon_sword"));
    await V(() => window.__starwishWorld.grant(1000));
    await V(() => window.__starwishWorld.smith("tab", "buy"));
    const gold0 = (await E()).gold;
    await page.click('.sw [data-a="buy:t1_weapon_sword"], .sw [data-a="buy:t1_weapon_staff"]');
    await page.click('.sw [data-a="buy:t1_clothes"]');
    e = await E();
    const afterClick = { gold: e.gold, bag: e.bag.map((x) => [x.def, x.appraised]) };
    await V(() => window.__starwishWorld.smith("buy", "t1_back", "e2e-equip-buy-1"));
    await V(() => window.__starwishWorld.smith("buy", "t1_back", "e2e-equip-buy-1"));
    e = await E();
    run.results.buy = { poor, gold0, afterClick, goldAfterBack: e.gold, bag: e.bag.map((x) => x.def), dropLog: e.logs.drop };
    check("購買：起始 100 金幣買不起武器（150）→ 按鈕不能按；有錢之後按按鈕買到未鑑定的武器（150）與上衣（80）", poor?.disabled === true && afterClick.gold === gold0 - 230 && afterClick.bag.length === 2 && afterClick.bag.every((b) => b[1] === false) && /^t1_weapon_/.test(afterClick.bag[0][0]) && afterClick.bag[1][0] === "t1_clothes", run.results.buy);
    check("購買：重送同一個請求只扣一次款、只給一件（披風 100）", e.gold === gold0 - 330 && e.bag.length === 3 && e.logs.drop === 3, { gold: e.gold, bag: e.bag.length });
    const weaponUid = e.bag[0].uid;
    const clothesUid = e.bag[1].uid;
    const backUid = e.bag[2].uid;

    // ---------- 4. 鑑定（真的按按鈕）：每件一次、永久固定 ----------
    await page.click('.sw [data-tab="appraise"]');
    await page.click(`.sw [data-a="appraise:${clothesUid}"]`);
    e = await E();
    const cl = e.bag.find((x) => x.uid === clothesUid);
    const stillListed = e.smith.buttons.some((b) => b.a === `appraise:${clothesUid}`);
    const again = await V((uid) => window.__starwishWorld.smith("appraise", uid, "e2e-equip-ap-2").last, clothesUid);
    const e2 = await E();
    const affixText = cl?.text ?? "";
    const m = /(防禦力|生命值|格擋率|攻速) \+(\d+)(%?)$/.exec(affixText);
    const statKey = m ? { 防禦力: "defense", 生命值: "maxHp", 格擋率: "blockRate", 攻速: "attackSpeed" }[m[1]] : null;
    run.results.appraise = { text: affixText, gold: e.gold, stillListed, again: { ok: again?.ok, fail: again?.fail }, goldAgain: e2.gold, logs: e2.logs, msg: e.smith.msg };
    check("鑑定：扣 20 金幣、得到一條防具詞條（種類與數值在已定案的表內）、鑑定後不再列在鑑定清單", !!cl && cl.appraised && e.gold === gold0 - 350 && !!statKey && ARMOR_AFFIX[statKey].includes(Number(m[2])) && !stillListed, run.results.appraise);
    check("鑑定：已鑑定的不能再鑑定（不扣款、詞條不變）；掉落／鑑定／強化紀錄分開（3／1／0）", again?.ok === false && again.fail === "already_appraised" && e2.gold === e.gold && e2.bag.find((x) => x.uid === clothesUid).text === affixText && e2.logs.drop === 3 && e2.logs.appraisal === 1 && e2.logs.enhance === 0, { again, logs: e2.logs });
    await shot("02_smith_appraise");

    // ---------- 5. 出售（真的按按鈕） ----------
    await page.click('.sw [data-tab="sell"]');
    await page.click(`.sw [data-a="sell:${backUid}"]`);
    e = await E();
    run.results.sell = { gold: e.gold, bag: e.bag.map((x) => x.def), msg: e.smith.msg };
    check("出售：披風（商店價 100）賣 30 金幣，從裝備背包移除", e.gold === gold0 - 320 && e.bag.length === 2 && !e.bag.some((x) => x.uid === backUid), run.results.sell);
    await page.click(".sw .sw-x");
    await wait(200);
    const closed = await V(() => ({ sm: window.__starwishWorld.equip().smith.open, busy: window.__starwishWorld.info().interact.busy }));
    check("鐵匠鋪：按 × 關閉後可以再移動", closed.sm === false && closed.busy === false, closed);

    // ---------- 6. 背包選單：等級不足不能穿 → Lv.5 之後按「穿上」 ----------
    await page.click(".map-toggle");
    await wait(300);
    const low = await V((uid) => {
      const b = document.querySelector(`.wp.open [data-a="equip-wear:${uid}"]`);
      return { panel: window.__starwishWorld.info().panel, hasBtn: !!b, disabled: b?.disabled ?? null, cmd: window.__starwishWorld.equipCmd("wear", uid), text: document.querySelector('.wp.open [data-sec="equip-bag"]')?.textContent ?? "" };
    }, weaponUid);
    await V(() => window.__starwishWorld.grant(0, 5));
    await wait(700);
    const up = await V((uid) => ({ disabled: document.querySelector(`.wp.open [data-a="equip-wear:${uid}"]`)?.disabled ?? null, level: window.__starwishWorld.info().level }), weaponUid);
    await page.click(`.wp.open [data-a="equip-wear:${weaponUid}"]`);
    await wait(200);
    await page.click(`.wp.open [data-a="equip-wear:${clothesUid}"]`);
    await wait(200);
    e = await E();
    const wornW = e.worn.find((w) => w.slot === "weapon").item;
    const wornC = e.worn.find((w) => w.slot === "clothes").item;
    const base5 = await V(() => window.__starwishWorld.equip().stats);
    run.results.wear = { low: { ...low, text: low.text.slice(0, 120) }, up, worn: e.worn.filter((w) => w.item).map((w) => [w.slot, w.item.text]), legacy: e.legacy, stats: e.stats, bag: e.bag.length };
    check("背包選單：Lv.1 時 Lv.5 裝備的「穿上」不能按（顯示 Lv.5 才能穿），直接送出也被拒絕（等級不足）", low.panel === "bag" && low.hasBtn && low.disabled === true && low.cmd?.ok === false && low.cmd.fail === "level_low" && /Lv\.5 才能穿/.test(low.text), run.results.wear.low);
    check("背包選單：升到 Lv.5 後「穿上」可以按；穿上武器與上衣 → 身上顯示、裝備背包清空、舊欄位對照同步", up.level === 5 && up.disabled === false && wornW?.uid === weaponUid && wornC?.uid === clothesUid && e.bag.length === 0 && /^t1_weapon_/.test(e.legacy.weapon) && e.legacy.clothes === "t1_clothes", run.results.wear);
    await shot("03_panel_equip");
    await page.click(".wp.open .wp-x");
    // 能力：攻擊 = 等級基礎 + 12；防禦 = (基礎 + 4) ×(1 + 防禦%)；生命 = 基礎 + 生命詞條；攻速 = 基礎 + 攻速詞條
    await V(() => window.__starwishWorld.equipCmd("takeOff", "weapon"));
    await V(() => window.__starwishWorld.equipCmd("takeOff", "clothes"));
    const bare = (await E()).stats;
    await V(([a, b]) => (window.__starwishWorld.equipCmd("wear", a), window.__starwishWorld.equipCmd("wear", b)), [weaponUid, clothesUid]);
    const on = (await E()).stats;
    const val = m ? Number(m[2]) : 0;
    const expect = { attack: bare.attack + 12, defense: Math.round((bare.defense + 4) * (1 + (statKey === "defense" ? val : 0) / 100)), maxHp: bare.maxHp + (statKey === "maxHp" ? val : 0), attackSpeed: Math.min(160, bare.attackSpeed + (statKey === "attackSpeed" ? val : 0)) };
    run.results.stats = { stats0, bare, on, expect, affix: [statKey, val], base5 };
    check("角色能力：穿上後 攻擊 +12、防禦 +4（再乘防禦詞條）、生命／攻速依詞條；脫下後回到等級基礎", on.attack === expect.attack && on.defense === expect.defense && on.maxHp === expect.maxHp && on.attackSpeed === expect.attackSpeed && bare.attack > stats0.attack, run.results.stats);

    // ---------- 7. 重新整理：裝備、詞條、穿著都保留 ----------
    const before = await E();
    await page.reload({ waitUntil: "load" });
    await waitVillage();
    const after = await E();
    const sig = (x) => JSON.stringify([x.bag.map((b) => [b.uid, b.text]), x.worn.map((w) => (w.item ? [w.item.uid, w.item.text] : null)), x.gold, x.logs, x.stats]);
    run.results.reload = { same: sig(before) === sig(after), worn: after.worn.filter((w) => w.item).map((w) => w.item.text) };
    check("重新整理：裝備背包、穿著、詞條、金幣、紀錄、能力都和重新整理前相同", sig(before) === sig(after), run.results.reload);

    // ---------- 8. 星芽原野：戰鬥能力、撿裝備、脫下還原 ----------
    const nav = page.waitForNavigation({ timeout: 120000 }).catch(() => null);
    await V(() => window.__starwishWorld.toField());
    await nav;
    await waitField();
    const f0 = await V(() => window.__starwishPlay.world.info().equip);
    const dmgExpect = Math.max(1, Math.round((20 * on.attack) / 100));
    run.results.field = { stats: f0.stats, tuning: f0.tuning, dmgExpect, worn: f0.worn.filter((w) => w.item).map((w) => w.item.def) };
    check("星芽原野：換地圖後穿著保留；戰鬥數值用含裝備的能力（每下傷害＝20 × 攻擊／100、生命上限、受傷倍率 50／防禦）", f0.active && f0.worn.filter((w) => w.item).length === 2 && f0.stats.attack === on.attack && f0.tuning.attackDamage === dmgExpect && f0.tuning.maxHp === on.maxHp && Math.abs(f0.tuning.damageTakenMul - 50 / on.defense) < 1e-9, run.results.field);
    // 地上的裝備：放在 2.2 m 外（撿取半徑 1.5 m 之外）→ 還在地上 → 走過去 → 撿起
    const drop = await V(async () => {
      const api = window.__starwishPlay;
      const w = api.world;
      const ok = w.dropEquip("t1_shoes", 2.2, 0);
      await new Promise((r) => setTimeout(r, 600));
      const onGround = w.info().equip.onGround;
      const lootList = w.info().loot.filter((l) => l.equip);
      if (lootList[0]) api.teleport(lootList[0].x, lootList[0].z);
      const t0 = performance.now();
      while (w.info().equip.onGround > 0 && performance.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 200));
      const eq = w.info().equip;
      return { ok, onGround, listed: lootList.map((l) => l.equip), after: { onGround: eq.onGround, picked: eq.picked, dropped: eq.dropped, bag: eq.bag.map((b) => [b.def, b.appraised]) } };
    });
    run.results.drop = drop;
    check("掉落的裝備：在撿取範圍外時留在地上；走過去自動撿起（未鑑定）進裝備背包，地上不再有", drop.ok && drop.onGround === 1 && drop.listed[0] === "t1_shoes" && drop.after.onGround === 0 && drop.after.picked === 1 && drop.after.bag.length === 1 && drop.after.bag[0][0] === "t1_shoes" && drop.after.bag[0][1] === false, drop);
    const off = await V(() => {
      const w = window.__starwishPlay.world;
      const r = w.equipCmd("takeOff", "weapon");
      const t1 = w.info().equip.tuning;
      const uid = w.info().equip.bag.find((b) => b.slot === "weapon").uid;
      const r2 = w.equipCmd("wear", uid);
      return { r, t1, r2, t2: w.info().equip.tuning };
    });
    run.results.takeOff = { ...off, bareDamage: Math.max(1, Math.round((20 * bare.attack) / 100)) };
    check("原野：脫下武器 → 每下傷害回到等級基礎；再穿上 → 恢復", off.r?.ok && off.t1.attackDamage === Math.max(1, Math.round((20 * bare.attack) / 100)) && off.r2?.ok && off.t2.attackDamage === dmgExpect, run.results.takeOff);
    await shot("04_field");

    // ---------- 8b. Stage 9.4b-2：命中／暴擊／格擋（單機）。機率＝基礎值＋身上裝備的詞條；用測試掛鉤固定判定結果，逐一檢查未命中、暴擊、一般命中、格擋 ----------
    const cb = await V(async () => {
      const api = window.__starwishPlay;
      const w = api.world;
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const c0 = w.combat(null);
      const pick = api
        .info()
        .monsters.filter((m) => m.hp > 0)
        .sort((a, b) => Math.hypot(a.x - api.info().pos[0], a.z - api.info().pos[2]) - Math.hypot(b.x - api.info().pos[0], b.z - api.info().pos[2]))[0];
      if (!pick) return { error: "沒有怪物", c0 };
      const mon = () => api.info().monsters.find((m) => m.id === pick.id);
      api.setMonsterHp?.(pick.id, pick.maxHp ?? pick.hp);
      // 打一下：一直按攻擊，直到「命中次數」或「判定落空次數」增加（CI 很慢 → 用實際時間上限 150 秒）
      const strike = async (force) => {
        const before = w.combat(force);
        const hp0 = mon()?.hp ?? -1;
        const t0 = performance.now();
        let cur = before;
        while (performance.now() - t0 < 150000) {
          const m = mon();
          const i = api.info();
          if (!m || m.hp <= 0) break;
          w.setHp(i.maxHp);
          if (Math.hypot(m.x - i.pos[0], m.z - i.pos[2]) > 2.0) api.teleport(m.x + 1.0, m.z);
          api.lockTarget(m.id);
          api.press("attack");
          await sleep(150);
          cur = w.combat();
          if (cur.hits > before.hits || cur.misses > before.misses) break;
        }
        const hp1 = mon()?.hp ?? -1;
        return { force, hpDrop: hp0 - hp1, hits: cur.hits - before.hits, misses: cur.misses - before.misses, crits: cur.crits - before.crits, missText: (cur.texts.miss ?? 0) - (before.texts.miss ?? 0), ms: Math.round(performance.now() - t0) };
      };
      const miss = await strike("miss");
      const crit = await strike("crit");
      const hit = await strike("hit");
      // 格擋：怪物已經被打過（會反擊）；固定成格擋 → 玩家不扣血、有「格擋」文字、受擊次數不增加
      const b0 = w.combat("block");
      w.setHp(api.info().maxHp);
      await sleep(100);
      const hpB0 = api.info().hp;
      const t0 = performance.now();
      let b1 = b0;
      while (performance.now() - t0 < 240000) {
        const m = mon();
        const i = api.info();
        if (!m || m.hp <= 0) break;
        if (Math.hypot(m.x - i.pos[0], m.z - i.pos[2]) > 2.0) api.teleport(m.x + 1.0, m.z);
        // 繼續打（固定成格擋時玩家的攻擊照一般命中算），怪物才會一直反擊；血量太低就補回去，不讓牠倒下
        if (m.hp < (m.maxHp ?? 240) * 0.5) api.setMonsterHp?.(m.id, m.maxHp ?? 240);
        api.lockTarget(m.id);
        api.press("attack");
        await sleep(200);
        b1 = w.combat();
        if (b1.blocks > b0.blocks) break;
      }
      const hpB1 = api.info().hp;
      // Stage 9.5（2026-12-26）：技能扣魔力。趁這隻怪物還在戰鬥中做（打完之後由下面的收尾把牠打倒，不另外惹一隻）。
      // 只有男性（Chromium 這一組）有技能動作；女性記成 skipped。這一段出錯不影響前後的檢查（自己記錄 error）
      let mpCast = { skipped: "這個角色沒有技能（技能只接在男性 n75）" };
      try {
        if (api.skillState().enabled && typeof w.mana === "function") {
          const ready = async (fn, ms) => {
            const t = performance.now();
            let r = fn();
            while (!r.ok && ["attack", "busy", "cooldown"].includes(r.reason) && performance.now() - t < ms) {
              w.setHp(api.info().maxHp);
              await sleep(150);
              r = fn();
            }
            return r;
          };
          const m = mon();
          api.setMonsterHp?.(pick.id, m?.maxHp ?? 240);
          w.setHp(api.info().maxHp);
          const i = api.info();
          if (m && Math.hypot(m.x - i.pos[0], m.z - i.pos[2]) > 2.0) api.teleport(m.x + 1.0, m.z);
          api.lockTarget(pick.id);
          const a = w.mana();
          const st0 = api.skillState();
          // 每次嘗試前都設成 20：施放成功的那一刻魔力剛好是 20（等待普通攻擊收招的時候會自然回復）
          const r1 = await ready(() => (w.setMp(20), api.skill("triple_slash")), 60000);
          const b = w.mana();
          const tBusy = performance.now();
          while (api.skillState().busy && performance.now() - tBusy < 120000) {
            w.setHp(api.info().maxHp);
            await sleep(150);
          }
          // 魔力不足：設成 1（所有技能都放不出來）；目標還鎖著、在範圍內
          api.setMonsterHp?.(pick.id, mon()?.maxHp ?? 240);
          const i2 = api.info();
          const m2 = mon();
          if (m2 && Math.hypot(m2.x - i2.pos[0], m2.z - i2.pos[2]) > 2.0) api.teleport(m2.x + 1.0, m2.z);
          api.lockTarget(pick.id);
          w.setMp(1);
          const st1 = api.skillState();
          const c = w.mana();
          const r2 = await ready(() => (w.setMp(1), api.skill("triple_slash")), 60000);
          const toast = document.querySelector(".hud-toast")?.textContent ?? null;
          const st2 = api.skillState();
          const d = w.mana();
          // 技能鍵每 4 格更新一次：等到變灰（最多 30 秒）
          const tBar = performance.now();
          let bar = w.mana().skillBar;
          while (!bar.every((x) => x.noMp) && performance.now() - tBar < 30000) {
            w.setMp(1);
            w.setHp(api.info().maxHp);
            await sleep(200);
            bar = w.mana().skillBar;
          }
          const dim = [...document.querySelectorAll(".sw-skillbar button")].map((e) => ({ id: e.dataset.skill, nomp: e.dataset.nomp, opacity: e.style.opacity, filter: e.style.filter }));
          // 補到剛好夠最便宜的（魔法彈 2）：只有它恢復
          w.setMp(3);
          const tBar2 = performance.now();
          let bar2 = w.mana().skillBar;
          while (bar2.find((x) => x.id === "staff_cast")?.noMp && performance.now() - tBar2 < 30000) {
            w.setMp(3);
            w.setHp(api.info().maxHp);
            await sleep(200);
            bar2 = w.mana().skillBar;
          }
          // UI 研究 H1：冷卻秒數。蓄力爆發（打同一隻鎖定的怪，不會惹到別隻；冷卻 4 秒）：施放後技能鍵中間出現 4～1 的數字，冷卻結束後消失
          api.setMonsterHp?.(pick.id, mon()?.maxHp ?? 240);
          api.lockTarget(pick.id);
          const rW = await ready(() => (w.setMp(20), w.setHp(api.info().maxHp), api.skill("charge_burst")), 60000);
          const seen = [];
          const tW = performance.now();
          let cleared = false;
          while (performance.now() - tW < 120000) {
            const x = w.mana().skillBar.find((q) => q.id === "charge_burst");
            w.setHp(api.info().maxHp);
            if (x.cdText && seen.at(-1) !== x.cdText) seen.push(x.cdText);
            if (seen.length && !x.cdText && x.left < 1) { cleared = true; break; }
            if (!seen.length && x.left <= 0 && performance.now() - tW > 30000) break;
            await sleep(100);
          }
          const others = w.mana().skillBar.filter((q) => q.id !== "charge_burst" && q.cdText).map((q) => q.id);
          const cdNum = { rW, seen, cleared, others };
          mpCast = { cdNum, marks: bar.map((x) => x.mpMark), marks2: bar2.map((x) => ({ id: x.id, noMp: x.noMp, mpMark: x.mpMark })), r1, before: { mp: 20, spent: a.spent }, after: { mp: b.mp, spent: b.spent }, casts: [st0.stats.casts, st1.stats.casts, st2.stats.casts], r2, toast, mpNoCast: [c.mp, d.mp], spentNoCast: [c.spent, d.spent], cdAfterReject: st2.cooldowns.triple_slash, busyAfterReject: st2.busy, rejected: st2.stats.rejected, bar, dim, bar2 };
        }
      } catch (err) {
        mpCast = { error: String(err?.stack ?? err) };
      }
      // 收尾（2026-12-24，run 51527575950 的第一次結果：這一段把怪物打成會反擊，接下來的「坐下」檢查就被牠一直打——
      // WebKit 坐不下去、Chromium 角色被打倒回村）：把這隻怪物打倒，再等遊戲時間過 4 秒（戰鬥後 3 秒內不能坐），讓後面的檢查從沒有戰鬥的狀態開始
      api.setMonsterHp?.(pick.id, 1);
      const finish = await strike("hit");
      const end = w.combat(null);
      const g0 = api.info().gameTime;
      const tCalm = performance.now();
      let calm = { hurt: api.info().combatFx?.hurt ?? 0, at: g0 };
      while (performance.now() - tCalm < 240000) {
        await sleep(250);
        const i = api.info();
        const h = i.combatFx?.hurt ?? 0;
        if (h !== calm.hurt) calm = { hurt: h, at: i.gameTime };
        if (i.gameTime - Math.max(calm.at, g0) >= 4) break;
      }
      w.setHp(api.info().maxHp);
      const after = { killed: (mon()?.hp ?? 0) <= 0 || mon()?.state === "death" || mon()?.state === "respawn", finish, calmGameSeconds: +(api.info().gameTime - Math.max(calm.at, g0)).toFixed(1), waitMs: Math.round(performance.now() - tCalm) };
      return { c0, miss, crit, hit, after, mpCast, block: { blocks: b1.blocks - b0.blocks, hitsTaken: b1.hitsTaken - b0.hitsTaken, blockText: (b1.texts.block ?? 0) - (b0.texts.block ?? 0), hp: [hpB0, hpB1], ms: Math.round(performance.now() - t0) }, forcedAfter: end.forced, monster: pick.id };
    });
    // 預期的機率：基礎 95%／10%／0%＋身上裝備的詞條（從裝備說明文字讀）
    const wornTexts = f0.worn.filter((x) => x.item).map((x) => x.item.text);
    const ptsOf = (label) => wornTexts.reduce((t, x) => t + Number(x.match(new RegExp(`${label} \\+(\\d+)%`))?.[1] ?? 0), 0);
    const rateExpect = { hit: Math.min(1, 0.95 + ptsOf("命中率") / 100), crit: Math.min(0.5, 0.1 + ptsOf("暴擊率") / 100), block: Math.min(0.5, ptsOf("格擋率") / 100) };
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    run.results.combatRolls = { ...cb, rateExpect, wornTexts };
    check("9.4b-2 機率：命中／暴擊／格擋＝基礎 95%／10%／0%＋身上裝備的詞條", !!cb.c0?.rates && near(cb.c0.rates.hit, rateExpect.hit) && near(cb.c0.rates.crit, rateExpect.crit) && near(cb.c0.rates.block, rateExpect.block) && cb.c0.critDamage === Math.max(1, Math.round(cb.c0.attackDamage * 1.5)), { rates: cb.c0?.rates, rateExpect, text: cb.c0?.text });
    check("9.4b-2 未命中：怪物不扣血、不算命中、顯示「未命中」", !cb.error && cb.miss.misses === 1 && cb.miss.hits === 0 && cb.miss.hpDrop === 0 && cb.miss.missText >= 1, cb.miss);
    check("9.4b-2 暴擊：怪物扣的血＝每下傷害 × 1.5（四捨五入）", !cb.error && cb.crit.hits === 1 && cb.crit.crits === 1 && cb.crit.hpDrop === cb.c0.critDamage, { ...cb.crit, critDamage: cb.c0?.critDamage });
    check("9.4b-2 一般命中：怪物扣的血＝每下傷害（沒有暴擊）", !cb.error && cb.hit.hits === 1 && cb.hit.crits === 0 && cb.hit.hpDrop === cb.c0.attackDamage, { ...cb.hit, attackDamage: cb.c0?.attackDamage });
    check("9.4b-2 格擋：怪物打到時不扣血、不算受擊、顯示「格擋」；測試結束後恢復照機率判定", !cb.error && cb.block.blocks >= 1 && cb.block.hitsTaken === 0 && cb.block.hp[1] === cb.block.hp[0] && cb.block.blockText >= 1 && cb.forcedAfter === null, cb.block);
    check("9.4b-2 收尾：打倒這隻怪物、遊戲時間 4 秒內沒有再受傷（後面的坐下檢查從沒有戰鬥的狀態開始）", !cb.error && cb.after?.killed === true && cb.after.calmGameSeconds >= 4, cb.after);
    await shot("04b_field_combat");

    // ---------- 8c. Stage 9.5：技能扣魔力（男性）、魔力不足、自然回復（遊戲時間每秒 2）、MP 條 ----------
    const mc = cb.mpCast ?? { error: "沒有結果" };
    run.results.mpCast = mc;
    if (mc.skipped) run.results.mpCastSkipped = mc.skipped;
    else {
      check("9.5 施放技能扣魔力：三連斬扣 6（只扣一次）、施放次數 +1", !mc.error && mc.r1?.ok === true && mc.after.spent - mc.before.spent === 6 && mc.after.mp === 14 && mc.casts[1] - mc.casts[0] === 1, { error: mc.error, r1: mc.r1, before: mc.before, after: mc.after, casts: mc.casts });
      check("9.5 魔力不足：技能不施放（no_mp）、不扣魔力、不進入冷卻、提示「魔力不足」", !mc.error && mc.r2?.ok === false && mc.r2.reason === "no_mp" && mc.casts[2] === mc.casts[1] && mc.spentNoCast[1] === mc.spentNoCast[0] && mc.cdAfterReject === 0 && mc.busyAfterReject === false && /魔力不足/.test(mc.toast ?? ""), { error: mc.error, r2: mc.r2, casts: mc.casts, spent: mc.spentNoCast, mp: mc.mpNoCast, cd: mc.cdAfterReject, toast: mc.toast, rejected: mc.rejected });
      check("9.5 技能鍵：魔力 1 時六個都變灰；補到 3 時只有魔法彈（消耗 2）恢復", !mc.error && mc.bar?.length === 6 && mc.bar.every((x) => x.noMp) && mc.dim.every((x) => x.nomp === "1" && x.filter.includes("grayscale")) && mc.bar2.every((x) => x.noMp === x.cost > 3) && mc.bar2.filter((x) => !x.noMp).map((x) => x.id).join() === "staff_cast", { error: mc.error, bar: mc.bar, dim: mc.dim, bar2: mc.bar2 });
    }
    if (!mc.skipped) {
      check("UI：魔力不足的技能鍵有藍色水滴記號（六個都有）；補到 3 之後只有還不夠的才有", !mc.error && mc.marks?.length === 6 && mc.marks.every((x) => x === true) && mc.marks2?.every((x) => x.mpMark === x.noMp) && mc.marks2.some((x) => !x.mpMark), { error: mc.error, marks: mc.marks, marks2: mc.marks2 });
      check("UI：技能冷卻顯示剩餘秒數（蓄力爆發 4 秒：出現 4～1 的數字而且只會變小，結束後消失；其他技能鍵沒有數字）", !mc.error && mc.cdNum?.rW?.ok === true && mc.cdNum.seen.length >= 1 && mc.cdNum.seen.every((x, k, a) => ["4", "3", "2", "1"].includes(x) && (k === 0 || Number(x) < Number(a[k - 1]))) && mc.cdNum.cleared === true && mc.cdNum.others.length === 0, { error: mc.error, cdNum: mc.cdNum });
    }
    const regen = await V(async () => {
      const w = window.__starwishPlay.world;
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      w.setMp(1);
      await sleep(300);
      const a = w.mana();
      const t0 = performance.now();
      let b = a;
      // CI 的遊戲時鐘比真實時間慢 → 等魔力真的多 5 點（遊戲時間約 2.5 秒），最多等 240 秒
      while (b.mp < a.mp + 5 && performance.now() - t0 < 240000) {
        await sleep(250);
        b = w.mana();
      }
      const pick = (m) => ({ mp: m.mp, maxMp: m.maxMp, saved: m.saved, regen: m.regen, restRegen: m.restRegen, barText: m.barText, gameTime: m.gameTime, active: m.active });
      return { level: w.info().level, a: pick(a), b: pick(b), rate: (b.mp - a.mp) / Math.max(1e-6, b.gameTime - a.gameTime), ms: Math.round(performance.now() - t0) };
    });
    run.results.mpRegen = regen;
    const barNow = /^(\d+)\/(\d+)$/.exec(regen.b.barText ?? "");
    check("9.5 魔力自然回復：遊戲時間每秒 2（沒有坐下加成）；上限＝40＋5×(等級−1)", regen.a.active === true && regen.b.mp >= regen.a.mp + 5 && regen.rate > 1.6 && regen.rate < 2.4 && regen.b.restRegen === regen.a.restRegen && regen.b.maxMp === 40 + 5 * (regen.level - 1), regen);
    check("9.5 MP 條顯示目前的魔力（無條件捨去）與上限", !!barNow && Number(barNow[2]) === regen.b.maxMp && Number(barNow[1]) <= Math.floor(regen.b.mp) + 1 && Number(barNow[1]) >= Math.floor(regen.b.mp) - 1, { barText: regen.b.barText, mp: regen.b.mp });

    // ---------- 8b. Stage 9.5 第 4 段：魔力藥水（單機；一顆藥水鍵：生命是滿的、魔力不滿 → 喝魔力藥水）----------
    const mpot = await V(() => {
      const w = window.__starwishPlay.world;
      const toast = () => document.querySelector(".hud-toast")?.textContent ?? null;
      const p0 = w.potions();
      const hp0 = p0.maxHp;
      w.setHp(hp0);
      const gave = w.givePotion("mp_potion_s", 2);
      const maxMp = w.mana().maxMp;
      w.setMp(maxMp);
      const full = w.usePotion();
      const fullToast = toast();
      w.setMp(2);
      const use = w.usePotion();
      const useToast = toast();
      const m1 = w.mana();
      const p1 = w.potions();
      w.setMp(2);
      const again = w.usePotion();
      const m2 = w.mana();
      const p2 = w.potions();
      return { gave, hp0, maxMp, bag0: p0.bag, cd0: p0.cooldownLeft, full, fullToast, use, useToast, mp1: m1.mp, barText: m1.barText, hp1: p1.hp, bag1: p1.bag, cd1: p1.cooldownLeft, btn1: p1.buttonCount, again, mp2: m2.mp, bag2: p2.bag };
    });
    run.results.manaPotion = mpot;
    if (!(mpot.cd0 <= 0)) run.results.manaPotionSkipped = `開始時藥水還在冷卻（${mpot.cd0} 秒）→ 魔力藥水沒有驗證`;
    else {
      check("9.5 魔力藥水：魔力已滿不能用（不扣瓶、提示「魔力已滿」）", mpot.gave === true && mpot.full.ok === false && mpot.full.reason === "mp_full" && /魔力已滿/.test(mpot.fullToast ?? ""), { gave: mpot.gave, full: mpot.full, toast: mpot.fullToast });
      check("9.5 魔力藥水：生命是滿的、魔力 2 → 藥水鍵喝小魔力藥水：魔力 +30、生命不變、剩 1 瓶、進入 20 秒冷卻、提示「魔力 +30」", mpot.use.ok === true && mpot.use.item === "mp_potion_s" && mpot.use.restored === 30 && mpot.use.healed === 0 && mpot.mp1 >= 32 && mpot.mp1 < 33 && mpot.hp1 === mpot.hp0 && mpot.bag1?.mp_potion_s === 1 && mpot.cd1 > 18 && mpot.cd1 <= 20 && /魔力 \+30/.test(mpot.useToast ?? ""), mpot);
      check("9.5 魔力藥水：冷卻中再按不能用（不扣瓶、不補魔力）", mpot.again.ok === false && mpot.again.reason === "cooldown" && mpot.mp2 >= 2 && mpot.mp2 < 3 && mpot.bag2?.mp_potion_s === 1, { again: mpot.again, mp2: mpot.mp2, bag2: mpot.bag2 });
    }

    // ---------- 9. 坐下休息：按鈕、坐姿、回血、站起來；回到村莊也可以坐 ----------
    const stand = await V(() => (window.__starwishPlay.world.setHp(50), window.__starwishPlay.world.rest()));
    const layout = await V(() => {
      const b = document.querySelector(".skill-3").getBoundingClientRect();
      const others = [...document.querySelectorAll(".skill-btn, .sw-skillbar button")].filter((e) => !e.classList.contains("skill-3")).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
      return { size: [b.width, b.height], inside: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, overlaps: others.filter((r) => !(r.right <= b.left || b.right <= r.left || r.bottom <= b.top || b.bottom <= r.top)).length };
    });
    // Stage 9.5：坐下之前把魔力設成 0，看坐下加成
    const manaSit0 = await V(() => (window.__starwishPlay.world.setMp(0), window.__starwishPlay.world.mana()));
    await page.click(".skill-3");
    await page.waitForFunction(() => window.__starwishPlay.world.rest().weight >= 1, null, { timeout: 60000 }).catch(() => {});
    await wait(500);
    const seated = await V(() => window.__starwishPlay.world.rest());
    await shot("05_field_sit");
    // 2026-12-27（使用者要求）：坐好之後臀部和腳不動，上半身照常有待機的呼吸。
    // 坐好之後取樣（遊戲時間過 3 秒或實際時間 90 秒）：臀部、兩隻腳在角色座標裡的位置，以及頭的高度
    const still = await V(async () => {
      const w = window.__starwishPlay.world;
      const first = w.rest();
      if (!first.lower) return { error: "沒有坐姿資料", first };
      const span = (list) => Math.max(...[0, 1, 2].map((k) => Math.max(...list.map((p) => p[k])) - Math.min(...list.map((p) => p[k]))));
      const hips = [];
      const feet = [[], []];
      const head = [];
      let locked = true;
      const t0 = performance.now();
      while (performance.now() - t0 < 90000) {
        const r = w.rest();
        if (!r.lower || r.weight < 1) return { error: "取樣途中站起來了", weight: r.weight };
        locked = locked && r.lower.locked;
        hips.push(r.lower.hips);
        r.lower.feet.forEach((f, i) => feet[i]?.push(f));
        head.push(r.headY);
        if (r.gameTime - first.gameTime >= 3 && hips.length >= 12) break;
        await new Promise((ok) => setTimeout(ok, 100));
      }
      return { locked, samples: hips.length, gameSeconds: +(w.rest().gameTime - first.gameTime).toFixed(2), hipsMoveMm: +(span(hips) * 1000).toFixed(3), feetMoveMm: feet.map((f) => +(span(f) * 1000).toFixed(3)), headMoveMm: +((Math.max(...head) - Math.min(...head)) * 1000).toFixed(3), hips: hips[0], feet: feet.map((f) => f[0]) };
    });
    run.results.sitStill = still;
    check("坐好之後臀部和兩隻腳不動（遊戲時間 3 秒內，角色座標裡的位置變化都小於 0.1 mm）", !still.error && still.locked === true && still.samples >= 12 && still.gameSeconds >= 3 && still.hipsMoveMm < 0.1 && still.feetMoveMm.length === 2 && still.feetMoveMm.every((x) => x < 0.1), still);
    check("坐好之後上半身還有待機的動作（呼吸）：頭的高度有變化", !still.error && still.headMoveMm > 0.2, still);
    await page.waitForFunction(() => window.__starwishPlay.world.rest().healed >= 10, null, { timeout: 120000 }).catch(() => {});
    const healed = await V(() => window.__starwishPlay.world.rest());
    const manaSit1 = await V(() => window.__starwishPlay.world.mana());
    run.results.mpRest = { before: { mp: manaSit0.mp, restRegen: manaSit0.restRegen }, after: { mp: manaSit1.mp, restRegen: manaSit1.restRegen, resting: manaSit1.resting, maxMp: manaSit1.maxMp } };
    check("9.5 坐下休息：開始回復之後魔力另外多回（每秒上限的 3%）", manaSit1.resting === true && manaSit1.restRegen > manaSit0.restRegen && manaSit1.mp > manaSit0.mp, run.results.mpRest);
    await page.click(".skill-3");
    await page.waitForFunction(() => window.__starwishPlay.world.rest().weight <= 0, null, { timeout: 60000 }).catch(() => {});
    await wait(500);
    const up2 = await V(() => window.__starwishPlay.world.rest());
    run.results.rest = { stand, layout, seated, healed, up2 };
    check("坐下鍵：直向在畫面內、至少 44 px、不和其他技能鍵重疊；平常顯示「坐下」", layout.inside && layout.overlaps === 0 && layout.size[0] >= 44 && layout.size[1] >= 44 && stand.button === "坐下", layout);
    check("原野坐下：角色真的坐低（頭頂降低超過 0.1 m）、按鈕變成「站起」", seated.sitting && seated.weight >= 1 && stand.headY - seated.headY > 0.1 && seated.button === "站起", { stand, seated });
    check("原野坐下：生命自然回復（實際增加量＝累計回復量）", healed.healed >= 10 && healed.hp === stand.hp + healed.healed, healed);
    check("再按一次站起來：姿勢還原、按鈕還原", up2.sitting === false && up2.weight === 0 && Math.abs(up2.headY - stand.headY) < 0.08 && up2.button === "坐下", up2);
    await V(() => window.__starwishPlay.world.setHp(60));
    // Stage 9.5：帶著沒滿的魔力回村（存檔 → 換頁 → 村莊讀到同一個值，之後在村莊繼續回復）
    const manaLeave = await V(() => (window.__starwishPlay.world.setMp(5), window.__starwishPlay.world.mana().mp));
    const nav2 = page.waitForNavigation({ timeout: 120000 }).catch(() => null);
    await V(() => window.__starwishPlay.world.toVillage());
    await nav2;
    await waitVillage();
    const v0 = await V(() => window.__starwishWorld.info().hp);
    const vm0 = await V(() => window.__starwishWorld.info().mana);
    // 村莊讀到的值＝目前的魔力 − 這個頁面到現在回復的量
    const vmLoaded = vm0 ? vm0.mp - vm0.regen : null;
    await page.click(".skill-3");
    await page.waitForFunction(() => window.__starwishWorld.info().rest.healed >= 10, null, { timeout: 180000 }).catch(() => {});
    const v1 = await V(() => ({ hp: window.__starwishWorld.info().hp, rest: window.__starwishWorld.info().rest }));
    await shot("06_village_sit");
    await V(() => window.__starwishWorld.setMove(0, 1));
    await page.waitForFunction(() => window.__starwishWorld.info().rest.sitting === false, null, { timeout: 30000 }).catch(() => {});
    await V(() => window.__starwishWorld.setMove(0, 0));
    const v2 = await V(() => window.__starwishWorld.info().rest);
    run.results.restVillage = { v0, v1, v2 };
    const vm1 = await V(() => window.__starwishWorld.info().mana);
    run.results.mpVillage = { manaLeave, vm0, vmLoaded, vm1 };
    check("9.5 換地圖保留魔力：回村時讀到的值＝離開原野時的值（容許離開前幾格的回復 3 點）", vm0?.active === true && vmLoaded !== null && vmLoaded >= manaLeave - 0.01 && vmLoaded <= manaLeave + 3, { manaLeave, vmLoaded, vm0 });
    check("9.5 星芽村：魔力也會自然回復，坐下時另外多回", !!vm1 && vm1.regen > vm0.regen && vm1.restRegen > 0, { vm0, vm1 });
    check("星芽村坐下：生命回復；移動就站起來", v1.rest.sitting && v1.rest.healed >= 10 && v1.hp > v0 && v2.sitting === false, run.results.restVillage);

    // ---------- 9. Stage 9.6 任務（單機；2026-12-27）----------
    // 角色在星芽村。主線 m01「和商會掌櫃說話」→ 選單「任務」分頁領取（真的按視窗上的按鈕）→ 重新整理後還在 → 到原野打倒 1 隻星露啵啵算 m02 的進度。
    // 放在最後：領到的藥水與經驗不影響前面各步驟的數字。
    {
      const saveNow = () => V((k) => { const v = JSON.parse(localStorage.getItem(k) ?? "null"); return v ? { level: v.character.level, exp: v.character.exp, potions: v.consumables?.hp_potion_s ?? 0, quests: v.quests ?? null, gold: v.wallet?.balance ?? null } : null; }, "starwish.stage7.save.v1");
      const totalExp = (x) => EXP_TABLE.slice(0, x.level - 1).reduce((a, b) => a + b, 0) + x.exp;
      const q0 = await V(() => window.__starwishWorld.quests());
      check("9.6 任務：新角色有主線「星願商會的招呼」（進行中、還不能領；商會掌櫃是要找的 NPC）；選單有「任務」分頁", q0?.enabled === true && q0.active.length === 1 && q0.active[0].id === "m01" && q0.active[0].claimable === false && q0.done === 0 && q0.total === 17 && q0.marks.includes("guild") && (await page.$('.wp [data-tab="quest"]')) !== null, q0);
      // Stage 9.6 第 3 段（2026-12-27）：HUD 任務追蹤、NPC 頭上的「！」、完成橫幅
      const hudRects = () => V(() => {
        const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
        const tr = document.querySelector(".hud-quest");
        const tb = tr?.getBoundingClientRect();
        const top = tb ? document.elementFromPoint(tb.left + tb.width / 2, tb.top + tb.height / 2) : null;
        return { status: r(".hud-status"), joy: r(".hud-joystick-zone"), menu: r(".map-toggle"), sys: r(".hud-system"), toast: r(".hud-toast"), vw: innerWidth, vh: innerHeight, trackerOnTop: !!top && !!tr && (top === tr || tr.contains(top)), hScroll: document.documentElement.scrollWidth - innerWidth };
      });
      const hitR = (a, b) => !!a && !!b && a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
      const qhud = () => V(() => window.__starwishWorld.questHud());
      const h0 = await qhud();
      const lay0 = await hudRects();
      await shot("09a_quest_tracker");
      check(
        "9.6 HUD 任務追蹤（直向 393×852）：左上狀態列正下方顯示〔主線〕星願商會的招呼／和商會掌櫃說話；同寬、至少 44 px 高、沒有被蓋住、不壓到搖桿區與選單鍵、沒有橫向捲動",
        h0?.shown === true && h0.quest === "m01" && h0.title === "〔主線〕星願商會的招呼" && h0.text === "和商會掌櫃說話" && h0.claimable === false && h0.banner.show === false && !!lay0.status && h0.rect[0] === lay0.status[0] && Math.abs(h0.rect[2] - lay0.status[2]) <= 1 && h0.rect[1] >= lay0.status[1] + lay0.status[3] + 4 && h0.rect[1] <= lay0.status[1] + lay0.status[3] + 10 && h0.rect[3] >= 44 && lay0.trackerOnTop && !hitR(h0.rect, lay0.joy) && !hitR(h0.rect, lay0.menu) && lay0.hScroll <= 0,
        { h0, lay0 },
      );
      // 走到商會掌櫃旁邊 → 互動按鈕 → 商會視窗（這一下就是「說話」）
      await V(([x, z, yaw]) => window.__starwishWorld.teleport(x + Math.sin(yaw) * 2, z + Math.cos(yaw) * 2, yaw + Math.PI), [guildSpot.x, guildSpot.z, guildSpot.yaw]);
      await page.waitForFunction(() => window.__starwishWorld.info().interact?.target === "npc:guild", null, { timeout: 30000 }).catch(() => {});
      // NPC 記號：站在掌櫃前面 2 m、面向他 → 「！」在畫面內（位置是 3D 站位換算的畫面座標；最多等 10 秒讓鏡頭轉過來）
      await page.waitForFunction(() => window.__starwishWorld.questHud()?.marks?.some((m) => m.id === "guild" && m.visible), null, { timeout: 10000 }).catch(() => {});
      const hMark = await qhud();
      const mk = hMark?.marks?.find((m) => m.id === "guild") ?? null;
      await shot("09a_quest_mark");
      check("9.6 NPC 記號：要找的商會掌櫃頭上有「！」（只有他一個），中心在畫面內", hMark?.marks?.length === 1 && !!mk && mk.visible === true && mk.rect[0] + mk.rect[2] / 2 >= 0 && mk.rect[1] + mk.rect[3] / 2 >= 0 && mk.rect[0] + mk.rect[2] / 2 <= lay0.vw && mk.rect[1] + mk.rect[3] / 2 <= lay0.vh, { marks: hMark?.marks, vw: lay0.vw, vh: lay0.vh });
      const qTarget = await V(() => window.__starwishWorld.info().interact?.target);
      // 2026-12-27（run 52096335072 webkit／webkit-male，第一次結果保留在 QA_REPORT 第 12 輪 I）：這一下按了之後沒有開始對話，
      // 原本的寫法把點擊的錯誤吃掉了、也沒有記錄按鈕收到什麼 → 現在記下按鈕收到的事件（順序、時間、目標）、點擊花了多久與錯誤訊息。判定沒有改。
      await V(() => {
        const b = document.querySelector(".vi-btn");
        const rec = (window.__e2eViBtn = { events: [], t0: performance.now(), hidden: b ? b.hidden : null, text: b?.textContent ?? null });
        if (b) for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) b.addEventListener(t, (e) => rec.events.push([t, Math.round(performance.now() - rec.t0), e.target === b ? "button" : (e.target?.nodeName ?? "?")]), true);
      });
      const tVi = Date.now();
      const viErr = await page.click(".vi-btn").then(() => null, (e) => String(e).slice(0, 800));
      const viMs = Date.now() - tVi;
      await wait(400);
      const viRec = await V(() => window.__e2eViBtn ?? null);
      run.results.questTalkClick = { viErr, viMs, viRec };
      // 商會視窗要真的關掉（開著的時候會蓋住選單鍵）
      let gOpen = true;
      for (let k = 0; k < 10 && gOpen; k++) {
        gOpen = (await V(() => window.__starwishWorld.guild("close")))?.open !== false;
        if (gOpen) await wait(300);
      }
      // 完成橫幅（先看這個：橫幅 8 秒後會自己收起）：商會視窗開著的時候不出現，關掉之後才出現；追蹤區變成「點一下領取獎勵」；「！」消失
      await page.waitForFunction(() => window.__starwishWorld.questHud()?.banner?.show === true, null, { timeout: 15000 }).catch(() => {});
      const h1 = await qhud();
      const lay1 = await hudRects();
      await shot("09a_quest_banner");
      check(
        "9.6 完成橫幅：商會視窗關掉後出現「任務完成　星願商會的招呼」＋獎勵；在畫面內、不壓到狀態列、任務追蹤、選單鍵、搖桿區；追蹤區變成「點一下領取獎勵」；NPC 記號消失",
        h1?.banner?.show === true && h1.banner.quest === "m01" && /任務完成/.test(h1.banner.text) && /星願商會的招呼/.test(h1.banner.text) && /小治療藥水 ×3/.test(h1.banner.text) && h1.banner.rect[0] >= 0 && h1.banner.rect[0] + h1.banner.rect[2] <= lay1.vw && !hitR(h1.banner.rect, lay1.status) && !hitR(h1.banner.rect, h1.rect) && !hitR(h1.banner.rect, lay1.menu) && !hitR(h1.banner.rect, lay1.joy) && h1.claimable === true && h1.text === "點一下領取獎勵" && h1.marks.length === 0 && h1.stats.banners === 1,
        { h1, lay1 },
      );
      const q1 = await V(() => window.__starwishWorld.quests());
      check("9.6 任務：和商會掌櫃互動 → 目標完成、可以領取獎勵", qTarget === "npc:guild" && q1.active[0]?.id === "m01" && q1.active[0].claimable === true && q1.active[0].objectives[0].done === true && q1.claimable === 1 && q1.marks.length === 0, { qTarget, q1, click: run.results.questTalkClick });
      const sv0 = await saveNow();
      await page.click(".map-toggle");
      await page.click('.wp.open [data-tab="quest"]');
      const ui0 = await V(() => {
        const card = document.querySelector('.wp.open [data-quest="m01"]');
        const b = document.querySelector('.wp.open [data-a="quest-claim:m01"]');
        const r = b?.getBoundingClientRect();
        return { text: card?.textContent ?? null, disabled: b?.disabled ?? null, size: r ? [Math.round(r.width), Math.round(r.height)] : null, inView: !!r && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, hScroll: document.documentElement.scrollWidth - innerWidth };
      });
      await shot("09_quest_panel");
      check("9.6 任務分頁（直向 393×852）：顯示任務名稱、目標、獎勵；領取鍵可以按、在畫面內、至少 40 px 高；沒有橫向捲動", !!ui0.text && /星願商會的招呼/.test(ui0.text) && /和商會掌櫃說話/.test(ui0.text) && /小治療藥水 ×3/.test(ui0.text) && ui0.disabled === false && ui0.inView && ui0.size[1] >= 40 && ui0.hScroll <= 0, ui0);
      await page.click('.wp.open [data-a="quest-claim:m01"]');
      await wait(300);
      const q2 = await V(() => window.__starwishWorld.quests());
      const sv1 = await saveNow();
      const ui1 = await V(() => ({ body: document.querySelector(".wp.open .wp-body")?.textContent ?? null, next: !!document.querySelector('.wp.open [data-quest="m02"]'), claim2: document.querySelector('.wp.open [data-a="quest-claim:m02"]')?.disabled ?? null }));
      check(
        "9.6 領取獎勵：小治療藥水 +3、經驗 +20（金幣不變）；m01 完成、接到 m02「第一場戰鬥」（星露啵啵 0/5，還不能領）；存檔已更新",
        q2.doneIds.join() === "m01" && q2.active.length === 1 && q2.active[0].id === "m02" && q2.active[0].objectives[0].now === 0 && q2.active[0].objectives[0].need === 5 && sv1.potions === sv0.potions + 3 && totalExp(sv1) === totalExp(sv0) + 20 && sv1.gold === sv0.gold && JSON.stringify(sv1.quests) === JSON.stringify({ active: { m02: [0] }, done: ["m01"] }) && /任務完成：星願商會的招呼/.test(ui1.body ?? "") && ui1.next === true && ui1.claim2 === true,
        { q2: { doneIds: q2.doneIds, active: q2.active }, sv0, sv1, ui1: { next: ui1.next, claim2: ui1.claim2 } },
      );
      await page.click(".wp.open .wp-x");
      await wait(300);
      const h2 = await qhud();
      check("9.6 在選單領掉之後：橫幅收起（不能再領一次）、追蹤區換成〔主線〕第一場戰鬥／星露啵啵 0/5", h2?.banner?.show === false && h2.quest === "m02" && h2.title === "〔主線〕第一場戰鬥" && /星露啵啵 0\/5/.test(h2.text) && h2.claimable === false && h2.stats.bannerClaims === 0 && h2.stats.trackerClaims === 0, h2);
      // 重新整理：任務狀態保留
      await page.goto(`${server.url}/?play=world&seed=21`, { waitUntil: "load" });
      await waitVillage();
      const q3 = await V(() => window.__starwishWorld.quests());
      check("9.6 重新整理：任務狀態保留（m01 已完成、m02 進行中），沒有重新接任務", q3?.doneIds.join() === "m01" && q3.active.length === 1 && q3.active[0].id === "m02" && q3.stats.accepted === 0, q3);
      // 到原野打倒 1 隻星露啵啵（固定命中；怪物生命先設成 1）→ m02 的進度 1/5，擊敗提示後面帶任務進度
      const navQ = page.waitForNavigation({ timeout: 120000 }).catch(() => null);
      await V(() => window.__starwishWorld.toField());
      await navQ;
      await waitField();
      const qk = await V(async () => {
        const api = window.__starwishPlay;
        const w = api.world;
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const before = w.quests();
        const here = () => api.info();
        const pick = here().monsters.filter((m) => m.kind === "star_dew_bobo" && m.hp > 0 && m.state !== "death").sort((a, b) => Math.hypot(a.x - here().pos[0], a.z - here().pos[2]) - Math.hypot(b.x - here().pos[0], b.z - here().pos[2]))[0];
        if (!pick) return { error: "附近沒有星露啵啵", before };
        // 2026-12-27（run 51994717561，第一次結果保留在 QA_REPORT）：原本每 120 ms 讀一次提示文字、等看到「擊敗」才停——
        // 角色站在掉落物旁邊，「擊敗…」那一則同一格就被「撿到…」蓋掉，一直讀不到 → 迴圈沒有停，怪物重生後又被打倒
        // （Chromium 5 隻、WebKit 2 隻；任務進度照實際打倒的數量增加，遊戲是對的）。
        // 改成：用 MutationObserver 記下每一則提示（被蓋掉的也記得到）；目標第一次倒下就停手。
        const toasts = [];
        const el = document.querySelector(".hud-toast");
        const obs = new MutationObserver((recs) => {
          for (const r of recs) for (const n of r.addedNodes) if (n.textContent) toasts.push(n.textContent);
        });
        if (el) obs.observe(el, { childList: true });
        const kills0 = here().kills ?? null;
        w.combat("hit");
        api.setMonsterHp?.(pick.id, 1);
        const t0 = performance.now();
        let dead = false;
        while (performance.now() - t0 < 150000 && !dead) {
          const m = here().monsters.find((x) => x.id === pick.id);
          if (!m || m.hp <= 0 || m.state === "death" || m.state === "dead") dead = true;
          else {
            const i = here();
            w.setHp(i.maxHp);
            if (Math.hypot(m.x - i.pos[0], m.z - i.pos[2]) > 2.0) api.teleport(m.x + 1.0, m.z);
            api.lockTarget(m.id);
            api.press("attack");
            await sleep(120);
          }
        }
        w.combat(null);
        // 擊敗與撿取的提示都是打倒的那一格之後幾格內出現；等 1.5 秒收齊
        await sleep(1500);
        obs.disconnect();
        return { dead, kind: pick.kind, before: { active: before?.active, stats: before?.stats }, after: w.quests(), toasts: toasts.slice(-8), kills: [kills0, here().kills ?? null], ms: Math.round(performance.now() - t0) };
      });
      run.results.questKill = qk;
      await shot("09b_quest_kill");
      check("9.6 打怪進度：打倒 1 隻星露啵啵 → m02 變成 1/5；擊敗的提示後面帶「任務 星露啵啵 1/5」", !qk.error && qk.dead === true && qk.before.active?.[0]?.id === "m02" && qk.before.active[0].objectives[0].now === 0 && qk.after.active[0]?.id === "m02" && qk.after.active[0].objectives[0].now === 1 && qk.after.active[0].claimable === false && qk.after.stats.progress === 1 && qk.toasts.some((t) => /擊敗星露啵啵/.test(t) && /任務 星露啵啵 1\/5/.test(t)), qk);
      // Stage 9.6 第 3 段：原野的任務追蹤（進度）→ 再打倒 4 隻 → 完成橫幅 → 真的點一下左上的追蹤區領獎
      const fhud = () => V(() => window.__starwishPlay.world.questHud());
      const hf1 = await fhud();
      check("9.6 HUD 任務追蹤（原野）：顯示〔主線〕第一場戰鬥／星露啵啵 1/5", hf1?.shown === true && hf1.quest === "m02" && hf1.title === "〔主線〕第一場戰鬥" && /星露啵啵 1\/5/.test(hf1.text) && hf1.claimable === false && hf1.banner.show === false, hf1);
      const qk4 = await V(async () => {
        const api = window.__starwishPlay;
        const w = api.world;
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const here = () => api.info();
        const alive = (m) => m && m.hp > 0 && m.state !== "death" && m.state !== "dead";
        w.combat("hit");
        const t0 = performance.now();
        let killed = 0;
        let dimSeen = false;
        // 一隻一隻打（先把生命設成 1；固定命中），打到任務的進度變成 5/5 就停——不多打
        while (performance.now() - t0 < 300000 && (w.quests()?.active?.[0]?.objectives?.[0]?.now ?? 5) < 5) {
          const i0 = here();
          const pick = i0.monsters.filter((m) => m.kind === "star_dew_bobo" && alive(m)).sort((a, b) => Math.hypot(a.x - i0.pos[0], a.z - i0.pos[2]) - Math.hypot(b.x - i0.pos[0], b.z - i0.pos[2]))[0];
          if (!pick) {
            await sleep(500);
            continue;
          }
          api.setMonsterHp?.(pick.id, 1);
          const t1 = performance.now();
          let dead = false;
          while (performance.now() - t1 < 60000 && !dead) {
            const m = here().monsters.find((x) => x.id === pick.id);
            if (!alive(m)) dead = true;
            else {
              const i = here();
              w.setHp(i.maxHp);
              if (Math.hypot(m.x - i.pos[0], m.z - i.pos[2]) > 2.0) api.teleport(m.x + 1.0, m.z);
              api.lockTarget(m.id);
              api.press("attack");
              await sleep(120);
              if (w.questHud()?.dim) dimSeen = true;
            }
          }
          if (dead) killed++;
          await sleep(150);
        }
        w.combat(null);
        return { killed, dimSeen, quests: w.quests(), ms: Math.round(performance.now() - t0) };
      });
      // 橫幅：選單沒有開 → 0.4 秒後出現（8 秒後自己收起，所以先看這個）
      await page.waitForFunction(() => window.__starwishPlay.world.questHud()?.banner?.show === true, null, { timeout: 15000 }).catch(() => {});
      const hf2 = await fhud();
      const layF = await hudRects();
      await shot("09c_quest_banner_field");
      run.results.questKill4 = { qk4, hf2, layF };
      run.results.questTapMs = null;
      check(
        "9.6 原野：再打倒 4 隻 → m02 5/5、可以領取；戰鬥中追蹤區變淡；完成橫幅出現（任務完成　第一場戰鬥＋經驗 40、金幣 30），不壓到狀態列、任務追蹤、選單鍵、搖桿區",
        qk4.killed === 4 && qk4.quests?.active?.[0]?.id === "m02" && qk4.quests.active[0].claimable === true && qk4.dimSeen === true && hf2?.claimable === true && hf2.text === "點一下領取獎勵" && hf2.banner.show === true && hf2.banner.quest === "m02" && /任務完成/.test(hf2.banner.text) && /第一場戰鬥/.test(hf2.banner.text) && /經驗 40、金幣 30/.test(hf2.banner.text) && hf2.banner.rect[0] >= 0 && hf2.banner.rect[0] + hf2.banner.rect[2] <= layF.vw && !hitR(hf2.banner.rect, layF.status) && !hitR(hf2.banner.rect, hf2.rect) && !hitR(hf2.banner.rect, layF.menu) && !hitR(hf2.banner.rect, layF.joy) && layF.trackerOnTop && !hitR(hf2.rect, layF.joy) && !hitR(hf2.rect, layF.menu),
        { qk4: { killed: qk4.killed, dimSeen: qk4.dimSeen, ms: qk4.ms, active: qk4.quests?.active }, hf2, layF },
      );
      // 金幣看金幣紀錄裡「任務獎勵」那一筆（地上的金幣會自己撿起來，餘額不能直接比）；經驗看遊戲裡目前的值（這段時間沒有打怪）
      const liveNow = () => V(() => { const i = window.__starwishPlay.world.info(); const v = JSON.parse(localStorage.getItem("starwish.stage7.save.v1") ?? "null"); return { level: i.level, exp: i.exp, questGold: (v?.wallet?.ledger ?? []).filter((e) => e.kind === "questReward" && e.ref === "m02").map((e) => e.amount), quests: v?.quests ?? null }; });
      const svF0 = await liveNow();
      // 提示文字與橫幅的變化在頁面裡記下來（CI 很慢時，等測試這邊讀到，提示可能已經被下一則「新任務」蓋掉、「已領取」也可能已經收起）
      await V(() => {
        const rec = (window.__e2eQuestTap = { toasts: [], claimedSeen: false });
        const t = document.querySelector(".hud-toast");
        if (t) new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) if (n.textContent) rec.toasts.push(n.textContent); }).observe(t, { childList: true });
        const b = document.querySelector(".hud-quest-banner");
        if (b) new MutationObserver(() => { if (b.classList.contains("claimed")) rec.claimedSeen = true; }).observe(b, { attributes: true, attributeFilter: ["class"] });
      });
      // 真的點追蹤區（不是呼叫測試指令）；被別的東西蓋住時 30 秒後放棄，下面的檢查會不合格。
      // 2026-12-27（run 52087927310 webkit 51/53，第一次結果保留在 QA_REPORT 第 12 輪 H）：原本自己設 5 秒，WebKit 那一組約 2 FPS，
      // Playwright 點擊前要等元件連續兩格位置不變、再確認點得到，5 秒不夠（同一支測試其他的點擊都是預設的 30 秒）。改回預設值，並記下花了多久與完整的訊息。
      const tTap = Date.now();
      const tapErr = await page.click(".hud-quest").then(() => null, (e) => String(e).slice(0, 1500));
      const tapMs = Date.now() - tTap;
      run.results.questTapMs = tapMs;
      await wait(500);
      const hf3 = await fhud();
      const qF = await V(() => window.__starwishPlay.world.quests());
      const svF1 = await liveNow();
      const tapRec = await V(() => window.__e2eQuestTap);
      const toastF = (tapRec?.toasts ?? []).join("｜");
      check(
        "9.6 點左上的任務追蹤領獎（原野）：金幣 +30、經驗 +40、只領一次；m02 完成、接到 m03「有備無患」；橫幅變成「已領取」；存檔已更新",
        tapErr === null && hf3?.stats?.trackerClaims === 1 && hf3.stats.bannerClaims === 0 && hf3.stats.claimFails === 0 && qF.doneIds.join() === "m01,m02" && qF.active.length === 1 && qF.active[0].id === "m03" && hf3.quest === "m03" && hf3.title === "〔主線〕有備無患" && hf3.claimable === false && tapRec?.claimedSeen === true && svF0.questGold.length === 0 && svF1.questGold.join() === "30" && totalExp(svF1) === totalExp(svF0) + 40 && JSON.stringify(svF1.quests?.done) === JSON.stringify(["m01", "m02"]) && /任務完成：第一場戰鬥/.test(toastF),
        { tapErr, tapMs, hf3, qF: { doneIds: qF.doneIds, active: qF.active }, svF0, svF1, tapRec },
      );
      // 再點一次：m03 還沒完成 → 打開選單的任務分頁（不會再領一次）
      const tTap2 = Date.now();
      const tapErr2 = await page.click(".hud-quest").then(() => null, (e) => String(e).slice(0, 1500));
      const tapMs2 = Date.now() - tTap2;
      await wait(400);
      const openTab = await V(() => ({ open: !!document.querySelector(".wp.open"), m03: !!document.querySelector('.wp.open [data-quest="m03"]'), done: window.__starwishPlay.world.quests().doneIds.length }));
      check("9.6 任務還沒完成時點追蹤區 → 打開選單的「任務」分頁（沒有重複領獎）", tapErr2 === null && openTab.open && openTab.m03 && openTab.done === 2, { tapErr2, tapMs2, openTab });
      await page.click(".wp.open .wp-x").catch(() => {});
      // ---------- 9b. Stage 9.6 E2E 補（2026-12-28 第 14 輪）：在遊戲裡點完成橫幅領獎、&hud=classic 在遊戲裡 ----------
      // 現在在原野、進行中的是 m03「有備無患」（在星願商會買 1 瓶藥水）。回星芽村 → 商會買 1 瓶小治療藥水（和按「購買」鍵同一條路）→
      // 關掉商會視窗 → 完成橫幅出現 → 1.5 秒後可以點 → 點橫幅 → 領到小魔力藥水 ×2、經驗 20，接到 m04。
      // 橫幅只顯示 8 秒、其中前 1.5 秒不能點；CI 的 WebKit 約 1～2 FPS，Playwright 的點擊要 0.8～6 秒（上面追蹤區的實測），從測試這邊點會趕不上。
      // → 在頁面裡等橫幅變成可以點的那一刻：先確認橫幅中心點最上層的元件就是橫幅（沒有被別的東西蓋住），再送出和手指按下相同的 pointerdown 事件
      //   （橫幅是在按下時處理的）。這驗證的是「可以點的時間、處理函式、領獎」；真正的觸控要等 iPhone 實機。
      {
        await page.click(".wp.open .wp-x").catch(() => {});
        const navB = page.waitForNavigation({ timeout: 120000 }).catch(() => null);
        await V(() => window.__starwishPlay.world.toVillage());
        await navB;
        await waitVillage();
        await page.waitForFunction(() => !!window.__starwishWorld.questHud?.(), null, { timeout: 60000 }).catch(() => {});
        const svB0 = await saveNow();
        const mpPot0 = await V((k) => JSON.parse(localStorage.getItem(k) ?? "null")?.consumables?.mp_potion_s ?? 0, "starwish.stage7.save.v1");
        await V(() => {
          const rec = (window.__e2eBannerTap = { toasts: [], shownAt: null, armedAt: null, fired: false, top: null, rect: null, claimedSeen: false, text: null, err: null, t0: performance.now() });
          const t = document.querySelector(".hud-toast");
          if (t) new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) if (n.textContent) rec.toasts.push(n.textContent); }).observe(t, { childList: true });
          const b = document.querySelector(".hud-quest-banner");
          if (!b) return void (rec.err = "no banner element");
          new MutationObserver(() => {
            try {
              const now = Math.round(performance.now() - rec.t0);
              if (b.classList.contains("claimed")) rec.claimedSeen = true;
              if (b.classList.contains("show") && rec.shownAt === null && !b.classList.contains("claimed")) { rec.shownAt = now; rec.text = b.textContent; }
              if (b.classList.contains("armed") && !rec.fired && b.dataset.quest === "m03") {
                rec.fired = true;
                rec.armedAt = now;
                const r = b.getBoundingClientRect();
                rec.rect = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
                const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                rec.top = top === b || b.contains(top) ? "banner" : `${top?.nodeName ?? "?"}.${top?.className ?? ""}`;
                if (rec.top === "banner") (top ?? b).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "touch", clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
              }
            } catch (e) {
              rec.err = String(e).slice(0, 200);
            }
          }).observe(b, { attributes: true, attributeFilter: ["class"] });
        });
        await V(([x, z, yaw]) => window.__starwishWorld.teleport(x + Math.sin(yaw) * 2, z + Math.cos(yaw) * 2, yaw + Math.PI), [guildSpot.x, guildSpot.z, guildSpot.yaw]);
        await page.waitForFunction(() => window.__starwishWorld.info().interact?.target === "npc:guild", null, { timeout: 30000 }).catch(() => {});
        await V(() => window.__starwishWorld.guild("open"));
        await V(() => window.__starwishWorld.guild("go:shop"));
        const buyB = await V(() => window.__starwishWorld.guild("shopBuy:shop:hp_potion_s"));
        const qB1 = await V(() => window.__starwishWorld.quests());
        let gOpenB = true;
        for (let k = 0; k < 10 && gOpenB; k++) {
          gOpenB = (await V(() => window.__starwishWorld.guild("close")))?.open !== false;
          if (gOpenB) await wait(300);
        }
        await page.waitForFunction(() => window.__starwishWorld.quests().doneIds.includes("m03"), null, { timeout: 60000 }).catch(() => {});
        // 2026-12-28（run 52254084166 webkit 55/56，第一次結果保留在 QA_REPORT 第 14 輪）：領獎都對了（橫幅 1 次、存檔、提示），
        // 只有「追蹤區換成 m04」讀到的還是 m03——追蹤區是畫下一格時才更新的，原本固定等 0.5 秒，WebKit 那一組約 1 FPS 還沒畫到。
        // 改成等追蹤區換成下一個任務（最多 30 秒；等不到＝不合格，判定沒有改），並記下等了多久。
        const tHud = Date.now();
        await page.waitForFunction(() => window.__starwishWorld.questHud()?.quest === "m04", null, { timeout: 30000 }).catch(() => {});
        const hudWaitMs = Date.now() - tHud;
        await wait(300);
        const tapB = await V(() => JSON.parse(JSON.stringify(window.__e2eBannerTap)));
        const hB = await V(() => window.__starwishWorld.questHud());
        const qB2 = await V(() => window.__starwishWorld.quests());
        const svB1 = await saveNow();
        const mpPot1 = await V((k) => JSON.parse(localStorage.getItem(k) ?? "null")?.consumables?.mp_potion_s ?? 0, "starwish.stage7.save.v1");
        await shot("09d_quest_banner_claim");
        run.results.questBannerTap = { hudWaitMs, buy: buyB?.last ?? null, afterBuy: qB1?.active?.map((x) => [x.id, x.claimable]), tapB, hud: hB && { quest: hB.quest, title: hB.title, stats: hB.stats }, done: qB2?.doneIds, active: qB2?.active?.map((x) => x.id), sv: [svB0, svB1], mpPot: [mpPot0, mpPot1] };
        check(
          "9.6 補：星芽村買 1 瓶藥水 → m03 完成；商會視窗關掉後完成橫幅出現（任務完成　有備無患），至少 1.5 秒後才可以點、那時沒有被別的東西蓋住",
          buyB?.last?.action === "buyShop" && buyB.last.ok === true && qB1?.active?.[0]?.id === "m03" && qB1.active[0].claimable === true && tapB?.err === null && tapB.shownAt !== null && /任務完成/.test(tapB.text ?? "") && /有備無患/.test(tapB.text ?? "") && tapB.fired === true && tapB.armedAt - tapB.shownAt >= 1400 && tapB.top === "banner",
          run.results.questBannerTap,
        );
        check(
          "9.6 補：點完成橫幅領獎（星芽村）：小魔力藥水 +2、經驗 +20、只領一次（橫幅 1 次、追蹤區 0 次）；m03 完成、接到 m04；橫幅變成「已領取」；提示「任務完成：有備無患」；存檔已更新",
          hB?.stats?.bannerClaims === 1 && hB.stats.trackerClaims === 0 && hB.stats.claimFails === 0 && qB2?.doneIds?.join() === "m01,m02,m03" && qB2.active.length === 1 && qB2.active[0].id === "m04" && hB.quest === "m04" && tapB?.claimedSeen === true && mpPot1 === mpPot0 + 2 && !!svB0 && !!svB1 && totalExp(svB1) === totalExp(svB0) + 20 && JSON.stringify(svB1.quests?.done) === JSON.stringify(["m01", "m02", "m03"]) && (tapB.toasts ?? []).some((t) => t.includes("任務完成：有備無患")),
          run.results.questBannerTap,
        );
        // &hud=classic：HUD 和原本相同（沒有任務追蹤、沒有完成橫幅、沒有 NPC 記號），任務本身照常（選單的任務分頁還在、進度還在）
        await page.goto(`${server.url}/?play=world&seed=21&hud=classic`, { waitUntil: "load" });
        await waitVillage();
        await wait(1500);
        const cl = await V(() => ({ tracker: !!document.querySelector(".hud-quest"), banner: !!document.querySelector(".hud-quest-banner"), marks: document.querySelectorAll(".hud-quest-mark").length, hud: window.__starwishWorld.questHud?.() ?? null, q: window.__starwishWorld.quests(), tab: !!document.querySelector('.wp [data-tab="quest"]') }));
        await shot("09e_hud_classic_village");
        check(
          "9.6 補：網址加 &hud=classic（遊戲裡，星芽村）→ 沒有任務追蹤、完成橫幅、NPC 記號；任務照常（進行中 m04、已完成 3 個、選單有任務分頁）",
          cl.tracker === false && cl.banner === false && cl.marks === 0 && cl.hud === null && cl.q?.enabled === true && cl.q.active?.[0]?.id === "m04" && cl.q.doneIds?.join() === "m01,m02,m03" && cl.tab === true,
          { ...cl, q: cl.q && { active: cl.q.active?.map((x) => x.id), doneIds: cl.q.doneIds } },
        );
      }
    }
    check("過程中沒有頁面錯誤", run.errors.length === 0, run.errors.slice(0, 5));
  } catch (err) {
    run.errors.push(`例外：${err.stack ?? err.message}`);
    await shot("error");
  }
  await browser.close();
  run.ok = run.errors.length === 0 && Object.values(run.checks).every((c) => c.ok);
  if (!run.ok) failures++;
  report.runs.push(run);
  for (const [k, c] of Object.entries(run.checks)) console.log(`${c.ok ? "✓" : "✗"} [${name}] ${k}${c.ok ? "" : `  ${JSON.stringify(c.detail).slice(0, 1500)}`}`);
  for (const e of run.errors) console.log(`  ! [${name}] ${e}`);
}
report.finishedAt = new Date().toISOString();
report.ok = failures === 0;
writeFileSync(outDir + "report.json", JSON.stringify(report, null, 2));
await server.close();
console.log(report.ok ? "裝備 E2E：全部通過" : `裝備 E2E：${failures} 組不合格`);
process.exit(report.ok ? 0 : 1);
