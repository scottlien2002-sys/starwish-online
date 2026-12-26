// 公開網址閘門：開始前先喚醒多人伺服器（Render 免費主機閒置後會休眠，冷啟動實測 55～91 秒）。
// 2026-12-26 run 51851061133：冷啟動 90.6 秒 > 前端對 /auth/config 的等待上限 90 秒 → 前端照設計放棄那一次請求、繼續連線，
// 卻被「資源沒有失敗的請求」算成不合格。冷啟動是主機端的狀況，改成獨立的一項檢查（有自己的判定與記錄），
// 「資源沒有 4xx／5xx、沒有失敗的請求」的判定不變。
// 這個檔案不依賴瀏覽器，fetch 與時鐘可以注入（單元測試：tests/unit/server-wake.test.ts）。

export interface WakeAttempt {
  atMs: number;
  status: number | null;
  error: string | null;
}
export interface WakeResult {
  origin: string;
  ok: boolean;
  wakeMs: number;
  attempts: number;
  status: number | null;
  lastError: string | null;
  coldStart: boolean;
  timeline: WakeAttempt[];
}
export interface WakeOptions {
  /** 最長等多久（毫秒）。超過＝這一項不合格 */
  limitMs?: number;
  /** 單次請求的等待上限 */
  attemptMs?: number;
  /** 兩次請求之間的間隔 */
  gapMs?: number;
  /** 喚醒超過這個時間就記成「冷啟動」（只是標記，不影響合格與否） */
  coldMs?: number;
  fetchFn?: (url: string, init: { signal: AbortSignal; cache: "no-store" }) => Promise<{ status: number }>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** ws(s)://host/ws → http(s)://host */
export function httpOriginOf(wsUrl: string): string {
  const u = new URL(wsUrl);
  const proto = u.protocol === "wss:" || u.protocol === "https:" ? "https:" : "http:";
  return `${proto}//${u.host}`;
}

/** 這一批情境實際會連到哪些多人伺服器（去掉重複，保留順序） */
export function serverOrigins(cases: Array<{ mp?: boolean; server?: string }>, defaultServer: string): string[] {
  const out: string[] = [];
  for (const c of cases) {
    if (!c.mp) continue;
    const o = httpOriginOf(c.server ?? defaultServer);
    if (!out.includes(o)) out.push(o);
  }
  return out;
}

/**
 * 反覆打 /auth/config 直到伺服器「有回應」。
 * 有回應＝拿到 HTTP 狀態而且不是 5xx（舊伺服器沒有這個路徑會回 404，也算醒了；Render 喚醒途中的 502／503 不算）。
 */
export async function wakeServer(origin: string, opts: WakeOptions = {}): Promise<WakeResult> {
  const limitMs = opts.limitMs ?? 300_000;
  const attemptMs = opts.attemptMs ?? 30_000;
  const gapMs = opts.gapMs ?? 3_000;
  const coldMs = opts.coldMs ?? 10_000;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const fetchFn = opts.fetchFn ?? ((url, init) => fetch(url, init));
  const t0 = now();
  const timeline: WakeAttempt[] = [];
  let status: number | null = null;
  let lastError: string | null = null;
  let attempts = 0;
  while (now() - t0 < limitMs) {
    attempts++;
    const left = limitMs - (now() - t0);
    try {
      const r = await fetchFn(`${origin}/auth/config`, { signal: AbortSignal.timeout(Math.max(1, Math.min(attemptMs, left))), cache: "no-store" });
      status = r.status;
      lastError = null;
    } catch (e) {
      status = null;
      lastError = String((e as Error)?.message ?? e).slice(0, 160);
    }
    const atMs = now() - t0;
    if (timeline.length < 40) timeline.push({ atMs, status, error: lastError });
    if (status !== null && status < 500) return { origin, ok: true, wakeMs: atMs, attempts, status, lastError: null, coldStart: atMs > coldMs, timeline };
    if (now() - t0 + gapMs >= limitMs) break;
    await sleep(gapMs);
  }
  return { origin, ok: false, wakeMs: now() - t0, attempts, status, lastError, coldStart: true, timeline };
}
