/** 角色金飾暖色局部反射環境的資料（純計算，不依賴 Babylon；見 warmGoldMetal.ts） */
/** 暖色環境的漸層（sRGB）：仰角 +90°（正上方）→ −90°（正下方） */
export const WARM_GOLD_ENV_STOPS: readonly { elev: number; rgb: readonly [number, number, number] }[] = Object.freeze([
  { elev: 90, rgb: [255, 255, 252] }, // 正上方：中性偏暖的白光（天光）
  { elev: 30, rgb: [255, 254, 248] },
  { elev: 6, rgb: [255, 251, 240] }, // 地平線上方：最亮的一圈（日光反射）
  { elev: -8, rgb: [208, 196, 172] }, // 地平線下方：暖灰沙色
  { elev: -40, rgb: [124, 112, 94] }, // 地面：暖灰棕（下側的暗部）
  { elev: -90, rgb: [90, 80, 66] },
])

export const WARM_GOLD_ENV_SIZE = 32;
const SIZE = WARM_GOLD_ENV_SIZE;

function colorAt(elevDeg: number): [number, number, number] {
  const s = WARM_GOLD_ENV_STOPS;
  if (elevDeg >= s[0]!.elev) return [...s[0]!.rgb];
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i]!, b = s[i + 1]!;
    if (elevDeg <= a.elev && elevDeg >= b.elev) {
      const t = (a.elev - elevDeg) / (a.elev - b.elev);
      return [0, 1, 2].map((k) => a.rgb[k]! + (b.rgb[k]! - a.rgb[k]!) * t) as [number, number, number];
    }
  }
  return [...s[s.length - 1]!.rgb];
}

/**
 * 6 面立方體貼圖的資料（RGBA8，sRGB）。面的順序與方向照 WebGL 立方體貼圖規則：+X −X +Y −Y +Z −Z；
 * 每一面的第 0 列是 t = 0。只隨仰角變化（水平方向一致），所以只要上下方向正確即可。
 * 匯出給單元測試檢查上下方向。
 */
export function warmGoldEnvFaces(size = SIZE): Uint8Array[] {
  const faces: Uint8Array[] = [];
  for (let f = 0; f < 6; f++) {
    const d = new Uint8Array(size * size * 4);
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const sc = ((col + 0.5) / size) * 2 - 1;
        const tc = ((row + 0.5) / size) * 2 - 1;
        // WebGL：+X (1, −tc, −sc)、−X (−1, −tc, sc)、+Y (sc, 1, tc)、−Y (sc, −1, −tc)、+Z (sc, −tc, 1)、−Z (−sc, −tc, −1)
        const dir =
          f === 0 ? [1, -tc, -sc] : f === 1 ? [-1, -tc, sc] : f === 2 ? [sc, 1, tc] : f === 3 ? [sc, -1, -tc] : f === 4 ? [sc, -tc, 1] : [-sc, -tc, -1];
        const len = Math.hypot(dir[0]!, dir[1]!, dir[2]!);
        const elev = (Math.asin(dir[1]! / len) * 180) / Math.PI;
        const c = colorAt(elev);
        const o = (row * size + col) * 4;
        d[o] = Math.round(c[0]);
        d[o + 1] = Math.round(c[1]);
        d[o + 2] = Math.round(c[2]);
        d[o + 3] = 255;
      }
    }
    faces.push(d);
  }
  return faces;
}

