import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { Button, Element, ForEach, State, Text, defineView, initializer } from "../packages/core/dist/index.js"
import * as core from "../packages/core/dist/index.js"
import * as runtime from "../packages/core/dist/internal-runtime.js"
const { memoizedCollectionContent } = runtime
import { mount, renderToHTML } from "../packages/web/dist/index.js"
import { transformMunSource } from "../packages/compiler/dist/index.js"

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

test("a memoized row is rebuilt only when its item or a rendered value changes", async () => {
  const rows = State([row(1), row(2), row(3)])
  const selected = State(0)
  const extra = State(false)
  const suffix = State("a")
  const built = []
  const clicks = []
  const App = view("MemoRows", () => Element("main", null,
    Element("ul", null, ForEach(rows.value, item => item.id, memoizedCollectionContent(
      item => (built.push(item.id), Element("li", { className: item.id === selected.value ? "on" : "" },
        Element("span", null, item.label + suffix.value),
        Element("button", { onClick: () => clicks.push(item.label) }, "pick"),
      )),
      item => [item.id === selected.value ? "on" : "", item.label + suffix.value],
    ))),
    extra.value ? Element("p", null, "extra") : null,
  ))
  const { container, stop } = render(App)
  const texts = () => [...container.querySelectorAll("li span")].map(node => node.textContent)
  const [first, second] = container.querySelectorAll("li")

  built.length = 0
  selected.value = 2
  await flush()
  assert.deepEqual(built, [2], "only the row whose value changed is built, from the first update on")
  assert.equal(second.className, "on")

  built.length = 0
  rows.value = [rows.value[0], row(2, "changed"), rows.value[2]]
  await flush()
  assert.deepEqual(built, [2])
  second.querySelector("button").click()
  assert.deepEqual(clicks, ["changed"])

  // A structural change the patcher cannot match writes rows through the
  // reconciler; the remembered values must not survive that write.
  suffix.value = "b"
  extra.value = true
  await flush()
  assert.deepEqual(texts(), ["row 1b", "changedb", "row 3b"])
  suffix.value = "a"
  await flush()
  assert.deepEqual(texts(), ["row 1a", "changeda", "row 3a"])
  assert.equal(container.querySelector("li"), first)
  stop()
})

test("a split row reuses its values only while its item, outer reads and State are untouched", async () => {
  const rows = State([row(1), row(2), row(3)])
  const selected = State(0)
  const evaluated = []
  const App = view("SplitRows", () => Element("ul", null, ForEach(rows.value, item => item.id, memoizedCollectionContent(
    item => Element("li", { className: item.id === selected.value ? "on" : "" }, Element("span", null, item.label)),
    item => [item.id === selected.value ? "on" : "", item.label],
    undefined,
    { outer: () => [selected.value], values: (item, _index, outer) => (evaluated.push(item.id), [item.id === outer[0] ? "on" : "", item.label]) },
  ))))
  const { container, stop } = render(App)
  const labels = () => [...container.querySelectorAll("li span")].map(node => node.textContent)
  const update = async change => { evaluated.length = 0; change(); await flush(); return [...evaluated] }

  await update(() => { selected.value = 1 })
  assert.deepEqual(await update(() => { rows.value = [rows.value[0], row(2, "two"), rows.value[2]] }), [2], "only the replaced row is evaluated")
  assert.deepEqual(labels(), ["row 1", "two", "row 3"])
  assert.deepEqual(await update(() => { selected.value = 3 }), [1, 2, 3], "an outer read change re-evaluates every row")
  assert.equal(container.querySelectorAll("li")[2].className, "on")
  // An in-place proxy mutation is invisible to identity, so nothing is reused.
  await update(() => { rows.value[0].label = "mutated" })
  assert.deepEqual(labels(), ["mutated", "two", "row 3"])
  // Unchanged rows are passed over in place, and still move or leave when their order changes.
  const nodes = [...container.querySelectorAll("li")]
  assert.deepEqual(await update(() => { rows.value = [rows.value[2], rows.value[1], rows.value[0]] }), [3, 1])
  assert.deepEqual([...container.querySelectorAll("li")], [nodes[2], nodes[1], nodes[0]])
  await update(() => { rows.value = [rows.value[0], rows.value[2]] })
  assert.deepEqual([...container.querySelectorAll("li")], [nodes[2], nodes[0]])
  assert.deepEqual(labels(), ["row 3", "mutated"])
  assert.deepEqual(await update(() => { rows.value = [...rows.value, row(4)] }), [4])
  assert.deepEqual(labels(), ["row 3", "mutated", "row 4"])
  // Values remembered while the replacement was tracked must not outlive a later change to it.
  await update(() => {
    const next = rows.value.slice()
    rows.value = next
    next[1] = row(2, "late")
    next.push(row(5))
  })
  assert.deepEqual(labels(), ["row 3", "late", "row 4", "row 5"])
  stop()
})

test("the compiler memoizes only rows whose rendered values and handlers it can prove", () => {
  const compile = (row, locals = "") => transformMunSource(`import { Element, ForEach, State } from "@mun-ui/core"
const rows = State([{ id: 1, label: "a" }])
const picked = State(0)
export function body() {
  ${locals}
  return Element("ul", null, ForEach(rows.value, item => item.id, item => ${row}))
}
`, "Rows.mun.ts")
  const memoized = source => source.includes("memoizedCollectionContent(")

  assert.ok(memoized(compile(`Element("li", { className: item.id === picked.value ? "on" : "" },
    Element("span", null, item.label),
    Element("button", { onClick: () => { picked.value = item.id } }, "x"))`)))
  assert.ok(!memoized(compile(`Element("li", null, Element("span", null, format(item.label)))`)), "calls are not proven pure")
  assert.ok(!memoized(compile(`Element("li", null, Element("button", { onClick: () => save(limit) }, "x"))`, "const limit = picked.value + 1")),
    "a handler must not keep a per-render local")
  assert.ok(!memoized(compile(`Element("li", null, Text(item.label))`)), "Views own their own updates")
  const split = source => /memoizedCollectionContent\([\s\S]*\{ outer: \(\) => \[picked\.value\]/.test(source)
  const selectable = `Element("li", { className: item.id === picked.value ? "on" : "" }, item.label)`
  assert.ok(split(compile(selectable)), "row-independent reads are hoisted out of the row")
  assert.ok(!split(transformMunSource(`import { Element, ForEach, State } from "@mun-ui/core"
const rows = State([{ id: 1, label: "a" }])
const picked = State(0)
export function body() { return Element("ul", null, ForEach(rows.value, item => keyOf(item), item => ${selectable})) }
`, "Rows.mun.ts")), "a key that is not proven pure keeps every row evaluated")
})

test("a hydrated app keeps its server nodes when a class resolves to nothing", async () => {
  const rows = State([row(1), row(2)])
  const App = view("EmptyClass", () => Element("ul", null, ForEach(rows.value, item => item.id,
    item => Element("li", { className: item.id === 1 ? "on" : "" }, Element("span", null, item.label)))))
  const dom = new JSDOM(`<div id=app>${renderToHTML(App())}</div>`)
  const container = dom.window.document.getElementById("app")
  const server = [...container.querySelectorAll("li")]
  let created = 0
  const createElement = dom.window.document.createElement.bind(dom.window.document)
  dom.window.document.createElement = (...args) => { if (["ul", "li", "span"].includes(args[0])) created += 1; return createElement(...args) }
  const stop = mount(App(), container, { hydrate: true })
  assert.equal(created, 0, "node reuse builds no candidate elements")
  assert.deepEqual([...container.querySelectorAll("li")], server)
  rows.value = [row(1), row(2, "changed")]
  await flush()
  assert.equal(server[1].textContent, "changed")
  stop()
})

test("a shaped row is written to HTML exactly as its graph would be", () => {
  const source = `import { Element, ForEach, State, defineView, initializer } from "@mun-ui/core"
const rows = State([
  { id: 1, label: "<a & \\"b\\">", width: 2, title: "t" },
  { id: 2, label: "", width: Infinity, title: null },
  { id: 3, label: false, width: 0, title: undefined },
])
export const picked = State(1)
export function body() {
  return Element("ul", null, ForEach(rows.value, item => item.id, (item, index) => Element("li",
    { className: item.id === picked.value ? "on" : "", title: item.title, "aria-checked": item.id === 1, hidden: item.id === 3, tabIndex: item.width },
    Element("a", { href: item.id === 3 ? "javascript:alert(1)" : "/x", style: { width: item.width, color: "red" }, onClick: () => index }, item.label, " #", item.id),
    Element("input", { disabled: false, value: item.label }))))
}
`
  const compiled = transformMunSource(source, "Rows.mun.ts")
  assert.match(compiled, /memoizedCollectionContent\(/)
  const render = code => {
    const body = code.replace(/^import .*$/gm, "").replace(/^export /gm, "")
    const scope = { ...core, ...runtime }
    const make = new Function(...Object.keys(scope), `${body}; return body`)
    return renderToHTML(make(...Object.values(scope))())
  }
  const shaped = render(compiled)
  assert.equal(shaped, render(compiled.replace("memoizedCollectionContent(", "((content) => content)(")))
  assert.match(shaped, /&lt;a &amp;/)
})

test("hydrated shaped rows stay unbuilt until an event or update reaches them", async () => {
  const compiled = transformMunSource(`import { Element, ForEach, State } from "@mun-ui/core"
export const rows = State([1, 2, 3, 4].map(id => ({ id, label: "row " + id })))
export const picked = State(0)
export function body() {
  return Element("ul", null, ForEach(rows.value, item => item.id, item => Element("li", { className: item.id === picked.value ? "on" : "" },
    Element("span", null, item.label),
    Element("button", { onClick: () => { picked.value = item.id } }, "x"))))
}
`, "Rows.mun.ts")
  assert.match(compiled, /memoizedCollectionContent\(/)
  const scope = { ...core, ...runtime }
  const app = new Function(...Object.keys(scope), `${compiled.replace(/^import .*$/gm, "").replace(/^export /gm, "")}; return { rows, picked, body }`)(...Object.values(scope))
  const App = view("LazyRows", () => app.body())
  const html = renderToHTML(App())
  const hydrate = edit => {
    const dom = new JSDOM(`<div id=app>${html}</div>`)
    const container = dom.window.document.getElementById("app")
    edit?.(container)
    const server = [...container.querySelectorAll("li")]
    const stop = mount(App(), container, { hydrate: true })
    assert.deepEqual([...container.querySelectorAll("li")], server, "server rows are reused")
    return { container, server, stop }
  }
  const click = (container, index) => container.querySelectorAll("button")[index].dispatchEvent(new container.ownerDocument.defaultView.MouseEvent("click", { bubbles: true }))

  const { container, server, stop } = hydrate()
  click(container, 2)
  await flush()
  assert.equal(app.picked.value, 3, "an unbuilt row's handler runs on its first event")
  assert.equal(server[2].className, "on")
  app.rows.value = app.rows.value.map(item => item.id === 4 ? { ...item, label: "four" } : item)
  await flush()
  assert.equal(server[3].textContent, "fourx", "an update patches an unbuilt row in place")
  click(container, 3)
  await flush()
  assert.equal(app.picked.value, 4, "a patched row binds its handler")
  click(container, 0)
  await flush()
  assert.equal(app.picked.value, 1, "a row left unbuilt across updates still activates")
  stop()

  // An initial mount builds the same unbuilt rows from the shape's HTML.
  app.picked.value = 0
  const fresh = new JSDOM("<div id=app></div>").window.document.getElementById("app")
  const stopFresh = mount(App(), fresh)
  // Shape-built rows keep the server's empty class attribute, as hydrated rows do.
  assert.equal(fresh.innerHTML.replaceAll(' class=""', ""), renderToHTML(App()).replaceAll(' class=""', ""))
  click(fresh, 2)
  await flush()
  assert.equal(app.picked.value, 3, "a shape-built row's handler runs")
  assert.equal(fresh.querySelectorAll("li")[2].className, "on")
  stopFresh()

  // A server row that differs from the client hydrates the ordinary way.
  app.picked.value = 0
  const edited = hydrate(container => { container.querySelectorAll("span")[1].textContent = "stale" })
  assert.equal(edited.server[1].textContent, "row 2x")
  click(edited.container, 1)
  await flush()
  assert.equal(app.picked.value, 2)
  edited.stop()

  // The same between two rows that are kept as they are.
  app.picked.value = 0
  const between = hydrate(container => { container.querySelectorAll("span")[2].textContent = "stale" })
  assert.deepEqual(between.server.map(row => row.textContent), ["row 1x", "row 2x", "row 3x", "fourx"])
  between.stop()
})

test("shaped table rows mount as table rows", () => {
  // Outside a table the parser drops <tr> and <td>. Two rows leave one text node
  // for the one parsed row, so counting the parsed nodes would not notice.
  const compiled = transformMunSource(`import { Element, ForEach, State } from "@mun-ui/core"
export const rows = State([1, 2].map(id => ({ id, label: "row " + id })))
export function body() {
  return Element("table", null, Element("tbody", null, ForEach(rows.value, item => item.id, item => Element("tr", { title: item.label }, Element("td", null, item.label)))))
}
`, "Rows.mun.ts")
  assert.match(compiled, /memoizedCollectionContent\(/)
  const scope = { ...core, ...runtime }
  const app = new Function(...Object.keys(scope), `${compiled.replace(/^import .*$/gm, "").replace(/^export /gm, "")}; return { body }`)(...Object.values(scope))
  const container = new JSDOM("<div id=app></div>").window.document.getElementById("app")
  const stop = mount(view("TableRows", () => app.body())(), container)
  assert.deepEqual([...container.querySelectorAll("tbody > tr > td")].map(cell => cell.textContent), ["row 1", "row 2"])
  stop()
})

test("only an event handler may be missing from a row's shape", async () => {
  const { rowGraphMatchesShape } = await import("../packages/web/dist/lazy-rows.js")
  const shape = ["li", [["className", 0]], ["button", [], 1]]
  const graph = props => Element("li", { className: "" }, Element("button", props, "x"))
  const events = new Set()
  assert.ok(rowGraphMatchesShape(graph({ onClick: () => {} }), shape, events))
  assert.deepEqual([...events], ["click"])
  assert.ok(!rowGraphMatchesShape(graph({ title: "t" }), shape, new Set()), "an unshaped attribute")
  assert.ok(!rowGraphMatchesShape(graph({ ref: () => {} }), shape, new Set()), "a ref")
  assert.ok(!rowGraphMatchesShape(Element("li", { className: "" }, Text("x")), shape, new Set()), "a View child")
})

test("the runtime's animatable modifier list matches the API manifest", () => {
  const animatable = core.swiftUIApiManifest.modifiers.filter(modifier => modifier.compat?.animatable).map(modifier => modifier.name)
  assert.deepEqual([...core.swiftUIAnimatableModifierNames], animatable)
})
