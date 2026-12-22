import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, extname, posix, resolve } from 'node:path'
import { createMunVitePlugin, parseMunStructs } from '@mun-ui/compiler'

const RUNTIME = 'mun-runtime'
const SHARED = 'mun-shared'
const ENTRY = 'mun-entry'
const HOT = '@mun-ui/core/internal/hot'
const ASSET_URL = /new\s+(\w+)\(\s*(['"`])([^'"`]+)\2\s*,\s*import\.meta\.url\s*\)/g

export class PlayerBuildError extends Error {}

function describe(log) {
  const at = log.position ? `${log.position.file}:${log.position.line}:${log.position.column}: ` : ''
  return `${at}${log.message ?? log}`
}

/** Without `export default`, the app is the first View that no other View in the file uses. */
function rootView(source) {
  const views = parseMunStructs(source)
  if (views.length === 0) throw new Error('No View to show: declare `struct App: View` or `export default` a View.')
  const root = views.find(view => !views.some(other => other !== view && new RegExp(`\\b${view.name}\\s*[({]`).test(other.source)))
  return (root ?? views[0]).name
}

/** Compile `.mun` apps with Bun's bundler against a runtime held in memory. */
export function createBundler(runtime, { root: directory }) {
  const compiler = createMunVitePlugin({ sourceMap: false })
  const workers = new Map()
  const workerFiles = [...new Set(Object.entries(runtime.files).flatMap(([from, source]) => [...source.matchAll(ASSET_URL)]
    .map(match => posix.join(posix.dirname(from), match[3]))
    .filter(path => /\.m?js$/.test(path) && runtime.files[path] !== undefined)))]

  async function run(entry, { minify = false, shared = false, hot = false, main, inputs, sharedModules } = {}) {
    const failures = []
    let root
    const plugin = {
      name: 'mun-player',
      setup(build) {
        build.onResolve({ filter: /^mun-entry$/ }, () => ({ path: 'entry.js', namespace: ENTRY }))
        build.onLoad({ filter: /.*/, namespace: ENTRY }, () => ({ contents: entry, loader: 'js', resolveDir: directory }))

        // Runtime packages come from the player, never from the project.
        build.onResolve({ filter: /^@mun-ui\// }, args => {
          const path = runtime.modules[args.path]
          if (!path) return undefined // e.g. @mun-ui/react: only if the project installed it
          if (shared) {
            sharedModules?.add(args.path)
            return { path: args.path, namespace: SHARED }
          }
          return { path, namespace: RUNTIME }
        })
        build.onLoad({ filter: /.*/, namespace: SHARED }, args => ({
          contents: `module.exports = globalThis.__munRuntime[${JSON.stringify(args.path)}]`, loader: 'js',
        }))
        build.onResolve({ filter: /^\.\.?\// }, args => {
          const importer = args.importer.replace(/^mun-runtime:/, '')
          if (runtime.files[importer] !== undefined) return { path: posix.join(posix.dirname(importer), args.path), namespace: RUNTIME }
          const path = resolve(dirname(args.importer), args.path)
          for (const extension of ['.mun', '.mun.ts', '.mun.tsx']) if (existsSync(path + extension)) return { path: path + extension }
          return undefined
        })
        build.onLoad({ filter: /.*/, namespace: RUNTIME }, args => {
          const source = runtime.files[args.path]
          if (source === undefined) throw new Error(`The Mün runtime has no ${args.path}`)
          return { contents: embedAssets(source, args.path), loader: args.path.endsWith('.css') ? 'css' : 'js' }
        })

        build.onLoad({ filter: /\.css$/, namespace: 'file' }, args => { inputs?.add(args.path); return undefined })
        build.onLoad({ filter: /\.(?:mun|[cm]?[jt]sx?)$/, namespace: 'file' }, async args => {
          if (/[\\/]node_modules[\\/]/.test(args.path)) return undefined
          inputs?.add(args.path)
          try {
            const source = await readFile(args.path, 'utf8')
            const compiled = compiler.transform(source, args.path)?.code
            if (compiled === undefined) return undefined
            const isMun = args.path.endsWith('.mun')
            let contents = compiled
            if (isMun && args.path === main && !/^\s*export\s+default\b/m.test(contents) && !/\bas\s+default\b/.test(contents)) {
              contents += `\nexport default ${rootView(source)}()\n`
            }
            if (args.path === main) root = /^\s*export\s+default\b.*$/m.exec(contents)?.[0].trim()
            if (hot) {
              contents = `import { hotScope as __munHotScope } from ${JSON.stringify(HOT)}; __munHotScope(${JSON.stringify(args.path)}); ${contents}\n__munHotScope(undefined)\n`
            }
            const extension = extname(args.path).slice(1).replace(/^[cm]/, '')
            return { contents, loader: isMun ? 'js' : extension }
          } catch (error) {
            failures.push([`${args.path}: ${error.message}`, error.frame].filter(Boolean).join('\n'))
            throw error
          }
        })
      },
    }
    let result
    try {
      result = await Bun.build({ entrypoints: ['mun-entry'], target: 'browser', format: 'esm', minify, plugins: [plugin], throw: false, define: { 'process.env.NODE_ENV': '"production"' } })
    } catch (error) {
      throw new PlayerBuildError(failures.join('\n\n') || String(error))
    }
    if (!result.success) throw new PlayerBuildError(failures.join('\n\n') || result.logs.map(describe).join('\n'))
    const output = { js: '', css: '', root }
    for (const file of result.outputs) {
      if (file.path.endsWith('.css')) output.css += await file.text()
      else if (file.kind === 'entry-point') output.js = await file.text()
    }
    return output
  }

  /**
   * Workers become self-contained blob: modules, which may share memory with
   * the page. They are built before the app: a Bun.build started from another
   * build's onLoad never finishes.
   */
  let prepared
  const prepareWorkers = () => prepared ??= (async () => {
    for (const path of workerFiles) workers.set(path, (await run(`import ${JSON.stringify(`@mun-ui/__file${path}`)}`, { minify: true })).js)
  })()

  function assetExpression(path) {
    if (path.endsWith('.wasm')) return JSON.stringify(`data:application/wasm;base64,${runtime.files[path]}`)
    return `URL.createObjectURL(new Blob([${JSON.stringify(workers.get(path))}], { type: "text/javascript" }))`
  }

  /** `new URL("./x.wasm", import.meta.url)` cannot work without a server: put the asset in the module. */
  function embedAssets(source, from) {
    const matches = [...source.matchAll(ASSET_URL)]
    let output = source
    for (const [expression, constructor, quote, specifier] of matches) {
      const pattern = new RegExp(`^${specifier.split(/\$\{[^}]*\}/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\w-]*')}$`)
      const directory = posix.dirname(from)
      const assets = Object.keys(runtime.files).map(path => [relativeSpecifier(directory, path), path]).filter(([name]) => pattern.test(name))
      if (assets.length === 0) throw new Error(`${from} loads ${specifier}, which the Mün runtime does not contain`)
      const table = assets.map(([name, path]) => `${JSON.stringify(name)}: () => ${assetExpression(path)}`)
      output = output.replace(expression, () => `new ${constructor}(({ ${table.join(', ')} })[${quote}${specifier}${quote}]())`)
    }
    return output
  }

  // Worker entry files are addressed directly rather than through an export.
  for (const path of workerFiles) runtime.modules[`@mun-ui/__file${path}`] = path

  return {
    /** One self-contained bundle. */
    app: (main, options) => prepareWorkers().then(() => run(
      `import { mount } from "@mun-ui/web"; import App from ${JSON.stringify(main)}; mount(App, document.getElementById("root"))`,
      { ...options, main },
    )),
    /** The app alone, taking the runtime from the page so a new version can replace it in place. */
    hotApp: (main, options) => run(
      `import { mount } from "@mun-ui/web"; import { hotUpdated } from ${JSON.stringify(HOT)}; import App from ${JSON.stringify(main)};
if (globalThis.__munMounted) hotUpdated(); else { globalThis.__munMounted = true; mount(App, document.getElementById("root")) }`,
      { ...options, main, shared: true, hot: true },
    ),
    runtime: names => prepareWorkers().then(() => run(
      `${names.map((name, index) => `import * as m${index} from ${JSON.stringify(name)};`).join('\n')}
globalThis.__munRuntime = { ${names.map((name, index) => `${JSON.stringify(name)}: m${index}`).join(', ')} }`,
    )),
  }
}

function relativeSpecifier(directory, path) {
  const relative = posix.relative(directory, path)
  return relative.startsWith('.') ? relative : `./${relative}`
}

export function page({ title, head = '', body = '' }) {
  const text = title.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${text}</title>
${head}</head>
<body>
<div id="root"></div>
${body}</body>
</html>
`
}

export function appTitle(main) {
  return basename(main).replace(/\.mun(?:\.tsx?)?$/, '')
}

/** A page that opens from disk: every script, style, worker and kernel is inside it. */
export function standalonePage(main, { js, css }) {
  return page({
    title: appTitle(main),
    head: css ? `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>\n` : '',
    body: `<script type="module">${js.replace(/<\/script/gi, '<\\/script').replaceAll('<!--', '\\x3C!--')}</script>\n`,
  })
}
