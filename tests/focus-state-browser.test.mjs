import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { chromium, expect } from "@playwright/test"
import { munPlugin } from "@mun-ui/vite"
import { createServer } from "vite"

test("@FocusState, .focused and .onExitCommand in a real browser", { timeout: 60000 }, async () => {
  const server = await createServer({
    configFile: false,
    logLevel: "error",
    root: fileURLToPath(new URL("./fixtures/focus-state", import.meta.url)),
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
    const name = page.getByRole("textbox", { name: "Name" })
    const find = page.getByRole("textbox", { name: "Find" })
    const replace = page.getByRole("textbox", { name: "Replace" })
    const status = page.getByText(/^name/)
    const field = page.getByText(/^field/)

    // .onAppear gives an equals case the focus.
    await expect(find).toBeFocused()
    await expect(field).toHaveText("field find")

    // The value follows the user's focus and moves it from code, selecting the text.
    await name.click()
    await expect(status).toHaveText("name true commits 0 exits 0 0 submits 0")
    await expect(field).toHaveText("field null")
    await page.keyboard.press("Shift+Enter")
    await expect(status).toHaveText("name true commits 0 exits 0 0 submits 1")
    await page.keyboard.press("Escape")
    await expect(status).toHaveText("name false commits 1 exits 1 0 submits 1")
    await expect(name).not.toBeFocused()
    await page.getByRole("button", { name: "Focus" }).click()
    await expect(name).toBeFocused()
    await page.keyboard.type("new")
    await expect(name).toHaveValue("new")

    await page.getByRole("button", { name: "Go to replace" }).click()
    await expect(replace).toBeFocused()
    await expect(field).toHaveText("field replace")
    await expect(status).toHaveText("name false commits 2 exits 1 0 submits 1")
    await find.click()
    await expect(field).toHaveText("field find")

    // Removing the focused View leaves the value alone, and it takes the focus again.
    await page.getByRole("button", { name: "Hide" }).evaluate(button => button.click())
    await expect(find).toHaveCount(0)
    await expect(field).toHaveText("field find")
    await page.getByRole("button", { name: "Show" }).evaluate(button => button.click())
    await expect(find).toBeFocused()
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
