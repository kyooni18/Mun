import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { State, Text, defineView, initializer } from "../packages/core/dist/index.js"
import { hotScope, hotUpdated } from "../packages/core/dist/hot.js"
import { mount } from "../packages/web/dist/index.js"
import { createMunVitePlugin } from "../packages/compiler/dist/index.js"

const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0)) }

test("a hot-updated View swaps its body in place: kept State survives, new State starts fresh", async () => {
  const dom = new JSDOM("<div id=app></div>")
  Object.assign(globalThis, { window: dom.window, document: dom.window.document })
  const root = dom.window.document.querySelector("#app")
  let count
  const evaluate = (body, state) => {
    hotScope("/src/Counter.mun?t=1")
    try { return defineView("Counter", { initializers: [initializer("Counter()", args => args.length === 0)], state, body }) } finally { hotScope(undefined) }
  }
  const Counter = evaluate(({ count }) => Text(`Count ${count.value}`), () => ({ count: count = State(1) }))
  const dispose = mount(Counter(), root)
  try {
    count.value = 5
    await flush()
    assert.equal(root.textContent, "Count 5")

    // The edited module runs again; importers still hold the first constructor.
    const Edited = evaluate(({ count, label }) => Text(`Total ${count.value} ${label.value}`), () => ({ count: State(1), label: State("new") }))
    assert.equal(Edited.viewType, Counter.viewType, "the View type keeps its identity")
    hotUpdated()
    await flush()
    assert.equal(root.textContent, "Total 5 new")
  } finally { dispose() }
})

test("the Vite plugin makes .mun modules self-accepting in dev only", () => {
  const source = `struct Hello: View {\n  var body: some View { Text("hi") }\n}\n`
  const dev = createMunVitePlugin()
  dev.configResolved({ command: "serve", build: {} })
  const served = dev.transform(source, "/src/Hello.mun").code
  assert.match(served, /__munHotScope\(import\.meta\.url\)/)
  assert.match(served, /import\.meta\.hot\.accept/)
  const build = createMunVitePlugin()
  build.configResolved({ command: "build", build: {} })
  assert.doesNotMatch(build.transform(source, "/src/Hello.mun").code, /import\.meta\.hot/)
})
