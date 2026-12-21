import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { AppStorageStore } from "../packages/core/dist/app-storage.js"
import { mount, renderToHTMLWithState } from "../packages/web/dist/index.js"
import { loadMun, flush } from "./helpers/load-mun.mjs"

test("compiled AppStorage shares live bindings within a store and isolates distinct stores", async () => {
  const { default: makeApp } = await loadMun(`
    struct Setting: View {
      @AppStorage("visible") private var visible = true
      @State var edits = 0
      var body: some View {
        VStack {
          Toggle("Visible", isOn: $visible)
          Button("Toggle twice") { visible.toggle(); visible.toggle(); edits += 1 }
          Text((visible ? "Shown" : "Hidden") + String(edits))
        }
      }
    }
    export default function makeApp(store: any) { return Setting().environment(store) }
  `)
  const persisted = new Map([["visible", false]])
  const makeStore = (values = new Map()) => new AppStorageStore({
    read: key => values.get(key),
    write: (key, value) => values.set(key, value),
  })
  const shared = makeStore(persisted)
  const savedPage = renderToHTMLWithState(makeApp(makeStore(persisted)))
  assert.match(savedPage.html, /Hidden0/)
  assert.doesNotMatch(JSON.stringify(savedPage.payload), /visible/)
  assert.match(renderToHTMLWithState(makeApp(makeStore(new Map([["visible", "false"]])))).html, /Shown0/)

  const open = (store, saved) => {
    const { window } = new JSDOM(`<main>${saved?.html ?? ""}</main>`)
    const root = window.document.querySelector("main")
    const stop = mount(makeApp(store), root, saved ? { hydrate: true, state: saved.payload } : {})
    return {
      root,
      checkbox: root.querySelector("input[type=checkbox]"),
      close() { stop(); window.close() },
    }
  }
  const a = open(shared, savedPage)
  const b = open(shared)
  const c = open(makeStore(new Map([["visible", false]])))
  try {
    assert.equal(a.checkbox.checked, false)
    a.checkbox.click()
    await flush()
    assert.match(a.root.textContent, /Shown0/)
    assert.match(b.root.textContent, /Shown0/)
    assert.equal(b.checkbox.checked, true)
    assert.match(c.root.textContent, /Hidden0/)
    assert.equal(persisted.get("visible"), true)

    b.root.querySelector("button:not([role=switch])").click()
    await flush()
    assert.match(b.root.textContent, /Shown1/)
    assert.match(a.root.textContent, /Shown0/)
    assert.match(renderToHTMLWithState(makeApp(makeStore(persisted))).html, /Shown0/)
    persisted.set("visible", false)
    shared.reload()
    await flush()
    assert.match(a.root.textContent, /Hidden0/)
    assert.match(b.root.textContent, /Hidden1/)
    assert.equal(b.checkbox.checked, false)

    persisted.delete("visible")
    shared.reload()
    await flush()
    assert.match(a.root.textContent, /Shown0/)
    assert.match(c.root.textContent, /Hidden0/)
    assert.equal(persisted.has("visible"), false)
  } finally {
    a.close()
    b.close()
    c.close()
  }
})
