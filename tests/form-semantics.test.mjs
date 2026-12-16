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
const tag = (html, label) => html.match(new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? ""

test("button roles: SSR markup, hydration adoption, one submit per click, reset restores bindings", async () => {
  const { html, dom, root, before, dispose } = await hydrated()
  try {
    assert.match(html, /<button type="reset"[^>]*>.*Undo changes/)
    assert.match(html, /<button type="button"[^>]*>.*Cancel/)
    assert.match(html, /<button type="submit"[^>]*>.*Save/)
    assert.match(html, /<button type="button" data-mun-role="destructive"[^>]*>.*Delete account/)
    assert.deepEqual([...root.querySelectorAll("button, input")], before, "hydration adopts every server control")

    const input = root.querySelector('input[aria-label="Display name"]')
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
    assert.equal(root.querySelector('input[aria-label="Display name"]'), input, "reset keeps the same input node")

    button(root, "Save").click(); await flush()
    assert.match(text(root), /Saved Alice \(2\)/)
  } finally { dispose() }
})

test("text input semantics: SSR attributes, hydration adoption, live attribute changes keep the node", async () => {
  const { html, dom, root, before, dispose } = await hydrated()
  try {
    const email = tag(html, "Email")
    for (const attribute of ['type="email"', 'autocomplete="email"', 'autocapitalize="none"', 'autocorrect="off"', 'spellcheck="false"', 'enterkeyhint="go"']) assert.ok(email.includes(attribute), `${attribute} in ${email}`)
    const password = tag(html, "New password")
    for (const attribute of ['type="password"', 'autocomplete="new-password"', 'name="password"', 'data-mun="SecureField"']) assert.ok(password.includes(attribute), `${attribute} in ${password}`)
    const code = tag(html, "Sign-in code")
    for (const attribute of ['type="text"', 'autocomplete="one-time-code"', 'inputmode="numeric"']) assert.ok(code.includes(attribute), `${attribute} in ${code}`)
    const textarea = html.match(/<textarea[^>]*>/)?.[0] ?? ""
    assert.ok(textarea.includes('autocapitalize="sentences"') && !textarea.includes("type=") && !textarea.includes("inputmode"), textarea)
    assert.doesNotMatch(html, /data-mun-input-type/, "the requested type never leaks as an attribute")
    assert.deepEqual([...root.querySelectorAll("button, input")], before, "hydration adopts every server control")

    const field = root.querySelector('input[aria-label="Email"]')
    assert.equal(field.getAttribute("type"), "email")
    field.value = "alice"; field.dispatchEvent(new dom.window.Event("input", { bubbles: true })); await flush()
    assert.equal(field.getAttribute("enterkeyhint"), "next", "a state-dependent submitLabel updates in place")
    assert.equal(field.getAttribute("type"), "email")
    assert.equal(root.querySelector('input[aria-label="Email"]'), field, "attribute changes keep the same input node")
    assert.match(text(root), /Email: alice,/)
  } finally { dispose() }
})

test("state semantics: traits, expanded, controls and help in SSR, and live after hydration on the same nodes", async () => {
  const { html, root, before, dispose } = await hydrated()
  try {
    assert.match(html, /<a href="#account" aria-current="page"[^>]*>/, ".isSelected on a Link is the current page")
    assert.match(html, /<a href="#privacy"(?![^>]*aria-current)[^>]*>/)
    assert.ok(tag(html, "Search settings").includes('type="search"'), ".isSearchField is a search input")
    assert.match(html, /<button type="button" aria-pressed="false" title="Show fewer details per row"[^>]*>/)
    assert.match(html, /<button type="button" aria-expanded="false" aria-controls="advanced"[^>]*>/)
    assert.match(html, /<section[^>]* id="advanced"/, "aria-controls names a real id")
    assert.deepEqual([...root.querySelectorAll("button, input")], before, "hydration adopts every server control")

    const compact = button(root, "Compact layout")
    compact.click(); await flush()
    assert.equal(compact.getAttribute("aria-pressed"), "true", ".isToggle + .isSelected is pressed")
    compact.click(); await flush()
    assert.equal(compact.getAttribute("aria-pressed"), "false")

    const disclosure = button(root, "Show advanced")
    disclosure.click(); await flush()
    assert.equal(disclosure.getAttribute("aria-expanded"), "true")
    assert.equal(disclosure.textContent.trim(), "Hide advanced")
    assert.match(root.querySelector("#advanced").textContent, /Sessions: 2/)
    assert.equal(button(root, "Hide advanced"), disclosure, "state changes keep the same button node")
  } finally { dispose() }
})

test("landmarks, headings and lists: real tags in SSR, adopted by hydration; a tag change replaces only that node", async () => {
  const { html, root, before, dispose } = await hydrated()
  try {
    assert.deepEqual([...root.querySelectorAll("button, input")], before, "hydration adopts the controls inside the landmarks")
    const tags = [...html.matchAll(/<(main|header|nav|section|h[1-6]|ul|li)\b[^>]*>/g)].map(match => match[1])
    assert.deepEqual(tags, ["header", "h1", "nav", "main", "section"], "the closed section has no list yet")
    assert.match(html, /<main data-mun="VStack"[^>]* data-mun-tag="div"/, "a stack keeps its layout attributes and records its original tag")
    assert.match(html, /<h1 [^>]*data-mun-tag="span"[^>]*>Account settings<\/h1>/)
    assert.doesNotMatch(html, /role="(heading|navigation|main|banner|region)"/, "landmarks are tags, not roles")
    assert.match(html, /<span [^>]*role="status"[^>]*>Not saved<\/span>/, ".accessibilityLiveRegion(.polite)")
    const main = root.querySelector("main"), h1 = root.querySelector("h1")
    assert.match(html, /<nav [^>]*aria-label="Settings sections"/, "a label written after .frame names the <nav>, not the frame box")
    assert.ok(main && h1 && root.querySelector("header nav[aria-label]"), "hydration keeps the server landmarks")

    button(root, "Show advanced").click(); await flush()
    const section = root.querySelector("section#advanced")
    assert.equal(section.querySelector("h2")?.textContent, "Sessions: 2")
    const list = section.querySelector("ul")
    assert.equal(list.getAttribute("role"), "list", "Safari keeps list semantics under list-style:none")
    assert.deepEqual([...list.children].map(item => `${item.localName}:${item.textContent}`), ["li:This Mac", "li:iPhone"], "ForEach rows are the items, with no wrapper box")
    assert.ok([...list.children].every(item => item.getAttribute("data-mun-tag") === "div" && item.firstElementChild?.getAttribute("data-mun") === "HStack"), "a framed row's outermost box is the <li>")

    const items = [...list.children]
    button(root, "Compact layout").click(); await flush()
    const h3 = section.querySelector("h3")
    assert.equal(h3?.textContent, "Sessions: 2", "a state-dependent heading level changes the tag")
    assert.equal(section.querySelector("h2"), null, "the old heading node is replaced, not kept")
    assert.deepEqual([...section.querySelector("ul").children], items, "siblings keep their nodes")
    assert.equal(root.querySelector("main"), main, "ancestors keep their nodes")
    assert.equal(root.querySelector("h1"), h1)
  } finally { dispose() }
})
