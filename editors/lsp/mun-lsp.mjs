#!/usr/bin/env node
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { LanguageService, tokenTypes } from './service.mjs'
import { offsetAt } from './source.mjs'
import { MessageReader, encode } from '../vscode/protocol.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const version = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version
const service = new LanguageService()
const open = new Set()
let shutdown = false
function send(message) { process.stdout.write(encode(message)) }
function response(id, result) { send({ jsonrpc: '2.0', id, result }) }
function error(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }) }
function publish(uri) {
  if (!open.has(uri)) return
  let diagnostics
  try { diagnostics = service.diagnostics(uri) } catch (e) { console.error(`Mün diagnostics failed for ${uri}: ${e.message}`); return }
  send({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri, diagnostics } })
}
// Typing republishes once the editor is idle instead of compiling per keystroke;
// completion and hover keep answering from the synchronously updated scan.
const DIAGNOSTIC_DELAY = 200
const timers = new Map()
function schedule(uri) {
  clearTimeout(timers.get(uri))
  timers.set(uri, setTimeout(() => { timers.delete(uri); publish(uri) }, DIAGNOSTIC_DELAY))
}
// A change can alter diagnostics of other open documents only when they share a
// native compilation unit; web modules are diagnosed one file at a time.
function affected(uri) {
  const project = service.snapshot(uri)?.project
  return service.sharesCompilation(project) ? service.peers(project).map(document => document.uri).filter(peer => open.has(peer)) : [uri]
}

// The nearest mun.toml (native) or package.json (web/desktop) marks a project.
const projects = new Map()
function projectFor(path) {
  let directory = existsSync(path) && statSync(path).isDirectory() ? path : dirname(path)
  while (true) {
    const known = projects.get(directory)
    if (known) return known
    const native = existsSync(resolve(directory, 'mun.toml'))
    if (native || existsSync(resolve(directory, 'package.json'))) return { root: directory, native }
    const parent = dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
}
// Bounded walk: a misplaced root (for example a home directory with a
// package.json) must not stall the server.
const MAX_INDEXED_FILES = 2000, MAX_VISITED_ENTRIES = 50000
function indexProject(path) {
  const project = projectFor(path)
  if (!project || projects.has(project.root)) return project
  projects.set(project.root, project)
  let files = 0, visited = 0
  function walk(path) {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (files >= MAX_INDEXED_FILES || ++visited > MAX_VISITED_ENTRIES) return
      if (entry.name.startsWith('.') || ['node_modules', 'Assets', 'build', 'dist', 'target'].includes(entry.name) || entry.isSymbolicLink()) continue
      const file = resolve(path, entry.name)
      if (entry.isDirectory()) { try { walk(file) } catch { /* Unreadable directories are skipped. */ } }
      else if (entry.name.endsWith('.mun') && entry.isFile()) {
        const uri = pathToFileURL(file).href
        files++
        // A nested project indexes its own files under its own root.
        const owner = projectFor(file)
        if (!open.has(uri) && owner?.root === project.root) service.update(uri, readFileSync(file, 'utf8'), 0, project)
      }
    }
  }
  walk(project.root)
  return project
}
function projectOf(uri) {
  if (!uri.startsWith('file:')) return undefined
  try { return indexProject(fileURLToPath(uri)) } catch (e) { console.error(e.message); return undefined }
}
function handle(message) {
  const { id, method, params = {} } = message
  if (method === 'initialize') {
    for (const uri of new Set([...(params.workspaceFolders ?? []).map(folder => folder.uri), ...(params.rootUri ? [params.rootUri] : [])])) projectOf(uri)
    response(id, {
      capabilities: {
        positionEncoding: 'utf-16',
        textDocumentSync: { openClose: true, change: 2, save: { includeText: true } },
        completionProvider: { triggerCharacters: ['.', '@', '$', ':'] }, hoverProvider: true,
        signatureHelpProvider: { triggerCharacters: ['(', ',', ':'] }, definitionProvider: true,
        referencesProvider: true, documentHighlightProvider: true, renameProvider: { prepareProvider: true },
        documentFormattingProvider: true, documentSymbolProvider: true, workspaceSymbolProvider: true,
        semanticTokensProvider: { legend: { tokenTypes, tokenModifiers: [] }, full: true },
        foldingRangeProvider: true, selectionRangeProvider: true,
        codeActionProvider: { codeActionKinds: ['quickfix'] },
      },
      serverInfo: { name: 'mun-lsp', version },
    }); return
  }
  if (method === 'shutdown') { shutdown = true; response(id, null); return }
  if (method === 'exit') { process.exit(shutdown ? 0 : 1); return }
  if (method === 'initialized' || method === '$/cancelRequest') return
  if (shutdown) { if (id !== undefined) error(id, -32600, 'Server has shut down.'); return }
  if (method === 'textDocument/didOpen') {
    const { uri, text, version } = params.textDocument
    if (!uri.endsWith('.mun')) return
    const project = projectOf(uri)
    open.add(uri); service.update(uri, text, version, project)
    publish(uri)
    for (const peer of affected(uri)) if (peer !== uri) schedule(peer)
    return
  }
  if (method === 'textDocument/didChange') {
    const { uri, version } = params.textDocument
    if (!open.has(uri)) return
    const before = affected(uri)
    let source = service.snapshot(uri)?.source ?? ''
    for (const change of params.contentChanges ?? []) source = change.range ? source.slice(0, offsetAt(source, change.range.start)) + change.text + source.slice(offsetAt(source, change.range.end)) : change.text
    service.update(uri, source, version)
    for (const peer of new Set([...before, ...affected(uri)])) schedule(peer)
    return
  }
  if (method === 'textDocument/didSave') {
    const { uri } = params.textDocument
    if (!open.has(uri)) return
    const before = affected(uri)
    if (params.text !== undefined) service.update(uri, params.text)
    for (const peer of new Set([...before, ...affected(uri)])) schedule(peer)
    return
  }
  if (method === 'textDocument/didClose') {
    const { uri } = params.textDocument
    if (!open.has(uri)) return
    const before = affected(uri)
    open.delete(uri)
    clearTimeout(timers.get(uri)); timers.delete(uri)
    try { service.update(uri, readFileSync(fileURLToPath(uri), 'utf8')) } catch { service.remove(uri) }
    for (const peer of new Set([...before, ...(service.snapshot(uri) ? affected(uri) : [])])) if (peer !== uri) schedule(peer)
    send({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri, diagnostics: [] } }); return
  }
  if (method === 'workspace/didChangeWatchedFiles') {
    const touched = new Set()
    for (const change of params.changes ?? []) {
      if (!change.uri.endsWith('.mun') || open.has(change.uri)) continue
      const project = service.snapshot(change.uri)?.project ?? projectOf(change.uri)
      if (change.type === 3) service.remove(change.uri)
      else try { service.update(change.uri, readFileSync(fileURLToPath(change.uri), 'utf8'), 0, project) } catch (e) { console.error(e.message); continue }
      touched.add(project?.root)
    }
    for (const uri of open) if (touched.has(service.snapshot(uri)?.project?.root)) for (const peer of affected(uri)) schedule(peer)
    return
  }
  const uri = params.textDocument?.uri
  const requests = {
    'textDocument/completion': () => ({ isIncomplete: false, items: service.completion(uri, params.position) }),
    'textDocument/hover': () => service.hover(uri, params.position),
    'textDocument/signatureHelp': () => service.signatureHelp(uri, params.position),
    'textDocument/definition': () => service.definition(uri, params.position),
    'textDocument/references': () => service.references(uri, params.position, params.context?.includeDeclaration),
    'textDocument/documentHighlight': () => service.documentHighlight(uri, params.position),
    'textDocument/prepareRename': () => service.prepareRename(uri, params.position),
    'textDocument/rename': () => service.rename(uri, params.position, params.newName),
    'textDocument/formatting': () => service.formatting(uri),
    'textDocument/codeAction': () => service.codeActions(uri, params.range, params.context),
    'textDocument/documentSymbol': () => service.symbols(uri),
    'workspace/symbol': () => service.workspaceSymbols(params.query ?? ''),
    'textDocument/semanticTokens/full': () => service.semanticTokens(uri),
    'textDocument/foldingRange': () => service.folding(uri),
    'textDocument/selectionRange': () => service.selectionRanges(uri, params.positions),
  }
  if (id !== undefined) {
    if (!requests[method]) { error(id, -32601, `Unsupported method: ${method}`); return }
    try { response(id, requests[method]()) } catch (e) { error(id, -32602, e.message) }
  }
}
// A failing handler logs to stderr and, for a request, answers InternalError so
// the client is not left waiting; the session keeps serving later messages.
function dispatch(error, message) {
  console.error(`Mün LSP failed handling ${message?.method ?? 'message'}: ${error?.stack ?? error}`)
  if (message?.id !== undefined && message.method !== undefined) {
    try { send({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: String(error?.message ?? error) } }) } catch { /* stdout is gone */ }
  }
}
const reader = new MessageReader(handle, e => { console.error(`LSP protocol error: ${e.message}`); process.exitCode = 1; process.stdin.destroy() }, dispatch)
process.stdin.on('data', chunk => reader.feed(chunk))
