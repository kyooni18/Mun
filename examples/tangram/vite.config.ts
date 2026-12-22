import { fileURLToPath, URL } from "node:url"
import { defineConfig } from "vite"
import { munPlugin } from "@mun-ui/vite"

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  cacheDir: "../../node_modules/.vite-mun-tangram",
  plugins: [munPlugin()],
  build: { outDir: "../../tangram-demo-dist", emptyOutDir: true },
})
