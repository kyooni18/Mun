import { Element, State, defineView, initializer } from "../packages/core/dist/index.js"
import { mount, renderToHTML } from "../packages/web/dist/index.js"
import { compiledTemplate, defineCompiledTemplate } from "../packages/core/dist/compat.js"

export async function run(mode, full) {
  const count = 10000
  const host = document.body.appendChild(document.createElement("main"))
  const reorder = mode === "reorder"
  let values = Array.from({ length: count }, (_, i) => String(i))
  let update, stop
  if (mode === "compiled") {
    // Synthetic compiler ABI. Split a single changing text slot from the
    // remaining group to measure the renderer independently of array State.
    const middle = State(values[5000])
    const rest = State(-1)
    const template = defineCompiledTemplate({
      kind: "element", type: "div", props: null,
      children: values.map((_, index) => ({
        kind: "element", type: "span", props: null,
        children: [{ kind: "slot", index, identity: ["element", index, "element", 0] }],
      })),
    }, count, Array(count).fill("text"), values.map((_, i) => ({ node: 2 * i + 2, kind: "text" })))
    const App = defineView("CompiledUpdate", {
      initializers: [initializer("CompiledUpdate()", args => args.length === 0)],
      dependencies: () => [middle, rest],
      dependenciesComplete: true,
      state: () => ({ middle, rest }),
      body: () => compiledTemplate(template, values),
      compiledBody: {
        template,
        patchDependencyIndices: { middle: [5000], rest: values.map((_, i) => i).filter(i => i !== 5000) },
        evaluate: () => { throw new Error("Unexpected fallback") },
        evaluatePatch: (_, dirty, output) => {
          if (dirty[0] & 1) {
            const step = rest.value
            for (let i = 0; i < count; i++) if (i !== 5000) output[i] = step + "-" + i
          }
          if (dirty[5000 >>> 5] & (1 << (5000 & 31))) output[5000] = middle.value
        },
      },
    })
    stop = mount(App(), host)
    update = (next, step) => {
      middle.value = next[5000]
      if (full) rest.value = step
    }
  } else {
    const items = State(values)
    const App = defineView("FlatUpdate", {
      initializers: [initializer("FlatUpdate()", args => args.length === 0)],
      body: () => Element("div", null, items.value.map((v, i) => Element("span", reorder ? { key: v } : mode === "keyed" ? { key: i } : null, v))),
    })
    const view = App()
    if (mode === "hydrated") {
      host.innerHTML = renderToHTML(view)
      const original = [...host.querySelectorAll("span")]
      stop = mount(view, host, { hydrate: true })
      if (original.length !== count || original.some(row => !host.contains(row))) throw new Error("Hydration replaced a row")
    } else stop = mount(view, host)
    update = next => { items.value = next }
  }
  const rows = Array.from(host.querySelectorAll("span"))
  const samples = []
  for (let step = 0; step < 65; step++) {
    const next = full && !reorder ? values.map((_, i) => step + "-" + i) : values.slice()
    if (!reorder) next[5000] = "middle-" + step
    else if (full) next.reverse()
    else [next[123], next[9876]] = [next[9876], next[123]]
    const start = performance.now()
    update(next, step)
    await Promise.resolve()
    await Promise.resolve()
    if (step >= 15) samples.push(performance.now() - start)
    let child = host.firstElementChild.firstChild
    for (let i = 0; i < count; i++, child = child.nextSibling) {
      if (!child || child !== rows[reorder ? Number(next[i]) : i] || child.textContent !== next[i]) throw new Error("Unexpected row " + i)
    }
    if (child) throw new Error("Extra rows")
    values = next
  }
  stop?.()
  host.remove()
  return samples
}

export async function mountRows() {
  const host = document.body.appendChild(document.createElement("main"))
  const values = Array.from({ length: 10000 }, (_, i) => String(i))
  const items = State(values)
  const List = defineView("MemoryList", {
    initializers: [initializer("MemoryList()", args => args.length === 0)],
    body: () => Element("div", null, items.value.map((value, key) => Element("span", { key }, value))),
  })
  const stop = mount(List(), host)
  for (let step = 1; step <= 3; step++) {
    const next = values.slice()
    next[5000] = "changed-" + step
    items.value = next
    await Promise.resolve()
    await Promise.resolve()
    if (host.firstChild.childNodes[5000].textContent !== next[5000]) throw new Error("Update failed")
  }
  return () => {
    stop()
    if (host.firstChild) throw new Error("Unmount retained rows")
    host.remove()
  }
}
