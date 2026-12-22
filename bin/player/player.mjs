import { existsSync, realpathSync, statSync, watch } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { basename, dirname, relative, resolve } from 'node:path'
import { appTitle, createBundler, page, PlayerBuildError, standalonePage } from './bundle.mjs'

export const playerUsage = `Usage:
  mun <App.mun> [--port <number>] [--isolated]   # run one file, live reload
  mun build <App.mun> [output.html]              # one self-contained HTML file

--isolated sends the COOP/COEP headers that let animation use its shared-memory worker.`

// Overlay and update channel. The runtime stays loaded; an edit imports a new
// app bundle, and the hot scope moves its Views under the mounted State.
const client = `const overlay = message => {
  let box = document.getElementById("mun-player-error")
  if (!message) return box?.remove()
  if (!box) {
    box = document.body.appendChild(document.createElement("pre"))
    box.id = "mun-player-error"
    box.setAttribute("role", "alert")
    box.style.cssText = "position:fixed;inset:auto 12px 12px;z-index:2147483647;margin:0;padding:14px 16px;max-height:60vh;overflow:auto;white-space:pre-wrap;font:13px/1.5 ui-monospace,monospace;background:#2a1215;color:#ffd7d7;border-radius:8px"
  }
  box.textContent = message
}
let opened = false
const connect = () => {
  const socket = new WebSocket("ws://" + location.host + "/@mun/live")
  socket.onopen = () => { if (opened) location.reload(); opened = true }
  socket.onclose = () => setTimeout(connect, 500)
  socket.onmessage = async event => {
    const update = JSON.parse(event.data)
    if (update.error) return overlay(update.error)
    if (update.reload) return location.reload()
    document.getElementById("mun-player-css").textContent = update.css
    try { await import("/@mun/app.js?v=" + update.version); overlay("") } catch (error) { overlay(String(error?.stack ?? error)) }
  }
}
connect()
`

function parse(argv) {
  const files = []
  const options = { port: undefined, isolated: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--isolated') options.isolated = true
    else if (argument === '--port' || argument.startsWith('--port=')) {
      const value = argument === '--port' ? argv[++index] : argument.slice(7)
      options.port = Number(value)
      if (!value || !Number.isInteger(options.port) || options.port < 0 || options.port > 65535) throw new Error('--port requires a port number.')
    } else if (argument.startsWith('-')) throw new Error(`Unknown option: ${argument}\n${playerUsage}`)
    else files.push(argument)
  }
  return { files, options }
}

function sourceFile(path) {
  const main = resolve(path)
  if (!existsSync(main) || !statSync(main).isFile()) throw new Error(`No such file: ${path}`)
  return realpathSync(main) // the bundler reports real paths
}

async function build(runtime, input, output) {
  const main = sourceFile(input)
  const started = performance.now()
  const target = resolve(output ?? `${appTitle(main)}.html`)
  if (!/\.html?$/i.test(target)) throw new Error('The output must be an .html file.')
  const html = standalonePage(main, await createBundler(runtime, { root: dirname(main) }).app(main, { minify: true }))
  await writeFile(target, html)
  console.log(`${relative(process.cwd(), target) || target}  ${(html.length / 1024).toFixed(0)} kB  ${Math.round(performance.now() - started)} ms`)
}

/** Serve one app and push every saved edit to the page. */
export async function play(runtime, input, { port, isolated = false, log = console.log } = {}) {
  const main = sourceFile(input)
  const bundler = createBundler(runtime, { root: dirname(main) })
  const inputs = new Set([main])
  const watchers = new Map()
  const state = { version: 0, app: '', css: '', runtime: '', names: new Set(), error: '' }

  async function rebuild() {
    const started = performance.now()
    const names = new Set()
    const seen = new Set([main])
    let reload = false
    try {
      const app = await bundler.hotApp(main, { inputs: seen, sharedModules: names })
      // The page cannot swap in place when it never mounted, or when the edit
      // names another root View or other arguments for it.
      reload = state.version === 0 || state.root !== app.root
      if ([...names].some(name => !state.names.has(name))) {
        // A module the page has not loaded yet: the runtime itself changes.
        const all = new Set([...state.names, ...names])
        state.runtime = (await bundler.runtime([...all])).js
        state.names = all
        reload = true
      }
      inputs.clear()
      Object.assign(state, { app: app.js, root: app.root, css: app.css, version: state.version + 1, error: '' })
      log(`${basename(main)}  ${Math.round(performance.now() - started)} ms`)
    } catch (error) {
      if (!(error instanceof PlayerBuildError)) throw error
      state.error = error.message
      console.error(state.error)
    }
    for (const path of seen) inputs.add(path)
    for (const directory of new Set([...inputs].map(path => dirname(path)))) observe(directory)
    return reload
  }

  let timer
  let queue = Promise.resolve()
  function observe(directory) {
    if (watchers.has(directory)) return
    // Watch directories: editors replace a file on save, which ends a file watch.
    watchers.set(directory, watch(directory, (_event, name) => {
      const known = name && inputs.has(resolve(directory, name))
      const mayFix = state.error && name && /\.(?:mun|css|json|[cm]?[jt]sx?)$/.test(name)
      if (!known && !mayFix) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        queue = queue.then(rebuild).then(reload => {
          server.publish('live', JSON.stringify(state.error ? { error: state.error } : { reload, css: state.css, version: state.version }))
        }).catch(error => console.error(error))
      }, 20)
    }))
  }

  await rebuild()
  const headers = { 'cache-control': 'no-store', ...(isolated ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } : {}) }
  const respond = (body, type) => new Response(body, { headers: { ...headers, 'content-type': `${type}; charset=utf-8` } })
  const options = {
    hostname: '127.0.0.1',
    fetch(request, server) {
      const { pathname } = new URL(request.url)
      if (pathname === '/@mun/live') return server.upgrade(request) ? undefined : new Response('Expected a WebSocket', { status: 426 })
      if (pathname === '/@mun/client.js') return respond(client, 'text/javascript')
      if (pathname === '/@mun/runtime.js') return respond(state.runtime, 'text/javascript')
      if (pathname === '/@mun/app.js') return respond(state.app, 'text/javascript')
      if (pathname !== '/') return new Response('Not found', { status: 404, headers })
      return respond(page({
        title: appTitle(main),
        head: `<style id="mun-player-css">${state.css.replace(/<\/style/gi, '<\\/style')}</style>\n`,
        body: `<script type="module" src="/@mun/client.js"></script>\n${state.version ? `<script type="module" src="/@mun/runtime.js"></script>\n<script type="module" src="/@mun/app.js?v=${state.version}"></script>\n` : ''}`,
      }), 'text/html')
    },
    websocket: {
      open(socket) { socket.subscribe('live'); if (state.error) socket.send(JSON.stringify({ error: state.error })) },
      message() {},
    },
  }
  let server
  try {
    server = Bun.serve({ ...options, port: port ?? 5173 })
  } catch (error) {
    if (port !== undefined || error.code !== 'EADDRINUSE') throw error
    server = Bun.serve({ ...options, port: 0 })
  }
  log(`${appTitle(main)} is running at http://127.0.0.1:${server.port}/`)
  return {
    port: server.port,
    stop() { clearTimeout(timer); for (const watcher of watchers.values()) watcher.close(); server.stop(true) },
  }
}

export async function playerMain(argv, runtime) {
  try {
    if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) { console.log(playerUsage); return }
    const building = argv[0] === 'build'
    const { files, options } = parse(building ? argv.slice(1) : argv)
    if (files.length < 1 || files.length > (building ? 2 : 1) || !/\.mun(?:\.tsx?)?$/i.test(files[0])) throw new Error(playerUsage)
    if (building) await build(runtime, ...files)
    else await play(runtime, files[0], options)
  } catch (error) {
    console.error(error instanceof PlayerBuildError ? error.message : `Mün player failed: ${error.message}`)
    process.exitCode = 1
  }
}
