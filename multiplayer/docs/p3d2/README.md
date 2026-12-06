# P3-D2 量測原始資料（D，2026-12-06）

| 檔案 | 內容 |
|---|---|
| `d2-div-old-<種子>.json`／`d2-div-new-<種子>.json` | B 的 `divergence.mts 3000 base <種子>`：修正前（86e742c0 的量化）／修正後（`VC_SHARED=1`，正式 `quantizeLegal`） |
| `d-corners-before-35b44e20.json`／`d2-corners-new.json` | D 的 6000 起點掃描：修正前 98 筆／修正後 0 筆 |
| `edges-old.json`／`edges-new.json`／`edges-new2.json` | 星芽村高台／石階 20 人 600 秒：P3 交接伺服器（修正前）／P3-D2（修正後 ×2） |
| `edges-oldfe-489.json`、`edges-newfe-489.json`、`edges-oldfe-newsrv.json`、`edges-oldfe-newsrv2.json` | 相容性：舊／新前端 × `4895f1ad`／P3-D2 伺服器；`big` 為每一筆 ≥ 1 m 校正的完整紀錄（含舊前端＋新伺服器的 3 筆） |
| `height-quantize-test-output.txt` | `height-quantize.test.ts` 輸出 |
