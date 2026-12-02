import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { detectProjectTarget, doctor } from '../bin/desktop.mjs'
import { DesktopError, isDesktop, openFolder, readText, writeText } from '../packages/desktop/dist/index.js'

const root = fileURLToPath(new URL('..', import.meta.url))
test('desktop scaffolds use the web pipeline, scoped host and local package links; discovery stays explicit', () => {
  const temp = mkdtempSync(resolve(tmpdir(), 'mun-desktop-test-'))
  try {
    const app = resolve(temp, 'My.App_name')
    const result = spawnSync(process.execPath, [resolve(root, 'bin/mun.mjs'), 'create', app, '--target', 'desktop', '--local', '--no-install'], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    const manifest = JSON.parse(readFileSync(resolve(app, 'package.json')))
    assert.equal(manifest.mun.target, 'desktop')
    assert.match(manifest.dependencies['@mun-ui/desktop'], /^link:/)
    assert.match(manifest.devDependencies['@mun-ui/ui'], /^link:/)
    assert.equal(manifest.dependencies.react, undefined)
    assert.equal(detectProjectTarget(resolve(app, 'src')).target, 'desktop')
    const config = JSON.parse(readFileSync(resolve(app, 'src-tauri/tauri.conf.json')))
    assert.equal(config.app.windows[0].create, false)
    assert.equal(config.identifier, 'app.mun.my-app-name')
    assert.match(config.app.security.csp, /frame-src 'none'/)
    assert.doesNotMatch(config.app.security.csp, /unsafe-eval|https:/)
    const cap = JSON.parse(readFileSync(resolve(app, 'src-tauri/capabilities/main.json')))
    assert.equal(cap.remote, undefined)
    assert.ok(cap.permissions.includes('mun-desktop:allow-read-text'))
    assert.ok(!cap.permissions.some(p => p.startsWith('fs:') || p.startsWith('shell:')))
    writeFileSync(resolve(app, 'mun.toml'), 'legacy')
    assert.throws(() => detectProjectTarget(app), /Ambiguous/)
    rmSync(resolve(app, 'package.json'))
    assert.equal(detectProjectTarget(app).target, 'native')
    const web = resolve(temp, 'web'); mkdirSync(web)
    writeFileSync(resolve(web, 'package.json'), JSON.stringify({ devDependencies: { '@mun-ui/vite': '*' } }))
    assert.equal(detectProjectTarget(web).target, 'web')
    writeFileSync(resolve(web, 'package.json'), JSON.stringify({ mun: { target: 'typo' } }))
    assert.throws(() => detectProjectTarget(web), /Unknown/)
  } finally { rmSync(temp, { recursive: true, force: true }) }
})

test('doctor refuses to execute an unknown packageManager from the project', t => {
  const temp = mkdtempSync(resolve(tmpdir(), 'mun-doctor-test-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const marker = resolve(temp, 'executed')
  const evil = resolve(temp, 'evil')
  writeFileSync(evil, `#!/bin/sh\ntouch "${marker}"\n`, { mode: 0o755 })
  t.mock.method(console, 'log', () => {})
  assert.equal(doctor({ root: temp, target: 'web', manifest: { packageManager: evil } }), 1)
  assert.equal(existsSync(marker), false)
})

test('desktop requests preserve cancellation, structured errors and opaque location arguments', async () => {
  assert.equal(isDesktop(), false)
  await assert.rejects(openFolder(), error => error instanceof DesktopError && error.code === 'NOT_DESKTOP')
  const calls = []
  globalThis.isTauri = true
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (cmd, args) => {
    calls.push([cmd, args])
    if (cmd.endsWith('open_folder')) return null
    if (cmd.endsWith('read_text')) throw { code: 'INVALID_GRANT', message: 'Open the folder again.' }
    throw 'Command not allowed by capabilities'
  } } }
  try {
    assert.equal(isDesktop(), true)
    assert.equal(await openFolder(), null)
    const grant = { id: 'opaque-session-token', name: 'Vault', kind: 'directory' }
    await assert.rejects(readText(grant, 'notes.md'), error => error.code === 'INVALID_GRANT' && error.message === 'Open the folder again.')
    await assert.rejects(writeText(grant, 'notes.md', 'draft', 'old'), error => error.code === 'PERMISSION_DENIED')
    assert.deepEqual(calls[1], ['plugin:mun-desktop|read_text', { grant: grant.id, path: 'notes.md' }])
    assert.deepEqual(calls[2][1], { grant: grant.id, path: 'notes.md', text: 'draft', expectedText: 'old' })
  } finally { delete globalThis.window; delete globalThis.isTauri }
})

test('mun build dispatches an older web scaffold to Vite without a native manifest', () => {
  const app = mkdtempSync(resolve(tmpdir(), 'mun-web-dispatch-'))
  try {
    const created = spawnSync(process.execPath, [resolve(root, 'bin/mun.mjs'), 'init', '--local', '--no-install'], { cwd: app, encoding: 'utf8' })
    assert.equal(created.status, 0, created.stderr)
    const file = resolve(app, 'package.json')
    const manifest = JSON.parse(readFileSync(file)); delete manifest.mun
    writeFileSync(file, JSON.stringify(manifest))
    symlinkSync(resolve(root, 'node_modules'), resolve(app, 'node_modules'), 'dir')
    const built = spawnSync(process.execPath, [resolve(root, 'bin/mun.mjs'), 'build'], { cwd: app, encoding: 'utf8' })
    assert.equal(built.status, 0, built.stdout + built.stderr)
    assert.ok(existsSync(resolve(app, 'dist/index.html')))
    assert.equal(existsSync(resolve(app, 'mun.toml')), false)
  } finally { rmSync(app, { recursive: true, force: true }) }
})
