import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { Element, ForEach, State, defineView, initializer } from "../packages/core/dist/index.js"
import { compiledCollectionContent } from "../packages/core/dist/internal-runtime.js"
import { mount, renderToHTML } from "../packages/web/dist/index.js"

const flush = async () => { await Promise.resolve(); await Promise.resolve() }

function fixture(t, { shallow = true, hydrate = false, observe = true, content } = {}) {
  const dom = new JSDOM("<main></main>")
  const host = dom.window.document.querySelector("main")
  const watching = new Set()
  const Observer = dom.window.MutationObserver
  dom.window.MutationObserver = observe ? class extends Observer {
    observe(target, options) {
      super.observe(target, options)
      if (options.characterData) watching.add(this)
    }
    disconnect() { watching.delete(this); super.disconnect() }
  } : undefined
  const items = State(["a", "b", "c"], { shallow })
  const App = defineView("PositionList", {
    initializers: [initializer("PositionList()", args => !args.length)],
    body: () => Element("ul", null, content
      ? ForEach(items, (_, i) => i, content)
      : ForEach.text(items, "li")),
  })
  const view = App()
  if (hydrate) host.innerHTML = renderToHTML(view)
  const serverRoot = host.firstElementChild
  const stop = mount(view, host, { hydrate })
  const root = host.firstElementChild
  if (hydrate) assert.equal(root, serverRoot)
  t.after(() => {
    stop()
    assert.equal(watching.size, 0)
    dom.window.close()
  })
  return { root, items, watching }
}

for (const shallow of [true, false]) {
  test(`positional text rows retain identity through replacements and resizing (shallow=${shallow})`, async t => {
    const { root, items } = fixture(t, { shallow })
    const rows = Array.from(root.children)
    const texts = rows.map(row => row.firstChild)
    items.value = ["x", "y", "z"]
    items.value = ["a", "d", "e"]
    await flush()
    assert.equal(root.textContent, "ade")
    if (shallow) items.value = ["a", "d", 4]
    else items.value[2] = 4
    await flush()
    assert.equal(root.textContent, "ad4")
    for (const next of [[1, 2, 3], [1, 2, 3, 4], ["b", "b", "c"], ["d", "d", "d"]]) {
      items.value = next
      await flush()
      assert.deepEqual(Array.from(root.children, r => r.textContent), next.map(String))
      rows.forEach((row, i) => {
        assert.equal(root.children[i], row)
        assert.equal(row.firstChild, texts[i])
      })
    }
  })
}

test("positional text rows hydrate and update after mounting", async t => {
  const { root, items } = fixture(t, { hydrate: true })
  assert.equal(root.textContent, "abc")
  items.value = ["d", "e", "f"]
  await flush()
  assert.equal(root.textContent, "def")
})

for (const observe of [true, false]) {
  test(`positional updates check live text and release guards (observer=${observe})`, async t => {
    const { root, items, watching } = fixture(t, { observe })
    items.value = ["a", "b", "d"]
    await flush()
    assert.equal(watching.size, Number(observe))
    items.value = ["a", "e", "d"]
    root.firstChild.firstChild.data = "outside"
    await flush()
    assert.equal(root.textContent, "aed")
    root.lastChild.firstChild.data = "changed"
    await flush()
    items.value = ["x", "e", "d"]
    await flush()
    assert.equal(root.textContent, "xed")
  })
}

test("compiled positional plans reevaluate only changed primitive values", async t => {
  const calls = []
  const evaluateText = (item, i) => {
    calls.push(i)
    return i + item
  }
  const content = compiledCollectionContent((item, i) => Element("li", null, i + item), {
    kind: "flat-text-host", indexIndependent: false, keyIsIndex: true, evaluateKey: (_, i) => i,
    hostType: "li", staticProps: null, evaluateText,
    evaluate: (item, i) => ({ type: "li", props: null, text: i + item }),
  })
  const { root, items } = fixture(t, { content })
  calls.length = 0
  items.value = ["a", "b!", "c!"]
  await flush()
  assert.deepEqual(calls, [1, 2])
  assert.equal(root.textContent, "0a1b!2c!")
})

test("ForEach.text escapes text, rejects invalid hosts and avoids indexed accessors", () => {
  assert.match(renderToHTML(ForEach.text(["<i>", 42])), /&lt;i&gt;/)
  assert.throws(() => ForEach.text(["x"], "script"), /Unsupported/)
  assert.throws(() => renderToHTML(ForEach.text([{}])), /strings or numbers/)
  let reads = 0
  const values = Object.defineProperty([], 0, { get() { reads++; return "x" } })
  assert.throws(() => renderToHTML(ForEach.text(State(values, { shallow: true }))), /data-only/)
  assert.equal(reads, 0)
})
