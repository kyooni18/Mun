import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { chromium } from "@playwright/test"
import { munPlugin } from "@mun-ui/vite"
import { createServer } from "vite"

test("a GeometryReader fills both axes and follows a resize both ways", { timeout: 60000 }, async () => {
  const server = await createServer({
    configFile: false,
    logLevel: "error",
    root: fileURLToPath(new URL("./fixtures/geometry-reader", import.meta.url)),
    plugins: [munPlugin()],
    server: { port: 0, host: "127.0.0.1" },
  })
  await server.listen()
  let browser
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", error => errors.push(error.message))

    for (const [width, height] of [[1280, 800], [700, 420], [1280, 800]]) {
      await page.setViewportSize({ width, height })
      if (page.url() === "about:blank") await page.goto(server.resolvedUrls.local[0])
      // The content is as large as the last measured proxy, so it settles after its reader.
      const settled = await page.waitForFunction(({ width, height }) => {
        const header = document.querySelector('[aria-label="header"]')?.getBoundingClientRect().height
        if (!header) return false
        const half = (height - header) / 2
        const expected = { top: [0, header, width, half], left: [0, header + half, width / 2, half], right: [width / 2, header + half, width / 2, half] }
        return Object.entries(expected).every(([name, box]) => {
          const content = document.querySelector(`[aria-label="${name}"]`)
          return [content, content?.closest('[data-mun="GeometryReader"]')].every(node => {
            const rect = node?.getBoundingClientRect()
            return rect && [rect.x, rect.y, rect.width, rect.height].every((value, index) => Math.abs(value - box[index]) < 0.1)
          })
        })
      }, { width, height }, { timeout: 5000 }).catch(() => undefined)
      assert.ok(settled, `readers and their content fill ${width}x${height}`)
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
