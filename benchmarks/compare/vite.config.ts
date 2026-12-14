import { fileURLToPath, URL } from "node:url"
import vue from "@vitejs/plugin-vue"
import { munPlugin } from "@mun-ui/vite"
import { defineConfig } from "vite"

const here = fileURLToPath(new URL(".", import.meta.url))
const out = fileURLToPath(new URL("../../browser-benchmark-dist/compare/", import.meta.url))
const target = process.env.COMPARE_TARGET ?? "mun"
const entries: Record<string, string> = { mun: "mun.ts", vue: "vue.ts", react: "react.tsx", dom: "dom.ts" }

export default defineConfig({
  root: here,
  cacheDir: fileURLToPath(new URL("../../node_modules/.vite-mun-compare-bench", import.meta.url)),
  plugins: [munPlugin(), vue()],
  define: { "process.env.NODE_ENV": JSON.stringify("production"), __VUE_OPTIONS_API__: "false", __VUE_PROD_DEVTOOLS__: "false" },
  // One bundle per implementation, so size and heap include nothing from the others.
  build: target === "ssr"
    ? { ssr: "ssr.ts", outDir: `${out}ssr`, emptyOutDir: true, minify: false }
    : { outDir: `${out}${target}`, emptyOutDir: true, minify: process.env.COMPARE_DEBUG ? false : "esbuild", modulePreload: false, lib: { entry: entries[target], formats: ["es"], fileName: () => "app.js" } },
  ssr: { noExternal: true },
})
