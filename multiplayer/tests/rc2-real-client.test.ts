/**
 * Stage 8.8 Final R2（Claude A）：用「真正的 RC2 前端連線程式」（302d528 的 multiplayer/client，CI 解壓到 multiplayer-rc2/）
 * 連新的伺服器（垃圾場開放），確認 D Final R1 的舊前端保護在實際舊程式上成立：
 *  1. RC2 前端走進原野北端傳送門 → 不會被送進垃圾場
 *  2. 新前端在垃圾場的角色，被 RC2 前端接回 → 送回村莊出生點（不是沿用垃圾場座標）
 *  3. RC2 前端用測試出生參數要求垃圾場 → 不會出生在垃圾場
 *  4. 同一個角色再用新前端接回 → 新前端可以正常進垃圾場（保護不影響新前端）
 * RC2 程式不存在時這個測試失敗（不是略過），避免 CI 誤判為通過。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { Bot, sleep, startServer } from "./helpers.ts";
import { getMap } from "../shared/maps.ts";
import type { GameServer } from "../server/GameServer.ts";

const RC2 = new URL("../../multiplayer-rc2/client/NetClient.ts", import.meta.url);

type AnyClient = { state: string; token: string | null; characterId: string | null; connect(): void; close(): void; update(dt: number, x: number, z: number): void };
class Rc2Bot {
  c!: AnyClient;
  dir = { x: 0, z: 0 };
  private timer: ReturnType<typeof setInterval> | null = null;
  welcomes: { map: string; resumed: boolean }[] = [];
  static async create(srv: GameServer, o: Record<string, unknown>): Promise<Rc2Bot> {
    const mod = (await import(RC2.href)) as { NetClient: new (o: Record<string, unknown>) => AnyClient };
    const b = new Rc2Bot();
    b.c = new mod.NetClient({
      url: `ws://127.0.0.1:${srv.port}/ws`,
      gender: "male",
      ...o,
      onEvent: (e: { type: string; map?: string; resumed?: boolean }) => {
        if (e.type === "welcome") b.welcomes.push({ map: String(e.map), resumed: !!e.resumed });
      },
    });
    let last = performance.now();
    b.timer = setInterval(() => {
      const t = performance.now();
      b.c.update((t - last) / 1000, b.dir.x, b.dir.z);
      last = t;
    }, 1000 / 60);
    b.c.connect();
    const t0 = Date.now();
    while (b.c.state !== "online") {
      if (Date.now() - t0 > 5000) throw new Error("RC2 client did not come online");
      await sleep(10);
    }
    return b;
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.c.close();
  }
}
const sp = (srv: GameServer, cid: string) => srv.playerOf(cid)!;
const mapOf = (srv: GameServer, cid: string) => srv.roomOf(cid)!.map;

test("真正的 RC2 前端（302d528）連新伺服器：進不了垃圾場；接回垃圾場角色 → 村莊出生點；新前端照常進垃圾場", async () => {
  assert.ok(existsSync(RC2), "RC2 前端程式（multiplayer-rc2/）必須存在：CI 從 302d528 解壓");
  const srv = await startServer({ junkyardOpen: true, junkyardMap: "official", graceMs: 1500 } as never);
  const stats = () => srv.stats as unknown as { transfersRefusedClient: number; relocatedForClient: number };
  const stops: (() => void)[] = [];
  try {
    // 1. RC2 前端在原野走進北端傳送門
    const o = await Rc2Bot.create(srv, { name: "RC2舊前端", devMap: "starsprout" });
    stops.push(() => o.stop());
    const ocid = o.c.characterId!;
    assert.equal(mapOf(srv, ocid), "starsprout");
    const fn = getMap("starsprout").portals.find((r) => r.id === "field-north")!;
    const p = sp(srv, ocid);
    p.state.x = fn.x + 4;
    p.state.z = fn.z - 2;
    p.state.speed = 0;
    await sleep(150);
    const r0 = stats().transfersRefusedClient;
    const t0 = Date.now();
    while (Date.now() - t0 < 2500) {
      const q = sp(srv, ocid);
      const d = Math.hypot(fn.x - q.x, fn.z - q.z) || 1;
      o.dir = { x: (fn.x - q.x) / d, z: (fn.z - q.z) / d };
      await sleep(30);
    }
    o.dir = { x: 0, z: 0 };
    const q = sp(srv, ocid);
    assert.ok(Math.hypot(q.x - fn.x, q.z - fn.z) < fn.triggerR, "RC2 前端站進了北端傳送門範圍");
    assert.equal(mapOf(srv, ocid), "starsprout", "RC2 前端沒有被送進垃圾場");
    assert.ok(stats().transfersRefusedClient > r0, "伺服器記錄「前端不支援」的拒絕");
    o.stop();

    // 2. 新前端在垃圾場 → RC2 前端在保留時間內接回 → 村莊出生點
    const n = new Bot(srv, { name: "新前端角色", gender: "female", devMap: "junkyard" } as never);
    stops.push(() => n.stop());
    await n.online();
    const cid = n.c.characterId!;
    assert.equal(mapOf(srv, cid), "junkyard");
    const tok = n.c.token!;
    n.stop();
    const rel0 = stats().relocatedForClient;
    const o2 = await Rc2Bot.create(srv, { name: "新前端角色", resumeToken: tok });
    stops.push(() => o2.stop());
    assert.equal(o2.welcomes.at(-1)?.map, "village", "RC2 前端接回：welcome 是村莊");
    assert.equal(mapOf(srv, cid), "village", "伺服器把角色放在村莊");
    assert.equal(stats().relocatedForClient, rel0 + 1);
    const v = sp(srv, cid);
    assert.ok(getMap("village").legal(v.x, v.z), "村莊位置合法");
    o2.stop();

    // 3. RC2 前端要求在垃圾場出生（測試參數）→ 不會在垃圾場
    const o3 = await Rc2Bot.create(srv, { name: "RC2測試出生", devMap: "junkyard" });
    stops.push(() => o3.stop());
    assert.notEqual(mapOf(srv, o3.c.characterId!), "junkyard", "RC2 前端不會出生在垃圾場");
    o3.stop();

    // 4. 新前端再接回同一個角色（保留時間內，角色在村莊）→ 新前端照常可以在垃圾場出生／進入
    const n2 = new Bot(srv, { name: "新前端2", gender: "male", devMap: "junkyard" } as never);
    stops.push(() => n2.stop());
    await n2.online();
    assert.equal(mapOf(srv, n2.c.characterId!), "junkyard", "新前端照常進垃圾場");
  } finally {
    for (const s of stops) {
      try {
        s();
      } catch {
        /* 已停止 */
      }
    }
    await srv.stop();
  }
});
