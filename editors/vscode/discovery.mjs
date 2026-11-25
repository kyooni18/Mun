import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

export async function discoverMunCommand({ cwd, command, expectedVersion, env = process.env }) {
  let selected
  if (command) selected = { command, args: [] }
  else {
    const root = findWorkspaceMun(resolve(cwd))
    if (root) {
      const cli = resolve(root, 'bin/mun.mjs')
      if (!existsSync(cli)) throw new Error(`Workspace Mün CLI is missing: ${cli}`)
      selected = { command: process.execPath, args: [cli], env: { ...env, ELECTRON_RUN_AS_NODE: '1' } }
    } else selected = { command: 'mun', args: [] }
  }
  const actual = await commandVersion(selected, cwd, env)
  if (expectedVersion !== undefined && actual !== expectedVersion) throw new Error(`Selected Mün ${actual} does not match expected ${expectedVersion}. Install matching versions or set mun.server.command.`)
  return { ...selected, version: actual, cwd, env: selected.env ?? env }
}

export async function discoverToolchain(options) {
  const selected = await discoverMunCommand(options)
  return { ...selected, args: [...selected.args, 'lsp', '--stdio'] }
}

// Search order: the folder and its ancestors (node_modules copy, or the Mün repository itself),
// then project folders nested under the opened folder (e.g. a Yeet checkout with web/node_modules).
function findWorkspaceMun(start) {
  let directory = start
  while (true) {
    const root = munRootIn(directory)
    if (root) return root
    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  return findNestedMun(start, 2)
}

function munRootIn(directory) {
  const installed = resolve(directory, 'node_modules/@mun-ui/ui')
  if (existsSync(resolve(installed, 'package.json'))) return installed
  if (isMunPackage(directory)) return directory
  return undefined
}

function findNestedMun(directory, depth) {
  if (depth === 0) return undefined
  const children = readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name !== 'node_modules' && !entry.name.startsWith('.'))
    .map(entry => resolve(directory, entry.name))
  for (const child of children) {
    const root = munRootIn(child)
    if (root) return root
  }
  for (const child of children) {
    const root = findNestedMun(child, depth - 1)
    if (root) return root
  }
  return undefined
}

function isMunPackage(directory) {
  const manifestPath = resolve(directory, 'package.json')
  if (!existsSync(manifestPath)) return false
  return JSON.parse(readFileSync(manifestPath, 'utf8')).name === '@mun-ui/ui'
}

function commandVersion(selected, cwd, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(selected.command, [...selected.args, '--version'], { cwd, env: selected.env ?? env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = '', stderr = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error('Mün version check timed out.')) }, 5000)
    child.stdout.on('data', chunk => { output += chunk; if (output.length > 8192) { child.kill(); reject(new Error('Invalid Mün version output.')) } })
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8192) })
    child.once('error', error => { clearTimeout(timer); reject(new Error(`Cannot start Mün: ${error.message}. Install @mun-ui/ui or set mun.server.command.`)) })
    child.once('close', code => { clearTimeout(timer); code === 0 ? resolve(output.trim()) : reject(new Error(`Mün version check failed: ${stderr}`)) })
  })
}
