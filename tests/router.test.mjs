import assert from "node:assert/strict"
import test from "node:test"
import ts from "typescript"
import { JSDOM } from "jsdom"
import { compileMunFile, diagnoseMunSource } from "../packages/compiler/dist/index.js"
import { mount, renderToHTML } from "../packages/web/dist/index.js"
import { NavigationRouter, Route, RouteLink, navigate, pendingLocation } from "../packages/core/dist/router.js"
import { Element, Text, VStack } from "../packages/core/dist/index.js"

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
  dom.window.scrollTo = () => {}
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
  dom.window.scrollTo = () => {}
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

test("a route loader holds the current route and URL until it settles; a newer navigation aborts it", async () => {
  const dom = new JSDOM("<div id=app></div>", { url: "http://localhost/" })
  dom.window.scrollTo = () => {}
  const { window } = dom
  const previous = globalThis.window
  globalThis.window = window
  const calls = []
  const app = NavigationRouter([
    Route("/", () => Text("Home page")),
    Route("/items/:id<int>", (params, data) => Text(`Item ${params.id} ${data ?? "none"}`), {
      load: (params, signal) => new Promise(resolve => calls.push({ id: params.id, signal, resolve })),
    }),
  ])
  const root = window.document.querySelector("#app")
  navigate("/", { replace: true })
  const dispose = mount(app, root)
  try {
    assert.match(root.textContent, /Home page/)
    navigate("/items/1")
    await flush()
    assert.equal(window.location.pathname, "/", "the URL waits for the loader")
    assert.match(root.textContent, /Home page/)
    assert.equal(pendingLocation(), "/items/1")
    navigate("/items/2")
    await flush()
    assert.equal(calls[0].signal.aborted, true)
    calls[1].resolve("loaded")
    await flush()
    assert.equal(window.location.pathname, "/items/2")
    assert.match(root.textContent, /Item 2 loaded/)
    assert.equal(pendingLocation(), null)
    calls[0].resolve("stale")
    await flush()
    assert.match(root.textContent, /Item 2 loaded/, "an aborted load never commits")
  } finally {
    dispose()
    globalThis.window = previous
    window.close()
  }
})

test("navigation starts new entries at the top and back/forward restores each entry's scroll", async () => {
  const dom = new JSDOM("<div id=app></div>", { url: "http://localhost/" })
  dom.window.scrollTo = () => {}
  const { window } = dom
  const previous = globalThis.window
  globalThis.window = window
  let y = 0
  const scrolls = []
  Object.defineProperty(window, "scrollY", { get: () => y, configurable: true })
  Object.defineProperty(window, "scrollX", { get: () => 0, configurable: true })
  window.scrollTo = (_x, top) => { y = top; scrolls.push(top) }
  // A fresh router module: the shared one already listens to an earlier window.
  const { NavigationRouter, Route, navigate } = await import("../packages/core/dist/router.js?scroll")
  const app = NavigationRouter([Route("/", () => Text("List")), Route("/detail", () => Text("Detail"))])
  const root = window.document.querySelector("#app")
  navigate("/", { replace: true })
  const dispose = mount(app, root)
  try {
    y = 640
    navigate("/detail")
    await flush()
    assert.match(root.textContent, /Detail/)
    assert.equal(y, 0, "a new entry starts at the top")
    assert.equal(window.history.scrollRestoration, "manual")
    window.history.back()
    await new Promise(resolve => window.addEventListener("popstate", resolve, { once: true }))
    await flush()
    assert.match(root.textContent, /List/)
    assert.equal(y, 640, "going back restores the list's scroll")
  } finally {
    dispose()
    globalThis.window = previous
    window.close()
  }
})

test("nested routes keep the layout's nodes while the child changes, merge params and run every loader", async () => {
  const loads = []
  const routes = [Route("/projects/:id<int>", (p, data, child) => VStack(() => [Element("aside", {}, () => [Text(`Project ${p.id} ${data}`)]), child]), {
    load: p => { loads.push(`project ${p.id}`); return "loaded" },
    children: [
      Route("", () => Text("Overview")),
      Route("tasks/:task<int>", p => Text(`Task ${p.task} of ${p.id}`), { load: p => { loads.push(`task ${p.task}`) } }),
    ],
  })]
  assert.deepEqual(routes[0].match("/projects/3/tasks/9"), { id: 3, task: 9 })
  assert.equal(routes[0].match("/projects/3/nope"), null)
  assert.match(renderToHTML(NavigationRouter(routes), { url: "/projects/3" }), /Project 3.*Overview/s)

  const dom = new JSDOM("<div id=app></div>", { url: "http://localhost/projects/3" })
  dom.window.scrollTo = () => {}
  const previous = globalThis.window
  globalThis.window = dom.window
  const { NavigationRouter: Router, navigate: go } = await import("../packages/core/dist/router.js?nested")
  const root = dom.window.document.querySelector("#app")
  const dispose = mount(Router(routes), root)
  try {
    const aside = root.querySelector("aside")
    go("/projects/3/tasks/9")
    for (let i = 0; i < 3; i++) { await new Promise(resolve => setTimeout(resolve, 0)); await flush() }
    assert.deepEqual(loads, ["project 3", "task 9"])
    assert.match(root.textContent, /Project 3 loaded/)
    assert.match(root.textContent, /Task 9 of 3/)
    assert.equal(root.querySelector("aside"), aside, "the layout's DOM node survives a child change")
  } finally {
    dispose()
    globalThis.window = previous
    dom.window.close()
  }
})

test("routes run under the <base href> path, and a loader timeout commits without its data", async () => {
  const dom = new JSDOM(`<head><base href="/app/"></head><div id=app></div>`, { url: "http://localhost/app/users/7" })
  dom.window.scrollTo = () => {}
  const previous = globalThis.window
  globalThis.window = dom.window
  const { NavigationRouter: Router, Route: R, RouteLink: Link, navigate: go } = await import("../packages/core/dist/router.js?base")
  const routes = [
    R("/", () => Link("User 7", "/users/7")),
    R("/users/:id<int>", p => Text(`User ${p.id}`)),
    R("/slow", (p, data) => Text(`Slow ${data ?? "without data"}`), { load: () => new Promise(() => {}), timeout: 20 }),
  ]
  const root = dom.window.document.querySelector("#app")
  const dispose = mount(Router(routes), root)
  try {
    assert.match(root.textContent, /User 7/, "the base is stripped before matching")
    go("/")
    await flush()
    assert.equal(dom.window.location.pathname, "/app/")
    assert.equal(root.querySelector("a").getAttribute("href"), "/app/users/7")
    go("/slow")
    await flush()
    assert.equal(dom.window.location.pathname, "/app/", "navigation waits for the loader")
    await new Promise(resolve => setTimeout(resolve, 40))
    await flush()
    assert.equal(dom.window.location.pathname, "/app/slow")
    assert.match(root.textContent, /Slow without data/)
  } finally {
    dispose()
    globalThis.window = previous
    dom.window.close()
  }
})
