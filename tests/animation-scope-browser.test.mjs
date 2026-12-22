import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { chromium } from "@playwright/test"
import { munPlugin } from "@mun-ui/vite"
import { createServer } from "vite"

test(".animation(_:value:) on a custom View drives the modifiers inside its body", { timeout: 60000 }, async () => {
  const server = await createServer({
    configFile: false,
    logLevel: "error",
    root: fileURLToPath(new URL("./fixtures/animation-scope", import.meta.url)),
    plugins: [munPlugin()],
    server: { port: 0, host: "127.0.0.1" },
  })
  await server.listen()
  let browser
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
    // Offsets 700ms after the press: a 0.4s curve has finished, a 4s one is near 17.
    const press = async name => {
      const page = await browser.newPage()
      const errors = []
      page.on("pageerror", error => errors.push(error.message))
      await page.goto(server.resolvedUrls.local[0])
      await page.getByRole("button", { name, exact: true }).click()
      await page.waitForTimeout(700)
      const offsets = await page.evaluate(() => Object.fromEntries(["outer", "unrelated", "plain", "disabled", "inner", "container"].map(id =>
        [id, parseFloat(getComputedStyle(document.getElementById(id).parentElement).translate) || 0])))
      assert.deepEqual(errors, [])
      await page.close()
      return offsets
    }
    const moving = (value, message) => assert.ok(value > 0 && value < 90, `${message}: ${value}`)

    for (const name of ["Move", "Move in withAnimation"]) {
      const offsets = await press(name)
      moving(offsets.outer, `${name}: the outer animation reaches the body`)
      moving(offsets.container, `${name}: an unchanged inner value defers to the enclosing animation`)
      assert.equal(offsets.inner, 100, `${name}: an animation inside the body takes precedence`)
      assert.equal(offsets.plain, 100)
      assert.equal(offsets.disabled, 100)
    }
    assert.equal((await press("Move other")).unrelated, 100, "an unchanged value animates nothing")
    const gate = await press("Open gate")
    assert.ok(gate.container > 0 && gate.container < gate.outer, `the innermost changed animation wins: ${gate.container} < ${gate.outer}`)
  } finally {
    await browser?.close()
    await server.close()
  }
})
