import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { chromium, expect } from "@playwright/test"
import { munPlugin } from "@mun-ui/vite"
import { createServer } from "vite"

test("menus and context menus: web popups, and a presenter that draws them instead", { timeout: 60000 }, async () => {
  const server = await createServer({
    configFile: false,
    logLevel: "error",
    root: fileURLToPath(new URL("./fixtures/menus", import.meta.url)),
    plugins: [munPlugin()],
    server: { port: 0, host: "127.0.0.1" },
  })
  await server.listen()
  let browser
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(server.resolvedUrls.local[0])
    const log = page.getByText(/^log /)
    const contextMenu = page.locator('[data-mun="ContextMenu"]')
    const options = page.locator('summary', { hasText: "Options" })

    // Web drawing: nothing exists until the secondary click, a choice runs and closes.
    await expect(contextMenu).toHaveCount(0)
    await page.getByText("a.md", { exact: true }).click({ button: "right" })
    await expect(contextMenu).toBeVisible()
    await expect(contextMenu).toHaveCSS("position", "fixed")
    await expect(contextMenu.getByRole("menuitem", { name: "Rename a.md" })).toBeFocused()
    await contextMenu.getByRole("menuitem", { name: "Rename a.md" }).click()
    await expect(log).toContainText("log rename a.md")
    await expect(contextMenu).toHaveCount(0)
    await page.getByText("a.md", { exact: true }).click({ button: "right" })
    await page.keyboard.press("Escape")
    await expect(contextMenu).toHaveCount(0)
    await options.click()
    await page.getByRole("menuitem", { name: "Notes" }).click()
    await expect(log).toContainText("log original")

    // A presenter receives the items as data; the chosen id runs the current action.
    await page.evaluate(() => {
      window.munTest.setMenuPresenter(request => new Promise(resolve => { window.pending = { request, resolve } }))
    })
    const choose = path => page.evaluate(titles => {
      let items = window.pending.request.items
      let found
      for (const title of titles) {
        found = items.find(item => item.title === title)
        items = found?.items ?? []
      }
      window.pending.resolve(found?.id ?? null)
    }, path)
    const items = () => page.evaluate(() => JSON.parse(JSON.stringify(window.pending.request.items, (key, value) => key === "id" ? undefined : value)))

    await options.click()
    await expect.poll(() => page.evaluate(() => Boolean(window.pending))).toBe(true)
    assert.deepEqual(await items(), [
      { type: "header", title: "Sort By" },
      { type: "item", title: "Name", enabled: true, checked: true },
      { type: "item", title: "Date", enabled: true, checked: false },
      { type: "separator" },
      { type: "item", title: "Folders on Top", enabled: true, checked: true },
      { type: "separator" },
      { type: "header", title: "Recent" },
      { type: "item", title: "Notes", enabled: true, help: "/tmp/notes" },
      { type: "item", title: "Other", enabled: true, help: "/tmp/notes" },
      { type: "separator" },
      { type: "submenu", title: "More", enabled: true, items: [{ type: "item", title: "Deeper", enabled: true }] },
    ])
    await expect(page.getByRole("menuitem", { name: "Notes" })).toBeHidden()
    await choose(["Date"])
    await expect(log).toContainText("sort date")
    await options.click()
    await choose(["Folders on Top"])
    await expect(log).toContainText("folders false")
    await options.click()
    await choose(["More", "Deeper"])
    await expect(log).toContainText("log deeper")

    await options.click()
    await page.getByRole("button", { name: "Remove first recent" }).click()
    await expect(page.locator('[data-mun-menu-content] button').filter({ hasText: "Notes" })).toHaveCount(1)
    await choose(["Notes"])
    await expect(options).toHaveAttribute("aria-expanded", "false")
    await expect(log).toContainText("log deeper")
    await options.click()
    await choose(["Notes"])
    await expect(log).toContainText("log replacement")

    await page.getByText("b.md", { exact: true }).click({ button: "right" })
    await expect(contextMenu).toBeHidden()
    assert.deepEqual(await items(), [
      { type: "item", title: "Rename b.md", enabled: true },
      { type: "item", title: "Locked", enabled: false },
      { type: "separator" },
      { type: "item", title: "Delete", enabled: true, destructive: true },
    ])
    await choose(["Delete"])
    await expect(log).toContainText("log delete b.md")
    await expect(page.getByText("b.md", { exact: true })).toHaveCount(0)
    await expect(contextMenu).toHaveCount(0)

    // Text fields keep the browser's own menu.
    await page.evaluate(() => { window.pending = undefined })
    await page.getByRole("textbox", { name: "Field" }).click({ button: "right" })
    await expect(contextMenu).toHaveCount(0)
    assert.equal(await page.evaluate(() => Boolean(window.pending)), false)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
