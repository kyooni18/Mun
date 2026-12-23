import assert from "node:assert/strict"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { chromium } from "@playwright/test"
import { munPlugin } from "@mun-ui/vite"
import { build, preview } from "vite"

const root = fileURLToPath(new URL("../output/web-features/", import.meta.url))
const page = {
  // The plugin sees these names, so their code comes with the page.
  mentioned: `import { Button, State, Text, VStack, defineView, initializer, withAnimation, Animation } from "@mun-ui/core/compat"
import { mount } from "@mun-ui/web"
const on = State(false)
const App = defineView("App", { initializers: [initializer("App()", args => args.length === 0)], body: () => VStack(() => [
  Button("Go", () => withAnimation(Animation.linear(2), () => { on.value = !on.value })),
  Text("Box").opacity(on.value ? 0 : 1),
]) })
mount(App(), document.body)
`,
  // It cannot see these; the renderer has to fetch their code itself.
  hidden: `import * as mun from "@mun-ui/core/compat"
import { Button, Text, VStack } from "@mun-ui/core/compat"
import { mount } from "@mun-ui/web"
const style = ["button", "Style"].join(""), popup = ["contextM", "enu"].join("")
const rows = mun.State(["a", "b", "c"]), forEach = (mun as any)[["For", "Each"].join("")]
const lazy = (mun as any)[["Lazy", "VStack"].join("")], onKey = ["onKey", "Press"].join("")
const lines = lazy({ estimatedItemSize: 20 }, ...Array.from({ length: 500 }, (_, index) => mun.viewElement("b", { style: { display: "block", height: "20px" } }, [String(index)])))
mount(VStack(() => [mun.viewElement("section", { style: { height: "100px", overflow: "auto" } }, [lines]), (Text("Keys") as any)[onKey]("k", () => { document.body.dataset.key = "k" }), Button("Turn", () => { rows.value = [...rows.value.slice(1), rows.value[0] + "!"] }), mun.viewElement("p", null, [forEach(rows, (row: string) => row, (row: string) => mun.viewElement("i", null, [row]))]), (Button("Plain", () => {})[style]("borderedProminent") as any)[["accessibilityAdd", "Traits"].join("")](["isToggle", "isSelected"]), Text("Target")[popup](() => [Button("Item", () => {})])]), document.body)
`,
}

test("a production page has the features it mentions at once and fetches a missed one", { timeout: 60000 }, async () => {
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  for (const [name, source] of Object.entries(page)) {
    writeFileSync(join(root, `${name}.ts`), source)
    writeFileSync(join(root, `${name}.html`), `<!doctype html><body><script type="module" src="./${name}.ts"></script>`)
  }
  await build({ root, configFile: false, logLevel: "error", plugins: [munPlugin()], build: { rollupOptions: { input: Object.keys(page).map(name => join(root, `${name}.html`)) } } })
  const entry = name => [...readFileSync(join(root, "dist", `${name}.html`), "utf8").matchAll(/assets\/([a-z-]+)-[\w-]+\.js/g)].map(match => match[1])
  assert.ok(entry("mentioned").includes("motion"))
  for (const missed of ["collections", "dialogs", "input", "lazy", "motion", "controls", "control-styles", "traits"]) assert.ok(!entry("hidden").includes(missed), missed)
  const server = await preview({ root, configFile: false, logLevel: "error", preview: { port: 0, host: "127.0.0.1" } })
  let browser
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
    const open = async name => {
      const tab = await browser.newPage()
      const errors = []
      tab.on("pageerror", error => errors.push(error.message))
      await tab.goto(new URL(`${name}.html`, server.resolvedUrls.local[0]).href)
      return { tab, errors }
    }
    const first = await open("mentioned")
    await first.tab.getByRole("button", { name: "Go" }).click()
    await first.tab.waitForTimeout(400)
    const opacity = await first.tab.getByText("Box").evaluate(box => {
      let value = 1
      for (let at = box; at; at = at.parentElement) value *= Number(getComputedStyle(at).opacity)
      return value
    })
    assert.ok(opacity > 0 && opacity < 1, `the first animation moves: ${opacity}`)
    assert.deepEqual(first.errors, [])

    const second = await open("hidden")
    // Rows render and update before and after their code has arrived.
    assert.equal(await second.tab.locator("p").textContent(), "abc")
    for (const turned of ["bca!", "ca!b!"]) {
      await second.tab.getByRole("button", { name: "Turn" }).click()
      await second.tab.waitForFunction(text => document.querySelector("p").textContent === text, turned, { timeout: 5000 })
      await second.tab.waitForLoadState("networkidle")
    }
    // A lazy stack fills, and follows scrolling, once its code is there.
    await second.tab.locator("b", { hasText: /^0$/ }).waitFor({ timeout: 5000 })
    assert.ok(await second.tab.locator("b").count() < 50)
    await second.tab.locator("section").evaluate(section => { section.scrollTop = 6000 })
    await second.tab.locator("b", { hasText: /^301$/ }).waitFor({ timeout: 5000 })
    await second.tab.locator('[data-mun="KeyPress"]').waitFor({ state: "attached", timeout: 5000 })
    await second.tab.keyboard.press("k")
    await second.tab.waitForFunction(() => document.body.dataset.key === "k", null, { timeout: 5000 })
    await second.tab.waitForSelector('button[aria-pressed="true"]', { timeout: 5000 })
    await second.tab.waitForSelector("style[data-mun-control-styles]", { state: "attached" })
    await second.tab.waitForLoadState("networkidle")
    await second.tab.getByText("Target").click({ button: "right" })
    await second.tab.getByRole("button", { name: "Item" }).or(second.tab.getByRole("menuitem", { name: "Item" })).first().waitFor({ state: "visible", timeout: 5000 })
    assert.deepEqual(second.errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
