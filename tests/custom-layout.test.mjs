import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { ProposedViewSize, Text, computeLayout, defineLayout } from "../packages/core/dist/compat.js"
import { compileMunUiProgram, transformMunSource } from "../packages/compiler/dist/index.js"
import { renderToHTML } from "../packages/web/dist/index.js"

const sizes = [{ width: 40, height: 10 }, { width: 60, height: 20 }]
const measure = index => sizes[index]

test("computeLayout returns the container size and anchored placements", () => {
  const row = {
    sizeThatFits: (_proposal, subviews) => ({ width: subviews.reduce((sum, view) => sum + view.sizeThatFits(ProposedViewSize.unspecified).width, 0), height: 20 }),
    placeSubviews(bounds, _proposal, subviews) {
      let x = bounds.minX
      for (const view of subviews) {
        const size = view.sizeThatFits("unspecified")
        view.place({ x: x + size.width / 2, y: bounds.midY }, "center")
        x += size.width
      }
    },
  }
  const result = computeLayout(row, "Row", 2, measure, ProposedViewSize(300, null), { x: 5, y: 0 })
  assert.deepEqual(result.size, { width: 100, height: 20 })
  // The 100pt layout is centered in the 300pt offer: bounds start at 5 + 100.
  assert.deepEqual(result.placements.map(({ x, y, width, height }) => ({ x, y, width, height })), [
    { x: 105, y: 5, width: 40, height: 10 },
    { x: 145, y: 0, width: 60, height: 20 },
  ])
})

test("computeLayout rejects non-finite results and placement outside placeSubviews", () => {
  const nan = { sizeThatFits: () => ({ width: NaN, height: 1 }), placeSubviews() {} }
  assert.throws(() => computeLayout(nan, "Bad", 0, measure, ProposedViewSize.unspecified), /finite/)
  const early = { sizeThatFits: (_p, subviews) => { subviews[0].place({ x: 0, y: 0 }); return { width: 1, height: 1 } }, placeSubviews() {} }
  assert.throws(() => computeLayout(early, "Early", 1, measure, ProposedViewSize.unspecified), /placeSubviews/)
})

test("server rendering emits the keyed fallback arrangement", () => {
  const Pair = defineLayout("Pair", () => ({ sizeThatFits: () => ({ width: 1, height: 1 }), placeSubviews() {} }))
  const html = renderToHTML(Pair(Text("a"), Text("b")))
  assert.match(html, /data-mun="Layout"[^>]*data-mun-layout="Pair"/)
  assert.match(html, /display:\s*flex/)
  assert.equal(html.match(/data-mun-layout-slot/g).length, 2)
  assert.match(html, /data-mun-layout-probe[^>]*aria-hidden="true"/)
})

test("the compiler lowers struct Layout and diagnoses unsupported uses", () => {
  const source = readFileSync(new URL("../examples/custom-layout/FlowLayout.mun", import.meta.url), "utf8")
  const output = transformMunSource(source, "FlowLayout.mun")
  assert.match(output, /const FlowLayout = defineLayout\("FlowLayout"/)
  assert.match(output, /namedArguments\(\{ at: /)
  assert.throws(() => transformMunSource("struct Bad: Layout {\n  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews) -> CGSize { return CGSize(width: 0, height: 0) }\n}\n", "Bad.mun"), /must implement placeSubviews/)
  assert.throws(() => compileMunUiProgram(source, "FlowLayout.mun"), /FlowLayout\.mun:\d+: custom Layout 'FlowLayout' is unsupported by the Mün semantic UI IR and native backends/)
})
