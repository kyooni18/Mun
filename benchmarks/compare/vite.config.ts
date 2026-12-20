import { fileURLToPath, URL } from "node:url"
import vue from "@vitejs/plugin-vue"
import { svelte } from "@sveltejs/vite-plugin-svelte"
import { munPlugin } from "@mun-ui/vite"
import { defineConfig, type Plugin } from "vite"

const here = fileURLToPath(new URL(".", import.meta.url))
const out = fileURLToPath(new URL("../../browser-benchmark-dist/compare/", import.meta.url))
const target = process.env.COMPARE_TARGET ?? "mun"
const entries: Record<string, string> = {
  mun: "mun.ts", "mun-direct": "mun-direct.ts", "mun-react": "mun-react.ts", "mun-vue": "mun-vue.ts",
  vue: "vue.ts", svelte: "svelte.ts", react: "react.tsx", "react-compiler": "react.tsx", dom: "dom.ts",
}

// The React entry, run through React Compiler. App.tsx keeps its memo() rows.
const reactCompiler: Plugin = {
  name: "react-compiler",
  enforce: "pre",
  async transform(code, id) {
    if (!id.endsWith(".tsx")) return
    const { transformAsync } = await import(/* @vite-ignore */ ["@babel", "core"].join("/"))
    const result = await transformAsync(code, {
      filename: id, babelrc: false, configFile: false, sourceMaps: true,
      parserOpts: { plugins: ["jsx", "typescript"] },
      plugins: ["babel-plugin-react-compiler"],
    })
    return result?.code ? { code: result.code, map: result.map } : undefined
  },
}

export default defineConfig({
  root: here,
  cacheDir: fileURLToPath(new URL("../../node_modules/.vite-mun-compare-bench", import.meta.url)),
  plugins: [...(target === "react-compiler" ? [reactCompiler] : []), munPlugin(), vue(), svelte({ compilerOptions: { generate: target === "ssr" ? "server" : "client" } })],
  define: { "process.env.NODE_ENV": JSON.stringify("production"), __VUE_OPTIONS_API__: "false", __VUE_PROD_DEVTOOLS__: "false" },
  // One bundle per implementation, so size and heap include nothing from the others.
  build: target === "ssr"
    ? { ssr: "ssr.ts", outDir: `${out}ssr`, emptyOutDir: true, minify: false }
    : { outDir: `${out}${target}`, emptyOutDir: true, minify: process.env.COMPARE_DEBUG ? false : "esbuild", modulePreload: false, lib: { entry: entries[target], formats: ["es"], fileName: () => "app.js" } },
  ssr: { noExternal: true },
})
