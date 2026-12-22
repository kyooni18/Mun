#!/usr/bin/env node
// Renders every row of table.mjs with Mün in headless Chromium and compares it with swiftui.json.
//
//   pnpm test:browser:swiftui [--filter <text>] [--images <folder>]
//
// Needs a build and no Mac. Prints matches, known differences and compile failures; see table.mjs for the rules.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { munPlugin } from "@mun-ui/vite"
import { createServer } from "vite"
import { CANVAS, openBrowser } from "./measure.mjs"
import { colors, rows, views } from "./table.mjs"

const option = name => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined
const filter = option("--filter") ?? ""
const images = option("--images") && resolve(option("--images"))
if (images) mkdirSync(images, { recursive: true })
const swiftui = JSON.parse(readFileSync(new URL("./swiftui.json", import.meta.url), "utf8"))

// Fonts and antialiasing differ between platforms; a wrong modifier is off by more than this.
const LENGTH = 2.5
const CHANNEL = 24
const PAINTED = 0.25

const channels = hex => hex.match(/../g).map(value => parseInt(value, 16))
const colourGap = (a, b) => Math.max(...channels(a).map((value, index) => Math.abs(value - channels(b)[index])))
const lengthGap = (a, b) => Math.max(...a.map((value, index) => Math.abs(value - b[index])))

function compare(expected, actual) {
  const found = {}
  if (lengthGap(expected.size, actual.size) > LENGTH) found.size = `${actual.size.join("x")}, SwiftUI ${expected.size.join("x")}`
  if (!expected.area !== !actual.area || expected.area && lengthGap(expected.area, actual.area) > LENGTH) found.area = `${actual.area ?? "nothing"}, SwiftUI ${expected.area ?? "nothing"}`
  if (expected.average && actual.average) {
    const point = expected.points.findIndex(([, , colour], index) => colourGap(colour, actual.points[index][2]) > CHANNEL)
    if (point >= 0) found.colour = `${actual.points[point][2]} at ${expected.points[point].slice(0, 2)}, SwiftUI ${expected.points[point][2]}`
    else if (colourGap(expected.average, actual.average) > CHANNEL) found.colour = `average ${actual.average}, SwiftUI ${expected.average}`
    else if (Math.abs(expected.painted - actual.painted) > Math.max(15, expected.painted * PAINTED)) found.colour = `paints ${actual.painted} square points, SwiftUI ${expected.painted}`
  }
  return found
}

// One virtual .mun file per snippet, so each goes through the Vite plugin as an app's file does.
const sources = new Map()
const source = body => {
  const url = `/case-${sources.size}.mun`
  sources.set(url, `struct Case: View {\n  var body: some View {\n    ${body}\n  }\n}\n\n${views}\nexport default Case()\n`)
  return url
}
const root = fileURLToPath(new URL(".", import.meta.url))
const server = await createServer({
  configFile: false,
  logLevel: "silent",
  root,
  plugins: [{ name: "cases", enforce: "pre", resolveId: id => sources.has(id) ? id : undefined, load: id => sources.get(id) }, munPlugin()],
  optimizeDeps: { noDiscovery: true },
  server: { port: 0, host: "127.0.0.1", ws: false },
})
await server.listen()
const { browser, context, measure } = await openBrowser()
let matches = 0
const known = [], rejected = [], problems = []
try {
  const page = await context.newPage()
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.show)

  const draw = async (url, { points, scheme = "light", name } = {}) => {
    await page.emulateMedia({ colorScheme: scheme })
    const size = await page.evaluate(url => window.show(url), url)
    return { size, ...await sample(points, name) }
  }
  const sample = async (points, name) => {
    const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: CANVAS, height: CANVAS } })
    if (images && name) writeFileSync(join(images, `${name}.png`), png)
    return measure(png, points)
  }
  const firstLine = error => String(error.message ?? error).split("\n")[0]

  for (const [index, [snippet, ...rest]] of rows.entries()) {
    if (!snippet.includes(filter)) continue
    const note = rest.find(entry => typeof entry === "string")
    const { only, appleFont, css, diagnostic } = rest.find(entry => typeof entry === "object") ?? {}
    if (appleFont && process.platform !== "darwin") continue
    const expected = swiftui.rows[snippet]
    if (!expected) { problems.push([snippet, "swiftui.json has no result for it: run pnpm snapshot:swiftui-rendering on a Mac"]); continue }

    let found = {}
    const url = source(snippet)
    const failure = await server.transformRequest(url).then(() => undefined, firstLine)
    if (expected.rejected) {
      const name = expected.rejected.match(/no member '(\w+)'/)?.[1] ?? ""
      if (!failure) found.compile = `accepted, but SwiftUI rejects it: ${expected.rejected}`
      else if (!failure.includes(`.${name}`) || diagnostic && !failure.includes(diagnostic)) found.message = failure
    } else if (failure) {
      found.compile = failure
      if (diagnostic && (!failure.includes(diagnostic) || !/\(3:\d+\)$/.test(failure))) found.message = failure
    } else {
      try { found = compare(expected, await draw(url, { points: expected.points, name: index })) }
      catch (error) {
        problems.push([snippet, `Render failed after successful compilation: ${firstLine(error)}`])
        continue
      }
    }
    if (css && !failure) {
      const [selector, property, expectedValue] = css
      const element = page.locator(selector).first()
      const actual = await element.count() ? await element.evaluate((node, property) => getComputedStyle(node).getPropertyValue(property), property) : "missing element"
      if (actual !== expectedValue) found.style = `${property}: ${actual}, expected ${expectedValue}`
    }
    if (only !== undefined) for (const aspect of ["size", "area", "colour"]) if (!only.split(" ").includes(aspect)) delete found[aspect]

    const aspects = Object.keys(found).join(" ")
    const listed = note?.replace(/^[^:]*: /, "") ?? ""
    const details = Object.entries(found).map(([aspect, text]) => `${aspect}: ${text}`).join("; ")
    if (aspects !== listed) problems.push([snippet, `table.mjs lists "${listed}" but "${aspects}" differs${details && `\n    ${details}`}`])
    else if (!aspects) matches++
    else (found.compile ? rejected : known).push([snippet, `${note.split(":")[0]}  ${details}`])
  }

  if (["Color.red", "colorMultiply", "preferredColorScheme"].some(name => name.includes(filter))) {
    // The same mounted effect should follow the browser's scheme. The outer
    // modifier then forces dark even when the browser is set to light.
    const snippet = "Color.white.frame(width: 40, height: 40).colorMultiply(.red)"
    const points = [[CANVAS / 2, CANVAS / 2]]
    const light = await draw(source(snippet), { points })
    await page.emulateMedia({ colorScheme: "dark" })
    const dark = await sample(points)
    const forced = await draw(source(`VStack { ${snippet} }.preferredColorScheme(.dark)`), { points })
    for (const [label, image, position] of [["light", light, 0], ["dark", dark, 1], ["forced dark", forced, 1]]) {
      const actual = image.points[0][2]
      const expected = swiftui.colors.red[position].slice(1)
      if (colourGap(actual, expected) <= 2) matches++
      else problems.push([snippet, `${label}: ${actual}, SwiftUI ${expected}`])
    }
  }

  for (const [position, scheme] of ["light", "dark"].entries()) {
    for (const name of colors) {
      if (!`Color.${name}`.includes(filter)) continue
      const expected = channels(swiftui.colors[name][position].slice(1))
      const premultiplied = expected.map((value, index) => index < 3 ? value * expected[3] / 255 : value)
      const [[, , actual]] = (await draw(source(`Color.${name}.frame(width: 40, height: 40)`), { points: [[CANVAS / 2, CANVAS / 2]], scheme })).points
      const same = channels(actual).every((value, index) => Math.abs(value - premultiplied[index]) <= 2)
      if (same) matches++
      else problems.push([`Color.${name}`, `${scheme}: ${actual} premultiplied, SwiftUI ${swiftui.colors[name][position]}`])
    }
  }
} finally {
  await browser.close()
  await server.close()
}

const print = (title, entries) => {
  if (entries.length) console.log(`\n${title}\n${entries.map(([snippet, text]) => `  ${snippet}\n    ${text}`).join("\n")}`)
}
print("Known differences", known)
print("Compile failures (known)", rejected)
print("New or fixed differences", problems)
console.log(`\n${matches} match ${swiftui.system}, ${known.length} known differences, ${rejected.length} compile failures, ${problems.length} problems`)
process.exitCode = problems.length ? 1 : 0
