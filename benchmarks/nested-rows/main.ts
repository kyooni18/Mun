import { createApp, h, nextTick, ref } from "vue"
import { Element, State, defineView, initializer } from "@mun-ui/core"
import { mount } from "@mun-ui/web"
import { NestedList } from "./app.mun.ts"
const N = 5000
const make = () => Array.from({ length: N }, (_, id) => ({ id, value: String(id), on: false }))
const change = (rows: any) => rows.map((r: any, i: number) => i === 2500 ? { ...r, value: "next", on: true } : r)
let created = 0
for (const k of ["createElement", "createElementNS", "createTextNode"] as const) {
  const f = (Document.prototype as any)[k]; (Document.prototype as any)[k] = function (this: Document, ...a: any[]) { created++; return f.apply(this, a) }
}
const tick = () => new Promise(r => setTimeout(r))
async function run(setup: (t: HTMLElement) => [() => unknown, () => void]) {
  const samples: number[] = []; let nodes = 0, total = 0
  for (let r = 0; r < 10; r++) {
    const t = document.createElement("div"); document.getElementById("r")!.appendChild(t)
    const [update, stop] = setup(t); await tick()
    created = 0
    const start = performance.now(); update(); await Promise.resolve(); await Promise.resolve(); samples.push(performance.now() - start)
    await tick(); if (!t.textContent!.includes("next")) throw new Error("not committed")
    nodes = created; total = t.querySelectorAll("*").length; stop(); t.remove()
  }
  samples.sort((a, b) => a - b); return `${samples[5].toFixed(2)} ms, ${nodes} nodes created by update, ${total} elements mounted`
}
;(window as any).go = async () => ({
  vue: await run(t => { const rows = ref(make()); const app = createApp({ render: () => h("main", null, rows.value.map((r: any) => h("div", { key: r.id }, [h("span", r.value), h("span", r.on ? "on" : "off"), h("button", "x")]))) }); app.mount(t); return [async () => { rows.value = change(rows.value); await nextTick() }, () => app.unmount()] }),
  generic: await run(t => { const rows = State(make()); const App = defineView("G", { initializers: [initializer("G()", a => a.length === 0)], body: () => Element("main", null, rows.value.map((r: any) => Element("div", { key: r.id }, Element("span", null, r.value), Element("span", null, r.on ? "on" : "off"), Element("button", null, "x")))) }); const un = mount(App(), t); return [() => { rows.value = change(rows.value) }, un] }),
  authored: await run(t => { const un = mount(NestedList(), t); return [() => t.querySelector("button")!.click(), un] }),
})
