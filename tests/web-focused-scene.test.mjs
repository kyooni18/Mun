import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { mount, focusedSceneValues, renderToHTML } from "../packages/web/dist/index.js"
import { loadMun, flush } from "./helpers/load-mun.mjs"

test("compiled scene values update within their own window and disappear with the provider", async () => {
  const { default: app } = await loadMun(String.raw`
    struct Commands: View {
      @FocusedValue(\.action) private var action
      var body: some View {
        Button(action === undefined ? "Disabled" : "Enabled") { action?.() }
      }
    }
    struct App: View {
      @State var provider = 1
      @State var count = 0
      var body: some View {
        VStack {
          let increment = provider
          Commands()
          Button("Next") { provider += 1 }
          Text(String(count))
          if (provider < 3) {
            Group {
              Text("Provider")
              if (provider === 1) {
                Text("Override").focusedSceneValue(\.action, () => { count += 10 })
              }
            }
            .focusedSceneValue(\.action, () => { count += increment })
          }
        }
      }
    }
    export default App()
  `)
  assert.match(renderToHTML(app), /Disabled/)
  const makeScene = () => {
    const { window } = new JSDOM("<main></main>")
    const root = window.document.querySelector("main")
    const values = focusedSceneValues(root)
    const stop = mount(app, root)
    return { window, root, stop, values, button: i => root.querySelectorAll("button")[i] }
  }
  const a = makeScene()
  const b = makeScene()
  try {
    await flush()
    assert.equal(a.button(0).textContent, "Enabled")
    assert.equal(b.button(0).textContent, "Enabled")

    a.button(1).focus()
    a.button(1).click()
    await flush()
    a.values.value("action")()
    b.button(0).click()
    await flush()
    assert.match(a.root.textContent, /Next2Provider/)
    assert.match(b.root.textContent, /Next10ProviderOverride/)

    a.button(1).click()
    await flush()
    assert.equal(a.button(0).textContent, "Disabled")
    assert.equal(a.values.value("action"), undefined)
    assert.equal(b.button(0).textContent, "Enabled")
    b.stop()
    assert.equal(b.values.value("action"), undefined)
  } finally {
    a.stop()
    b.stop()
    a.window.close()
    b.window.close()
  }
})
