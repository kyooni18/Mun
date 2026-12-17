import { build, version as vite } from "vite"
import { chromium } from "@playwright/test"
import { fileURLToPath } from "node:url"
import { writeFile } from "node:fs/promises"
import { transformMunSource } from "@mun-ui/compiler"

const size = Number(process.env.MUN_SIZE ?? 10000)
if (![100, 1000, 10000].includes(size)) throw new Error("Choose 100, 1000 or 10000 rows")

const builds = await build({
  configFile: false,
  logLevel: "error",
  define: { "process.env.NODE_ENV": JSON.stringify("production"), __VUE_OPTIONS_API__: "true", __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false" },
  plugins: [{
    name: "compile-list", enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("compare-list.mun.ts")) return
      const code = transformMunSource(source, id)
      if (!code.includes("compiledCollectionContent(") || !code.includes("keyIsIndex: true")) throw new Error("Missing compiled collection")
      return code
    },
  }],
  build: {
    write: false, minify: "esbuild",
    lib: { entry: fileURLToPath(new URL("compare-workload.js", import.meta.url)), name: "compare", formats: ["iife"] },
  },
})
const browser = await chromium.launch({ executablePath: process.env.MUN_CHROMIUM_EXECUTABLE })
const quick = process.argv.includes("--quick")
const modes = ["React", "Vue", "Mün JS", "Mün JS shallow", "ForEach", "ForEach shallow", "Text shallow"]
const warmup = quick ? 5 : 15
const samples = quick ? 10 : 50
const rounds = quick ? 1 : 3
const results = []
try {
  const page = await browser.newPage()
  await page.addScriptTag({ content: builds[0].output[0].code })
  const versions = { chromium: browser.version(), node: process.version, vite, ...await page.evaluate(() => compare.versions) }
  console.log(versions)
  for (const stride of [size, 10, 1]) {
    const runs = Object.fromEntries(modes.map(mode => [mode, []]))
    for (let round = 0; round < rounds; round++) {
      const start = (round * 2) % modes.length
      for (const mode of [...modes.slice(start), ...modes.slice(0, start)]) {
        const timings = await page.evaluate(args => compare.run(args), { mode, size, stride, samples, warmup })
        runs[mode].push(timings)
      }
    }
    for (const mode of modes) {
      const sorted = runs[mode].flat().sort((a, b) => a - b)
      const median = sorted[Math.floor(sorted.length / 2)]
      const p95 = sorted[Math.ceil(sorted.length * .95) - 1]
      console.log(size / stride, mode, median.toFixed(2), p95.toFixed(2))
      results.push({ changed: size / stride, mode, median, p95, runs: runs[mode] })
    }
    if (process.env.MUN_RESULTS) await writeFile(process.env.MUN_RESULTS, JSON.stringify({ versions, size, warmup, samples, rounds, results }, null, 2))
  }
} finally {
  await browser.close()
}
