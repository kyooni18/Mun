import assert from "node:assert/strict"
import test from "node:test"
import ts from "typescript"
import { JSDOM } from "jsdom"
import { compileMunFile, diagnoseMunSource } from "../packages/compiler/dist/index.js"
import { mount, renderToHTML } from "../packages/web/dist/index.js"
import { Route, RouteLink } from "../packages/core/dist/router.js"

const coreURL = new URL("../packages/core/dist/index.js", import.meta.url).href
const routerURL = new URL("../packages/core/dist/router.js", import.meta.url).href
const compatURL = new URL("../packages/core/dist/compat.js", import.meta.url).href
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }

const source = String.raw`import { NavigationRouter, Route, RouteLink } from "@mun-ui/core/router"

struct User: View {
  var id: Int
  @State var clicks = 0
  var body: some View {
    Element("section") {
      Text("User \(id + 1)")
      Button("Click \(clicks)") { clicks += 1 }
    }
  }
}

struct App: View {
  var body: some View {
    Element("main") {
      RouteLink("Home", "/")
      RouteLink("Seven", "/users/7")
      NavigationRouter([
        Route("/", () => Text("Home page")),
        Route("/users/:id<int>", params => User(id: params.id))
      ])
    }
  }
}

export default App()`

async function load() {
  const { code } = compileMunFile(source, "RouterApp.mun")
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
    .replaceAll('"@mun-ui/core/router"', JSON.stringify(routerURL))
    .replaceAll('"@mun-ui/core/compat"', JSON.stringify(compatURL))
    .replaceAll('"@mun-ui/core"', JSON.stringify(coreURL))
  return (await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`)).default
}

test("route patterns decode typed params and reject mismatches", () => {
  const route = Route("/users/:id<int>/posts/:slug", () => null)
  assert.deepEqual(route.match("/users/42/posts/hello%20world?x=1"), { id: 42, slug: "hello world" })
  assert.equal(route.match("/users/abc/posts/x"), null)
  assert.equal(route.match("/users/1"), null)
  assert.equal(route.match("/users/12345678901234567890/posts/x"), null, "unsafe integers do not match")
  assert.equal(route.href({ id: 3, slug: "a b" }), "/users/3/posts/a%20b")
})

test("router renders the requested URL on the server, hydrates in place and follows history", async () => {
  assert.deepEqual(diagnoseMunSource(source, "RouterApp.mun"), [])
  const App = await load()
  const html = renderToHTML(App, { url: "/users/7" })
  assert.match(html, /User 8/)
  assert.doesNotMatch(html, /Home page/)

  const dom = new JSDOM(`<div id=app>${html}</div>`, { url: "http://localhost/users/7" })
  const { window } = dom
  const previous = { window: globalThis.window }
  globalThis.window = window
  const root = window.document.querySelector("#app")
  const section = root.querySelector("section")
  const dispose = mount(App, root, { hydrate: true })
  try {
    assert.equal(root.querySelector("section"), section, "hydration adopts the server node")
    root.querySelector('a[href="/"]').dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
    await flush()
    assert.equal(window.location.pathname, "/")
    assert.match(root.textContent, /Home page/)
    window.history.back()
    await new Promise(resolve => window.addEventListener("popstate", resolve, { once: true }))
    await flush()
    assert.match(root.textContent, /User 8/)
  } finally {
    dispose()
    globalThis.window = previous.window
    window.close()
  }
})

test("RouteLink leaves new-tab, download and cross-origin clicks to the browser", () => {
  const dom = new JSDOM("", { url: "http://localhost/start" })
  const previous = globalThis.window
  globalThis.window = dom.window
  const click = () => ({ defaultPrevented: false, button: 0, prevented: false, preventDefault() { this.prevented = true } })
  try {
    for (const [to, attributes] of [["/a", { target: "_blank" }], ["/a", { download: "" }], ["https://example.com/a", {}]]) {
      const event = click()
      RouteLink("x", to, attributes).props.onClick(event)
      assert.equal(event.prevented, false, `${to} ${JSON.stringify(attributes)}`)
      assert.equal(dom.window.location.pathname, "/start")
    }
    const event = click()
    RouteLink("x", "/b").props.onClick(event)
    assert.equal(event.prevented, true)
    assert.equal(dom.window.location.pathname, "/b")
  } finally {
    globalThis.window = previous
    dom.window.close()
  }
})
