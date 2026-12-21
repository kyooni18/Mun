import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import { compileMunUiProgram, transformMunSource } from "../packages/compiler/dist/index.js"

const source = await readFile(new URL("./fixtures/input-events/App.mun", import.meta.url), "utf8")
const app = body => `struct App: View {\n  @State var n: Int = 0\n  var body: some View {\n    ${body}\n  }\n}\nexport default App()`

test("the native runtime's input-event fixture is what the compiler emits", async () => {
  const committed = await readFile(new URL("../native/mun-runtime/tests/fixtures/input-events.json", import.meta.url), "utf8")
  assert.deepEqual(JSON.parse(JSON.stringify(compileMunUiProgram(source, "App.mun"))), JSON.parse(committed))
})

test("actions accept Swift's unparenthesized if / else if / else on the web", () => {
  const output = transformMunSource(app(`Button("Go") { if n > 0 { n = 1 } else if (n + 1) * 2 === 2 { n = 2 } else { n = 3 } }`), "App.mun")
  assert.match(output, /if \(n\.value > 0\) \{ n\.value = 1 \} else if \(\(n\.value \+ 1\) \* 2 === 2\) \{ n\.value = 2 \} else \{ n\.value = 3 \}/)
})

test("a web Window is a built-in, not the DOM's Window", () => {
  const output = transformMunSource(source, "App.mun")
  assert.match(output, /import \{[^}]*\bWindow\b[^}]*\} from "@mun-ui\/core/)
})

test("native input modifiers reject what they cannot represent", () => {
  assert.throws(() => compileMunUiProgram(app(`Text("a").onKeyPress(.f13) { n = 1 }`), "App.mun"), /onKeyPress/)
  assert.throws(() => compileMunUiProgram(app(`Text("a").onContinuousHover(coordinateSpace: .global) { phase in n = 1 }`), "App.mun"), /coordinate space/)
  assert.throws(() => compileMunUiProgram(app(`Button("a") { n = 1 }.allowsHitTesting(false)`), "App.mun"), /allowsHitTesting\(false\) is not supported on content with controls/)
})
