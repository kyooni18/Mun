import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The browser side of Mün. React, Vue and tooling packages stay out.
const packages = ['core', 'web', 'animation', 'execution', 'progressive-blur']

function importTarget(entry) {
  if (typeof entry === 'string') return entry
  return entry && (importTarget(entry.import) ?? importTarget(entry.default))
}

function packageDirectory(name) {
  let directory = dirname(fileURLToPath(import.meta.resolve(name)))
  while (true) {
    const manifest = join(directory, 'package.json')
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).name === name) return directory
    const parent = dirname(directory)
    if (parent === directory) throw new Error(`Could not find the package directory of ${name}`)
    directory = parent
  }
}

/**
 * Read the built browser runtime into plain data, so it can be embedded in the
 * player executable. Paths are virtual: `/web/dist/index.js`.
 */
export function collectRuntime() {
  const modules = {}
  const files = {}
  const add = (id, name, directory, skip) => {
    const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
    if (!existsSync(join(directory, 'dist'))) throw new Error(`${name} is not built. Run \`pnpm build\` first.`)
    for (const path of readdirSync(join(directory, 'dist'), { recursive: true })) {
      const file = path.replaceAll('\\', '/')
      if (skip?.test(file)) continue
      if (/\.(?:m?js|css)$/.test(file)) files[`/${id}/dist/${file}`] = readFileSync(join(directory, 'dist', path), 'utf8')
      else if (file.endsWith('.wasm')) files[`/${id}/dist/${file}`] = readFileSync(join(directory, 'dist', path)).toString('base64')
    }
    for (const [key, value] of Object.entries(manifest.exports ?? {})) {
      const target = importTarget(value)
      const path = target && join('/', id, target).replaceAll('\\', '/')
      if (path && files[path] !== undefined) modules[name + key.slice(1)] = path
    }
  }
  for (const id of packages) add(id, `@mun-ui/${id}`, packageDirectory(`@mun-ui/${id}`))
  // @mun-ui/ui re-exports the opt-in features .mun source can import.
  add('ui', '@mun-ui/ui', join(dirname(fileURLToPath(import.meta.url)), '../..'), /^(?:compiler\/|vite|astro)/)
  return { modules, files }
}
