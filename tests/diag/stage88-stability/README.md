# Stage 8.8 多人連線穩定性診斷工具（Claude D）

全部只在本機執行（127.0.0.1），不連公開 Render 伺服器。

先準備：
```
npm run build                       # 產生 dist/
# 靜態網站：把 dist/ 放在 http://127.0.0.1:18900/preview-x/
# 遊戲伺服器（測試資料區）：
cd multiplayer && PORT=18901 MP_REALM=test MP_ALLOWED_ORIGINS=http://127.0.0.1:18900 node server/main.ts
```

| 檔案 | 用途 |
|---|---|
| `sleepy.mjs` | 模擬免費主機休眠：第一個請求才開始喚醒。`MODE=hold`（請求卡住到喚醒，Render 文件描述的行為）或 `MODE=fail`（喚醒前回 502、WebSocket 直接斷）；`WAKE_MS` 喚醒時間。預設 18902 → 18901 |
| `coldstart.mjs` | 開遊戲頁面連 18902，量每個畫面文字出現的時間、請求時間點，並檢查已登入玩家最後是「帳號角色」還是被降成「訪客」、登入憑證有沒有被刪。`TOKEN=<登入憑證>` 模擬已登入的玩家 |
| `reconnect-visibility.mjs` | 低幀率重連可見性：A 觀察、B 斷線重連，拆成「B 自己重連時間 → 伺服器送出 → A 收到 → A 畫面」。`RATE_A`／`RATE_B` CPU 降速倍數；`NODE_B=1` 用 `nodeB.ts`（不畫畫面的 B）單獨量 A 端 |
| `nodeB.ts` | Node 版 B（HTTP 18903：/pid、/drop、/state） |

壓力測試相關：`multiplayer/tests/load-stage85.ts`（`LOAD_NO_DROPS`／`LOAD_NO_LAG`／`LOAD_NO_SKILLS`／`LOAD_RAW_INPUT` 開關、`clients.bigCorrections` 大校正紀錄）、`multiplayer/tests/diag-death-correction.ts`（倒地＋重連時的校正量）。
