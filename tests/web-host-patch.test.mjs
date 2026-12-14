import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { Button, Element, ForEach, State, Text, defineView, initializer } from "../packages/core/dist/index.js"
import { mount } from "../packages/web/dist/index.js"

const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
const view = (name, body) => defineView(name, { initializers: [initializer(`${name}()`, args => args.length === 0)], body })

function render(App) {
  const dom = new JSDOM("<div id=app></div>")
  const container = dom.window.document.getElementById("app")
  const stop = mount(App(), container)
  let created = 0
  const document = dom.window.document
  for (const name of ["createElement", "createElementNS", "createTextNode"]) {
    const original = document[name].bind(document)
    document[name] = (...args) => { created += 1; return original(...args) }
  }
  return { container, stop, created: () => created, resetCreated: () => { created = 0 } }
}

const row = (id, label = `row ${id}`) => ({ id, label })

test("an updated View body patches nested keyed rows in place", async () => {
  const rows = State([row(1), row(2), row(3)])
  const clicks = []
  const App = view("NestedRows", () => Element("main", null,
    Button("Act", () => clicks.push(rows.value.length)),
    ForEach(rows.value, item => item.id, item => Element("div", null,
      Element("span", null, item.label),
      Element("input", null),
      Element("button", { onClick: () => clicks.push(item.label) }, "pick"),
    )),
    Element("footer", null, `count ${rows.value.length}`),
  ))
  const { container, stop, created, resetCreated } = render(App)
  const rowNodes = () => [...container.querySelectorAll("main > div")]
  const action = container.querySelector("main > button")
  const [first, second, third] = rowNodes()
  second.querySelector("input").value = "typed"

  resetCreated()
  rows.value = [row(1), row(2, "changed"), row(3)]
  await flush()
  assert.equal(created(), 0, "a text change creates no DOM nodes")
  assert.deepEqual(rowNodes(), [first, second, third])
  assert.equal(second.querySelector("span").textContent, "changed")
  second.querySelector("button").click()
  assert.deepEqual(clicks, ["changed"], "row handlers close over the new item")

  rows.value = [row(3), row(4), row(1)]
  await flush()
  const reordered = rowNodes()
  assert.equal(reordered[0], third)
  assert.equal(reordered[2], first)
  assert.equal(second.isConnected, false)
  assert.deepEqual(reordered.map(node => node.querySelector("span").textContent), ["row 3", "row 4", "row 1"])
  assert.equal(container.querySelector("footer").textContent, "count 3")

  rows.value = [row(3)]
  await flush()
  assert.deepEqual(rowNodes(), [third])
  assert.equal(container.querySelector("main > button"), action, "the child View keeps its node")
  clicks.length = 0
  action.click()
  assert.deepEqual(clicks, [1])
  stop()
})

test("child View state survives and unsupported structure still reconciles", async () => {
  let childState
  const Counter = defineView("PatchCounter", {
    initializers: [initializer("PatchCounter()", args => args.length === 0)],
    state: () => ({ count: State(0) }),
    body: ({ count }) => {
      childState = count
      return Element("output", null, `${count.value}`)
    },
  })
  const shape = State({ extra: false, title: "a", bold: false })
  const App = view("MixedBody", () => Element("section", null,
    Element("div", null, Counter()),
    Element("div", null,
      shape.value.extra ? [Element("i", null, "1"), Element("i", null, "2")] : [],
      shape.value.bold ? Text(shape.value.title).bold() : Text(shape.value.title),
    ),
  ))
  const { container, stop } = render(App)
  const output = container.querySelector("output")

  shape.value = { extra: false, title: "b", bold: true }
  await flush()
  assert.equal(container.querySelector("span").textContent, "b")
  assert.equal(container.querySelector("span").style.fontWeight, "700")

  // The unkeyed child count changes after a child View was already visited, so
  // the whole body falls back to reconciliation.
  shape.value = { extra: true, title: "c", bold: false }
  await flush()
  assert.deepEqual([...container.querySelectorAll("i")].map(node => node.textContent), ["1", "2"])
  assert.equal(container.querySelector("span").textContent, "c")
  assert.equal(container.querySelector("output"), output)

  childState.value = 5
  await flush()
  assert.equal(output.textContent, "5", "the child View is still subscribed after the fallback")
  stop()
})
