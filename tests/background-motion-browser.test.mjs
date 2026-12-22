import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { chromium } from "@playwright/test"
import { munPlugin } from "@mun-ui/vite"
import { createServer } from "vite"

test("the first .background change after mount animates and keeps its alignment", { timeout: 60000 }, async () => {
  const server = await createServer({
    configFile: false,
    logLevel: "error",
    root: fileURLToPath(new URL("./fixtures/background-motion", import.meta.url)),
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
    await page.goto(server.resolvedUrls.local[0])
    const position = () => page.evaluate(() => getComputedStyle(document.getElementById("aligned")).backgroundPosition)
    const authored = await position()

    await page.getByRole("button", { name: "Change" }).click()
    await page.waitForTimeout(1500)
    const color = await page.evaluate(() => getComputedStyle(document.getElementById("animated")).backgroundColor)
    assert.ok(color !== "rgb(200, 0, 0)" && color !== "rgb(0, 0, 200)", `the colour is between both ends: ${color}`)
    assert.equal(await position(), authored, "a new image keeps the alignment")
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
