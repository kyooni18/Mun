import { fileURLToPath, URL } from "node:url"
import { defineConfig } from "vite"
import { munPlugin } from "@mun-ui/vite"

// Single-row update over 5,000 nested rows: Vue h() vs generic and authored Mün.
// pnpm vite build --config benchmarks/nested-rows.vite.config.ts && node benchmarks/nested-rows.mjs
export default defineConfig({
  root: fileURLToPath(new URL("./nested-rows", import.meta.url)),
  cacheDir: fileURLToPath(new URL("../node_modules/.vite-mun-nested-rows", import.meta.url)),
  plugins: [munPlugin()],
  build: { outDir: fileURLToPath(new URL("../browser-benchmark-dist/nested-rows", import.meta.url)), emptyOutDir: true },
})
