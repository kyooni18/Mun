import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { Text, VStack } from "../packages/core/dist/index.js"
import { mount } from "../packages/web/dist/index.js"

// .dropDestination on the web follows SwiftUI: the innermost destination owns the drag (the outer
// one is neither targeted nor handed the drop) and moving over a destination's own children does
// not flicker isTargeted.
function fire(window, element, type, payload) {
  const event = new window.Event(type, { bubbles: true, cancelable: true })
  event.dataTransfer = { getData: kind => (kind === "text/plain" ? payload ?? "" : "") }
  element.dispatchEvent(event)
  return event
}

test("nested drop destinations: the innermost one wins, children do not flicker isTargeted", () => {
  const dom = new JSDOM("<!doctype html><div id=root></div>")
  const root = dom.window.document.getElementById("root")
  const log = []
  const app = VStack(
    VStack(Text("inner label").accessibilityIdentifier("label"))
      .accessibilityIdentifier("inner")
      .dropDestination(String, items => { log.push("inner:" + items.join(",")); return true }, on => log.push("inner targeted " + on)),
    Text("outer space").accessibilityIdentifier("space"),
  )
    .accessibilityIdentifier("outer")
    .dropDestination(String, items => { log.push("outer:" + items.join(",")); return true }, on => log.push("outer targeted " + on))
  mount(app, root)
  const byId = id => root.querySelector(`[data-accessibility-id="${id}"]`)

  // Over the outer space, then into the inner destination and over its label.
  fire(dom.window, byId("space"), "dragenter")
  assert.deepEqual(log.splice(0), ["outer targeted true"])
  fire(dom.window, byId("inner"), "dragenter")
  fire(dom.window, byId("space"), "dragleave")
  assert.deepEqual(log.splice(0), ["inner targeted true", "outer targeted false"])
  fire(dom.window, byId("label"), "dragenter")
  fire(dom.window, byId("inner"), "dragleave")
  assert.deepEqual(log.splice(0), [], "moving onto a child keeps the destination targeted")
  const over = fire(dom.window, byId("label"), "dragover")
  assert.equal(over.defaultPrevented, true, "dragover is accepted so the drop can happen")

  // The drop goes to the inner destination only.
  fire(dom.window, byId("label"), "drop", "a.md")
  assert.deepEqual(log.splice(0), ["inner targeted false", "inner:a.md"])

  // A drop on the outer space still reaches the outer destination.
  fire(dom.window, byId("space"), "dragenter")
  fire(dom.window, byId("space"), "drop", "b.md")
  assert.deepEqual(log.splice(0), ["outer targeted true", "outer targeted false", "outer:b.md"])

  // A String destination gets text that happens to parse as JSON unchanged.
  let received
  const other = dom.window.document.createElement("div")
  mount(Text("t").accessibilityIdentifier("t").dropDestination(String, items => { received = items[0]; return true }), other)
  fire(dom.window, other.querySelector('[data-accessibility-id="t"]'), "drop", "123")
  assert.equal(received, "123")
})
