import { defineConfig } from "vite";

// base: "./" 讓建置結果可放在任何子路徑（例如 GitHub Pages 的 /starwish-online/）
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: false,
    chunkSizeWarningLimit: 6000,
    // P2-R2：分塊清單（只在下載失敗時讀取）。WebKit 不告訴我們是哪個分塊失敗，靠清單找出「該載卻沒載到」的分塊重新下載
    manifest: "chunk-manifest.json",
  },
  server: {
    host: true,
  },
});
