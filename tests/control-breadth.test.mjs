import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { diagnoseMunSource } from "../packages/compiler/dist/index.js"
import { mount, renderToHTML } from "../packages/web/dist/index.js"
import { loadMun, flush } from "./helpers/load-mun.mjs"

const source = String.raw`struct P: View {
  @State var choice = "a"
  var body: some View {
    VStack {
      ScrollView([.horizontal, .vertical]) {
        ForEach(0..<3) { i in Text("r\(i)") }
        ForEach(1...2, id: \.self) { i in Text("c\(i)") }
      }
      Picker("Pick", selection: $choice) { Text("A").tag("a"); Text("B").tag("b") }.pickerStyle(.segmented)
      Text("chose \(choice)")
    }
  }
}
export default P()`

test("range ForEach, two-axis ScrollView and segmented Picker compile and work", async () => {
  assert.deepEqual(diagnoseMunSource(source, "P.mun").map(item => item.message), [])
  const app = (await loadMun(source, "Breadth")).default
  const html = renderToHTML(app)
  assert.match(html, /overflow-x:auto;overflow-y:auto/)
  assert.match(html, /r0.*r1.*r2.*c1.*c2/s)

  const dom = new JSDOM("<!doctype html><div id=root></div>")
  const root = dom.window.document.getElementById("root")
  mount(app, root)
  const radios = root.querySelectorAll('[role="radiogroup"] input[type="radio"]')
  assert.equal(radios.length, 2)
  radios[1].click()
  await flush()
  assert.match(root.textContent, /chose b/)
})

test("Slider takes a SwiftUI title as its accessible name", async () => {
  const slider = (await loadMun(String.raw`struct S: View {
  @State var fold = 0.3
  var body: some View { Slider("Fold", value: $fold, in: 0...1, step: 0.01) }
}
export default S()`, "TitledSlider")).default
  const html = renderToHTML(slider)
  assert.match(html, /aria-label="Fold"/)
  assert.match(html, /max="1"[^>]*step="0.01"/)
})
