import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { QueryClient, invalidate, queryRevision } from "../packages/core/dist/query.js"
import { mount, renderToHTMLWithState, statePayloadScript } from "../packages/web/dist/index.js"
import { flush, loadMun } from "./helpers/load-mun.mjs"

test("query caches, dedupes, cancels per caller, invalidates by prefix and decodes", async () => {
  const client = new QueryClient()
  let calls = 0
  let release
  const fetcher = signal => { calls++; return new Promise((resolve, reject) => { release = resolve; signal.addEventListener("abort", () => reject(signal.reason)) }) }

  const a = new AbortController()
  const first = client.query(["user", 1], fetcher, { signal: a.signal })
  const second = client.query(["user", 1], fetcher)
  assert.equal(calls, 1, "concurrent callers share one request")
  a.abort()
  await assert.rejects(first, error => error.name === "AbortError")
  release({ id: 1 })
  assert.deepEqual(await second, { id: 1 }, "one caller aborting does not cancel the shared request")
  assert.deepEqual(await client.query(["user", 1], fetcher), { id: 1 })
  assert.equal(calls, 1, "fresh value served from cache")

  const solo = new AbortController()
  let sharedSignal
  const lone = client.query(["user", 2], signal => { sharedSignal = signal; return new Promise(() => {}) }, { signal: solo.signal })
  solo.abort()
  await assert.rejects(lone)
  assert.equal(sharedSignal.aborted, true, "the request aborts once every waiter left")

  client.invalidate(["user"])
  const refetch = client.query(["user", 1], fetcher)
  assert.equal(calls, 2, "invalidated prefix refetches")
  release({ id: "x" })
  await refetch

  const decode = raw => { if (typeof raw?.id !== "number") throw new TypeError("bad user"); return raw }
  await assert.rejects(client.query(["bad"], async () => ({ id: "nope" }), { decode }), /bad user/)
  assert.equal(client.peek(["bad"]), undefined, "decode failures are not cached")

  const before = queryRevision()
  invalidate(["anything"])
  assert.equal(queryRevision(), before + 1)
})

const source = String.raw`import { peekQuery, query } from "@mun-ui/core/query"

struct UserCard: View {
  var id: Int
  @State var name = peekQuery(["user", 1])?.name ?? "Loading"
  func load(signal) async {
    let user = await query(["user", id], s => Promise.resolve({ name: "Client fetch" }), { signal })
    if (!signal.aborted) { name = user.name }
  }
  var body: some View {
    Element("p") { Text(name) }
      .task(id: id) { signal in await load(signal) }
  }
}

export default UserCard(id: 1)`

test("SSR-prefetched query data seeds the client cache so .task does not refetch", async () => {
  const { default: Card } = await loadMun(source, "UserCard")
  const server = new QueryClient()
  await server.query(["user", 1], async () => ({ name: "Ada" }))
  const { html, payload } = renderToHTMLWithState(Card, { queries: server })
  assert.match(html, /Ada/)

  const dom = new JSDOM(`<div id=app>${html}</div>${statePayloadScript(payload)}`)
  const root = dom.window.document.querySelector("#app")
  const dispose = mount(Card, root, { hydrate: true })
  try {
    await flush()
    await new Promise(resolve => setTimeout(resolve, 0))
    await flush()
    assert.equal(root.textContent, "Ada", "the task resolved from the seeded cache")
  } finally {
    dispose()
    dom.window.close()
  }
})

test("invalidate during an in-flight fetch does not let the old result count as fresh", async () => {
  const client = new QueryClient()
  const releases = []
  const fetcher = () => new Promise(resolve => releases.push(resolve))
  const first = client.query(["todos"], fetcher)
  client.invalidate(["todos"])
  const second = client.query(["todos"], fetcher)
  assert.equal(releases.length, 2, "a query after invalidate starts a new fetch")
  releases[0]("old")
  assert.equal(await first, "old")
  releases[1]("new")
  assert.equal(await second, "new")
  assert.equal(await client.query(["todos"], fetcher), "new")
  assert.equal(releases.length, 2)
})
