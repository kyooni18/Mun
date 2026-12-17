import assert from 'node:assert/strict'
import test from 'node:test'
import ts from 'typescript'
import { JSDOM } from 'jsdom'
import { compileMunFile, diagnoseMunSource } from '../packages/compiler/dist/index.js'
import { mount, renderToHTML } from '../packages/web/dist/index.js'

const source = `
struct Child: View {
  let initial: Int
  @State var count = initial
  var body: some View { Button("Count: \\(count)") { count += 1 } }
}
struct Root: View {
  @State var seed = 2
  var body: some View {
    VStack {
      Child(initial: seed)
      Button("Change seed") { seed = 9 }
    }
  }
}
export default Root()
`

test('state reads stored input on first render and survives later input changes', async () => {
  const diagnosticSource = `struct Child: View {\n let initial: Int\n @State var count = initial\n var body: some View { Text("ok") }\n}\nexport default Child(initial: 2)`
  assert.deepEqual(diagnoseMunSource(diagnosticSource, 'StateInput.mun'), [])
  assert.deepEqual(diagnoseMunSource(source, 'StateInput.mun'), [])
  assert.deepEqual(diagnoseMunSource(source.replace('@State var seed = 2', '@State var seed: Int = 2'), 'StateInput.mun'), [])
  assert.deepEqual(diagnoseMunSource(source.replace('@State var seed = 2', '@State var seed = State(2)'), 'StateInput.mun'), [])
  assert.match(diagnoseMunSource(source.replace('@State var seed = 2', '@State var seed = "wrong"'), 'StateInput.mun')[0].message, /No matching initializer/)
  const shadowed = `struct Child: View {
 let initial: Int
 var body: some View { Text("ok") }
}
struct Root: View {
 @State var seed = 2
 var body: some View { ForEach(["x"]) { seed in Child(initial: seed) } }
}`
  assert.match(diagnoseMunSource(shadowed, 'StateInput.mun')[0].message, /No matching initializer/)
  const { code } = compileMunFile(source, 'StateInput.mun')
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
    .replaceAll('"@mun-ui/core/compat"', JSON.stringify(new URL('../packages/core/dist/compat.js', import.meta.url).href))
    .replaceAll('"@mun-ui/core"', JSON.stringify(new URL('../packages/core/dist/index.js', import.meta.url).href))
  const { default: view } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
  assert.match(renderToHTML(view), /Count: 2/)
  const dom = new JSDOM('<main></main>')
  const root = dom.window.document.querySelector('main')
  const dispose = mount(view, root)
  const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
  const button = text => [...root.querySelectorAll('button')].find(el => el.textContent === text)
  try {
    assert.ok(button('Count: 2'))
    button('Count: 2').click(); await flush()
    assert.ok(button('Count: 3'))
    button('Change seed').click(); await flush()
    assert.ok(button('Count: 3'), 'existing view identity must keep its state when input changes')
  } finally { dispose(); dom.window.close() }
})
