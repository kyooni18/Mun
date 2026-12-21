import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { renderToStaticMarkup } from "react-dom/server"
import { createSSRApp } from "vue"
import { renderToString } from "@vue/server-renderer"
import * as core from "../packages/core/dist/compat.js"
import { transformMunSource } from "../packages/compiler/dist/index.js"
import { render as renderReact } from "../packages/react/dist/index.js"
import { render as renderVue } from "../packages/vue/dist/index.js"
import { mount, renderToHTML } from "../packages/web/dist/index.js"

function compileExpression(source, bindings = {}) {
  const output = transformMunSource(source, "Regression.mun.ts")
  const expression = output.replace(/^import[^\n]+\n/gm, "")
  const scope = { ...core, ...bindings }
  return new Function(...Object.keys(scope), `return (${expression})`)(...Object.values(scope))
}

async function outputs(value) {
  return [renderToStaticMarkup(renderReact(value)), await renderToString(createSSRApp({ render: () => renderVue(value) })), renderToHTML(value)]
}

test("compiled frame keeps stack layout inside its alignment wrapper in every renderer", async () => {
  for (const name of ["HStack", "VStack"]) {
    const value = compileExpression(`${name}() { Text("A"); Text("B") }.frame(width: 240, height: 80)`)
    for (const html of await outputs(value)) {
      const document = new JSDOM(html).window.document
      const stack = document.querySelector(`[data-mun="${name}"]`)
      assert.equal(stack.style.display, "flex")
      assert.equal(stack.style.flexDirection, name === "HStack" ? "row" : "column")
      assert.equal(stack.parentElement.style.width, "240px")
      assert.equal(stack.parentElement.style.height, "80px")
      assert.equal(stack.children.length, 2)
    }
  }
})

test("zIndex preserves fixed overlay positioning in both modifier orders", async () => {
  for (const value of [core.Text("Overlay").style({ position: "fixed" }).zIndex(50), core.Text("Overlay").zIndex(50).style({ position: "fixed" })]) {
    for (const html of await outputs(value)) {
      const element = new JSDOM(html).window.document.body.firstElementChild
      assert.equal(element.style.position, "fixed")
      assert.equal(element.style.zIndex, "50")
    }
  }
})

test("adjacent compiled conditionals retain the sidebar when the sheet closes", async () => {
  const dom = new JSDOM("<div id='app'></div>", { pretendToBeVisual: true })
  const target = dom.window.document.querySelector("#app")
  const sheet = core.State(true)
  const sidebar = core.State(true)
  const build = compileExpression(`() => VStack() {
    if (sheet.value) { Text("Settings"); Text("Sheet content") }
    if (sidebar.value) { Text("Sidebar"); Text("Sidebar content") }
  }`, { sheet, sidebar })
  const Host = core.defineView("ConditionalRegression", {
    initializers: [core.initializer("ConditionalRegression()", args => args.length === 0)],
    body: build,
  })
  const unmount = mount(Host(), target)
  const originalSidebar = [...target.querySelectorAll("span")].find(node => node.textContent === "Sidebar")
  try {
    for (const visible of [false, true, false]) {
      sheet.value = visible
      await Promise.resolve()
      assert.equal(target.textContent, visible ? "SettingsSheet contentSidebarSidebar content" : "SidebarSidebar content")
      assert.equal([...target.querySelectorAll("span")].find(node => node.textContent === "Sidebar"), originalSidebar)
    }
  } finally {
    unmount()
    dom.window.close()
  }
})

test("Swift modifier callbacks execute with their parameter and animation helpers import automatically", () => {
  const events = []
  const value = compileExpression('Text("Hover").onHover({ hovering in record(hovering) })', { record: value => events.push(value) })
  value.modifiers.find(modifier => modifier.name === "onHover").arguments[0](true)
  assert.deepEqual(events, [true])
  const output = transformMunSource('Text("Overlay").transition(Transition.opacity); withAnimation(Animation.default, () => update())', "Animation.mun.ts")
  assert.match(output, /import \{[^}]*\bTransition\b[^}]*\} from "@mun-ui\/core\/compat"/)
  assert.match(output, /import \{[^}]*\bwithAnimation\b[^}]*\} from "@mun-ui\/core\/compat"/)
  const explicit = transformMunSource('import { Text, Transition, withAnimation, Animation } from "@mun-ui/core"\nText("x").transition(Transition.opacity); withAnimation(Animation.default, () => update())', "Explicit.mun.ts")
  assert.doesNotMatch(explicit, /import \{[^}]*\b(?:Transition|withAnimation|Animation)\b[^}]*\} from "@mun-ui\/core\/compat"/)

})

test("SSR serializes cornerRadius on framed content as a CSS property", () => {
  const html = renderToHTML(core.Text("x").frame({ width: 40, height: 40 }).cornerRadius(20))
  assert.match(html, /border-radius:20px/)
  assert.doesNotMatch(html, /borderRadius/)
})

test("a sized or flexible frame gives its content one shrinkable track per sized axis", () => {
  const document = new JSDOM(renderToHTML(core.Image("/tall.png").resizable().frame({ maxWidth: "infinity", maxHeight: "infinity" }))).window.document
  const frame = document.querySelector("img").parentElement
  assert.equal(frame.style.gridTemplateColumns, "minmax(0, 1fr)")
  assert.equal(frame.style.gridTemplateRows, "minmax(0, 1fr)")
  const free = new JSDOM(renderToHTML(core.Text("a").frame({ width: 40 }))).window.document.querySelector("span").parentElement
  assert.equal(free.style.gridTemplateColumns, "minmax(0, 1fr)")
  assert.equal(free.style.gridTemplateRows, "")
})

test("timingCurve sets a cubic-bezier and asymmetric keeps each side's animation", () => {
  const enter = core.Animation.timingCurve(0.23, 1, 0.32, 1, 0.7)
  assert.equal(core.animationCSSStyle(enter).transitionTimingFunction, "cubic-bezier(0.23, 1, 0.32, 1)")
  const leave = core.Animation.easeOut(0.2)
  const t = core.Transition.asymmetric(core.Transition.opacity.animation(enter), core.Transition.opacity.animation(leave))
  assert.equal(t.descriptor.insertionAnimation, enter)
  assert.equal(t.descriptor.removalAnimation, leave)
})

test("pointerStyle sets the AppKit-equivalent cursor in every renderer; nil leaves the container's", async () => {
  const cases = [
    [`Text("A").pointerStyle(.horizontalText)`, "text"],
    [`Text("A").pointerStyle(.link)`, "pointer"],
    [`Text("A").pointerStyle(.columnResize)`, "col-resize"],
    [`Text("A").pointerStyle(.grabActive)`, "grabbing"],
    [`Text("A").pointerStyle(.default)`, "default"],
    [`Text("A").pointerStyle(null)`, ""],
  ]
  for (const [source, cursor] of cases) {
    for (const html of await outputs(compileExpression(source))) {
      const text = [...new JSDOM(html).window.document.body.querySelectorAll("*")].find(element => element.children.length === 0 && element.textContent === "A")
      assert.equal(text.style.cursor, cursor, `${source} → ${html}`)
    }
  }
})
