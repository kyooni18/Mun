import { chromium } from "@playwright/test"
import { build } from "vite"
import { fileURLToPath } from "node:url"

const bundle = await build({
  configFile: false,
  logLevel: "error",
  build: {
    write: false,
    lib: { entry: fileURLToPath(new URL("flat-workload.js", import.meta.url)), name: "workload", formats: ["iife"] },
    minify: "esbuild",
  },
})
const browser = await chromium.launch({ executablePath: process.env.MUN_CHROMIUM_EXECUTABLE ?? process.env.CHROMIUM_PATH })
try {
  console.log("Chromium", browser.version())
  const page = await browser.newPage()
  await page.addScriptTag({ content: bundle[0].output[0].code })
  for (const mode of process.argv.length > 2 ? process.argv.slice(2) : ["plain", "keyed", "compiled"]) {
    if (!["plain", "keyed", "compiled"].includes(mode)) throw new Error("Unknown workload " + mode)
    for (const full of [false, true]) {
      const samples = await page.evaluate(async args => {
        const times = []
        for (let round = 0; round < 3; round++) times.push(...await workload.run(...args))
        return times.sort((a, b) => a - b)
      }, [mode, full])
      console.log(mode, full ? "full" : "single", "median / p95 (ms)", samples[75].toFixed(2), samples[142].toFixed(2))
    }
  }
} finally {
  await browser.close()
}
