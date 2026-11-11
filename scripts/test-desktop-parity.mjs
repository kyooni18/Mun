#!/usr/bin/env node
// Real WKWebView is mandatory. Playwright WebKit is deliberately not a substitute.
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { spawn } from 'node:child_process'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { chromium } from '@playwright/test'
import { limitations, unsupported } from '../tests/fixtures/desktop-parity/limitations.mjs'
const root = fileURLToPath(new URL('..', import.meta.url))
const example = resolve(root, 'examples/desktop')
const cli = resolve(root, 'bin/mun.mjs')
const reportPath = resolve(process.env.MUN_PARITY_REPORT ?? '/tmp/mun-wkwebview-parity.json')
const logPath = reportPath.replace(/\.json$/, '') + '.log'
assert.equal(
  process.platform,
  'darwin',
  'This suite requires macOS WKWebView; other platforms are NOT RUN.',
)
assert.ok(
  existsSync(resolve(example, 'node_modules/@tauri-apps/cli')),
  'Run pnpm --dir examples/desktop install first.',
)
const temp = mkdtempSync(resolve(tmpdir(), 'mun-parity-'))
const env = {
  ...process.env,
  CARGO_TARGET_DIR: resolve(example, 'src-tauri/target'),
  CARGO_TERM_COLOR: 'never',
}
writeFileSync(logPath, '')
async function run(command, args, { runEnv = env, timeout = 300000 } = {}) {
  return new Promise((done, reject) => {
    const child = spawn(command, args, {
      cwd: temp,
      env: runEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    })
    let output = '',
      expired = false
    let killTimer
    const kill = (signal = 'SIGTERM') => {
      try {
        process.kill(-child.pid, signal)
      } catch {}
    }
    const stop = () => {
      expired = true
      kill()
      killTimer ??= setTimeout(() => kill('SIGKILL'), 2000)
    }
    const timer = setTimeout(stop, timeout)
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    const consume = (data) => {
      output += data
      appendFileSync(logPath, data)
    }
    child.stdout.on('data', consume)
    child.stderr.on('data', consume)
    child.once('error', reject)
    child.once('close', (code) => {
      clearTimeout(timer)
      clearTimeout(killTimer)
      process.removeListener('SIGINT', stop)
      process.removeListener('SIGTERM', stop)
      kill()
      if (expired) reject(Error(`Timeout: ${command}; ${logPath}`))
      else if (code === 0 || output.includes('MUN_DESKTOP_SMOKE=')) done(output)
      else reject(Error(`Exit ${code}: ${command}\n${output.slice(-6000)}`))
    })
  })
}
let server, browser
try {
  console.log('Preparing isolated desktop parity app…')
  await run(process.execPath, [cli, 'init', '--target', 'desktop', '--local', '--no-install'])
  symlinkSync(resolve(example, 'node_modules'), resolve(temp, 'node_modules'), 'dir')
  for (const [source, target] of [
    ['App.mun', 'App.mun'],
    ['main.ts', 'main.ts'],
  ])
    cpSync(resolve(root, 'tests/fixtures/desktop-parity', source), resolve(temp, 'src', target))
  cpSync(resolve(root, 'tests/fixtures/desktop/main.rs'), resolve(temp, 'src-tauri/src/main.rs'))
  cpSync(resolve(example, 'src-tauri/Cargo.lock'), resolve(temp, 'src-tauri/Cargo.lock'))
  const cargo = resolve(temp, 'src-tauri/Cargo.toml')
  writeFileSync(
    cargo,
    readFileSync(cargo, 'utf8')
      .replace(/^name = .+$/m, 'name = "mun-parity"')
      .replace('[dependencies]', '[dependencies]\nserde_json = "1"'),
  )
  const configFile = resolve(temp, 'src-tauri/tauri.conf.json'),
    config = JSON.parse(readFileSync(configFile))
  config.productName = 'MunParity'
  config.identifier = 'app.mun.parity'
  config.app.windows[0].title = 'Mün View/modifier parity'
  config.app.windows[0].width = 1000
  config.app.windows[0].height = 800
  writeFileSync(configFile, JSON.stringify(config, null, 2))
  console.log('Building production frontend and .app (see log for compiler diagnostics)…')
  await run(process.execPath, [cli, 'package'])
  server = await preview({
    root: temp,
    configFile: resolve(temp, 'vite.config.ts'),
    preview: { host: '127.0.0.1', port: 0, strictPort: true },
  })
  browser = await chromium.launch({
    headless: true,
    ...(process.env.MUN_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE }
      : {}),
  })
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } })
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(String(error)))
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}`)
  await page.waitForFunction(() => window.__munParity, undefined, { timeout: 60000 })
  const chromiumResult = await page.evaluate(() => window.__munParity)
  assert.deepEqual(pageErrors, [], 'Chromium load errors')
  await browser.close()
  browser = null
  await new Promise((done) => server.httpServer.close(done))
  server = null
  console.log(
    `Chromium: ${chromiumResult.results.filter((r) => r.status === 'PASS').length}/${chromiumResult.results.length} contracts passed. Launching real WKWebView with network denied…`,
  )
  const binary = resolve(
    env.CARGO_TARGET_DIR,
    'release/bundle/macos/MunParity.app/Contents/MacOS/mun-parity',
  )
  const started = performance.now()
  const output = await run(
    '/usr/bin/sandbox-exec',
    ['-p', '(version 1)(allow default)(deny network*)', binary],
    {
      timeout: 60000,
      runEnv: { HOME: process.env.HOME, PATH: '/usr/bin:/bin', TMPDIR: process.env.TMPDIR },
    },
  )
  const match = /MUN_DESKTOP_SMOKE=(.+)/.exec(output)
  assert.ok(match, `No WKWebView report; ${logPath}`)
  const wk = JSON.parse(match[1])
  assert.ok(
    wk.resources?.length && wk.resources.every((url) => url.startsWith('tauri://localhost/')),
    'WKWebView must load bundled local assets',
  )
  assert.ok(wk.inventory, `Incomplete WKWebView run: ${JSON.stringify(wk)}`)
  const cases = wk.results.map((w) => {
    const c = chromiumResult.results.find((r) => r.id === w.id)
    const parity =
      c?.status === 'PASS' && w.status === 'PASS' && isDeepStrictEqual(c.observation, w.observation)
    return {
      id: w.id,
      apis: w.apis,
      evidence: w.evidence,
      chromium: c?.status ?? 'NOT RUN',
      wkwebview: w.status,
      parity: parity ? 'PASS' : 'FAIL',
      ...(c?.error ? { chromiumError: c.error } : {}),
      ...(w.error ? { wkwebviewError: w.error } : {}),
      chromiumObservation: c?.observation,
      wkwebviewObservation: w.observation,
    }
  })
  assert.equal(chromiumResult.results.length, cases.length, 'Engine case inventory differs')
  assert.deepEqual(chromiumResult.inventory, wk.inventory, 'Engine API inventory differs')
  const coverage = Object.entries(wk.inventory).flatMap(([kind, names]) =>
    names.map((name) => {
      const api = `${kind === 'views' ? 'View' : 'modifier'}:${name}`,
        tests = cases.filter((c) => c.apis.includes(api))
      return {
        api,
        status: tests.some((t) => t.parity === 'FAIL')
          ? 'FAIL'
          : unsupported.has(api)
            ? 'UNSUPPORTED'
            : limitations[api]
              ? 'LIMITED'
              : tests.length
                ? 'PASS (scoped)'
                : 'NOT RUN',
        tests: tests.map((t) => t.id),
        limitation:
          limitations[api] ??
          (tests.length
            ? undefined
            : 'No behavioral contract yet; exported API existence is not proof of support.'),
      }
    }),
  )
  const report = {
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    bundle: binary.replace('/Contents/MacOS/mun-parity', ''),
    scope:
      'Same production assets in Chromium and actual Tauri WKWebView. PASS is only the stated contract, not all arguments, visual pixels or SwiftUI parity.',
    network:
      'WKWebView process launched with deny network*; browser server stopped before native launch',
    launchThroughSuiteExitMs: performance.now() - started,
    cases,
    coverage,
    engines: { chromium: chromiumResult, wkwebview: wk },
  }
  writeFileSync(reportPath, JSON.stringify(report, null, 2))
  const rows = cases
    .map(
      (c) =>
        `| ${c.id} | ${c.chromium} | ${c.wkwebview} | ${c.parity} | ${(c.chromiumError ?? c.wkwebviewError ?? c.evidence).replaceAll('|', '/')} |`,
    )
    .join('\n')
  const apiRows = coverage
    .map(
      (c) =>
        `| ${c.api} | ${c.status} | ${c.tests.join(', ')} | ${(c.limitation ?? 'Only the linked contracts.').replaceAll('|', '/')} |`,
    )
    .join('\n')
  writeFileSync(
    reportPath.replace(/\.json$/, '') + '.md',
    `# Mün WKWebView parity\n\n${report.scope}\n\nGenerated: ${report.generatedAt}\n\nChromium: ${chromiumResult.engine}\n\nWKWebView: ${wk.engine}\n\n## Contracts\n\n| Contract | Chromium | WKWebView | Parity | Evidence / error |\n|---|---|---|---|---|\n${rows}\n\n## Complete runtime API inventory\n\n| API | Status | Contracts | Limitation |\n|---|---|---|---|\n${apiRows}\n`,
  )
  console.log(
    `WKWebView: ${wk.results.filter((r) => r.status === 'PASS').length}/${cases.length} contracts passed. Parity: ${cases.filter((r) => r.parity === 'PASS').length}/${cases.length}.`,
  )
  for (const c of cases.filter((c) => c.parity === 'FAIL'))
    console.log(
      `FAIL ${c.id}: Chromium=${c.chromiumError ?? c.chromiumObservation}; WKWebView=${c.wkwebviewError ?? c.wkwebviewObservation}`,
    )
  console.log(
    `Reports: ${reportPath}, ${reportPath.replace(/\.json$/, '') + '.md'}\nLog: ${logPath}`,
  )
  if (
    cases.some((c) => c.parity === 'FAIL') ||
    wk.status !== 'pass' ||
    chromiumResult.status !== 'pass'
  )
    process.exitCode = 1
} finally {
  await browser?.close()
  if (server) await new Promise((done) => server.httpServer.close(done))
  rmSync(temp, { recursive: true, force: true })
}
