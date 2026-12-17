import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { Element, State, defineView, initializer } from "../packages/core/dist/index.js"
import { mount, renderToHTML } from "../packages/web/dist/index.js"

const flush = async () => { await Promise.resolve(); await Promise.resolve() }

function fixture(t, { keyed = true, hydrate = false, observe = true } = {}) {
  const dom = new JSDOM("<main></main>")
  const host = dom.window.document.querySelector("main")
  const watching = new Map()
  const Observer = dom.window.MutationObserver
  dom.window.MutationObserver = observe ? class extends Observer {
    observe(target, options) {
      super.observe(target, options)
      if (options.characterData) watching.set(this, target)
    }
    disconnect() { watching.delete(this); super.disconnect() }
  } : undefined
  const values = State(["a", "b", "c", "d", "e"])
  const styled = State(false)
  const RowList = defineView("RowList", {
    initializers: [initializer("RowList()", args => args.length === 0)],
    body: () => Element("section", {}, values.value.map(label => {
      const props = keyed ? { key: label[0] } : {}
      if (styled.value) props.title = label
      return Element("span", props, label)
    })),
  })
  const view = RowList()
  if (hydrate) host.innerHTML = renderToHTML(view)
  const stop = mount(view, host, { hydrate })
  const root = host.firstElementChild
  const original = new Map([...root.children].map(row => [row.textContent, row]))
  t.after(() => {
    stop()
    assert.equal(watching.size, 0)
    dom.window.close()
  })
  return { values, styled, root, original, watching }
}

test("cached rows preserve DOM identity through swaps, cycles, text changes, and fallback", async t => {
  const { root, values, original, styled, watching } = fixture(t, { hydrate: true })
  for (const next of [
    ["a", "b1", "c", "d", "e"],
    ["a", "c1", "b1", "d", "e"],
    ["e", "c1", "b2", "d", "a2"],
    ["a", "c", "e2", "b", "d"],
    ["d", "b", "e", "c", "a"],
    ["d", "b", "e", "c", "a3"],
  ]) {
    values.value = next
    await flush()
    assert.equal(root.children.length, next.length)
    for (let i = 0; i < next.length; i++) {
      assert.equal(root.children[i], original.get(next[i][0]))
      assert.equal(root.children[i].textContent, next[i])
    }
    assert.equal(watching.size, 1, next.join(","))
  }
  styled.value = true
  await flush()
  assert.equal(watching.size, 0)
  assert.equal(original.get("a").title, "a3")
  styled.value = false
  await flush()
  assert.equal(original.get("a").hasAttribute("title"), false)
  values.value = ["d", "f", "e", "c", "a"]
  await flush()
  assert.equal(root.textContent, "dfeca")
  assert.equal(original.get("b").parentNode, null)
  assert.equal(original.get("d"), root.firstElementChild)
})

for (const observe of [true, false]) {
  test("text binding follows replaced nodes and external edits, observer=" + observe, async t => {
    const { values, root, watching } = fixture(t, { keyed: false, observe })
    values.value = ["A", "b", "c", "d", "e"]
    await flush()
    assert.equal(watching.size, Number(observe))
    const first = root.firstChild
    const detached = first.firstChild
    // Queue the State notification first. The observer callback may not
    // have fired when the renderer starts validating the update.
    values.value = ["B", "b", "c", "d", "e"]
    first.textContent = "external"
    root.lastChild.firstChild.data = "changed outside the View"
    await flush()
    assert.equal(root.textContent, "Bbcde")
    assert.equal(detached.data, "A")
    first.firstChild.data = "external"
    await flush()
    assert.equal(watching.size, 0)
    values.value = ["B", "b", "C", "d", "e"]
    await flush()
    assert.equal(root.textContent, "BbCde")
  })
}
