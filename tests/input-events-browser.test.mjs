import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { chromium, expect } from "@playwright/test"
import { munPlugin } from "@mun-ui/vite"
import { createServer } from "vite"

test("onKeyPress and onContinuousHover in a real browser", { timeout: 60000 }, async () => {
  const server = await createServer({
    configFile: false,
    logLevel: "error",
    root: fileURLToPath(new URL("./fixtures/input-events", import.meta.url)),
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
    const frame = await page.getByRole("group", { name: "Input events" }).boundingBox()
    assert.deepEqual([frame.width, frame.height], [400, 300])
    const status = page.getByText(/^steps/)
    const hover = page.getByText(/^hover/)

    // Down, then repeats, then up; every branch of the conditional action.
    await page.keyboard.down("ArrowRight")
    await expect(status).toHaveText("steps 1 held true inner 0")
    await page.keyboard.down("ArrowRight")
    await page.keyboard.down("ArrowRight")
    await expect(status).toHaveText("steps 12 held true inner 0")
    await page.keyboard.up("ArrowRight")
    await expect(status).toHaveText("steps 12 held false inner 0")
    await page.keyboard.press("ArrowRight")
    await expect(status).toHaveText("steps 0 held false inner 0")

    // The innermost handler takes the key; command keys belong to the browser.
    await page.keyboard.press("i")
    await page.keyboard.press("Control+ArrowRight")
    await expect(status).toHaveText("steps 0 held false inner 1")

    // A focused text field keeps its keys; a focused Button does not use arrows.
    await page.getByRole("textbox", { name: "Note" }).focus()
    await page.keyboard.type("i")
    await page.keyboard.press("ArrowRight")
    await expect(status).toHaveText("steps 0 held false inner 1")
    await page.getByRole("button", { name: "Press" }).click()
    await expect(status).toHaveText("steps 10 held false inner 1")
    await page.keyboard.press("ArrowRight")
    await expect(status).toHaveText("steps 11 held false inner 1")

    const area = await page.locator('[data-mun="ContinuousHover"] [data-mun="ZStack"]').first().boundingBox()
    await page.mouse.move(area.x + 30, area.y + 40)
    await expect(hover).toHaveText("hover true 30 40")
    await page.mouse.move(area.x + 30, area.y + 180)
    await expect(hover).toHaveText("hover false 30 40")
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
