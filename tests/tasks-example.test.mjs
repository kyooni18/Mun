import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import { JSDOM } from "jsdom"
import { diagnoseMunSource } from "../packages/compiler/dist/index.js"
import { mount, renderToHTMLWithState, statePayloadScript } from "../packages/web/dist/index.js"
import { QueryClient } from "../packages/core/dist/query.js"
import { loadMun, flush } from "./helpers/load-mun.mjs"

const appURL = new URL("../examples/tasks-app/App.mun", import.meta.url)
const decodeURL = new URL("../examples/tasks-app/decode.js", import.meta.url).href

test("tasks example: SSR list hydrates from the payload, then the form posts and refetches", async () => {
  const source = await readFile(appURL, "utf8")
  assert.deepEqual(diagnoseMunSource(source, "App.mun"), [])
  const { default: App } = await loadMun(source, "TasksApp", { "./decode.js": decodeURL })

  const store = [{ id: 1, title: "Seeded", done: false }]
  const server = new QueryClient()
  await server.query(["tasks"], async () => store.map(task => ({ ...task })))
  const { html, payload } = renderToHTMLWithState(App, { url: "/", queries: server })
  assert.match(html, /href="\/tasks\/1"[^>]*>.*?Seeded/)

  const requests = []
  const dom = new JSDOM(`<div id=app>${html}</div>${statePayloadScript(payload)}`, { url: "http://localhost/" })
  dom.window.scrollTo = () => {}
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, history: dom.window.history, location: dom.window.location })
  globalThis.fetch = async (url, init = {}) => {
    requests.push(`${init.method ?? "GET"} ${url}`)
    if (init.method === "POST") store.push({ id: 2, title: JSON.parse(init.body).title, done: false })
    const single = /\/api\/tasks\/(\d+)$/.exec(url)
    const body = init.method === "POST" ? store.at(-1) : single ? store.find(task => task.id === Number(single[1])) : store
    return new Response(JSON.stringify(body), { status: init.method === "POST" ? 201 : 200 })
  }
  const root = dom.window.document.querySelector("#app")
  const dispose = mount(App, root, { hydrate: true })
  await flush()
  assert.deepEqual(requests, [], "seeded cache must not refetch on hydrate")

  const form = root.querySelector("form")
  const input = form.querySelector("input")
  form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }))
  await flush()
  assert.match(root.textContent, /Enter a title\./)

  input.value = "Second"
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }))
  form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }))
  for (let i = 0; i < 5; i++) { await new Promise(resolve => setTimeout(resolve, 0)); await flush() }
  assert.deepEqual(requests, ["POST /api/tasks", "GET /api/tasks"])
  assert.match(root.textContent, /Second/)

  // The detail route's loader runs before navigation commits: the list stays
  // up meanwhile, and the detail never shows its loading placeholder.
  const seen = []
  const observer = new dom.window.MutationObserver(() => seen.push(root.textContent))
  observer.observe(root, { subtree: true, childList: true, characterData: true })
  root.querySelector('a[href="/tasks/1"]').dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
  assert.equal(dom.window.location.pathname, "/", "the URL waits for the loader")
  for (let i = 0; i < 5; i++) { await new Promise(resolve => setTimeout(resolve, 0)); await flush() }
  observer.disconnect()
  assert.equal(dom.window.location.pathname, "/tasks/1")
  assert.ok(requests.includes("GET /api/tasks/1"))
  assert.match(root.querySelector("h2")?.textContent ?? "", /Seeded/)
  assert.ok(!seen.some(text => text.includes("Loading")), "the detail must not render its loading state")
  dispose?.()
})
