import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { Button, Circle, State, Text, TextField, VStack, Binding } from "../packages/core/dist/compat.js"

// React and Vue keep their own modifier tables. Input contracts the web renderer
// fixed must hold in them too: handlers for one DOM event compose, a long press
// survives re-render and reports no tap, a bare TextField submits on Return, and
// fill/stroke paint.
function installDOM() {
  const dom = new JSDOM("<!doctype html><html><body><main id=app></main></body></html>", { url: "http://localhost/" })
  const previous = new Map()
  for (const name of ["window", "document", "Element", "HTMLElement", "SVGElement", "Node", "MutationObserver", "getComputedStyle", "PointerEvent", "MouseEvent", "KeyboardEvent", "Event"]) {
    previous.set(name, globalThis[name])
    globalThis[name] = name === "getComputedStyle" ? dom.window.getComputedStyle : dom.window[name] ?? (name === "PointerEvent" ? dom.window.MouseEvent : undefined)
  }
  previous.set("navigator", globalThis.navigator)
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator })
  previous.set("IS_REACT_ACT_ENVIRONMENT", globalThis.IS_REACT_ACT_ENVIRONMENT)
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  return () => {
    dom.window.close()
    for (const [name, value] of previous) {
      if (name === "navigator") Object.defineProperty(globalThis, name, { configurable: true, value })
      else if (value === undefined) delete globalThis[name]
      else globalThis[name] = value
    }
  }
}

async function mountLive(renderer, make) {
  if (renderer === "react") {
    const { act } = await import("react")
    const { createRoot } = await import("react-dom/client")
    const { render } = await import("../packages/react/dist/index.js")
    const { subscribeState } = await import("../packages/core/dist/state.js")
    void subscribeState
    const root = createRoot(document.getElementById("app"))
    await act(async () => { root.render(render(make())) })
    return { settle: async action => act(async () => { await action() }), unmount: () => root.unmount() }
  }
  const { createApp, nextTick } = await import("vue")
  const { render } = await import("../packages/vue/dist/index.js")
  const app = createApp({ render: () => render(make()) })
  app.mount(document.getElementById("app"))
  return { settle: async action => { await action(); await nextTick(); await nextTick() }, unmount: () => app.unmount() }
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const pointer = (element, type) => element.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))

for (const renderer of ["react", "vue"]) {
  test(`${renderer} renderer: gestures compose, long press survives re-render and reports no tap, Return submits`, async () => {
    const restore = installDOM()
    try {
      const log = []
      const count = State(0)
      const name = State("")
      const make = () => VStack(
        Text(`n${count.value}`).onTapGesture(() => { log.push("tap") }).onHover(inside => { log.push(inside ? "in" : "out") })
          .onLongPressGesture(0.05, 10, () => { count.value += 1; log.push("long") }).accessibilityIdentifier("target"),
        Button("B", () => log.push("action")).onTapGesture(() => log.push("button-tap")).accessibilityIdentifier("button"),
        TextField(Binding(name), "Name").onSubmit(() => log.push("submit")).accessibilityIdentifier("field"),
        Circle().fill("red").frame({ width: 10, height: 10 }).accessibilityIdentifier("circle"),
      )
      const live = await mountLive(renderer, make)
      const find = id => document.querySelector(`[data-accessibility-id="${id}"]`)
      const target = find("target")
      // Tap and hover both reach their handlers although a long press also listens to pointerleave.
      await live.settle(() => { target.dispatchEvent(new window.MouseEvent("click", { bubbles: true })) })
      await live.settle(() => { pointer(target, renderer === "react" ? "pointerover" : "pointerenter"); pointer(target, renderer === "react" ? "pointerout" : "pointerleave") })
      assert.ok(log.includes("tap"), `tap: ${log}`)
      assert.ok(log.includes("out"), `hover leave kept alongside long-press leave: ${log}`)
      // Long press: the action re-renders mid-press; release still ends the gesture and the click is not a tap.
      log.length = 0
      await live.settle(async () => { pointer(target, "pointerdown"); await pause(120) })
      await live.settle(() => { pointer(target, "pointerup"); target.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true })) })
      assert.deepEqual(log.filter(item => item === "long" || item === "tap"), ["long"], `long press reports no tap: ${log}`)
      // Button action and its tap gesture both run.
      log.length = 0
      await live.settle(() => { find("button").dispatchEvent(new window.MouseEvent("click", { bubbles: true })) })
      assert.deepEqual(log, ["action", "button-tap"])
      // Return in a bare TextField submits.
      log.length = 0
      const field = document.querySelector("input")
      await live.settle(() => { field.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })) })
      assert.deepEqual(log, ["submit"])
      const painted = [find("circle"), ...find("circle").querySelectorAll("*")]
      assert.ok(painted.some(element => element.style.background === "red"), `fill paints: ${find("circle").outerHTML}`)
      live.unmount()
    } finally { restore() }
  })
}
