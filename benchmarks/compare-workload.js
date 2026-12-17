import { createElement, useState, version as react } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { createApp, h, nextTick, shallowRef, version as vue } from "vue"
import { Element, ForEach, State, defineView, initializer } from "@mun-ui/core"
import { mount } from "@mun-ui/web"
import { createList } from "./compare-list.mun.ts"

export const versions = { react, vue }

function setup(mode, values, host) {
  if (mode === "React") {
    const root = createRoot(host)
    let set
    function List() {
      const [items, setItems] = useState(values)
      set = setItems
      return createElement("div", null, items.map((v, key) => createElement("span", { key }, v)))
    }
    flushSync(() => root.render(createElement(List)))
    return { update: next => flushSync(() => set(next)), stop: () => root.unmount() }
  }
  if (mode === "Vue") {
    const items = shallowRef(values)
    const app = createApp({
      render: () => h("div", null, items.value.map((v, key) => h("span", { key }, v))),
    })
    app.mount(host)
    return { update: next => { items.value = next; return nextTick() }, stop: () => app.unmount() }
  }
  const shallow = mode.endsWith("shallow")
  if (mode.startsWith("ForEach")) {
    const { items, view } = createList(values, shallow)
    const stop = mount(view, host)
    return { update: next => { items.value = next }, stop }
  }
  const items = State(values, { shallow })
  const App = defineView("ListJS", {
    initializers: [initializer("ListJS()", args => args.length === 0)],
    body: () => Element("div", null, mode.startsWith("Text") ? ForEach.text(items) : items.value.map((v, key) => Element("span", { key }, v))),
  })
  const stop = mount(App(), host)
  return { update: next => { items.value = next }, stop }
}

export async function run({ mode, size, stride, warmup, samples }) {
  const host = document.body.appendChild(document.createElement("main"))
  let values = Array.from({ length: size }, (_, i) => String(i))
  const { update, stop } = setup(mode, values, host)
  const root = host.firstElementChild
  const rows = Array.from(root.children)
  const timings = []
  try {
    if (rows.length !== size || rows.some(row => row.localName !== "span")) throw new Error("Invalid mount")
    for (let step = 0; step < warmup + samples; step++) {
      const next = values.slice()
      for (let i = stride === size ? Math.floor(size / 2) : 0; i < size; i += stride) next[i] = step + "-" + i
      const start = performance.now()
      await update(next)
      await Promise.resolve()
      const duration = performance.now() - start
      if (step >= warmup) timings.push(duration)
      if (host.childNodes.length !== 1 || host.firstChild !== root) throw new Error("Root replaced")
      let row = root.firstChild
      for (let i = 0; i < size; i++, row = row.nextSibling) {
        if (row !== rows[i] || row.textContent !== next[i]) throw new Error(mode + " invalid row " + i)
      }
      if (row) throw new Error("Unexpected extra row")
      values = next
    }
  } finally {
    stop()
    if (host.firstChild) throw new Error("Unmount failed")
    host.remove()
  }
  return timings
}
