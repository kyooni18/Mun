import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import ts from "typescript"
import { JSDOM } from "jsdom"
import { compileMunFile } from "../packages/compiler/dist/index.js"
import { mount, renderToHTML } from "../packages/web/dist/index.js"

// The forms fixture through the real compiler, SSR and hydration. Chromium
// covers the same fixture in form-semantics-browser.test.mjs.
const dist = path => JSON.stringify(new URL(`../packages/core/dist/${path}`, import.meta.url).href)
async function loadFixture() {
  const source = readFileSync(new URL("./fixtures/forms/Account.mun", import.meta.url), "utf8")
  const { code } = compileMunFile(source, "Account.mun")
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
    .replaceAll('"@mun-ui/core/compat"', dist("compat.js"))
    .replaceAll('"@mun-ui/core/form"', dist("form.js"))
    .replaceAll('"@mun-ui/core"', dist("index.js"))
  return (await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`)).default
}
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setTimeout(resolve, 0)) }

async function hydrated() {
  const App = await loadFixture()
  const html = renderToHTML(App)
  const dom = new JSDOM(`<div id=app>${html}</div>`)
  Object.assign(globalThis, { window: dom.window, document: dom.window.document })
  const root = dom.window.document.querySelector("#app")
  const before = [...root.querySelectorAll("button, input")]
  const dispose = mount(App, root, { hydrate: true })
  await flush()
  return { html, dom, root, before, dispose }
}
const button = (root, name) => [...root.querySelectorAll("button")].find(node => node.textContent.trim() === name)
const text = root => root.textContent

test("button roles: SSR markup, hydration adoption, one submit per click, reset restores bindings", async () => {
  const { html, dom, root, before, dispose } = await hydrated()
  try {
    assert.match(html, /<button type="reset"[^>]*>.*Undo changes/)
    assert.match(html, /<button type="button"[^>]*>.*Cancel/)
    assert.match(html, /<button type="submit"[^>]*>.*Save/)
    assert.match(html, /<button type="button" data-mun-role="destructive"[^>]*>.*Delete account/)
    assert.deepEqual([...root.querySelectorAll("button, input")], before, "hydration adopts every server control")

    const input = root.querySelector("input[type=text]")
    const toggle = root.querySelector("input[type=checkbox]")
    const type = value => { input.value = value; input.dispatchEvent(new dom.window.Event("input", { bubbles: true })) }

    button(root, "Cancel").click(); await flush()
    assert.match(text(root), /Not saved/, "a .cancel Button in a form does not submit")

    button(root, "Save").click(); await flush()
    assert.match(text(root), /Saved Alice \(1\)/)
    assert.match(text(root), /actions: 1/, "the action closure runs once, then the form submits once")

    type("Bob"); toggle.click(); await flush()
    assert.match(text(root), /Name: Bob, notify: true/)
    type(""); button(root, "Save").click(); await flush()
    assert.equal(root.querySelector("#mun-field-error-name")?.textContent, "Enter a display name.")
    assert.match(text(root), /Saved Alice \(1\)/, "an invalid form does not run its save")

    button(root, "Undo changes").click(); await flush()
    assert.equal(input.value, "Alice")
    assert.equal(toggle.checked, false)
    assert.match(text(root), /Name: Alice, notify: false/, "reset flows back into @State through the bindings")
    assert.equal(root.querySelector("#mun-field-error-name"), null, "reset clears field messages")
    assert.equal(input.hasAttribute("aria-invalid"), false)
    assert.equal(root.querySelector("input[type=text]"), input, "reset keeps the same input node")

    button(root, "Save").click(); await flush()
    assert.match(text(root), /Saved Alice \(2\)/)
  } finally { dispose() }
})
