import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { mount, renderToHTMLWithState, statePayloadScript } from "../packages/web/dist/index.js"
import { flush, loadMun } from "./helpers/load-mun.mjs"

const source = String.raw`struct Card: View {
  @State var seed = Math.floor(Math.random() * 1000000)
  @State var tags = ["a", "</script>"]
  var body: some View {
    Element("section") {
      Text("Seed \(seed)")
      Text(tags.join(","))
      Button("Bump") { seed += 1 }
    }
  }
}

struct Page: View {
  var body: some View {
    Element("main") { Card() }
  }
}

export default Page()`

test("hydration adopts serialized SSR state instead of recomputing defaults", async () => {
  const { default: Page } = await loadMun(source, "Page")
  const { html, payload } = renderToHTMLWithState(Page)
  const serverSeed = Number(/Seed (\d+)/.exec(html)[1])
  const script = statePayloadScript(payload)
  assert.doesNotMatch(script, /<\/script>.*<\/script>/s, "payload cannot close its script element early")

  const dom = new JSDOM(`<div id=app>${html}</div>${script}`)
  const root = dom.window.document.querySelector("#app")
  const section = root.querySelector("section")
  const dispose = mount(Page, root, { hydrate: true })
  try {
    assert.equal(root.querySelector("section"), section)
    assert.match(root.textContent, new RegExp(`Seed ${serverSeed}`))
    assert.match(root.textContent, /a,<\/script>/)
    root.querySelector("button").click()
    await flush()
    assert.match(root.textContent, new RegExp(`Seed ${serverSeed + 1}`), "client state continues from the server value")
  } finally {
    dispose()
    dom.window.close()
  }
})

test("hydration keeps a Date state's default instead of adopting its JSON string", async () => {
  const { State } = await import("../packages/core/dist/index.js")
  const { StateRecorder, StateAdopter } = await import("../packages/web/dist/state-payload.js")
  const recorder = new StateRecorder()
  recorder.record("V", { when: State(new Date(0)), count: State(3) })
  const when = State(new Date(5))
  const count = State(0)
  new StateAdopter(recorder.payload()).adopt("V", { when, count })
  assert.ok(when.value instanceof Date)
  assert.equal(when.value.getTime(), 5)
  assert.equal(count.value, 3)
})
