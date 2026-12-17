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
// Run separately from latency measurements. GC and heap accounting here are
// Chromium-specific, and the reported heap excludes native DOM storage.
async function memory(page) {
  const session = await page.context().newCDPSession(page)
  const sample = async () => {
    await session.send("HeapProfiler.collectGarbage")
    const { nodes } = await session.send("Memory.getDOMCounters")
    const { usedSize } = await session.send("Runtime.getHeapUsage")
    return { nodes, heapKiB: Math.round(usedSize / 1024) }
  }
  for (let i = 0; i < 11; i++) {
    await page.evaluate(async () => { window.stopRows = await workload.mountRows() })
    if (i === 10) console.log("Mounted", await sample())
    await page.evaluate(() => { window.stopRows(); delete window.stopRows })
    if (i === 0 || i === 10) console.log("After unmount", i + 1, await sample())
  }
  await session.detach()
}

const browser = await chromium.launch({ executablePath: process.env.MUN_CHROMIUM_EXECUTABLE ?? process.env.CHROMIUM_PATH })
try {
  console.log("Chromium", browser.version())
  const page = await browser.newPage()
  await page.addScriptTag({ content: bundle[0].output[0].code })
  for (const mode of process.argv.length > 2 ? process.argv.slice(2) : ["plain", "keyed", "compiled", "reorder"]) {
    if (mode === "memory") {
      await memory(page)
      continue
    }
    if (!["plain", "keyed", "compiled", "reorder", "hydrated"].includes(mode)) throw new Error("Unknown workload " + mode)
    for (const full of [false, true]) {
      const samples = await page.evaluate(async args => {
        const times = []
        for (let round = 0; round < 3; round++) times.push(...await workload.run(...args))
        return times.sort((a, b) => a - b)
      }, [mode, full])
      const operation = mode === "reorder" ? (full ? "reverse" : "swap") : (full ? "full" : "single")
      console.log(mode, operation, "median / p95 (ms)", samples[75].toFixed(2), samples[142].toFixed(2))
    }
  }
} finally {
  await browser.close()
}
