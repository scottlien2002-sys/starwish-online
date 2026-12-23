// Stage 9.4b 裝備（單機，?play=world）端對端測試：
// 新存檔 → 星芽村鐵匠鋪（真的按視窗上的按鈕：購買、鑑定、出售；重送同一個請求不重複扣款）→ 背包選單穿上（等級不足時按鈕不能按）
// → 重新整理（裝備、詞條、穿著保留）→ 星芽原野（戰鬥能力套用裝備；地上的裝備走近撿起；脫下後能力還原）。
// CI 軟體繪製（Chromium＋WebKit iPhone 尺寸模擬），不是 iPhone 實機。
// 用法：node tests/e2e/run-equip-e2e.mjs dist chromium,webkit [輸出資料夾]
import { mkdirSync, writeFileSync } from "node:fs";
import { loadPlaywright, serve } from "./static-server.mjs";
import { NPC_SPOTS } from "../../src/maps/village/layout.ts";

const distDir = process.argv[2] ?? "dist";
const browsers = (process.argv[3] ?? "chromium").split(",");
const outDir = (process.argv[4] ?? new URL("../../test-results/equip-e2e/", import.meta.url).pathname).replace(/\/?$/, "/");
mkdirSync(outDir, { recursive: true });
const pw = await loadPlaywright();
const server = /^https?:\/\//.test(distDir) ? { url: distDir.replace(/\/$/, ""), close: async () => {} } : await serve(distDir);
const report = { startedAt: new Date().toISOString(), note: "CI 軟體繪製（不是 iPhone 實機）", runs: [] };
let failures = 0;
const smithSpot = NPC_SPOTS.find((n) => n.id === "smith");
const ARMOR_AFFIX = { defense: [5, 10, 15, 20], maxHp: [25, 50, 75, 100], blockRate: [2, 4, 6, 8], attackSpeed: [4, 6, 8, 10] };

for (const name of browsers) {
  const g = name === "webkit" ? "female" : "male";
  const run = { browser: name, gender: g, checks: {}, errors: [], screenshots: [], results: {} };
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

    // ---------- 9. 坐下休息：按鈕、坐姿、回血、站起來；回到村莊也可以坐 ----------
    const stand = await V(() => (window.__starwishPlay.world.setHp(50), window.__starwishPlay.world.rest()));
    const layout = await V(() => {
      const b = document.querySelector(".skill-3").getBoundingClientRect();
      const others = [...document.querySelectorAll(".skill-btn, .sw-skillbar button")].filter((e) => !e.classList.contains("skill-3")).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
      return { size: [b.width, b.height], inside: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, overlaps: others.filter((r) => !(r.right <= b.left || b.right <= r.left || r.bottom <= b.top || b.bottom <= r.top)).length };
    });
    await page.click(".skill-3");
    await page.waitForFunction(() => window.__starwishPlay.world.rest().weight >= 1, null, { timeout: 60000 }).catch(() => {});
    await wait(500);
    const seated = await V(() => window.__starwishPlay.world.rest());
    await shot("05_field_sit");
    await page.waitForFunction(() => window.__starwishPlay.world.rest().healed >= 10, null, { timeout: 120000 }).catch(() => {});
    const healed = await V(() => window.__starwishPlay.world.rest());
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
    const nav2 = page.waitForNavigation({ timeout: 120000 }).catch(() => null);
    await V(() => window.__starwishPlay.world.toVillage());
    await nav2;
    await waitVillage();
    const v0 = await V(() => window.__starwishWorld.info().hp);
    await page.click(".skill-3");
    await page.waitForFunction(() => window.__starwishWorld.info().rest.healed >= 10, null, { timeout: 180000 }).catch(() => {});
    const v1 = await V(() => ({ hp: window.__starwishWorld.info().hp, rest: window.__starwishWorld.info().rest }));
    await shot("06_village_sit");
    await V(() => window.__starwishWorld.setMove(0, 1));
    await page.waitForFunction(() => window.__starwishWorld.info().rest.sitting === false, null, { timeout: 30000 }).catch(() => {});
    await V(() => window.__starwishWorld.setMove(0, 0));
    const v2 = await V(() => window.__starwishWorld.info().rest);
    run.results.restVillage = { v0, v1, v2 };
    check("星芽村坐下：生命回復；移動就站起來", v1.rest.sitting && v1.rest.healed >= 10 && v1.hp > v0 && v2.sitting === false, run.results.restVillage);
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
