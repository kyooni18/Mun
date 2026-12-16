import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, expect } from "@playwright/test"
import { createServer as createViteServer } from "vite"
import { munPlugin } from "../packages/vite/dist/index.js"

// The forms fixture (tests/fixtures/forms) served with real SSR and hydrated in
// Chromium: focus, Enter, IME composition and submission behave as in a browser.
const root = fileURLToPath(new URL("./fixtures/forms/", import.meta.url))

async function startServer() {
  let vite
  const server = createServer(async (req, res) => {
    if (req.url === "/" || req.url?.startsWith("/?")) {
      try {
        const { default: App } = await vite.ssrLoadModule("/Account.mun")
        const { renderToHTML } = await vite.ssrLoadModule("@mun-ui/web")
        const template = await readFile(new URL("index.html", `file://${root}`), "utf8")
        const html = await vite.transformIndexHtml("/", template.replace("<!--mun-html-->", renderToHTML(App)))
        res.writeHead(200, { "Content-Type": "text/html" }).end(html)
      } catch (error) {
        res.writeHead(500).end(String(error?.stack ?? error))
      }
      return
    }
    vite.middlewares(req, res, () => res.writeHead(404).end())
  })
  vite = await createViteServer({ root, configFile: false, logLevel: "error", plugins: [munPlugin()], server: { middlewareMode: true, hmr: false }, appType: "custom" })
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
  return { url: `http://127.0.0.1:${server.address().port}/`, close: async () => { server.close(); await vite.close() } }
}

test("forms fixture in Chromium: button roles, Enter submits once, reset restores state", { timeout: 90_000 }, async () => {
  const server = await startServer()
  const browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()) })
    await page.goto(server.url)
    await page.waitForFunction(() => window.munHydrated === true)

    const name = page.getByRole("textbox", { name: "Display name" })
    const status = page.getByText(/^(Not saved|Saved .*)$/)
    const summary = page.getByText(/^Name: /)

    await page.getByRole("button", { name: "Cancel" }).click()
    await expect(status).toHaveText("Not saved")

    await name.focus()
    await name.press("End")
    await page.keyboard.type("!")
    await name.press("Enter")
    await expect(status).toHaveText("Saved Alice! (1)")
    await expect(summary).toHaveText("Name: Alice!, notify: false, actions: 1")

    await page.getByRole("button", { name: "Save" }).click()
    await expect(status).toHaveText("Saved Alice! (2)")
    await expect(summary).toContainText("actions: 2")

    await page.getByRole("checkbox", { name: "Email me about replies" }).check()
    await name.fill("")
    await name.press("Enter")
    await expect(page.getByText("Enter a display name.")).toBeVisible()
    assert.equal(await name.evaluate(node => document.activeElement === node), true)

    const node = await name.elementHandle()
    await page.getByRole("button", { name: "Undo changes" }).click()
    await expect(name).toHaveValue("Alice")
    // Enter on the invalid form still activated the submit Button (actions: 3); only the save was blocked.
    await expect(summary).toHaveText("Name: Alice, notify: false, actions: 3")
    await expect(page.getByText("Enter a display name.")).toHaveCount(0)
    assert.equal(await node.evaluate(element => element.isConnected), true, "reset keeps the input node")

    const destructive = page.getByRole("button", { name: "Delete account" })
    assert.equal(await destructive.evaluate(node => getComputedStyle(node).color), "rgb(215, 0, 21)")
    await page.addStyleTag({ content: "button { color: rgb(1, 2, 3) }" })
    assert.equal(await destructive.evaluate(node => getComputedStyle(node).color), "rgb(1, 2, 3)", "author CSS overrides the destructive tint")

    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
  }
})
