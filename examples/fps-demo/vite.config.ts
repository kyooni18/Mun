import { fileURLToPath, URL } from "node:url"
import { defineConfig } from "vite"
import { munPlugin } from "@mun-ui/vite"

export default defineConfig({
  cacheDir: "../../node_modules/.vite-mun-fps",
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [munPlugin()],
  server: { port: 5277, strictPort: true },
})
