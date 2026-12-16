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

async function withPage(run) {
  const server = await startServer()
  const browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()) })
    await page.goto(server.url)
    await page.waitForFunction(() => window.munHydrated === true)
    await run(page)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
  }
}

test("forms fixture in Chromium: button roles, Enter submits once, reset restores state", { timeout: 90_000 }, () => withPage(async page => {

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
}))

test("text input semantics in Chromium: re-renders keep node, focus and caret; IME composition is not broken or submitted", { timeout: 90_000 }, () => withPage(async page => {
  const status = page.getByText(/^(Not saved|Saved .*)$/)
  const email = page.getByRole("textbox", { name: "Email" })
  const name = page.getByRole("textbox", { name: "Display name" })
  const echo = page.getByText(/^Email: /)
  const typeChanges = await email.evaluate(node => {
    window.typeChanges = 0
    new MutationObserver(records => { window.typeChanges += records.length }).observe(node, { attributes: true, attributeFilter: ["type"] })
    window.emailNode = node
    return node.type
  })
  assert.equal(typeChanges, "email")

  // Each keystroke re-renders (the echo Text and the state-dependent submitLabel).
  await email.focus()
  await email.press("Home")
  await page.keyboard.type("xy")
  await expect(echo).toHaveText("Email: xyalice@example.com, code: ")
  await email.press("End")
  for (let i = 0; i < 12; i++) await email.press("Backspace")
  await expect(email).toHaveAttribute("enterkeyhint", "next")
  await page.keyboard.type("@b.c")
  await expect(email).toHaveAttribute("enterkeyhint", "go")
  await expect(email).toHaveValue("xyalice@b.c")
  assert.deepEqual(await email.evaluate(node => [node === window.emailNode, document.activeElement === node, window.typeChanges, node.type]), [true, true, 0, "email"])

  // Caret and selection survive a binding round trip in a text field.
  await name.focus()
  await name.evaluate(node => node.setSelectionRange(2, 2))
  await page.keyboard.type("Z")
  await expect(name).toHaveValue("AlZice")
  assert.deepEqual(await name.evaluate(node => [node.selectionStart, node.selectionEnd]), [3, 3])

  // IME through CDP: every composition step re-renders through the binding.
  const cdp = await page.context().newCDPSession(page)
  const compose = async (...steps) => { for (const text of steps) await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }) }
  const summary = page.getByText(/^Name: /)
  await name.press("End")
  await compose("ㅎ", "하", "한")
  await cdp.send("Input.insertText", { text: "한" })
  await compose("ㄱ", "그", "글")
  await cdp.send("Input.insertText", { text: "글" })
  await expect(name).toHaveValue("AlZice한글")
  await expect(summary).toContainText("Name: AlZice한글,")

  // A real IME commits with keydown "Process" (keyCode 229); it must not submit.
  await compose("に", "にほ", "にほん")
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "Enter", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 })
  await cdp.send("Input.insertText", { text: "日本" })
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 })
  await expect(name).toHaveValue("AlZice한글日本")
  await expect(summary).toContainText("Name: AlZice한글日本,")
  await expect(status).toHaveText("Not saved")

  // Some IME/browser pairs send a plain Enter keydown with isComposing set: Form cancels it.
  await compose("か")
  await page.keyboard.press("Enter")
  await cdp.send("Input.insertText", { text: "か" })
  await expect(status).toHaveText("Not saved")
  await expect(name).toHaveValue("AlZice한글日本か")

  // After composition, Enter submits as usual.
  await name.press("Enter")
  await expect(status).toHaveText("Saved AlZice한글日本か (1)")
}))

test("state semantics in Chromium: the accessibility tree reports pressed, expanded, current page and search; keyboard toggles in place", { timeout: 90_000 }, () => withPage(async page => {
  // Chromium's own accessibility tree (CDP), not just DOM attributes.
  const cdp = await page.context().newCDPSession(page)
  const ax = async name => {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree")
    const node = nodes.find(entry => !entry.ignored && entry.name?.value === name && entry.role?.value !== "StaticText")
    assert.ok(node, `no accessibility node named ${name}`)
    return { role: node.role?.value, ...Object.fromEntries((node.properties ?? []).map(property => [property.name, property.value?.value])) }
  }
  assert.equal((await ax("Account")).role, "link")
  assert.equal(await page.getByRole("link", { name: "Account" }).getAttribute("aria-current"), "page")
  assert.equal((await ax("Search settings")).role, "searchbox")
  assert.equal((await ax("Compact layout")).pressed, "false")
  assert.equal((await ax("Show advanced")).expanded, false)

  const compact = page.getByRole("button", { name: "Compact layout", pressed: false })
  await compact.focus()
  await page.keyboard.press("Space")
  await expect(page.getByRole("button", { name: "Compact layout", pressed: true })).toBeFocused()
  assert.equal((await ax("Compact layout")).pressed, "true")
  assert.equal(await page.getByRole("button", { name: "Compact layout" }).getAttribute("title"), "Show fewer details per row")

  await page.getByRole("button", { name: "Show advanced" }).press("Enter")
  await expect(page.getByRole("button", { name: "Hide advanced", expanded: true })).toBeFocused()
  assert.equal((await ax("Hide advanced")).expanded, true)
  await expect(page.locator("#advanced")).toHaveText("Sessions: 2")
}))
