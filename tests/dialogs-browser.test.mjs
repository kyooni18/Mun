import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { chromium, expect } from "@playwright/test"
import { munPlugin } from "@mun-ui/vite"
import { createServer } from "vite"

test("alerts, confirmation dialogs and sheets answer roles, Return, Escape and focus", { timeout: 60000 }, async () => {
  const server = await createServer({
    configFile: false,
    logLevel: "error",
    root: fileURLToPath(new URL("./fixtures/dialogs", import.meta.url)),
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
    const log = page.getByText(/^log/)
    const alert = page.getByRole("alertdialog")
    const sheet = page.getByRole("dialog")
    const opener = name => page.getByRole("button", { name, exact: true })

    // Return presses the first button without a role; focus goes back to the opener.
    await opener("Save").click()
    await expect(alert).toContainText("Changes are lost.")
    await expect(alert.getByRole("button", { name: "Try Again" })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(alert).toHaveCount(0)
    await expect(log).toHaveText("log retry")
    await expect(opener("Save")).toBeFocused()

    // Escape presses the cancel-role button, and a click outside does nothing.
    await opener("Save").click()
    await page.mouse.click(5, 5)
    await expect(alert).toHaveCount(1)
    await page.keyboard.press("Escape")
    await expect(alert).toHaveCount(0)
    await expect(log).toHaveText("log cancel")
    await opener("Save").click()
    await alert.getByRole("button", { name: "Discard" }).click()
    await expect(log).toHaveText("log discard")

    // A confirmation dialog adds Cancel and never defaults to the destructive button.
    await opener("Remove").click()
    await expect(alert.getByRole("button", { name: "Cancel" })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(alert).toHaveCount(0)
    await expect(log).toHaveText("log discard")
    await opener("Remove").click()
    await page.keyboard.press("Escape")
    await expect(alert).toHaveCount(0)
    await opener("Remove").click()
    await alert.getByRole("button", { name: "Delete" }).click()
    await expect(log).toHaveText("log delete")

    // A TextField starts focused and selected, and using it keeps the alert open.
    await opener("Name it").click()
    const field = alert.getByRole("textbox", { name: "Name" })
    await expect(field).toBeFocused()
    await field.click()
    await expect(alert).toHaveCount(1)
    await field.fill("new")
    await page.keyboard.press("Enter")
    await expect(alert).toHaveCount(0)
    await expect(log).toHaveText("log renamed new")

    // .sheet(item:), @Environment(\.dismiss) and keyboardShortcut.
    await opener("Move it").click()
    await expect(sheet).toContainText("Moving a.md")
    const path = sheet.getByRole("textbox", { name: "Path" })
    await expect(path).toBeFocused()
    await page.keyboard.press("Enter") // Move is disabled while the path is empty.
    await page.mouse.click(5, 5) // A sheet with Cancel is not dismissed from outside.
    await expect(sheet).toHaveCount(1)
    await path.fill("b.md")
    // Its heading names it, and drawing it again must not make it appear again.
    await expect(page.getByRole("dialog", { name: "Moving a.md" })).toContainText("shown 1")

    // A sheet over a sheet: Tab reaches a frame in it, and closing returns to its opener.
    await opener("Check").click()
    const upper = sheet.last()
    await expect(opener("Close")).toBeFocused()
    await page.keyboard.press("Shift+Tab")
    await expect(upper.locator("iframe")).toBeFocused()
    await opener("Close").click()
    await expect(sheet).toHaveCount(1)
    await expect(opener("Check")).toBeFocused()
    // onDismiss runs once, also when the binding closed it.
    await expect(sheet).toContainText("shown 11")
    await path.focus()
    await page.keyboard.press("Enter")
    await expect(sheet).toHaveCount(0)
    await expect(log).toHaveText("log moved b.md")
    await expect(opener("Move it")).toBeFocused()
    await opener("Move it").click()
    await page.keyboard.press("Escape")
    await expect(sheet).toHaveCount(0)
    await expect(log).toHaveText("log moved b.md")
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
