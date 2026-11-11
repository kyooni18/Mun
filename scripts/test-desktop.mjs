#!/usr/bin/env node
// Real system-WebView integration. Requires the example's JS dependencies and a desktop toolchain.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { connect } from 'node:net'
const root = fileURLToPath(new URL('..', import.meta.url))
const temp = mkdtempSync(resolve(tmpdir(), 'mun-desktop-smoke-'))
const example = resolve(root, 'examples/desktop')
const cli = resolve(root, 'bin/mun.mjs')
const results = []
const env = { ...process.env, CARGO_TARGET_DIR: resolve(example, 'src-tauri/target'), CARGO_TERM_COLOR: 'never' }
const logPath = process.env.MUN_DESKTOP_TEST_LOG ?? '/tmp/mun-desktop-integration.log'
writeFileSync(logPath, '')
const { appendFileSync } = await import('node:fs')

function run(command, args, { onOutput, timeout = 300000, runEnv = env } = {}) {
  return new Promise((done, reject) => {
    const child = spawn(command, args, { cwd: temp, env: runEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
    let output = ''
    const kill = () => { try { process.platform === 'win32' ? child.kill() : process.kill(-child.pid, 'SIGTERM') } catch {} }
    const timer = setTimeout(() => { kill(); reject(new Error(`Timed out: ${command}. See ${logPath}`)) }, timeout)
    const stop = () => { kill() }
    process.once('SIGINT', stop); process.once('SIGTERM', stop)
    const consume = data => { const text = data.toString(); output += text; appendFileSync(logPath, text); onOutput?.(output) }
    child.stdout.on('data', consume); child.stderr.on('data', consume)
    child.once('error', reject)
    child.once('close', code => {
      clearTimeout(timer); process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); kill()
      code === 0 ? done(output) : reject(new Error(`Exit ${code}: ${command} ${args.join(' ')}\n${output.slice(-4000)}`))
    })
  })
}
function report(output) {
  const reports = [...output.matchAll(/MUN_DESKTOP_SMOKE=(.+)/g)].map(match => JSON.parse(match[1]))
  const result = reports.findLast(item => item.status === 'pass')
  assert.ok(result, `No passing native report: ${output.slice(-3000)}`)
  return result
}
async function portClosed(port) {
  return new Promise(done => { const socket = connect(port, '127.0.0.1'); socket.once('connect', () => { socket.destroy(); done(false) }); socket.once('error', () => done(true)) })
}
try {
  assert.ok(existsSync(resolve(example, 'node_modules/@tauri-apps/cli')), 'Run pnpm --dir examples/desktop install first.')
  await run(process.execPath, [cli, 'init', '--target', 'desktop', '--local', '--no-install'])
  symlinkSync(resolve(example, 'node_modules'), resolve(temp, 'node_modules'), 'dir')
  const viteConfig = resolve(temp, 'vite.config.ts')
  writeFileSync(viteConfig, readFileSync(viteConfig, 'utf8').replace('port: 1420', 'port: 0'))
  cpSync(resolve(root, 'tests/fixtures/desktop/App.mun'), resolve(temp, 'src/App.mun'))
  cpSync(resolve(root, 'tests/fixtures/desktop/smoke.ts'), resolve(temp, 'src/main.ts'))
  cpSync(resolve(root, 'tests/fixtures/desktop/main.rs'), resolve(temp, 'src-tauri/src/main.rs'))
  const cargo = resolve(temp, 'src-tauri/Cargo.toml')
  writeFileSync(cargo, readFileSync(cargo, 'utf8').replace(/^name = .+$/m, 'name = "mun-desktop-smoke"').replace('[dependencies]', '[dependencies]\nserde_json = "1"'))
  const configFile = resolve(temp, 'src-tauri/tauri.conf.json')
  const config = JSON.parse(readFileSync(configFile))
  config.productName = 'MunDesktopSmoke'; config.identifier = 'app.mun.smoke'; config.app.windows[0].title = 'Mün framework validation'
  writeFileSync(configFile, JSON.stringify(config, null, 2))
  let changed = false
  let port
  let hostRssKiB
  const devOutput = await run(process.execPath, [cli, 'dev'], { onOutput(output) {
    port = Number(/Mün desktop → http:\/\/127\.0\.0\.1:(\d+)/.exec(output)?.[1]) || port
    if (!changed && output.includes('"status":"ready"')) {
      changed = true
      const ready = JSON.parse(/MUN_DESKTOP_SMOKE=(.+)/.exec(output)[1])
      const memory = spawnSync('ps', ['-o', 'rss=', '-p', String(ready.hostPid)], { encoding: 'utf8' })
      if (memory.status === 0) hostRssKiB = Number(memory.stdout.trim())
      const source = resolve(temp, 'src/App.mun')
      writeFileSync(source, readFileSync(source, 'utf8').replace('Desktop framework smoke', 'Desktop framework HMR'))
    }
  } })
  assert.ok(changed, 'Development host did not reach HMR checkpoint')
  assert.ok(await portClosed(port), 'Vite orphaned after native window exited')
  results.push({ mode: 'development + HMR + shutdown', hostRssKiB, ...report(devOutput) })
  console.log('PASS real WebView development, .mun reload, IPC, input, HMR and clean shutdown')
  await run(process.execPath, [cli, 'package'])
  if (process.platform === 'darwin') {
    const binary = resolve(env.CARGO_TARGET_DIR, 'release/bundle/macos/MunDesktopSmoke.app/Contents/MacOS/mun-desktop-smoke')
    const started = performance.now()
    // The release bundle runs with all network access denied and no Node/Vite on PATH.
    const output = await run('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network*)', binary], { timeout: 60000, runEnv: { HOME: process.env.HOME, PATH: '/usr/bin:/bin', TMPDIR: process.env.TMPDIR } })
    const result = report(output)
    assert.ok(result.resources.every(url => url.startsWith('tauri://localhost/')), 'Release assets must load from the bundle')
    results.push({ mode: 'release .app, network denied', launchThroughTestExitMs: performance.now() - started, ...result })
    console.log('PASS packaged WKWebView application with network denied and no development server')
  }
  const reportPath = process.env.MUN_DESKTOP_TEST_REPORT ?? '/tmp/mun-desktop-integration.json'
  writeFileSync(reportPath, JSON.stringify(results, null, 2))
  console.log(`Native results: ${reportPath}\nLog: ${logPath}`)
} finally { rmSync(temp, { recursive: true, force: true }) }
