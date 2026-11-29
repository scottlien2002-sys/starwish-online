/**
 * Stage 8.7 RC2 追蹤（Claude A 起草，給 D 確認）：同角色重複登入後，舊連線還能不能做事。
 * 真的開伺服器。舊連線用「原始 WebSocket」（不理會 replaced、繼續送封包，模擬卡住或惡意的舊分頁），新連線用 NetClient。
 * 檢查：舊連線被伺服器關閉（4004）；被踢之後送的移動、攻擊、技能、撿取、外觀修改全部沒有效果、沒有回應；
 * 角色的位置、經驗、金幣、背包只隨新連線改變；舊的工作階段鎖（lockEpoch）不能再寫入資料；
 * 正常的 NetClient 舊分頁被踢後不自動重連、不會把新分頁踢回去。
 *
 * Stage 8.8（D）：收入 D 的測試套件（A 的 prep/stage88-integration c2630597 原檔，只讀複製）。
 * 有 DATABASE_URL 時改用 PostgreSQL（db/test-db.sh 會執行一次），確認 Render 上的工作階段鎖（lockEpoch）行為與記憶體版相同。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import { PROTOCOL_VERSION } from "../shared/constants.ts";
import { MemoryStore, type CharacterStore } from "../server/persistence/Store.ts";
import { PgStore } from "../server/persistence/PgStore.ts";

const PG_URL = process.env.DATABASE_URL;
/** 記憶體版（預設）或 PostgreSQL（DATABASE_URL） */
async function openStore(): Promise<CharacterStore> {
  return PG_URL ? await PgStore.open({ url: PG_URL, realm: "test", ssl: "disable" }) : new MemoryStore();
}
import type { GameServer } from "../server/GameServer.ts";

const results: Record<string, unknown> = {};
process.on("exit", () => {
  mkdirSync(new URL("../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-results/replaced-session.json", import.meta.url), JSON.stringify(results, null, 2));
});

type Raw = { ws: WebSocket; msgs: Record<string, unknown>[]; closeCode: number | null; open: boolean };
function rawConnect(srv: GameServer, hello: Record<string, unknown>): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
    const r: Raw = { ws, msgs: [], closeCode: null, open: false };
    ws.onopen = () => {
      r.open = true;
      ws.send(JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, ...hello }));
    };
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as Record<string, unknown>;
      r.msgs.push(m);
      if (m.t === "welcome") resolve(r);
    };
    ws.onclose = (ev) => {
      r.open = false;
      r.closeCode = ev.code;
    };
    ws.onerror = () => reject(new Error("raw ws error"));
  });
}
const live = (srv: GameServer, cid: string) => (srv as unknown as { live: Map<string, { player: { x: number; z: number; lockEpoch: number; cs: { exp: number; gold: number; level: number }; appearance: unknown } }> }).live.get(cid);
const trySend = (r: Raw, m: unknown): boolean => {
  try {
    if (r.ws.readyState !== 1) return false;
    r.ws.send(JSON.stringify(m));
    return true;
  } catch {
    return false;
  }
};

test("重複登入：被取代的舊連線（不理會 replaced、繼續送封包）不能移動、攻擊、施放、撿取、改外觀；舊工作階段鎖不能寫入", async () => {
  const store = await openStore();
  results.store = store.kind;
  const srv = await startServer({ store });
  const bots: Bot[] = [];
  try {
    // 舊連線：原始 WebSocket，在原野
    const old = await rawConnect(srv, { name: "舊分頁", gender: "male", devMap: "starsprout" });
    const w = old.msgs.find((m) => m.t === "welcome")!;
    const cid = w.cid as string;
    const token = w.token as string;
    await sleep(300);
    const before = { ...live(srv, cid)!.player.cs, x: live(srv, cid)!.player.x, z: live(srv, cid)!.player.z };
    const oldEpoch = live(srv, cid)!.player.lockEpoch;
    // 新連線：同一個憑證（另一個分頁／裝置）
    const fresh = new Bot(srv, { name: "新分頁", gender: "male", devMap: "starsprout", resumeToken: token } as never);
    bots.push(fresh);
    await fresh.online();
    assert.equal(fresh.c.characterId, cid, "新連線接手同一個角色");
    const newEpoch = live(srv, cid)!.player.lockEpoch;
    // 舊連線在被踢的同時、之後持續送各種封包（含被關閉前的競賽視窗）
    const mon = fresh.c.monsters()[0];
    const nid = mon?.nid ?? 1;
    let sent = 0;
    const kinds = ["in", "atk", "sk", "pick", "appearance", "act", "respawn"];
    for (let k = 0; k < 20; k++) {
      for (const kind of kinds) {
        const m =
          kind === "in"
            ? { t: "in", e: 1, s: 100000 + k, d: [{ n: 30, x: 1000, z: 0 }] }
            : kind === "act"
              ? { t: "act", k: "attack", y: 0 }
              : { t: "cmd", id: `old-${kind}-${k}`, k: kind, p: kind === "atk" ? { t: nid } : kind === "sk" ? { s: "whirlwind" } : kind === "pick" ? { u: "x" } : kind === "appearance" ? { hairColor: "#ff0000" } : {} };
        if (trySend(old, m)) sent++;
      }
      await sleep(20);
    }
    await sleep(1500);
    const after = { ...live(srv, cid)!.player.cs, x: live(srv, cid)!.player.x, z: live(srv, cid)!.player.z };
    const msgsAfterReplace = old.msgs.slice(old.msgs.findIndex((m) => m.t === "err" && m.code === "replaced") + 1);
    const oldRes = msgsAfterReplace.filter((m) => m.t === "res" || m.t === "cast" || m.t === "hit" || m.t === "snap" || m.t === "ev");
    results.raw = { closeCode: old.closeCode, sentAfterReplace: sent, oldMessagesAfterReplace: msgsAfterReplace.map((m) => m.t), before, after, oldEpoch, newEpoch, replaced: (srv.metrics().totals as Record<string, number>).replaced };
    assert.ok(old.msgs.some((m) => m.t === "err" && m.code === "replaced"), "舊連線收到 replaced");
    assert.equal(old.closeCode, 4004, "伺服器關閉舊連線（4004）");
    assert.equal(oldRes.length, 0, "被取代後舊連線收不到任何指令結果、快照、戰鬥事件");
    assert.equal(after.exp, before.exp, "經驗沒有因舊連線改變");
    assert.equal(after.gold, before.gold, "金幣沒有因舊連線改變");
    assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 0.01, "位置沒有因舊連線的移動輸入改變（新連線沒有移動）");
    assert.ok(newEpoch > oldEpoch, "新連線取得新的工作階段鎖");
    // 舊工作階段鎖不能再寫入（舊分頁晚到的存檔）
    const staleSave = await store.saveProgress(cid, oldEpoch, before.level, before.exp + 999);
    assert.equal(staleSave, false, "舊工作階段鎖的存檔被拒絕");
    const okSave = await store.saveProgress(cid, newEpoch, before.level, before.exp);
    assert.equal(okSave, true, "新工作階段鎖可以存檔");
    // 新連線照常運作
    fresh.dir = { x: 1, z: 0 };
    await sleep(800);
    fresh.dir = { x: 0, z: 0 };
    await sleep(400);
    const moved = live(srv, cid)!.player;
    assert.ok(Math.hypot(moved.x - after.x, moved.z - after.z) > 0.3, "新連線可以移動");
    assert.equal(fresh.c.state, "online");
  } finally {
    for (const b of bots) b.stop();
    await srv.stop();
  }
});

test("重複登入：正常的舊分頁（NetClient）被踢後保持離線、不自動重連、不會把新分頁踢回去", async () => {
  const srv = await startServer();
  const bots: Bot[] = [];
  try {
    const A = new Bot(srv, { name: "舊分頁", gender: "female", devMap: "starsprout" } as never);
    bots.push(A);
    await A.online();
    const token = A.c.token!;
    const B = new Bot(srv, { name: "新分頁", gender: "female", devMap: "starsprout", resumeToken: token } as never);
    bots.push(B);
    await B.online();
    await A.until(() => A.events.some((e) => e.type === "error" && (e as { code: string }).code === "replaced"), 4000, "kicked");
    A.dir = { x: 1, z: 0 };
    await sleep(5000);
    const m = srv.metrics().totals as Record<string, number>;
    results.netclient = { oldState: A.c.state, oldReconnects: A.c.stats.reconnects, newState: B.c.state, replaced: m.replaced };
    assert.equal(A.c.state, "offline", "舊分頁離線");
    assert.equal(A.c.stats.reconnects, 0, "舊分頁沒有自動重連");
    assert.equal(B.c.state, "online", "新分頁沒有被踢回去");
    assert.equal(m.replaced, 1, "只發生一次取代（沒有來回互踢）");
  } finally {
    for (const b of bots) b.stop();
    await srv.stop();
  }
});
