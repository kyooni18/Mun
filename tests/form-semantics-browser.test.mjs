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
        const { default: App } = await vite.ssrLoadModule(req.url.includes("view=Reset") ? "/Reset.mun" : "/Account.mun")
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

async function withPage(run, path = "") {
  const server = await startServer()
  const browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()) })
    await page.goto(server.url + path)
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

test("reset in Chromium restores native inputs, Switch, radio pickers and ContentEditable through their bindings", { timeout: 90_000 }, () => withPage(async page => {
  const state = page.getByText(/^state: /)
  const initial = "state: Ada false true 2 0.5 m a free hello"
  await expect(state).toHaveText(initial)
  await page.getByRole("textbox", { name: "Name" }).fill("Bob")
  await page.getByRole("checkbox", { name: "Notify" }).check()
  await page.getByRole("switch", { name: "Wi-Fi" }).click()
  await page.getByRole("button", { name: "Increase Count" }).click()
  await page.getByRole("slider").fill("0.8")
  await page.getByRole("combobox", { name: "Size" }).selectOption("l")
  await page.getByText("Berry", { exact: true }).click()
  await page.getByRole("radio", { name: "Pro" }).check()
  const note = page.locator("[contenteditable]")
  await note.click()
  await page.keyboard.press("End")
  await page.keyboard.type("!")
  await expect(state).toHaveText("state: Bob true false 3 0.8 l b pro hello!")

  await page.getByRole("button", { name: "Reset" }).click()
  // Known limit (FORMS.md): a Stepper has no element holding its value and keeps 3.
  await expect(state).toHaveText(initial.replace(" 2 ", " 3 "))
  await expect(page.getByRole("switch", { name: "Wi-Fi" })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByRole("radio", { name: "Apple" })).toBeChecked()
  await expect(page.getByRole("radio", { name: "Free" })).toBeChecked()
  await expect(note).toHaveText("hello")
}, "?view=Reset"))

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
  await expect(page.locator("#advanced")).toContainText("Sessions: 2")
}))

test("landmarks, headings and lists in Chromium: the accessibility tree, and browser defaults do not move pixels", { timeout: 90_000 }, () => withPage(async page => {
  const cdp = await page.context().newCDPSession(page)
  const tree = async () => {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree")
    const byId = new Map(nodes.map(node => [node.nodeId, node]))
    const level = node => node.properties?.find(property => property.name === "level")?.value?.value
    // Roles in document order (a depth-first walk), with heading levels and names.
    const ordered = []
    const walk = node => { ordered.push(node); for (const id of node.childIds ?? []) if (byId.has(id)) walk(byId.get(id)) }
    walk(nodes.find(node => !node.parentId))
    return ordered.filter(node => !node.ignored && ["main", "banner", "navigation", "heading", "list", "listitem", "status"].includes(node.role?.value))
      .map(node => `${node.role.value}${level(node) ? level(node) : ""}${node.name?.value ? `:${node.name.value}` : ""}${node.role.value === "listitem" ? `<${byId.get(node.parentId)?.role?.value}` : ""}`)
  }
  assert.deepEqual(await tree(), ["banner", "heading1:Account settings", "navigation:Settings sections", "main", "status"])

  await page.getByRole("button", { name: "Show advanced" }).click()
  await expect(page.getByRole("list")).toBeVisible()
  assert.deepEqual(await tree(), ["banner", "heading1:Account settings", "navigation:Settings sections", "main", "heading2:Sessions: 2", "list", "listitem1<list", "listitem1<list", "status"])
  await page.getByRole("button", { name: "Compact layout" }).click()
  await expect(page.getByRole("heading", { level: 3, name: "Sessions: 2" })).toBeVisible()

  // The reset sheet keeps the stack/Text look: no heading font or margins, no list bullets or padding.
  const look = await page.evaluate(() => {
    const style = selector => { const s = getComputedStyle(document.querySelector(selector)); return { font: s.font, margin: s.margin, padding: s.padding, listStyle: s.listStyleType } }
    return { h1: style("h1"), h3: style("h3"), text: style("[role=status]"), ul: style("ul[role=list]"), li: style("li"), main: style("main"), header: style("header"), mainDisplay: getComputedStyle(document.querySelector("main")).display, h1Display: getComputedStyle(document.querySelector("h1")).display }
  })
  assert.equal(look.h1.font, look.text.font, "an h1 keeps the Text font")
  assert.equal(look.h3.font, look.text.font)
  assert.equal(look.h1.margin, "0px")
  assert.equal(look.ul.padding, "0px")
  assert.equal(look.ul.margin, "0px")
  assert.equal(look.ul.listStyle, "none")
  assert.equal(look.li.listStyle, "none")
  assert.equal(look.header.padding, "0px 0px 8px", ".padding(.bottom, 8) still wins over the reset")
  assert.equal(look.mainDisplay, "flex")
  assert.equal(look.h1Display, "block", "a flex item, blockified exactly as the span was")
}))
