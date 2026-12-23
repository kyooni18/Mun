#!/usr/bin/env node
// Writes swiftui.json: what SwiftUI on this Mac makes of every row of table.mjs.
//
//   pnpm snapshot:swiftui-rendering [--images <folder>]
//
// Run it only after changing the table or to move to a newer macOS; pnpm test:browser:swiftui reads the result.
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { colors, rows, views } from "./table.mjs"
import { openBrowser } from "./measure.mjs"

if (process.platform !== "darwin") {
  console.error("Recording SwiftUI's rendering needs macOS with Swift.")
  process.exit(2)
}

const snippets = rows.map(([snippet]) => snippet)
const swiftSnippets = rows.map(([snippet, ...options]) => options.find(option => typeof option === "object")?.swift ?? snippet)
if (new Set(snippets).size !== snippets.length) throw new Error("table.mjs has the same snippet twice")
const template = readFileSync(new URL("./render.swift", import.meta.url), "utf8")
const program = kept => template
  .replace("/*ROWS*/", () => kept.map(index => `@MainActor @ViewBuilder func row${index}() -> some View { ${swiftSnippets[index]} }`).join("\n") + `\n${views}`)
  .replace("/*CALLS*/", () => [
    ...kept.map(index => `rows.append(render(${index}, row${index}(), to: folder))`),
    ...colors.map(name => `colors["${name}"] = [hex(.${name}, .light), hex(.${name}, .dark)]`),
  ].join("\n  "))

const work = mkdtempSync(join(tmpdir(), "mun-swiftui-"))
const flag = process.argv.indexOf("--images")
const images = flag > 0 ? resolve(process.argv[flag + 1]) : work
mkdirSync(images, { recursive: true })
const { browser, measure } = await openBrowser()
try {
  // A snippet that Swift rejects is a result too: Mün must reject it as well.
  const file = join(work, "render.swift")
  const everything = snippets.map((_, index) => index)
  writeFileSync(file, program(everything))
  const firstLine = template.slice(0, template.indexOf("/*ROWS*/")).split("\n").length
  const rejected = new Map()
  for (const [, line, message] of spawnSync("swiftc", ["-typecheck", file], { encoding: "utf8" }).stderr.matchAll(/render\.swift:(\d+):\d+: error: (.*)/g)) {
    const index = Number(line) - firstLine
    if (!(index in snippets)) throw new Error(`render.swift:${line}: ${message}`)
    if (!rejected.has(index)) rejected.set(index, message)
  }
  const kept = everything.filter(index => !rejected.has(index))
  writeFileSync(file, program(kept))
  execFileSync("swiftc", [file, "-o", join(work, "render")], { stdio: ["ignore", "ignore", "inherit"] })
  const output = JSON.parse(execFileSync(join(work, "render"), [images], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }))

  const results = {}
  for (const [index, message] of rejected) results[snippets[index]] = { rejected: message }
  for (const { index, size } of output.rows) {
    results[snippets[index]] = { size: size.map(value => Math.round(value * 10) / 10), ...await measure(readFileSync(join(images, `${index}.png`))) }
  }
  const lines = entries => entries.map(([key, value]) => `    ${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(",\n")
  const system = `macOS ${execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).trim()}`
  writeFileSync(new URL("./swiftui.json", import.meta.url), `{
  "system": ${JSON.stringify(system)},
  "colors": {
${lines(colors.map(name => [name, output.colors[name]]))}
  },
  "rows": {
${lines(snippets.map(snippet => [snippet, results[snippet]]))}
  }
}
`)
  console.log(`${system}: recorded ${kept.length} snippets and ${colors.length} colours`)
  for (const [index, message] of rejected) console.log(`SwiftUI rejects ${snippets[index]}\n  ${message}`)
} finally {
  await browser.close()
  rmSync(work, { recursive: true, force: true })
}
