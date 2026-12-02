import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

/** Nearest explicit project wins. Never reinterpret a legacy mun.toml as web. */
export function detectProjectTarget(start = process.cwd()) {
  let root = resolve(start)
  while (true) {
    const native = existsSync(resolve(root, 'mun.toml'))
    const file = resolve(root, 'package.json')
    const manifest = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
    const explicit = manifest?.mun?.target
    if (explicit && !['web', 'desktop', 'native'].includes(explicit)) throw new Error(`Unknown Mün project target ${explicit} in ${file}.`)
    if (native && explicit && explicit !== 'native') throw new Error(`Ambiguous Mün project in ${root}: mun.toml is legacy native but package.json declares ${explicit}. Move the web/desktop port to a separate project.`)
    if (native || explicit === 'native') return { root, target: 'native', manifest }
    if (explicit) return { root, target: explicit, manifest }
    const dependencies = { ...manifest?.dependencies, ...manifest?.devDependencies }
    if (manifest?.name !== '@mun-ui/ui' && dependencies['@mun-ui/vite']) return { root, target: 'web', manifest }
    const parent = dirname(root)
    if (parent === root) return undefined
    root = parent
  }
}

function resolver(project) { return createRequire(resolve(project.root, 'package.json')) }
async function viteFor(project) {
  try { return await import(pathToFileURL(resolver(project).resolve('vite')).href) }
  catch (error) { throw new Error(`Install project dependencies before running Mün (${project.root}): ${error.message}`) }
}
function tauriCLI(project) {
  try { return resolver(project).resolve('@tauri-apps/cli/tauri.js') }
  catch { throw new Error('Missing @tauri-apps/cli. Run your package manager install in this desktop project.') }
}

/** Own the whole child process group; Vite is closed even on signals or failed startup. */
export async function runChild(command, args, { cwd, env = process.env } = {}) {
  const child = spawn(command, args, { cwd, env, stdio: 'inherit', detached: process.platform !== 'win32' })
  let interrupted = false
  let killTimer
  const stop = () => {
    interrupted = true
    if (!child.pid) return
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      else {
        process.kill(-child.pid, 'SIGTERM')
        killTimer ??= setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL') } catch {} }, 3000)
        killTimer.unref()
      }
    } catch (error) { if (error.code !== 'ESRCH') throw error }
  }
  process.once('SIGINT', stop); process.once('SIGTERM', stop)
  try {
    return await new Promise((done, reject) => {
      child.once('error', reject)
      child.once('close', code => done(interrupted ? 130 : code ?? 1))
    })
  } finally {
    clearTimeout(killTimer)
    process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop)
    // A CLI can terminate before its host. Clean up remaining group members too.
    if (process.platform !== 'win32' && child.pid) { try { process.kill(-child.pid, 'SIGTERM') } catch {} }
  }
}

export function doctor(project, options = {}) {
  let errors = 0
  const check = (label, ok, remedy, detail = '') => { console.log(`${ok ? 'OK' : 'ERROR'} ${label}${detail ? `: ${detail}` : ''}${ok ? '' : ` — ${remedy}`}`); if (!ok) errors++ }
  const command = (label, executable, args, remedy) => {
    const result = spawnSync(executable, args, { encoding: 'utf8', timeout: 10000 })
    check(label, result.status === 0, remedy, result.status === 0 ? result.stdout.trim().split('\n')[0] : '')
  }
  console.log(`Mün ${project.target}; ${process.platform}/${process.arch}; ${project.root}`)
  const [major, minor] = process.versions.node.split('.').map(Number)
  check('Node', (major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major >= 23, 'Install Node 22.12+ or a current LTS.', process.version)
  const pm = options.packageManager ?? project.manifest.packageManager?.split('@')[0] ?? (existsSync(resolve(project.root, 'pnpm-lock.yaml')) || existsSync(resolve(project.root, 'pnpm-workspace.yaml')) ? 'pnpm' : existsSync(resolve(project.root, 'yarn.lock')) ? 'yarn' : existsSync(resolve(project.root, 'bun.lock')) ? 'bun' : 'npm')
  // The name can come from the project's package.json, so never execute an unknown one.
  if (['pnpm', 'npm', 'yarn', 'bun'].includes(pm)) command('Package manager', pm, ['--version'], `Install ${pm}.`)
  else check('Package manager', false, 'Set packageManager to pnpm, npm, yarn, or bun.', JSON.stringify(pm))
  for (const dependency of ['vite', '@mun-ui/compiler', '@mun-ui/web', ...(project.target === 'desktop' ? ['@mun-ui/desktop', '@tauri-apps/cli'] : [])]) {
    try {
      const found = resolver(project).resolve.paths(dependency).map(base => resolve(base, dependency, 'package.json')).find(existsSync)
      if (!found) throw new Error('missing')
      const manifest = JSON.parse(readFileSync(found, 'utf8'))
      const entry = manifest.main ?? manifest.exports?.['.']?.import
      if (entry && !existsSync(resolve(dirname(found), entry))) throw new Error('not built')
      check(dependency, true)
    }
    catch { check(dependency, false, `Run ${pm} install (use mun link --local-root <checkout> for local sources).`) }
  }
  if (project.target === 'desktop') {
    check('Tauri configuration', existsSync(resolve(project.root, 'src-tauri/tauri.conf.json')), 'Restore src-tauri from a mun create --target desktop scaffold.')
    command('Rust', 'rustc', ['--version'], 'Install Rust with rustup: https://rustup.rs')
    command('Cargo', 'cargo', ['--version'], 'Install the Rust stable toolchain with rustup.')
    if (process.platform === 'darwin') {
      const osVersion = spawnSync('sw_vers', ['-productVersion'], { encoding: 'utf8' })
      check('macOS runtime', osVersion.status === 0 && Number(osVersion.stdout.trim().split('.')[0]) >= 13, 'The default desktop frontend requires macOS 13+ / Safari 16+.', osVersion.stdout?.trim())
      command('Xcode developer tools', 'xcode-select', ['-p'], 'Run xcode-select --install, or select your full Xcode installation.')
      command('macOS SDK / WKWebView', 'xcrun', ['--show-sdk-path'], 'Install a macOS SDK and accept the Xcode license; WKWebView is supplied by macOS.')
    } else if (process.platform === 'linux') {
      command('WebKitGTK and GTK development packages', 'pkg-config', ['--modversion', 'webkit2gtk-4.1', 'gtk+-3.0'], 'Install libwebkit2gtk-4.1-dev, libgtk-3-dev, build-essential, libssl-dev, librsvg2-dev (distribution names vary).')
    } else if (process.platform === 'win32') {
      command('MSVC toolchain', 'where.exe', ['cl.exe'], 'Install Visual Studio C++ Build Tools and use its developer shell.')
      command('WebView2 runtime', 'reg.exe', ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients', '/s', '/f', 'WebView2'], 'Install Microsoft Edge WebView2 Evergreen Runtime (a per-user installation may require manual verification).')
    } else check('Platform', false, 'Supported desktop platforms are macOS, Windows, and Linux.')
  }
  return errors ? 1 : 0
}

export async function frontendCommand(command, project, options = {}) {
  if (command === 'doctor') return doctor(project, options)
  if (!['dev', 'run', 'build', 'package', 'check'].includes(command)) throw new Error(`mun ${command} is a legacy native command; ${project.target} projects use Vite and web compiler diagnostics.`)
  if (project.target === 'web' && command === 'package') throw new Error('Web applications build to dist. Use mun build, or create a separate --target desktop project to package an application.')
  if ((options.sign || options.notarizeProfile) && (command !== 'package' || project.target !== 'desktop' || process.platform !== 'darwin')) throw new Error('Signing options apply to desktop mun package on macOS.')
  if (options.notarizeProfile) throw new Error('Desktop notarization uses Tauri signing environment configuration (APPLE_ID/APPLE_PASSWORD/APPLE_TEAM_ID or API key). --notarize-profile remains a legacy native option; see docs/DESKTOP.md.')
  const vite = await viteFor(project)
  if (command === 'dev' || command === 'run') {
    const server = await vite.createServer({ root: project.root, ...(project.target === 'desktop' ? { server: { host: '127.0.0.1', strictPort: true } } : {}) })
    try {
      await server.listen()
      server.printUrls()
      if (project.target === 'web') {
        await new Promise(done => {
          const stop = () => { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); done() }
          process.once('SIGINT', stop); process.once('SIGTERM', stop)
        })
        return 0
      }
      const url = server.resolvedUrls?.local[0]
      if (!url || new URL(url).hostname !== '127.0.0.1') throw new Error('Desktop development requires a loopback Vite server at 127.0.0.1.')
      console.log(`Mün desktop → ${url}`)
      return await runChild(process.execPath, [tauriCLI(project), 'dev', '--no-watch', '--config', JSON.stringify({ build: { devUrl: url } })], { cwd: project.root })
    } finally { await server.close() }
  }
  // Use Vite's actual resolved output directory, including custom project config.
  const config = await vite.resolveConfig({ root: project.root }, 'build')
  await vite.build({ root: project.root })
  if (project.target === 'web' || command === 'check') return 0
  const args = [tauriCLI(project), 'build', '--config', JSON.stringify({ build: { frontendDist: resolve(config.root, config.build.outDir) } })]
  if (command === 'build') args.push('--no-bundle')
  else if (process.platform === 'darwin') args.push('--bundles', 'app')
  return runChild(process.execPath, args, { cwd: project.root, env: { ...process.env, ...(options.sign ? { APPLE_SIGNING_IDENTITY: options.sign } : {}) } })
}
