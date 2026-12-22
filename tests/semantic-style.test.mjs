import assert from 'node:assert/strict'
import test from 'node:test'
import ts from 'typescript'
import { transformMunSource, compileMunUiProgram } from '../packages/compiler/dist/index.js'
import { Color, Font, LinearGradient, Text, namedArguments } from '../packages/core/dist/index.js'
import { renderToHTML } from '../packages/web/dist/index.js'

const source = expression => `struct Demo: View { var body: some View { Text("Hello")${expression} } }\nexport default Demo()`
async function graph(expression) {
  const code = ts.transpileModule(transformMunSource(source(expression), 'Demo.mun'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  return (await import(`data:text/javascript,${encodeURIComponent(code.replaceAll('"@mun-ui/core/compat"', JSON.stringify(new URL('../packages/core/dist/compat.js', import.meta.url).href)))}`)).default
}
test('semantic styles lower to imported values and render through SSR', async () => {
  for (const expression of ['.foregroundStyle(Color.blue)', '.foregroundStyle(.blue)']) {
    const html = renderToHTML(await graph(expression))
    assert.match(html, /light-dark\(#0088FF, #0091FF\)/)
  }
  for (const style of ['largeTitle','title','title2','title3','headline','subheadline','body','callout','footnote','caption','caption2']) {
    assert.match(renderToHTML(await graph(`.font(.${style})`)), /system-ui/)
    assert.ok(Font[style])
  }
  assert.match(renderToHTML(Text('x').font('600 18px system-ui').foregroundStyle('red')), /600 18px system-ui/)
  for (const color of Object.keys(Color)) assert.doesNotThrow(() => renderToHTML(Text('x').foregroundStyle(Color[color])))
})
test('invalid members and native typography retain diagnostics', () => {
  assert.throws(() => transformMunSource(source('.font(.bogus)'), 'Demo.mun'), /Unknown Font member/)
  assert.throws(() => transformMunSource(source('.foregroundStyle(.bogus)'), 'Demo.mun'), /Unknown Color member/)
  assert.throws(() => compileMunUiProgram(source('.font(.bogus)')), /Font\.bogus is not a SwiftUI Font member/)
  const program = compileMunUiProgram(source('.font(.title)'))
  const texts = []
  const walk = node => {
    if (node.kind === 'text') texts.push(node)
    for (const child of node.children ?? []) walk(child)
    if (node.child) walk(node.child)
  }
  walk(program.root)
  assert.ok(texts.length > 0)
  assert.deepEqual(texts[0].font, { size: 28 })
})

test('web Color and LinearGradient accept the initializer calls the compiler emits', () => {
  // The compiler lowers `Color("#hex")` and labeled inits to plain calls.
  const hex = Color('#112233')
  assert.ok(hex instanceof Color)
  assert.equal(String(hex), '#112233')
  assert.equal(String(Color(namedArguments({ red: 1, green: 0.5, blue: 0 }))), 'rgb(255 128 0)')
  assert.equal(String(Color.red.opacity(0.5)), 'color-mix(in srgb, light-dark(#FF383C, #FF4245) 50%, transparent)')
  const gradient = LinearGradient(namedArguments({ colors: [Color.red, Color('#000000')], startPoint: 'top', endPoint: 'bottom' }))
  assert.equal(String(gradient), 'linear-gradient(to bottom in oklab, light-dark(#FF383C, #FF4245), #000000)')
})

test('Swift .count and .isEmpty read array and string lengths on the web', async () => {
  const mun = `struct Demo: View {
  @State var items: [String] = ["a", "bcd", "ef"]
  @State var word: String = "héllo"

  var body: some View {
    VStack {
      Text(String(items.count) + "/" + String(items.filter(item => item.count > 1).count))
      Text(items.isEmpty ? "empty" : "full")
      Text(String(word.count))
    }
  }
}
export default Demo()`
  const core = new URL('../packages/core/dist/', import.meta.url).href
  const code = ts.transpileModule(transformMunSource(mun, 'Demo.mun'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
    .replaceAll('"@mun-ui/core/compat"', JSON.stringify(`${core}compat.js`))
    .replaceAll('"@mun-ui/core/internal/runtime"', JSON.stringify(`${core}internal-runtime.js`))
  const html = renderToHTML((await import(`data:text/javascript,${encodeURIComponent(code)}`)).default)
  assert.match(html, />3\/2</)
  assert.match(html, />full</)
  assert.match(html, />5</)
})
