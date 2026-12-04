import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// public/sw-retry.js 是瀏覽器直接載入的純 JS；在這裡用假的 module 讀出內部函式
const src = readFileSync(new URL("../../public/sw-retry.js", import.meta.url), "utf8");
const mod: { exports: Record<string, unknown> } = { exports: {} };
new Function("module", "self", src)(mod, undefined);
const { swRetryMatches, swRetryFetch, SW_RETRY_WAITS } = mod.exports as {
  swRetryMatches: (u: URL, o: string) => boolean;
  swRetryFetch: (r: string, f: (r: string, i?: RequestInit) => Promise<{ status: number }>, s: (ms: number) => Promise<void>) => Promise<{ status: number }>;
  SW_RETRY_WAITS: number[];
};
const O = "https://a.github.io";

test("8.8-P2-R1 SW 只管同站 assets/*.js、*.css", () => {
  assert.equal(swRetryMatches(new URL(`${O}/s/preview-x/assets/default.fragment-DOVP-jhi.js`), O), true);
  assert.equal(swRetryMatches(new URL(`${O}/s/preview-x/assets/index-x.css`), O), true);
  assert.equal(swRetryMatches(new URL(`${O}/s/preview-x/assets/env_hq.glb`), O), false);
  assert.equal(swRetryMatches(new URL(`${O}/s/preview-x/index.html`), O), false);
  assert.equal(swRetryMatches(new URL(`https://render.example/auth/config`), O), false);
});

test("8.8-P2-R1 SW：503 → 重試到成功；第 2 次起略過快取", async () => {
  const seen: (RequestInit | undefined)[] = [];
  const codes = [503, 503, 200];
  const res = await swRetryFetch("u", async (_r, init) => { seen.push(init); return { status: codes.shift() ?? 200 }; }, async () => {});
  assert.equal(res.status, 200);
  assert.equal(seen.length, 3);
  assert.equal(seen[0], undefined);
  assert.equal(seen[1]?.cache, "reload");
});

test("8.8-P2-R1 SW：一直 503 → 最多重試 3 次後交回 503（不無限重試）；404 不重試", async () => {
  let n = 0;
  const r = await swRetryFetch("u", async () => { n++; return { status: 503 }; }, async () => {});
  assert.equal(r.status, 503);
  assert.equal(n, SW_RETRY_WAITS.length + 1);
  n = 0;
  const r404 = await swRetryFetch("u", async () => { n++; return { status: 404 }; }, async () => {});
  assert.equal(r404.status, 404);
  assert.equal(n, 1);
});

test("8.8-P2-R1 SW：連線失敗也重試", async () => {
  let n = 0;
  const r = await swRetryFetch("u", async () => { if (n++ < 2) throw new TypeError("network"); return { status: 200 }; }, async () => {});
  assert.equal(r.status, 200);
  assert.equal(n, 3);
});
