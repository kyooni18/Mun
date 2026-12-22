#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { updatePnpmWorkspaceOverrides } from './pnpm-workspace.mjs'
// Command modules load on demand: workflow/native pull in the compiler, which
// dominated startup even for cheap commands like --version and --help.
const installEditors = async (...args) => (await import('../editors/install.mjs')).installEditors(...args)

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageManifest = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8'))
const supportedPackageManagers = ['pnpm', 'npm', 'yarn', 'bun']
const argv = process.argv.slice(2)
const command = argv[0]
const positionals = []
const options = {
  force: false,
  noInstall: false,
  packageManager: undefined,
  help: false,
  local: false,
  localRoot: undefined,
  renderer: undefined,
  editor: 'all',
  global: false,
  projectRoot: undefined,
}

function takeValue(argument, index, longName) {
  if (argument === longName) {
    const value = argv[index + 1]
    if (!value || value.startsWith('-')) throw new Error(`${longName} requires a value.`)
    return { value, consumed: 1 }
  }
  if (argument.startsWith(`${longName}=`)) return { value: argument.slice(longName.length + 1), consumed: 0 }
  return undefined
}

try {
  for (let index = 1; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--') continue
    if (argument === '--force') options.force = true
    else if (argument === '--no-install' || argument === '--skip-install') options.noInstall = true
    else if (argument === '--local') options.local = true
    else if (argument === '--global') options.global = true
    else if (argument === '--help' || argument === '-h') options.help = true
    else if (argument === '--check') options.check = true
    else if (argument === '--verbose') options.verbose = true
    else if (argument === '--values') options.values = true
    else if (argument === '--json') options.json = true
    else if (argument === '--version' || argument === '-v') options.version = true
    else {
      const packageManager = takeValue(argument, index, '--package-manager') ?? takeValue(argument, index, '--pm')
      const localRoot = takeValue(argument, index, '--local-root')
      const renderer = takeValue(argument, index, '--renderer')
      const editor = takeValue(argument, index, '--editor')
      const project = takeValue(argument, index, '--project')
      const target = takeValue(argument, index, '--target')
      const sign = takeValue(argument, index, '--sign')
      const notarize = takeValue(argument, index, '--notarize-profile')
      if (sign) { options.sign = sign.value; index += sign.consumed }
      else if (notarize) { options.notarizeProfile = notarize.value; index += notarize.consumed }
      else if (target) {
        options.target = target.value
        index += target.consumed
      } else if (packageManager) {
        options.packageManager = packageManager.value
        index += packageManager.consumed
      } else if (localRoot) {
        options.local = true
        options.localRoot = localRoot.value
        index += localRoot.consumed
      } else if (renderer) {
        options.renderer = renderer.value
        index += renderer.consumed
      } else if (editor) {
        options.editor = editor.value
        index += editor.consumed
      } else if (project) {
        options.projectRoot = project.value
        index += project.consumed
      } else {
        positionals.push(argument)
      }
    }
  }
} catch (error) {
  console.error(`Mün ${command ?? 'command'} failed: ${error instanceof Error ? error.message : String(error)}`)
  printHelp()
  process.exitCode = 1
  process.exit(process.exitCode)
}

const projectFiles = [
  ['templates/project/gitignore', '.gitignore'],
  ['templates/project/index.html', 'index.html'],
  ['templates/project/package.json', 'package.json'],
  ['templates/project/tsconfig.json', 'tsconfig.json'],
  ['templates/project/vite.config.ts', 'vite.config.ts'],
  ['templates/project/src/App.mun', 'src/App.mun'],
  ['templates/project/src/index.css', 'src/index.css'],
  ['templates/project/src/main.ts', 'src/main.ts'],
]

const localPackagePaths = {
  '@mun-ui/ui': '.',
  '@mun-ui/astro': 'packages/astro',
  '@mun-ui/animation': 'packages/animation',
  '@mun-ui/core': 'packages/core',
  '@mun-ui/desktop': 'packages/desktop',
  '@mun-ui/compiler': 'packages/compiler',
  '@mun-ui/execution': 'packages/execution',
  '@mun-ui/legacy-react': 'packages/legacy-react',
  '@mun-ui/progressive-blur': 'packages/progressive-blur',
  '@mun-ui/react': 'packages/react',
  '@mun-ui/vue': 'packages/vue',
  '@mun-ui/web': 'packages/web',
  '@mun-ui/vite': 'packages/vite',
}

function template(source) {
  return readFileSync(resolve(packageRoot, source), 'utf8')
    .replaceAll('__MUN_VERSION__', packageManifest.version)
}

function writeTemplates(projectRoot, files) {
  for (const [source, destination] of files) {
    const target = resolve(projectRoot, destination)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, template(source)
      .replaceAll('__MUN_PROJECT_NAME__', projectName(projectRoot))
      .replaceAll('__MUN_PROJECT_CRATE__', projectName(projectRoot).replace(/[^a-z0-9-]/gu, '-'))
      .replaceAll('__MUN_PROJECT_APP_NAME__', projectAppName(projectRoot)))
  }
}

function projectName(projectRoot) {
  const name = basename(projectRoot)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/gu, '-')
    .replace(/^[._-]+|[._-]+$/gu, '')
  return name || 'mun-app'
}

function projectAppName(projectRoot) {
  const words = basename(projectRoot).split(/[^A-Za-z0-9]+/u).filter(Boolean)
  const name = words.map(word => `${word[0].toUpperCase()}${word.slice(1)}`).join('') || 'Mun'
  return /^[A-Za-z]/u.test(name) ? `${name}App` : `Mun${name}App`
}

function detectPackageManager(projectRoot) {
  const userAgent = process.env.npm_config_user_agent ?? ''
  for (const manager of ['pnpm', 'yarn', 'bun', 'npm']) {
    if (userAgent.startsWith(`${manager}/`)) return manager
  }
  if (existsSync(resolve(projectRoot, 'pnpm-lock.yaml')) || existsSync(resolve(projectRoot, 'pnpm-workspace.yaml'))) return 'pnpm'
  if (existsSync(resolve(projectRoot, 'yarn.lock'))) return 'yarn'
  if (existsSync(resolve(projectRoot, 'bun.lockb')) || existsSync(resolve(projectRoot, 'bun.lock'))) return 'bun'
  return 'npm'
}

function packageManagerFor(projectRoot, { local = false } = {}) {
  if (local) {
    assertLocalPackageManager()
    return 'pnpm'
  }
  const packageManager = options.packageManager ?? detectPackageManager(projectRoot)
  if (!supportedPackageManagers.includes(packageManager)) {
    throw new Error(`Unsupported package manager: ${packageManager}. Use pnpm, npm, yarn, or bun.`)
  }
  return packageManager
}

function installDependencies(projectRoot, packageManager) {
  console.log(`Installing dependencies with ${packageManager}...`)
  const result = spawnSync(packageManager, ['install'], { cwd: projectRoot, stdio: 'inherit' })
  if (result.error) throw new Error(`Could not run ${packageManager}: ${result.error.message}`)
  if (result.status !== 0) throw new Error(`${packageManager} install failed with exit code ${result.status ?? 1}.`)
}

function normalizeLocalRoot(value = packageRoot) {
  return resolve(process.cwd(), value)
}

function assertLocalPackageManager() {
  if (options.packageManager && options.packageManager !== 'pnpm') {
    throw new Error('Local Mün source linking currently requires pnpm. Remove --pm or use --pm pnpm.')
  }
}

function packageRunCommand(packageManager, script) {
  if (packageManager === 'npm' || packageManager === 'bun') return `${packageManager} run ${script}`
  return `${packageManager} ${script}`
}

function shellPath(path) {
  if (/^[A-Za-z0-9_./~-]+$/u.test(path)) return path
  return `'${path.replaceAll("'", "'\\''")}'`
}

function displayProjectPath(projectRoot) {
  const path = relative(process.cwd(), projectRoot)
  if (!path || path === '.') return '.'
  if (!path.startsWith('..') && !path.startsWith(sep)) return path
  return projectRoot
}

function printScaffoldNextSteps(projectRoot, packageManager, installed) {
  const steps = []
  const projectPath = displayProjectPath(projectRoot)
  if (projectPath !== '.') steps.push(`cd ${shellPath(projectPath)}`)
  if (!installed) steps.push(`${packageManager} install`)
  steps.push(packageRunCommand(packageManager, 'dev'))
  console.log(`\nNext steps:\n${steps.map(step => `  ${step}`).join('\n')}`)
}

function printInstallRecovery(projectRoot, packageManager) {
  const projectPath = displayProjectPath(projectRoot)
  const prefix = projectPath === '.' ? '' : `  cd ${shellPath(projectPath)}\n`
  console.error('\nThe project files are ready, but dependency installation did not finish.')
  console.error(`Retry with:\n${prefix}  ${packageManager} install`)
}

function assertSourceCheckout(localRoot) {
  const manifestPath = resolve(localRoot, 'package.json')
  if (!existsSync(manifestPath)) throw new Error(`Local Mün checkout has no package.json: ${localRoot}`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  if (manifest.name !== '@mun-ui/ui') throw new Error(`Local checkout is not @mun-ui/ui: ${localRoot}`)
  for (const relativePath of Object.values(localPackagePaths)) {
    if (relativePath === '.') continue
    if (!existsSync(resolve(localRoot, relativePath, 'package.json'))) {
      throw new Error(`Local Mün checkout is incomplete; missing ${relativePath}/package.json in ${localRoot}`)
    }
  }
  return localRoot
}

function detectRenderer(projectRoot) {
  const manifestPath = resolve(projectRoot, 'package.json')
  if (!existsSync(manifestPath)) throw new Error(`Target project has no package.json: ${projectRoot}`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies }
  const hasAstro = Boolean(dependencies.astro)
  const hasReact = Boolean(dependencies.react || dependencies['react-dom'])
  const hasVue = Boolean(dependencies.vue)
  if (hasAstro) return 'astro'
  if (hasReact && hasVue) {
    throw new Error('Both React and Vue are present in the target project. Pass --renderer astro, react, vue, or web explicitly.')
  }
  if (hasVue) return 'vue'
  if (hasReact) return 'react'
  return 'web'
}

function linkSpecifier(path) {
  return `link:${path.split(sep).join('/')}`
}

function configureLocalDependencies(projectRoot, localRoot, renderer = 'react', { includeRootPackage = true } = {}) {
  if (!['astro', 'react', 'vue', 'web'].includes(renderer)) {
    throw new Error(`Unsupported Mün renderer: ${renderer}. Use astro, react, vue, or web.`)
  }
  localRoot = assertSourceCheckout(localRoot)
  const manifestPath = resolve(projectRoot, 'package.json')
  if (!existsSync(manifestPath)) throw new Error(`Target project has no package.json: ${projectRoot}`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  manifest.dependencies ??= {}
  manifest.devDependencies ??= {}

  // Templates depend on @mun-ui/ui for its opt-in features; never let a local
  // project resolve it from the registry.
  const linkRootPackage = includeRootPackage || manifest.dependencies['@mun-ui/ui'] !== undefined
  if (linkRootPackage) manifest.dependencies['@mun-ui/ui'] = linkSpecifier(localRoot)
  if (manifest.devDependencies['@mun-ui/ui']) manifest.devDependencies['@mun-ui/ui'] = linkSpecifier(localRoot)
  manifest.dependencies[`@mun-ui/${renderer}`] = linkSpecifier(resolve(localRoot, `packages/${renderer}`))
  manifest.devDependencies['@mun-ui/vite'] = linkSpecifier(resolve(localRoot, 'packages/vite'))

  // link: packages deliberately do not install their own dependency graph.
  // Add the internal runtime/compiler plumbing directly so bundlers that
  // resolve through the consumer's node_modules (Vite/Rolldown included)
  // see the same graph as the Mün workspace.
  for (const name of ['@mun-ui/animation', '@mun-ui/core', '@mun-ui/compiler', '@mun-ui/execution', '@mun-ui/web']) {
    manifest.devDependencies[name] = linkSpecifier(resolve(localRoot, localPackagePaths[name]))
  }
  // Opt-in @mun-ui/ui features re-export internal modules; a linked @mun-ui/ui
  // does not install them itself.
  if (linkRootPackage) manifest.devDependencies['@mun-ui/progressive-blur'] = linkSpecifier(resolve(localRoot, localPackagePaths['@mun-ui/progressive-blur']))
  // pnpm 11 moved overrides out of package.json and into pnpm-workspace.yaml.
  // Keep every internal package pinned to this checkout so unpublished
  // transitive @mun-ui/* dependencies never fall through to the registry.
  if (manifest.pnpm?.overrides) {
    delete manifest.pnpm.overrides
    if (Object.keys(manifest.pnpm).length === 0) delete manifest.pnpm
  }
  if (manifest.dependencies['@mun-ui/desktop']) manifest.dependencies['@mun-ui/desktop'] = linkSpecifier(resolve(localRoot, 'packages/desktop'))
  const selectedOverrideNames = [
    '@mun-ui/animation',
    '@mun-ui/core',
    '@mun-ui/compiler',
    '@mun-ui/execution',
    '@mun-ui/web',
    '@mun-ui/vite',
    `@mun-ui/${renderer}`,
  ]
  if (manifest.dependencies['@mun-ui/desktop']) selectedOverrideNames.push('@mun-ui/desktop')
  if (linkRootPackage) selectedOverrideNames.push('@mun-ui/progressive-blur')
  const overridePaths = includeRootPackage
    ? localPackagePaths
    : Object.fromEntries([...new Set(selectedOverrideNames)].map(name => [name, localPackagePaths[name]]))
  const overrides = Object.fromEntries(
    Object.entries(overridePaths).map(([name, relativePath]) => [
      name,
      linkSpecifier(resolve(localRoot, relativePath)),
    ]),
  )

  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  updatePnpmWorkspaceOverrides(projectRoot, overrides)
  console.log(`Linked Mün ${packageManifest.version} (${renderer}) from ${localRoot}`)
  return manifest
}

function printHelp() {
  console.log(`Mün UI CLI

Usage:
  mun new <directory> [--target native|web|desktop]
  mun create <directory> [--target native|web|desktop]
  mun init [--target native|web|desktop]
  mun dev [--verbose]                         # detected project target
  mun inspect [--values] [--json]
  mun <App.mun> [--port <number>] [--isolated] # experimental: run one file with Bun
  mun build <App.mun> [output.html]            # experimental: one self-contained page
  mun run [input.mun]                          # project target (source file: legacy native)
  mun check
  mun fmt [--check]
  mun build
  mun package [--sign <identity>] [--notarize-profile <keychain-profile>]
  mun doctor
  mun compile <input.mun> [output.json]
  mun link <project> [--renderer astro|react|vue|web] [--pm <manager>] [--no-install] [--local-root <path>]
  mun lsp [--stdio]
  mun lsp install [--editor ...] [--project <path>] [--global]
  mun editor install [--editor vim|nvim|vscode|zed|helix|generic|all] [--project <path>] [--global]
  mun editor export vscode [output.vsix]

Local checkout workflow:
  # from the Mün repository
  pnpm build
  pnpm dev:link ../my-app

  # or scaffold a separate app using this checkout without npm publication
  node bin/mun.mjs create ../my-app --local

Initializer aliases after publishing:
  npm create mun <directory>
  pnpm create mun <directory>

new/create/init scaffold a web application with Vite by default. Use --target desktop for the Tauri system WebView, or --target native for the experimental native runtime.
--local rewrites Mün dependencies to link: paths pointing at the source checkout.
Local source mode always uses pnpm because it relies on pnpm workspace overrides.
--no-install leaves dependency installation to you and prints the exact commands to continue.
link auto-detects Astro, React, or Vue from the target package.json and otherwise uses Web.
Use --renderer to override detection. link adds the same local links and pnpm-workspace.yaml overrides to an existing project.`)
}

function compileCommand() {
  if (positionals.length < 1 || positionals.length > 2) {
    console.error('Usage: mun compile <input.mun> [output.json]')
    return 1
  }
  const script = resolve(packageRoot, 'bin/compile.mjs')
  const result = spawnSync(process.execPath, [script, ...positionals], {
    cwd: process.cwd(),
    stdio: 'inherit',
  })
  return result.status ?? 1
}

async function runCommand() {
  if (positionals.length > 1) throw new Error('Usage: mun run [input.mun]')
  if (!positionals.length) return dispatchProjectCommand('run')
  const { runNativeSource } = await import('./native.mjs')
  return runNativeSource(positionals[0])
}

async function editorCommand() {
  const action = positionals[0]
  if (action === 'install') {
    if (positionals.length > 1) options.editor = positionals[1]
    return await installEditors({ editor: options.editor, projectRoot: options.projectRoot ?? process.cwd(), global: options.global }) && 0
  }
  if (action === 'export' && positionals[1] === 'vscode') {
    const script = resolve(packageRoot, 'editors/vscode/export.mjs')
    const result = spawnSync(process.execPath, [script, ...positionals.slice(2)], { cwd: packageRoot, stdio: 'inherit' })
    return result.status ?? 1
  }
  console.error('Usage: mun editor install [--editor vim|nvim|vscode|zed|helix|generic|all] [--project <path>] [--global]')
  console.error('       mun editor export vscode [output.vsix]')
  return 1
}

function scaffold(projectRoot, commandName) {
  const targetExists = existsSync(projectRoot)
  const targetIsNonEmpty = targetExists && readdirSync(projectRoot).length > 0
  if (targetIsNonEmpty && !options.force) {
    console.error(`Mün ${commandName} cannot use a non-empty directory: ${projectRoot}`)
    console.error('Choose a new directory, use an empty directory, or re-run with --force.')
    return 1
  }
  if (targetIsNonEmpty && options.force) {
    console.warn('Using --force: Mün template files will be replaced; unrelated files will be kept.')
  }

  const target = options.target ?? (options.renderer === 'native' ? 'native' : 'web')
  if (!['native', 'web', 'desktop'].includes(target)) throw new Error(`Unsupported project target: ${target}. Use native, web, or desktop.`)
  if (target === 'native') {
    if (options.renderer && options.renderer !== 'native') throw new Error('Native scaffolds do not use a Web renderer.')
    if (options.packageManager) packageManagerFor(projectRoot)
    if (options.local) assertSourceCheckout(normalizeLocalRoot(options.localRoot))
    mkdirSync(projectRoot, { recursive: true })
    writeTemplates(projectRoot, [
      ['templates/native/mun.toml', 'mun.toml'],
      ['templates/native/App.mun', 'Sources/App.mun'],
      ['templates/native/gitignore', '.gitignore'],
    ])
    mkdirSync(resolve(projectRoot, 'Assets'), { recursive: true })
    console.log(`Created experimental native Mün app in ${projectRoot}`)
    console.log(`\nNext steps:\n  cd ${projectRoot}\n  mun dev`)
    return 0
  }
  if (options.renderer && options.renderer !== 'web') {
    throw new Error('The built-in project template uses the renderer-independent Web adapter. Use `mun link` to connect an existing React or Vue project.')
  }

  const packageManager = packageManagerFor(projectRoot, { local: options.local })
  const localRoot = options.local ? assertSourceCheckout(normalizeLocalRoot(options.localRoot)) : undefined

  mkdirSync(projectRoot, { recursive: true })
  writeTemplates(projectRoot, projectFiles)
  if (target === 'desktop') {
    const files = ['package.json', 'vite.config.ts', 'gitignore', 'src-tauri/Cargo.toml', 'src-tauri/build.rs', 'src-tauri/src/main.rs', 'src-tauri/tauri.conf.json', 'src-tauri/capabilities/main.json']
    mkdirSync(resolve(projectRoot, 'src-tauri/icons'), { recursive: true })
    for (const icon of ['icon.png', 'icon.icns', 'icon.ico']) cpSync(resolve(packageRoot, `templates/desktop/src-tauri/icons/${icon}`), resolve(projectRoot, `src-tauri/icons/${icon}`))
    writeTemplates(projectRoot, files.map(file => [`templates/desktop/${file}`, file === 'gitignore' ? '.gitignore' : file]))
  }
  if (localRoot) configureLocalDependencies(projectRoot, localRoot, 'web', { includeRootPackage: false })
  console.log(`Created Mün app in ${projectRoot}`)
  if (!options.noInstall) {
    try {
      installDependencies(projectRoot, packageManager)
    } catch (error) {
      printInstallRecovery(projectRoot, packageManager)
      console.error(`Install error: ${error instanceof Error ? error.message : String(error)}`)
      return 1
    }
  } else {
    console.log('Skipped dependency installation (--no-install).')
  }
  printScaffoldNextSteps(projectRoot, packageManager, !options.noInstall)
  return 0
}

function linkProject(target) {
  const projectRoot = resolve(process.cwd(), target)
  const localRoot = normalizeLocalRoot(options.localRoot)
  const packageManager = packageManagerFor(projectRoot, { local: true })
  const renderer = options.renderer ?? detectRenderer(projectRoot)
  configureLocalDependencies(projectRoot, localRoot, renderer)
  if (!options.noInstall) installDependencies(projectRoot, packageManager)
  else {
    console.log('Skipped dependency installation (--no-install).')
    console.log(`\nNext step:\n  ${packageManager} install`)
  }
  return 0
}

async function dispatchProjectCommand(command) {
  const { detectProjectTarget, frontendCommand } = await import('./desktop.mjs')
  const project = detectProjectTarget(options.projectRoot ?? process.cwd())
  if (project && project.target !== 'native') return frontendCommand(command, project, options)
  const { projectCommand } = await import('./workflow.mjs')
  return projectCommand(command, options)
}

/** The experimental player needs Bun; every other command stays on Node. */
function playerCommand(args) {
  const result = spawnSync('bun', [resolve(packageRoot, 'bin/player/cli.mjs'), ...args], { stdio: 'inherit' })
  if (result.error?.code === 'ENOENT') throw new Error('Running a single .mun file needs Bun (https://bun.sh).')
  if (result.error) throw result.error
  return result.status ?? 1
}

async function main() {
  const isSource = value => /\.mun(?:\.tsx?)?$/i.test(value ?? '')
  if (isSource(command) || (command === 'build' && isSource(positionals[0]))) return playerCommand(argv)
  if (command === '--version' || command === '-v') { console.log(packageManifest.version); return 0 }
  if (command === '--help' || command === '-h') { printHelp(); return 0 }
  if (options.help || !command) { printHelp(); return 0 }
  if (options.version) { console.log(packageManifest.version); return 0 }
  if (['check', 'fmt', 'build', 'package', 'doctor', 'dev', 'inspect'].includes(command)) {
    if (positionals.length) throw new Error(`Usage: mun ${command} [--project <directory>]`)
    return dispatchProjectCommand(command)
  }
  if (options.help || !command) {
    printHelp()
    return 0
  }
  if (command === 'compile') return compileCommand()
  if (command === 'run') return runCommand()
  if (command === 'create' || command === 'new') {
    const target = positionals[0]
    if (!target || positionals.length > 1) {
      console.error('Usage: mun create <directory> [--pm <manager>] [--no-install] [--force] [--local]')
      return 1
    }
    const projectRoot = resolve(process.cwd(), target)
    return scaffold(projectRoot, 'create')
  }
  if (command === 'init') {
    if (positionals.length > 0) {
      console.error('Usage: mun init [--force] [--no-install] [--local]')
      return 1
    }
    return scaffold(process.cwd(), 'init')
  }
  if (command === 'link') {
    if (positionals.length !== 1) {
      console.error('Usage: mun link <project> [--renderer react|vue|web] [--no-install] [--local-root <path>]')
      return 1
    }
    return linkProject(positionals[0])
  }
  if (command === 'lsp') {
    if (positionals[0] === 'install') return await installEditors({ editor: options.editor, projectRoot: options.projectRoot ?? process.cwd(), global: options.global }) && 0
    const script = resolve(packageRoot, 'editors/lsp/mun-lsp.mjs')
    const result = spawnSync(process.execPath, [script, ...argv.slice(1)], { cwd: packageRoot, stdio: 'inherit' })
    return result.status ?? 1
  }
  if (command === 'editor') return editorCommand()
  console.error(`Unknown Mün command: ${command}`)
  printHelp()
  return 1
}

try {
  process.exitCode = await main()
} catch (error) {
  console.error(`Mün ${command ?? 'command'} failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
