import { test } from "node:test";
import assert from "node:assert/strict";
import { bootWaitStatus, bootWaitText } from "../../src/ui/bootWait.ts";

test("8.8-P2-R1 開機等待：同一則訊息超過 4 秒補上秒數與說明；已有秒數的訊息不重複", () => {
  assert.equal(bootWaitText("確認多人伺服器登入設定…", 3), "確認多人伺服器登入設定…");
  assert.match(bootWaitText("確認多人伺服器登入設定…", 33), /已等待 33 秒；免費測試主機休眠中時喚醒約需 1 分鐘/);
  assert.equal(bootWaitText("連線多人伺服器…（12 秒；免費測試主機休眠中時喚醒約需 1 分鐘）", 12), "連線多人伺服器…（12 秒；免費測試主機休眠中時喚醒約需 1 分鐘）");
  assert.equal(bootWaitText("", 50), "");
});

test("8.8-P2-R1 開機等待：換訊息時秒數重新計算", () => {
  let t = 0;
  const shown: string[] = [];
  const w = bootWaitStatus((s) => shown.push(s), () => t);
  w.set("確認多人伺服器登入設定…");
  t = 10_000;
  w.tick();
  assert.match(shown.at(-1)!, /已等待 10 秒/);
  w.set("連線多人伺服器…");
  assert.equal(shown.at(-1), "連線多人伺服器…");
  t = 15_000;
  w.tick();
  assert.match(shown.at(-1)!, /已等待 5 秒/);
  w.stop();
});
