// Stage 8.8-P3-B：重現 D 報告的「x＝−28.80～−28.81 這 1 公分寬的卡死點」（Claude B，只讀）
// 位置：北側高台西端邊（bearing 281° 的半徑線，r≈29.3），邊線方程 z = x·cos281/sin281 ≈ −0.1944·x → x −28.80 時 z ≈ 5.599。
// 南側（z 較小）是地面 0，北側是高台 2 m。這裡不是建築轉角：最近的建築（劍士館）轉角在 (−26.78, 6.91)，距離約 2.4 m。
import { groundHeight, standable, moveVillage, MAX_STEP, BOX_COLLIDERS } from "../../../src/maps/village/layout.ts";
import { quantizeDir, dequantizeDir } from "../../../multiplayer/shared/protocol.ts";
import { MOVE_SPEED, STEP } from "../../../multiplayer/shared/constants.ts";

const B = (281 * Math.PI) / 180;
const ex = Math.sin(B), ez = Math.cos(B); // 邊線方向（往外 = 往西）
const nx = ez, nz = -ex; // 邊線法線（指向北，高台那一側）
const step = MOVE_SPEED * STEP;
const round = (v: number, n = 4) => Math.round(v * 10 ** n) / 10 ** n;
// 最近的建築轉角距離
const near = BOX_COLLIDERS.map((b) => ({ id: b.kind, d: Math.hypot(-28.8 - b.x, 5.6 - b.z) - Math.hypot(b.hw, b.hd) })).sort((a, b) => a.d - b.d)[0];
console.log(`邊線 bearing 281°；x=−28.80 時邊線 z=${round(-28.8 * ez / ex)}；最近建築 ${near.id}（中心距−對角半長 ${round(near.d, 2)} m）`);

// 1) 卡死帶寬度：低處（南側）離邊 d，沿邊往西、稍微往牆推（搖桿 bearing 281°＋k°）
console.log("\n[1] 離邊距離 vs 一步移動量（基準解算）。搖桿＝沿邊往西並往高台推 15°");
const a = B + (15 * Math.PI) / 180; // bearing 296°：往西北，貼著斷崖
const q = quantizeDir(Math.sin(a), Math.cos(a));
const dq = dequantizeDir(q[0], q[1]);
const L = Math.hypot(dq.x, dq.z);
const rows: string[] = [];
for (let mm = 0.5; mm <= 30; mm += 0.5) {
  const along = -28.8 / ex; // 讓 x≈−28.8
  const px = along * ex - nx * (mm / 1000), pz = along * ez - nz * (mm / 1000);
  if (!standable(px, pz)) continue;
  const r = moveVillage(px, pz, px + (dq.x / L) * step, pz + (dq.z / L) * step);
  rows.push(`離邊 ${mm.toFixed(1).padStart(4)} mm  起點 (${round(px)}, ${round(pz)}) h=${groundHeight(px, pz)}  移動 ${round(Math.hypot(r.x - px, r.z - pz) * 100, 2)} cm  ${Math.hypot(r.x - px, r.z - pz) < 1e-4 ? "← 0 移動（卡死）" : ""}`);
}
console.log(rows.join("\n"));

// 2) 伺服器量化：卡死點四捨五入到公分（D quantizeLegal 只看 standable，不看高度）
console.log("\n[2] 卡死帶內的點量化到公分（D 86e742c0 quantizeLegal 的合法判定＝standable，不看高度）");
for (const mm of [1, 3, 5, 8, 12]) {
  const along = -28.8 / ex;
  const px = along * ex - nx * (mm / 1000), pz = along * ez - nz * (mm / 1000);
  const rx = Math.round(px * 100) / 100, rz = Math.round(pz * 100) / 100;
  console.log(`離邊 ${mm} mm (${round(px)}, ${round(pz)}) h=${groundHeight(px, pz)} → 量化 (${rx}, ${rz}) h=${groundHeight(rx, rz)} standable=${standable(rx, rz)} ${Math.abs(groundHeight(rx, rz) - groundHeight(px, pz)) > MAX_STEP ? "← 跨過 2 m 斷崖" : ""}`);
}

// 3) 窮舉：x −28.83～−28.78、邊線兩側 0～3 cm、256 個搖桿方向，找 0 移動（且幾何上能滑）的組合
console.log("\n[3] 窮舉 x −28.83～−28.78、邊線兩側 0～30 mm、256 個方向：0 移動的組合");
const okStand = (x0: number, z0: number, x: number, z: number) => standable(x, z) && Math.abs(groundHeight(x, z) - groundHeight(x0, z0)) <= MAX_STEP;
const canSlide = (x: number, z: number, ux: number, uz: number) => {
  const a0 = Math.atan2(uz, ux);
  for (let deg = 0; deg <= 78; deg++) for (const sg of [1, -1]) { const aa = a0 + (sg * deg * Math.PI) / 180; const tx = Math.cos(aa), tz = Math.sin(aa); if ([0.01, 0.02, step].every((s) => okStand(x, z, x + tx * s, z + tz * s))) return Math.cos((deg * Math.PI) / 180); }
  return 0;
};
const found: Record<string, { n: number; x: [number, number]; side: string; dirs: Set<number> }> = {};
for (let x = -28.83; x <= -28.78 + 1e-9; x += 0.0005) {
  const zEdge = (x * ez) / ex;
  for (let o = -0.03; o <= 0.03 + 1e-9; o += 0.0005) {
    const px = x, pz = zEdge + o;
    if (!standable(px, pz)) continue;
    for (let k = 0; k < 256; k++) {
      const aa = (k / 256) * Math.PI * 2;
      const qq = quantizeDir(Math.sin(aa), Math.cos(aa));
      const d = dequantizeDir(qq[0], qq[1]);
      const l = Math.hypot(d.x, d.z);
      const r = moveVillage(px, pz, px + (d.x / l) * step, pz + (d.z / l) * step);
      if (Math.hypot(r.x - px, r.z - pz) >= 0.001) continue;
      const len = canSlide(px, pz, d.x / l, d.z / l);
      if (len < 0.2) continue;
      const key = `${groundHeight(px, pz) === 0 ? "低處(地面0)" : "高台(2m)"} bearing ${Math.round((aa * 180) / Math.PI)}°`;
      const f = (found[key] ??= { n: 0, x: [px, px], side: "", dirs: new Set() });
      f.n++; f.x[0] = Math.min(f.x[0], px); f.x[1] = Math.max(f.x[1], px); f.side = `${round(o * 1000, 1)}mm`;
    }
  }
}
const keys = Object.keys(found);
console.log(keys.length ? keys.slice(0, 30).map((k) => `${k}: ${found[k].n} 點 x[${round(found[k].x[0])}, ${round(found[k].x[1])}]`).join("\n") : "沒有任何 0 移動的組合");
