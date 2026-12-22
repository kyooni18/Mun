#!/usr/bin/env node
// Compile the experimental player into one executable: Bun, the Mün compiler
// and the browser runtime. The runtime is data inside it, so the executable
// runs a lone .mun file with no node_modules.
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectRuntime } from '../bin/player/runtime.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const output = resolve(root, process.argv[2] ?? 'output/player/mun')
const staging = resolve(root, 'output/player/build')
mkdirSync(staging, { recursive: true })
try {
  writeFileSync(resolve(staging, 'runtime.json'), JSON.stringify(collectRuntime()))
  writeFileSync(resolve(staging, 'main.mjs'), `import runtime from "./runtime.json"
import { playerMain } from "../../../bin/player/player.mjs"
await playerMain(process.argv.slice(2), runtime)
`)
  const result = spawnSync('bun', ['build', '--compile', '--minify', resolve(staging, 'main.mjs'), '--outfile', output], { cwd: root, stdio: 'inherit' })
  if (result.error) throw new Error(`Could not run bun: ${result.error.message}`)
  process.exitCode = result.status ?? 1
} finally {
  rmSync(staging, { recursive: true, force: true })
}
