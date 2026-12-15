import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { Binding, State, Text, TextField, Element, defineView, initializer } from "../packages/core/dist/index.js"
import { Form, Field } from "../packages/core/dist/form.js"
import { mount } from "../packages/web/dist/index.js"

const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0)) }

test("Form blocks submit on rule errors, links them to controls, and shows server field errors", async () => {
  const dom = new JSDOM("<div id=app></div>")
  Object.assign(globalThis, { window: dom.window, document: dom.window.document })
  const root = dom.window.document.querySelector("#app")
  const saved = []
  let reply
  const Editor = defineView("Editor", {
    initializers: [initializer("Editor()", args => args.length === 0)],
    state: () => ({ title: State("") }),
    body: ({ title }) => Form(() => { saved.push(title.value); return reply }, () => [
      Field("title", () => title.value.trim() ? null : "Enter a title.", () => [TextField(Binding(title), "Title")]),
      Element("button", { type: "submit" }, () => [Text("Save")]),
    ]),
  })
  const dispose = mount(Editor(), root)
  try {
    await flush()
    const form = root.querySelector("form")
    const submit = () => form.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }))
    submit(); await flush()
    assert.deepEqual(saved, [], "an invalid form does not run its action")
    let input = root.querySelector("input")
    assert.equal(root.querySelector("#mun-field-error-title").textContent, "Enter a title.")
    assert.equal(input.getAttribute("aria-invalid"), "true")
    assert.equal(input.getAttribute("aria-describedby"), "mun-field-error-title")
    assert.equal(dom.window.document.activeElement, input, "the first invalid control is focused")

    input.value = "Milk"; input.dispatchEvent(new dom.window.Event("input", { bubbles: true })); await flush()
    assert.equal(root.querySelector("#mun-field-error-title"), null, "fixing the field clears its error as you type")
    assert.equal(input.hasAttribute("aria-invalid"), false)

    reply = { title: "Already exists." }
    submit(); await flush()
    assert.deepEqual(saved, ["Milk"])
    assert.equal(root.querySelector("#mun-field-error-title").textContent, "Already exists.", "returned field errors show like rule errors")

    reply = Promise.reject(new Error("Offline"))
    reply.catch(() => {})
    submit(); await flush()
    assert.equal(root.querySelector("[role=alert]").textContent, "Offline")
  } finally { dispose() }
})
