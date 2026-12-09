import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LspClient } from '../editors/vscode/client.mjs'
import { offsetAt, positionAt } from '../editors/lsp/source.mjs'
import { LanguageService } from '../editors/lsp/service.mjs'

function project(files) {
  const root = realpathSync(mkdtempSync(resolve(tmpdir(), 'mun-lsp-server-')))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(resolve(root, name, '..'), { recursive: true })
    writeFileSync(resolve(root, name), text)
  }
  return { root, uri: name => pathToFileURL(resolve(root, name)).href }
}
function server() {
  const published = []
  const waiters = []
  const client = new LspClient({ command: process.execPath, args: ['bin/mun.mjs', 'lsp', '--stdio'], cwd: process.cwd() }, (method, params) => {
    if (method !== 'textDocument/publishDiagnostics') return
    published.push(params)
    for (const waiter of [...waiters]) if (waiter.match(params)) { waiters.splice(waiters.indexOf(waiter), 1); waiter.resolve(params) }
  }, () => {})
  const diagnosticsFor = (match, timeout = 10000) => new Promise((resolve, reject) => {
    const hit = published.find(match)
    if (hit) return resolve(hit)
    const waiter = { match, resolve }
    waiters.push(waiter)
    setTimeout(() => reject(new Error('timed out waiting for diagnostics')), timeout).unref()
  })
  return { client, published, diagnosticsFor }
}

test('positions round-trip across CRLF and astral characters', () => {
  const source = 'let a = "😀"\r\nlet b = 1\r\n\r\nend'
  for (let offset = 0; offset <= source.length; offset++) {
    if (source[offset - 1] === '\r' && source[offset] === '\n') continue
    assert.equal(offsetAt(source, positionAt(source, offset)), offset)
  }
  assert.equal(offsetAt(source, { line: 1, character: 99 }), source.indexOf('\r\n\r\n'))
})

test('a package.json web project indexes closed sibling .mun files', async () => {
  const app = 'struct App: View {\n  var body: some View {\n    Card(title: "Hi")\n  }\n}\n'
  const files = project({ 'package.json': '{"name":"web-app"}', 'src/App.mun': app, 'src/Card.mun': 'struct Card: View {\n  var title: String\n  var body: some View { Text(title) }\n}\n' })
  const { client } = server()
  try {
    await client.request('initialize', { capabilities: {}, rootUri: pathToFileURL(files.root).href })
    client.notify('textDocument/didOpen', { textDocument: { uri: files.uri('src/App.mun'), text: app, version: 1 } })
    const definition = await client.request('textDocument/definition', { textDocument: { uri: files.uri('src/App.mun') }, position: positionAt(app, app.indexOf('Card') + 1) })
    assert.equal(definition?.uri, files.uri('src/Card.mun'))
  } finally { await client.dispose(); rmSync(files.root, { recursive: true, force: true }) }
})

test('editing one native file republishes diagnostics of the other open files', async () => {
  const app = '@main\nstruct App: View {\n  var body: some View {\n    Card(title: "Hi")\n  }\n}\n'
  const card = 'struct Card: View {\n  var title: String\n  var body: some View { Text(title) }\n}\n'
  const files = project({ 'mun.toml': '[package]\nname = "native-app"\n', 'Sources/App.mun': app, 'Sources/Card.mun': card })
  const { client, diagnosticsFor } = server()
  try {
    await client.request('initialize', { capabilities: {}, rootUri: pathToFileURL(files.root).href })
    const appUri = files.uri('Sources/App.mun'), cardUri = files.uri('Sources/Card.mun')
    client.notify('textDocument/didOpen', { textDocument: { uri: appUri, text: app, version: 1 } })
    client.notify('textDocument/didOpen', { textDocument: { uri: cardUri, text: card, version: 1 } })
    assert.deepEqual((await diagnosticsFor(p => p.uri === appUri)).diagnostics, [])
    client.notify('textDocument/didChange', { textDocument: { uri: cardUri, version: 2 }, contentChanges: [{ text: card.replaceAll('title', 'heading') }] })
    const updated = await diagnosticsFor(p => p.uri === appUri && p.diagnostics.length > 0)
    assert.match(updated.diagnostics[0].message, /Card\(heading: String\)/u)
  } finally { await client.dispose(); rmSync(files.root, { recursive: true, force: true }) }
})

test('a throwing handler is reported without ending the session', async () => {
  const { client, diagnosticsFor } = server()
  try {
    await client.request('initialize', { capabilities: {} })
    // Missing textDocument makes both handlers throw.
    client.notify('textDocument/didOpen', {})
    await assert.rejects(client.request('textDocument/didOpen', {}), /textDocument|undefined/u)
    const uri = 'file:///Alive.mun', source = 'struct Alive: View { var body: some View { Text("ok") } }'
    client.notify('textDocument/didOpen', { textDocument: { uri, text: source, version: 1 } })
    assert.deepEqual((await diagnosticsFor(p => p.uri === uri)).diagnostics, [])
  } finally { await client.dispose() }
})

test('document highlight marks the declaration as a write and scoped uses as reads', () => {
  const service = new LanguageService(), uri = 'file:///Counter.mun'
  const source = 'struct Counter: View {\n  @State var count: Int = 0\n  var body: some View {\n    Button("+") { count += 1 }\n    Text("\\(count)")\n  }\n}\nstruct Other: View { var count: Int = 0 }'
  service.update(uri, source)
  const highlights = service.documentHighlight(uri, positionAt(source, source.indexOf('count +=')))
  assert.deepEqual(highlights.map(h => h.kind), [3, 2, 2])
  assert.equal(highlights[0].range.start.line, 1)
})

test('completion offers the API surface of the compiler that builds the document', () => {
  const body = 'struct A: View {\n  var body: some View {\n    Text("a").\n  }\n}\n'
  // Loose documents form one compilation group, so each source gets its own service.
  const labels = source => {
    const service = new LanguageService()
    service.update('file:///A.mun', source)
    return service.completion('file:///A.mun', positionAt(source, source.indexOf('Text("a").') + 'Text("a").'.length)).map(item => item.label)
  }
  const web = labels(body + 'export default A()\n'), native = labels('@main\n' + body)
  // scaleEffect is web/compat-only; the native lowering does not implement it.
  assert.ok(web.includes('scaleEffect'))
  assert.ok(!native.includes('scaleEffect'))
  assert.ok(native.includes('padding'))
})
