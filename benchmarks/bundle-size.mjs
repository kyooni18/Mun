// What each module costs a production entry. Usage, after `pnpm build`:
//   node benchmarks/bundle-size.mjs [hello|compare] ...   BUNDLE_TOP=100 for more modules
// Minified bytes are attributed through the source map. A module's gzip column is its own code
// compressed alone, so the column adds up to more than the entry.
import { resolve } from "node:path"
import { gzipSync } from "node:zlib"
import { munPlugin } from "@mun-ui/vite"
import { build } from "vite"

const entries = { hello: "benchmarks/bundle/hello.ts", compare: "benchmarks/compare/mun.ts" }
const top = Number(process.env.BUNDLE_TOP ?? 25)
const names = process.argv.slice(2)
const digits = new Map([..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"].map((c, i) => [c, i]))
const gzip = code => gzipSync(code, { level: 9 }).length

function pieces(code, map) {
  const lines = code.split("\n")
  const out = new Map()
  let source = 0
  if (!map) return []
  map.mappings.split(";").forEach((line, row) => {
    let column = 0
    let open
    const close = end => { if (open) out.set(open[1], (out.get(open[1]) ?? "") + lines[row].slice(open[0], end)) }
    for (const segment of line ? line.split(",") : []) {
      const fields = []
      let value = 0, shift = 0
      for (const char of segment) {
        const digit = digits.get(char)
        value += (digit & 31) << shift
        if (digit & 32) shift += 5
        else { fields.push(value & 1 ? -(value >> 1) : value >> 1); value = shift = 0 }
      }
      column += fields[0]
      close(column)
      if (fields.length > 1) source += fields[1]
      open = [column, fields.length > 1 ? map.sources[source] : "(generated)"]
    }
    close(undefined)
  })
  return out
}

for (const name of names.length ? names : Object.keys(entries)) {
  const result = await build({
    configFile: false, logLevel: "error", root: resolve("benchmarks"), plugins: [munPlugin()],
    define: { "process.env.NODE_ENV": '"production"' },
    // An application build: library builds keep whitespace, so they read about a tenth larger.
    build: { write: false, sourcemap: true, modulePreload: false, rollupOptions: { input: resolve(entries[name]) } },
  })
  const chunks = [result].flat().flatMap(bundle => bundle.output).filter(item => item.type === "chunk")
  const entry = chunks.find(chunk => chunk.isEntry)
  // Everything the entry imports statically is downloaded with it.
  const initial = new Set([entry])
  for (const chunk of initial) for (const file of chunk.imports) initial.add(chunks.find(item => item.fileName === file) ?? chunk)
  const total = [...initial].reduce((sum, chunk) => sum + gzip(chunk.code), 0)
  console.log(`\n${name}: initial ${total} bytes gzip in ${initial.size} file(s), ${[...initial].reduce((sum, chunk) => sum + chunk.code.length, 0)} minified`)
  for (const chunk of chunks) if (!initial.has(chunk)) console.log(`  lazy ${chunk.fileName}: ${gzip(chunk.code)} gzip`)
  const modules = [...initial].flatMap(chunk => [...pieces(chunk.code, chunk.map)])
    .map(([source, code]) => [source.replace(/^(\.\.\/)+/, ""), code.length, gzip(code)]).sort((a, b) => b[2] - a[2])
  console.log("  minified     gzip")
  for (const [source, size, zipped] of modules.slice(0, top)) console.log(`${String(size).padStart(10)} ${String(zipped).padStart(8)}  ${source}`)
}
