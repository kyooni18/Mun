import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"

// Custom layouts measure and place real DOM boxes, which jsdom cannot do.
// The two `.mun` examples are compiled by the real compiler and mounted with
// the web, React and Vue renderers (and through SSR + web hydration).
const root = fileURLToPath(new URL("..", import.meta.url))
const core = join(root, "packages/core/dist/compat.js")

async function bundle() {
  const { transformMunSource } = await import(join(root, "packages/compiler/dist/index.js"))
  const directory = mkdtempSync(join(tmpdir(), "mun-custom-layout-"))
  for (const [file, exports] of [["RadialLayout.mun", "RadialLayout, RadialDemo"], ["FlowLayout.mun", "FlowLayout, FlowDemo"]]) {
    const source = readFileSync(join(root, "examples/custom-layout", file), "utf8")
    writeFileSync(join(directory, file.replace(".mun", ".ts")), `${transformMunSource(source, file)}\nexport { ${exports} }\n`)
  }
  writeFileSync(join(directory, "entry.ts"), `
import { defineLayout, Text, Button, VStack } from "@mun-ui/core/compat"
import { mount as mountWeb, renderToHTML } from ${JSON.stringify(join(root, "packages/web/dist/index.js"))}
import { mount as mountReact } from ${JSON.stringify(join(root, "packages/react/dist/index.js"))}
import { mount as mountVue } from ${JSON.stringify(join(root, "packages/vue/dist/index.js"))}
import { isLayoutAttached } from "@mun-ui/core/compat"
import { RadialLayout, RadialDemo } from "./RadialLayout.ts"
import { FlowLayout, FlowDemo } from "./FlowLayout.ts"

const params = new URLSearchParams(location.search)
const renderer = params.get("renderer") ?? "web"
const scene = params.get("scene") ?? "flow"
const target = document.getElementById("root")
const mounts = { web: mountWeb, react: mountReact, vue: mountVue }

const Broken = defineLayout("Broken", ({ mode = "throw" }) => ({
  sizeThatFits() { if (mode === "throw") throw new Error("boom"); return { width: NaN, height: 10 } },
  placeSubviews() {},
}))

const views = {
  flow: () => FlowDemo(),
  radial: () => RadialDemo(),
  broken: () => VStack(Broken({ mode: params.get("mode") ?? "throw" }, () => [Text("still here"), Text("and here")]), Text("sibling")),
  focus: () => FlowLayout({ spacing: 4 }, () => [Button("one", () => {}), Button("two", () => {}), Button("three", () => {})]),
}
const view = views[scene]
window.__isLayoutAttached = isLayoutAttached
if (params.get("hydrate") === "1") {
  // Server markup from the server renderer, then client hydration over it.
  target.innerHTML = renderToHTML(view())
  window.__serverSlots = [...target.querySelectorAll("[data-mun-layout-slot]")]
  window.__fallbackDisplay = getComputedStyle(target.querySelector('[data-mun="Layout"]')).display
}
window.__unmount = mounts[renderer](view(), target, params.get("hydrate") === "1" ? { hydrate: true } : {})
// Read in the same task as mount: the first paint must already be the measured arrangement.
const first = target.querySelector('[data-mun="Layout"] > [data-mun-layout-slot]')
window.__placedBeforePaint = first ? getComputedStyle(first).position === "absolute" : null
`)
  const { build } = await importEsbuild()
  const result = await build({
    entryPoints: [join(directory, "entry.ts")],
    bundle: true,
    format: "iife",
    write: false,
    logLevel: "silent",
    alias: { "@mun-ui/core/compat": core },
    define: { "process.env.NODE_ENV": '"production"' },
    nodePaths: [join(root, "node_modules")],
  })
  rmSync(directory, { recursive: true, force: true })
  return result.outputFiles[0].text
}

// esbuild is a vite dependency and is not hoisted to the workspace root.
async function importEsbuild() {
  try { return await import("esbuild") } catch {
    const fromVite = createRequire(createRequire(join(root, "package.json")).resolve("vite/package.json"))
    return import(pathToFileURL(fromVite.resolve("esbuild")).href)
  }
}

let scriptPromise
async function openPage(query, ready = '[data-mun="Layout"]') {
  scriptPromise ??= bundle()
  const script = await scriptPromise
  const { chromium } = await import("@playwright/test")
  const server = createServer((request, response) => {
    if (request.url === "/bundle.js") response.end(script)
    else response.end('<!doctype html><body style="margin:0;font:16px/1.2 sans-serif"><div id="root"></div><script src="/bundle.js"></script></body>')
  }).listen(0)
  const browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
  const page = await browser.newPage({ viewport: { width: 800, height: 700 } })
  const errors = []
  const consoleErrors = []
  page.on("pageerror", error => errors.push(error))
  page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()) })
  const close = async () => { await browser.close(); server.close() }
  try {
    await page.goto(`http://localhost:${server.address().port}/?${query}`)
    await page.waitForSelector(ready)
    await settle(page)
    return { page, errors, consoleErrors, close }
  } catch (error) {
    await close()
    throw error
  }
}

function settle(page) {
  return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

/** Container and slot boxes relative to the container's content origin. */
function snapshot(page) {
  return page.evaluate(() => {
    const container = document.querySelector('[data-mun="Layout"]')
    const box = container.getBoundingClientRect()
    const slots = [...container.querySelectorAll(":scope > [data-mun-layout-slot]")]
    return {
      width: box.width,
      height: box.height,
      size: container.getAttribute("data-mun-layout-size"),
      error: container.getAttribute("data-mun-layout-error"),
      slots: slots.map(slot => {
        const rect = slot.getBoundingClientRect()
        return { text: slot.textContent, x: rect.left - box.left, y: rect.top - box.top, width: rect.width, height: rect.height }
      }),
    }
  })
}

/** The FlowLayout algorithm from examples/custom-layout/FlowLayout.mun, over the measured slot sizes. */
function expectedFlow(state, spacing) {
  let x = 0, y = 0, rowHeight = 0, width = 0
  const points = state.slots.map(slot => {
    if (x > 0 && x + slot.width > state.width) { x = 0; y += rowHeight + spacing; rowHeight = 0 }
    const point = { x, y }
    x += slot.width + spacing
    rowHeight = Math.max(rowHeight, slot.height)
    width = Math.max(width, x - spacing)
    return point
  })
  const originX = (state.width - width) / 2
  return { width, height: y + rowHeight, points: points.map(point => ({ x: originX + point.x, y: point.y })) }
}

function assertFlow(state, spacing = 6) {
  const expected = expectedFlow(state, spacing)
  assert.equal(state.error, null)
  assert.ok(Math.abs(state.height - expected.height) < 0.5, `container height ${state.height} != layout height ${expected.height}`)
  const [sizeWidth, sizeHeight] = state.size.split("x").map(Number)
  assert.ok(Math.abs(sizeWidth - expected.width) < 0.5 && Math.abs(sizeHeight - expected.height) < 0.5, `reported size ${state.size}`)
  state.slots.forEach((slot, index) => {
    assert.ok(Math.abs(slot.x - expected.points[index].x) < 0.5 && Math.abs(slot.y - expected.points[index].y) < 0.5,
      `slot ${index} (${slot.text}) at ${slot.x},${slot.y}, expected ${expected.points[index].x},${expected.points[index].y}`)
  })
  return expected
}

for (const renderer of ["web", "react", "vue"]) {
  test(`${renderer}: FlowLayout wraps, resizes and follows added children`, async () => {
    const { page, errors, consoleErrors, close } = await openPage(`renderer=${renderer}&scene=flow`)
    try {
      if (renderer === "web") assert.equal(await page.evaluate(() => window.__placedBeforePaint), true, "the measured arrangement must be in place before first paint")
      const wide = assertFlow(await snapshot(page))
      assert.equal((await snapshot(page)).slots.length, 9)
      await page.setViewportSize({ width: 300, height: 700 })
      await page.waitForFunction(width => document.querySelector('[data-mun="Layout"]').getBoundingClientRect().width === width, 300)
      await settle(page)
      const narrow = assertFlow(await snapshot(page))
      assert.ok(narrow.height > wide.height, "a narrower proposal must wrap onto more rows")
      await page.getByRole("button", { name: "Add tag" }).click()
      await page.waitForFunction(() => document.querySelectorAll("[data-mun-layout-slot]").length === 10)
      await settle(page)
      const added = await snapshot(page)
      assertFlow(added)
      assert.equal(added.slots.at(-1).text, "Tag 10")
      assert.deepEqual(errors, [])
      assert.deepEqual(consoleErrors, [])
    } finally {
      await close()
    }
  })

  test(`${renderer}: RadialLayout places children on the circle and relayouts on removal`, async () => {
    const { page, errors, consoleErrors, close } = await openPage(`renderer=${renderer}&scene=radial`)
    try {
      const check = async count => {
        const state = await snapshot(page)
        assert.equal(state.slots.length, count)
        const largest = Math.max(...state.slots.flatMap(slot => [slot.width, slot.height]))
        const side = 90 * 2 + largest
        assert.ok(Math.abs(state.height - side) < 0.5, `container height ${state.height}, expected ${side}`)
        state.slots.forEach((slot, index) => {
          const angle = (Math.PI * 2 / count) * index - Math.PI / 2
          const cx = slot.x + slot.width / 2
          const cy = slot.y + slot.height / 2
          assert.ok(Math.abs(cx - (state.width / 2 + Math.cos(angle) * 90)) < 0.5 && Math.abs(cy - (side / 2 + Math.sin(angle) * 90)) < 0.5,
            `slot ${index} center ${cx},${cy}`)
        })
      }
      await check(12)
      await page.getByRole("button", { name: "Remove last" }).click()
      await page.waitForFunction(() => document.querySelectorAll("[data-mun-layout-slot]").length === 11)
      await settle(page)
      await check(11)
      assert.deepEqual(errors, [])
      assert.deepEqual(consoleErrors, [])
    } finally {
      await close()
    }
  })
}

test("web: server-rendered fallback hydrates in place and then lays out", async () => {
  const { page, errors, consoleErrors, close } = await openPage("renderer=web&scene=flow&hydrate=1")
  try {
    assert.equal(await page.evaluate(() => window.__fallbackDisplay), "flex", "server markup shows the CSS fallback arrangement")
    assert.equal(await page.evaluate(() => {
      const slots = [...document.querySelectorAll("[data-mun-layout-slot]")]
      return slots.length === window.__serverSlots.length && slots.every((slot, index) => slot === window.__serverSlots[index])
    }), true, "hydration must adopt the server slots, not replace them")
    assert.equal(await page.evaluate(() => window.__placedBeforePaint), true)
    assertFlow(await snapshot(page))
    await page.getByRole("button", { name: "Add tag" }).click()
    await page.waitForFunction(() => document.querySelectorAll("[data-mun-layout-slot]").length === 10)
    await settle(page)
    assertFlow(await snapshot(page))
    assert.deepEqual(errors, [])
    assert.deepEqual(consoleErrors, [])
  } finally {
    await close()
  }
})

test("web: placement keeps focus and DOM order, and unmount disconnects the engine", async () => {
  const { page, errors, close } = await openPage("renderer=web&scene=focus")
  try {
    await page.getByRole("button", { name: "two" }).focus()
    const handle = await page.evaluateHandle(() => document.activeElement)
    await page.setViewportSize({ width: 120, height: 700 })
    await page.waitForFunction(() => document.querySelector('[data-mun="Layout"]').getBoundingClientRect().width === 120)
    await settle(page)
    const state = await snapshot(page)
    assert.ok(new Set(state.slots.map(slot => slot.y)).size > 1, "the narrow container must wrap")
    assert.equal(await page.evaluate(element => document.activeElement === element && element.isConnected, handle), true, "relayout must not move or recreate the focused child")
    await page.keyboard.press("Tab")
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "three", "tab order follows source order")
    const container = await page.evaluateHandle(() => document.querySelector('[data-mun="Layout"]'))
    assert.equal(await page.evaluate(element => window.__isLayoutAttached(element), container), true)
    await page.evaluate(() => window.__unmount())
    await page.evaluate(() => new Promise(resolve => queueMicrotask(resolve)))
    assert.equal(await page.evaluate(element => window.__isLayoutAttached(element), container), false, "unmount must dispose observers")
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
})

for (const mode of ["throw", "nan"]) {
  test(`web: a layout that ${mode === "throw" ? "throws" : "returns NaN"} falls back without breaking the screen`, async () => {
    const { page, errors, consoleErrors, close } = await openPage(`renderer=web&scene=broken&mode=${mode}`)
    try {
      const state = await snapshot(page)
      assert.ok(state.error && state.error.length > 0, "the container is marked with the error")
      assert.equal(state.slots.length, 2)
      assert.ok(state.slots.every(slot => slot.width > 0 && slot.height > 0), "children stay visible in the fallback arrangement")
      assert.ok(await page.getByText("sibling").isVisible())
      assert.deepEqual(errors, [])
      assert.equal(consoleErrors.length, 1, "the failure is reported once")
    } finally {
      await close()
    }
  })
}
