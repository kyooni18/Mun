import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { munPlugin } from '../packages/vite/dist/index.js'

// Built inside the workspace so `@mun-ui/web` and `@mun-ui/ui/*` resolve as in an app.
const root = fileURLToPath(new URL('../output/builtin-tree-shaking/', import.meta.url))
const counter = `struct Counter: View {
  @State var count = 0
  @State var level = 0.5
  var body: some View {
    VStack(spacing: 12) {
      __EXTRA__
      Text("Count: \\(count)")
      Button("Increase") { count += 1 }
    }
    .padding(16)__MODIFIER__
  }
}
export default Counter()
`

async function bundle(name, app) {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'App.mun'), app)
  writeFileSync(join(dir, 'main.ts'), 'import { mount } from "@mun-ui/web"\nimport App from "./App.mun"\nmount(App, document.body)\n')
  await build({ root: dir, logLevel: 'silent', configFile: false, plugins: [munPlugin()], build: { outDir: join(dir, 'dist'), minify: true, rollupOptions: { input: join(dir, 'main.ts') } } })
  const assets = join(dir, 'dist', 'assets')
  return readdirSync(assets).filter(file => file.endsWith('.js')).map(file => readFileSync(join(assets, file), 'utf8')).join('\n')
}

const variant = (extra = '', modifier = '', header = '') => header + counter.replace('__EXTRA__', extra).replace('__MODIFIER__', modifier)
// Initializer signatures are stable string markers that survive minification.
const slider = /Slider\(value, range\?\)/u
// Views that share a module with `Text` and `VStack`.
const neighbours = /ScrollView\(|LabeledContent\(|ForEach\(items/u
const blur = /data-pb-amount/u

test('implicit built-ins and opt-in imports are tree-shaken per module', { timeout: 120_000 }, async () => {
  rmSync(root, { recursive: true, force: true })
  const plain = await bundle('plain', variant())
  const withSlider = await bundle('slider', variant('Slider(value: $level)'))
  const unusedOptIn = await bundle('unused-opt-in', variant('', '', 'import { ProgressiveBlur, BlurProfile } from "@mun-ui/ui/progressive-blur"\n'))
  const usedOptIn = await bundle('used-opt-in', variant('', '.modifier(progressiveBlur(BlurProfile.edge("bottom", 40)))', 'import { BlurProfile, progressiveBlur } from "@mun-ui/ui/progressive-blur"\n'))
  assert.doesNotMatch(plain, slider, 'an unreferenced built-in View is not bundled')
  assert.doesNotMatch(plain, neighbours, 'nor one that shares a module with a used View')
  assert.match(withSlider, slider)
  assert.doesNotMatch(plain, blur)
  assert.equal(unusedOptIn, plain, 'an imported but unused opt-in feature adds nothing')
  assert.match(usedOptIn, blur)
})

/** Renderer features a page gets with its first script, and those it would load on first use. */
async function features(name, app) {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'App.mun'), app)
  writeFileSync(join(dir, 'main.ts'), 'import { mount } from "@mun-ui/web"\nimport App from "./App.mun"\nmount(App, document.body)\n')
  const { output } = await build({ root: dir, logLevel: 'silent', configFile: false, plugins: [munPlugin()], build: { write: false, rollupOptions: { input: join(dir, 'main.ts') } } })
  const chunks = new Map(output.filter(item => item.type === 'chunk').map(chunk => [chunk.fileName, chunk]))
  const reached = new Set()
  const visit = file => {
    if (reached.has(file)) return
    reached.add(file)
    chunks.get(file).imports.forEach(visit)
  }
  for (const chunk of chunks.values()) if (chunk.isEntry) visit(chunk.fileName)
  const names = files => files.flatMap(file => Object.keys(chunks.get(file).modules)).map(id => /\/(?:web|core)\/dist\/features\/([\w-]+)\.js$/.exec(id)?.[1]).filter(Boolean).sort()
  return { first: names([...reached]), later: names([...chunks.keys()].filter(file => !reached.has(file))) }
}

test('an app pays up front only for the renderer features it mentions', { timeout: 120_000 }, async () => {
  const all = ['collections', 'control-styles', 'controls', 'corners', 'dialogs', 'effects', 'input', 'lazy', 'motion', 'presentation', 'text-input', 'text-layout', 'traits']
  assert.deepEqual(await features('features-plain', variant()), { first: [], later: all })
  assert.deepEqual(await features('features-used', variant('Menu("More") { ForEach(["One", "Two"]) { name in Text(name) } }', '.animation(.default, value: count).onKeyPress(.space) { count += 1 }')), {
    first: ['collections', 'control-styles', 'controls', 'input', 'motion'],
    later: ['corners', 'dialogs', 'effects', 'lazy', 'presentation', 'text-input', 'text-layout', 'traits'],
  })
})
