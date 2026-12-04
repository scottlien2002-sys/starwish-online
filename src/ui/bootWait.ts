/**
 * Stage 8.8-P2-R1：開機等待訊息加上已等待秒數。
 * 免費測試主機休眠時，喚醒期間（登入設定查詢最長 90 秒、連線最長 120 秒）原本有一段只顯示
 * 「確認多人伺服器登入設定…」，沒有秒數也沒有說明，看起來像當機。同一則訊息停留超過 4 秒時補上秒數與說明。
 * 只改顯示，不改多人流程與逾時。訊息本身已有秒數（連線階段）時照原樣顯示。
 */
export const BOOT_WAIT_HINT_AFTER_S = 4;

export function bootWaitText(msg: string, waitedS: number): string {
  if (!msg || waitedS < BOOT_WAIT_HINT_AFTER_S || /秒/.test(msg)) return msg;
  return `${msg}（已等待 ${waitedS} 秒；免費測試主機休眠中時喚醒約需 1 分鐘，請稍候）`;
}

export function bootWaitStatus(show: (t: string) => void, now: () => number = () => performance.now()): { set: (s: string) => void; tick: () => void; stop: () => void } {
  let msg = "";
  let since = now();
  const tick = (): void => show(bootWaitText(msg, Math.floor((now() - since) / 1000)));
  const timer = typeof window !== "undefined" ? window.setInterval(tick, 1000) : null;
  return {
    set: (s: string) => {
      if (s !== msg) {
        msg = s;
        since = now();
      }
      tick();
    },
    tick,
    stop: () => {
      if (timer !== null) window.clearInterval(timer);
    },
  };
}
