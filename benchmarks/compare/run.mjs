// Cross-framework browser benchmark. Usage: node benchmarks/compare/run.mjs
//   COMPARE_SIZES=1000,5000 COMPARE_ROUNDS=15 COMPARE_WARMUPS=3 COMPARE_FRAMEWORKS=mun,vue COMPARE_OUT=results.json
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { cpus, release } from "node:os"
import { join, resolve } from "node:path"
import { performance } from "node:perf_hooks"
import { pathToFileURL } from "node:url"
import { gzipSync } from "node:zlib"

const require = createRequire(resolve("package.json"))
const { chromium } = require("@playwright/test")
const list = (name, fallback) => (process.env[name] ?? fallback).split(",").map(v => v.trim()).filter(Boolean)
const sizes = list("COMPARE_SIZES", "100,1000,5000,10000").map(Number)
const frameworks = list("COMPARE_FRAMEWORKS", "dom,vue,react,react-compiler,mun,mun-direct,mun-vue,mun-react")
const rounds = Number(process.env.COMPARE_ROUNDS ?? 15)
const warmups = Number(process.env.COMPARE_WARMUPS ?? 3)
const operations = ["single", "tenth", "full", "select", "append", "prepend", "remove", "swap", "reverse", "clear"]
const steadyOperations = list("COMPARE_STEADY", "single,select,full")
const steadyUpdates = Number(process.env.COMPARE_STEADY_UPDATES ?? 50)
const out = resolve("browser-benchmark-dist/compare")

for (const target of [...frameworks, "ssr"]) {
  execFileSync("npx", ["vite", "build", "--config", "benchmarks/compare/vite.config.ts"], { env: { ...process.env, COMPARE_TARGET: target }, stdio: ["ignore", "ignore", "inherit"] })
}

const stats = samples => {
  const sorted = [...samples].sort((a, b) => a - b)
  const at = q => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
  // p99 equals the maximum below 100 samples.
  return { median: at(0.5), p95: at(0.95), p99: at(0.99), min: sorted[0], deviation: Math.sqrt(sorted.reduce((sum, v) => sum + (v - sorted.reduce((a, b) => a + b, 0) / sorted.length) ** 2, 0) / sorted.length) }
}

const results = {
  environment: { cpu: cpus()[0].model, cores: cpus().length, os: release(), node: process.version, rounds, warmups,
    versions: Object.fromEntries(["vue", "react", "react-dom", "vite", "babel-plugin-react-compiler"].map(n => [n, require(`${n}/package.json`).version])) },
  bundle: {}, ssr: {}, sizes: {},
}

for (const name of frameworks) {
  // Entry plus any chunks it loads lazily.
  const files = readdirSync(join(out, name)).filter(file => file.endsWith(".js")).map(file => readFileSync(join(out, name, file)))
  const total = sizes => sizes.reduce((sum, size) => sum + size, 0)
  results.bundle[name] = { entryGzip: gzipSync(readFileSync(join(out, name, "app.js")), { level: 9 }).length, bytes: total(files.map(code => code.length)), gzip: total(files.map(code => gzipSync(code, { level: 9 }).length)), chunks: files.length }
}

const { renderers } = await import(pathToFileURL(join(out, "ssr/ssr.js")).href)
const markup = {}
for (const count of sizes) {
  for (const name of frameworks) {
    const render = renderers[name]
    if (!render) continue
    const samples = []
    for (let i = 0; i < rounds + warmups; i++) {
      const start = performance.now()
      const html = await render(count)
      if (i >= warmups) samples.push(performance.now() - start)
      markup[`${name}-${count}`] = html
    }
    ;(results.ssr[count] ??= {})[name] = { ...stats(samples), bytes: markup[`${name}-${count}`].length }
  }
}

const server = createServer((request, response) => {
  const [, name, file] = new URL(request.url, "http://x").pathname.split("/")
  const send = (type, body) => { response.writeHead(200, { "content-type": type }); response.end(body) }
  if (file?.endsWith(".js")) send("text/javascript", readFileSync(join(out, name, file)))
  else send("text/html", `<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="/${name}/app.js"></script>`)
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const origin = `http://127.0.0.1:${server.address().port}`
let browser
try { browser = await chromium.launch() } catch { browser = await chromium.launch({ channel: "chrome" }) }
results.environment.browser = `Chromium ${browser.version()} (headless)`

async function open(name) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } })
  page.on("pageerror", error => { throw new Error(`${name}: ${error}`) })
  page.on("console", message => { if (message.type() === "error" || message.type() === "warning") console.error(`${name} console: ${message.text()}`) })
  await page.goto(`${origin}/${name}/`)
  await page.waitForFunction(() => window.__impl)
  return page
}

const timed = async (page, args) => page.evaluate(async ({ kind, count, operation, html }) => {
  const root = document.getElementById("root")
  const host = document.createElement("div")
  root.replaceChildren(host)
  const settle = () => new Promise(done => setTimeout(done))
  if (html !== undefined) host.innerHTML = html
  const first = host.querySelector("li")
  const signature = () => {
    const rows = host.querySelectorAll("li")
    return `${rows.length}|${[...rows].slice(0, 3).map(r => r.textContent)}|${host.querySelector("li.on")?.textContent}|${rows[rows.length >> 1]?.textContent}|${rows[rows.length - 1]?.textContent}`
  }
  host.offsetHeight
  globalThis.gc?.()
  await settle()
  let start = performance.now()
  const stop = window.__impl.mount(host, count, html !== undefined)
  let elapsed = performance.now() - start
  host.offsetHeight
  const mountedWithLayout = performance.now() - start
  if (host.querySelectorAll("li").length !== count) throw new Error(`mounted ${host.querySelectorAll("li").length} rows`)
  if (html !== undefined && host.querySelector("li") !== first) throw new Error("hydration replaced the server markup")
  await settle()
  if (kind === "mount") elapsed = mountedWithLayout
  if (kind === "update") {
    const before = signature()
    const button = [...host.querySelectorAll("button")].find(b => b.textContent === operation)
    globalThis.gc?.()
    await settle()
    start = performance.now()
    button.click()
    // Every implementation commits within the microtask queue.
    await null; await null; await null
    elapsed = performance.now() - start
    if (signature() === before) throw new Error(`${operation} was not committed`)
    await settle()
  }
  stop()
  host.remove()
  return elapsed
}, args)

// Steady state: one mount, then updates 2..50 of the same operation. "burst" clicks twice
// before awaiting; "focused" scrolls the list and focuses a row button, which must keep focus.
const steady = async (page, args) => page.evaluate(async ({ count, operation, variant, updates }) => {
  const root = document.getElementById("root")
  const host = document.createElement("div")
  if (variant === "focused") host.style.cssText = "height:400px;overflow:auto"
  root.replaceChildren(host)
  const settle = () => new Promise(done => setTimeout(done))
  const stop = window.__impl.mount(host, count, false)
  await settle()
  const button = () => [...host.querySelectorAll("button")].find(b => b.textContent === operation)
  let focused
  if (variant === "focused") {
    host.scrollTop = host.scrollHeight / 3
    focused = host.querySelectorAll("li")[Math.floor(count / 3)]?.querySelector("button")
    focused?.focus()
  }
  const times = []
  for (let i = 0; i < updates; i++) {
    const control = button()
    const start = performance.now()
    control.click()
    if (variant === "burst") control.click()
    await null; await null; await null
    times.push(performance.now() - start)
    await settle()
  }
  if (focused && document.activeElement !== focused) throw new Error(`${operation}: focus was lost`)
  stop()
  host.remove()
  return times.slice(1)
}, args)

async function series(page, args) {
  const samples = []
  for (let i = 0; i < rounds + warmups; i++) {
    const value = await timed(page, args)
    if (i >= warmups) samples.push(value)
  }
  return stats(samples)
}

for (const count of sizes) {
  const table = results.sizes[count] = {}
  for (const name of frameworks) {
    const page = await open(name)
    const record = (key, value) => { (table[key] ??= {})[name] = value }
    record("mount", await series(page, { kind: "mount", count }))
    if (renderers[name]) record("hydrate", await series(page, { kind: "hydrate", count, html: markup[`${name}-${count}`] }))
    for (const operation of operations) record(operation, await series(page, { kind: "update", count, operation }))
    for (const operation of steadyOperations) {
      for (const variant of ["steady", "burst", "focused"]) {
        record(`${operation}:${variant}`, stats(await steady(page, { count, operation, variant, updates: steadyUpdates })))
      }
    }
    await page.close()

    const memory = await open(name)
    const session = await memory.context().newCDPSession(memory)
    const heap = async () => {
      await session.send("HeapProfiler.collectGarbage")
      await session.send("HeapProfiler.collectGarbage")
      return (await session.send("Runtime.getHeapUsage")).usedSize
    }
    const empty = await heap()
    await memory.evaluate(count => { window.__stop = window.__impl.mount(document.getElementById("root"), count, false) }, count)
    record("heapKB", { median: (await heap() - empty) / 1024 })
    await memory.close()
    console.error(`done ${name} ${count}`)
  }
}
await browser.close()
server.close()

const print = (title, table) => {
  console.log(`\n${title}`)
  console.log(["", ...frameworks].map(v => v.padStart(15)).join(""))
  for (const [key, row] of Object.entries(table)) {
    console.log([key, ...frameworks.map(name => row[name] ? row[name].median.toFixed(row[name].median < 100 ? 2 : 0) : "—")].map(v => String(v).padStart(15)).join(""))
  }
}
console.log(results.environment)
console.log("bundle", results.bundle)
for (const count of sizes) print(`${count} rows (median ms; heapKB in KB)`, { ssr: results.ssr[count], ...results.sizes[count] })
if (process.env.COMPARE_OUT) writeFileSync(process.env.COMPARE_OUT, JSON.stringify(results, null, 2))
