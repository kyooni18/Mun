import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { chromium, expect } from "@playwright/test"
import { munPlugin } from "@mun-ui/vite"
import { createServer } from "vite"

test("a grouped Form with Section header/footer, LabeledContent and prompts in a real browser", { timeout: 60000 }, async () => {
  const server = await createServer({
    configFile: false,
    logLevel: "error",
    root: fileURLToPath(new URL("./fixtures/settings-form", import.meta.url)),
    plugins: [munPlugin()],
    server: { port: 0, host: "127.0.0.1" },
  })
  await server.listen()
  let browser
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
    const page = await browser.newPage({ viewport: { width: 460, height: 620 } })
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(server.resolvedUrls.local[0])

    const sections = page.locator('[data-mun="Section"]')
    await expect(sections).toHaveCount(3)
    await expect(sections.locator("[data-mun-section-header]")).toHaveText(["Account", "Editor"])
    await expect(sections.locator("[data-mun-section-footer]")).toHaveText(["Changes apply at once.", "Last words"])
    // The rows are one card; the header sits outside it.
    const card = await sections.nth(1).locator("[data-mun-section-content]").evaluate(element => {
      const style = getComputedStyle(element)
      return { radius: style.borderRadius, rows: element.children.length, separator: getComputedStyle(element.children[1]).borderTopStyle }
    })
    assert.deepEqual(card, { radius: "9px", rows: 4, separator: "solid" })
    await expect(page.locator("form")).toHaveCount(0)

    // The title names the field and the prompt is its placeholder.
    const server_ = page.getByRole("textbox", { name: "Server" })
    await expect(server_).toHaveAttribute("placeholder", "https://notes.example.com")
    await server_.fill("a")
    const token = page.locator('input[type="password"]')
    await expect(token).toHaveAttribute("placeholder", "64 hexadecimal digits")
    await token.fill("b")

    await page.getByRole("combobox", { name: "Line Spacing" }).selectOption({ label: "Relaxed" })
    await page.getByRole("button", { name: "Increase Font size" }).click()
    // A grouped Toggle is a switch: title leading, control trailing.
    const toggle = page.getByRole("checkbox", { name: "Check Spelling" })
    const label = await page.locator('[data-mun="Toggle"]').boundingBox()
    const box = await toggle.boundingBox()
    assert.equal(box.width, 26)
    assert.ok(box.x + box.width > label.x + label.width - 14, "switch is trailing")
    await toggle.click()
    await expect(page.getByText(/^state/)).toHaveText("state a|b|relaxed|16|false")

    // LabeledContent keeps its title leading and its value trailing.
    const version = page.locator('[data-mun="LabeledContent"]').filter({ hasText: "Version" })
    const row = await version.boundingBox()
    const value = await version.getByText("1.0").boundingBox()
    assert.ok(value.x + value.width > row.x + row.width - 14, "value is trailing")

    if (process.env.MUN_SNAPSHOT) await page.screenshot({ path: process.env.MUN_SNAPSHOT })
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
