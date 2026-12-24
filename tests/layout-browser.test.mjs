import assert from "node:assert/strict"
import { createServer } from "node:http"
import test from "node:test"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"

// Real layout is required: lazy ranges, row measurement, scroll anchoring and
// GeometryReader frames all read live geometry, which jsdom does not provide.
const entry = `
import { LazyVStack, ScrollView, Text, State } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const tick = State(0)
const rows = Array.from({ length: 5000 }, (_, index) => ({ index, height: 30 + (index % 7) * 6 }))
mount(ScrollView(LazyVStack({ estimatedItemSize: 40, overscan: 3, spacing: 0 },
  ...rows.map(row => Text(\`row \${row.index} \${tick.value}\`).frame({ height: row.height })),
)).style({ height: "400px" }), document.getElementById("root"))
window.__tick = tick
`

const viewEntry = `
import { LazyVStack, ScrollView, Text, VStack, defineView, initializer } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
window.__bodies = { sidebar: 0 }
const Sidebar = defineView("Sidebar", { initializers: [initializer("Sidebar()", args => args.length === 0)], body: () => { window.__bodies.sidebar += 1; return VStack(Text("nav")) } })
const rows = Array.from({ length: 5000 }, (_, index) => index)
const List = defineView("List", { initializers: [initializer("List()", args => args.length === 0)], body: () =>
  ScrollView(LazyVStack({ estimatedItemSize: 40, overscan: 3, spacing: 0 }, ...rows.map(index => Text(\`row \${index}\`).frame({ height: 40 })))).style({ height: "400px" }) })
mount(VStack(Sidebar(), List()), document.getElementById("root"))
`

const geometryEntry = `
import { GeometryReader, Text, VStack, defineView, initializer } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
window.__bodies = { sidebar: 0 }
const Sidebar = defineView("Sidebar", { initializers: [initializer("Sidebar()", args => args.length === 0)], body: () => { window.__bodies.sidebar += 1; return VStack(Text("nav")) } })
const Measured = defineView("Measured", { initializers: [initializer("Measured()", args => args.length === 0)], body: () =>
  GeometryReader(geometry => Text(\`width \${Math.round(geometry.size.width)}\`)) })
mount(VStack(Sidebar(), Measured()), document.getElementById("root"))
`

async function openPage(source, ready = "[data-mun-lazy-item]", engine = "chromium") {
  const { build } = await importEsbuild()
  const playwright = await import("@playwright/test")
  const bundle = await build({ stdin: { contents: source, resolveDir: process.cwd(), loader: "js" }, bundle: true, format: "iife", write: false, logLevel: "silent" })
  const script = bundle.outputFiles[0].text
  // Launch first: a missing browser throws here, and an open server would keep the process alive.
  const browser = await playwright[engine].launch({ headless: true, ...(engine === "chromium" && process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
  const server = createServer((request, response) => {
    if (request.url === "/bundle.js") response.end(script)
    else response.end('<!doctype html><body style="margin:0"><div id="root"></div><script src="/bundle.js"></script></body>')
  }).listen(0)
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
  const errors = []
  page.on("pageerror", error => errors.push(error))
  const close = async () => { await browser.close(); server.close() }
  try {
    await page.goto(`http://localhost:${server.address().port}/`)
    await page.waitForSelector(ready)
    return { page, errors, close }
  } catch (error) {
    await close()
    throw error
  }
}

async function scrollSteps(page, steps) {
  for (let step = 0; step < steps; step += 1) {
    await page.evaluate(() => { document.querySelector('[data-mun="ScrollView"]').scrollTop += 400 })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }
  await page.waitForTimeout(100)
}

function visibleRows(page) {
  return page.evaluate(() => {
    const scroller = document.querySelector('[data-mun="ScrollView"]')
    const viewport = scroller.getBoundingClientRect()
    return [...document.querySelectorAll("[data-mun-lazy-item]")]
      .filter(item => { const box = item.getBoundingClientRect(); return box.bottom > viewport.top && box.top < viewport.bottom })
      .map(item => ({ slot: Number(item.dataset.munLazyIndex), row: Number(item.textContent.split(" ")[1]) }))
  })
}

test("lazy stacks keep the scrolled window materialized in a real browser", async () => {
  const { page, errors, close } = await openPage(entry)
  try {
    await scrollSteps(page, 40)
    const scrollTop = await page.evaluate(() => document.querySelector('[data-mun="ScrollView"]').scrollTop)
    const rows = await visibleRows(page)
    assert.ok(rows.length > 0, "the scrolled viewport must show rows")
    // Rows average 48px, so 16000px lands near row 333.
    assert.ok(Math.abs(rows[0].row - scrollTop / 48) < 20, `row ${rows[0].row} does not match scrollTop ${scrollTop}`)
    for (const row of rows) assert.equal(row.slot, row.row, "a reused row wrapper must report the slot it renders")
    await page.evaluate(() => { window.__tick.value += 1 })
    await page.waitForTimeout(100)
    assert.equal((await visibleRows(page))[0].row, rows[0].row, "a state update must not move the window")
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
})

test("a lazy stack inside a View scrolls without re-rendering unrelated Views", async () => {
  const { page, errors, close } = await openPage(viewEntry)
  try {
    const before = await page.evaluate(() => window.__bodies.sidebar)
    await scrollSteps(page, 40)
    const rows = await visibleRows(page)
    assert.ok(rows.length > 0 && Math.abs(rows[0].row - 400) <= 2, `expected row ~400, got ${rows[0]?.row}`)
    assert.equal(await page.evaluate(() => window.__bodies.sidebar), before, "scrolling must not re-run sibling View bodies")
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
})

test("a GeometryReader re-renders on resize without re-running unrelated Views", async () => {
  const { page, errors, close } = await openPage(geometryEntry, '[data-mun="GeometryReader"]')
  try {
    await page.waitForFunction(() => document.body.textContent.includes("width 800"))
    const before = await page.evaluate(() => window.__bodies.sidebar)
    await page.setViewportSize({ width: 640, height: 600 })
    await page.waitForFunction(() => document.body.textContent.includes("width 640"))
    assert.equal(await page.evaluate(() => window.__bodies.sidebar), before, "a geometry change must not re-run sibling View bodies")
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
})

const proposedLayoutEntry = `
import { HStack, VStack, Spacer, Text, ZStack } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
document.querySelector('#root').style.width = '400px'
mount(VStack({ alignment: 'leading', spacing: 10 },
  HStack(Text('A'), Text('B')),
  HStack(Text('A'), Spacer(), Text('B')),
  VStack(Text('a wrapping sentence with several words and another sentence')).frame({ width: 100 }),
  Text('fill').frame({ maxWidth: 'infinity' }),
  ZStack(Text('Layer A'), Text('Longer Layer B')),
), document.querySelector('#root'))
`

test("Stack and Text negotiate width and height in the browser", async () => {
  const { page, errors, close } = await openPage(proposedLayoutEntry, '[data-mun="HStack"]')
  try {
    const geometry = await page.evaluate(() => {
      const stacks = [...document.querySelectorAll('[data-mun="HStack"]')]
      const wrappedText = [...document.querySelectorAll('span')].find(el => el.textContent.startsWith('a wrapping sentence'))
      const fillText = [...document.querySelectorAll('span')].find(el => el.textContent === 'fill')
      const zstack = document.querySelector('[data-mun="ZStack"]')
      const layers = [...zstack.querySelectorAll('span')].map(node => node.getBoundingClientRect())
      return {
        layersOverlap: layers.length === 2 && Math.abs(layers[0].top - layers[1].top) < 1,
        zstackWidth: zstack.getBoundingClientRect().width,
        hug: stacks[0].getBoundingClientRect().width,
        fill: stacks[1].getBoundingClientRect().width,
        wrappedHeight: wrappedText.getBoundingClientRect().height,
        frameWidth: fillText.parentElement.getBoundingClientRect().width,
      }
    })
    assert.ok(geometry.hug < 100, `intrinsic HStack should hug its content: ${JSON.stringify(geometry)}`)
    assert.equal(geometry.fill, 400, `HStack with Spacer should accept the offered width: ${JSON.stringify(geometry)}`)
    assert.ok(geometry.wrappedHeight > 20, `Text should wrap inside a narrow proposal: ${JSON.stringify(geometry)}`)
    assert.equal(geometry.frameWidth, 400, `maxWidth infinity should fill: ${JSON.stringify(geometry)}`)
    assert.equal(geometry.layersOverlap, true, `ZStack layers should overlay: ${JSON.stringify(geometry)}`)
    assert.ok(geometry.zstackWidth < 300 && geometry.zstackWidth > 20, `ZStack should hug its widest layer: ${JSON.stringify(geometry)}`)
    assert.deepEqual(errors, [])
  } finally { await close() }
})

const textTransitionEntry = `
import { Animation, ContentTransition, State, Text, VStack, defineView, initializer, namedArguments } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const root = document.querySelector('#root')
root.style.cssText = 'display:flex;justify-content:center;align-items:center;height:100vh;font:28px/34px system-ui'
const Demo = defineView("Demo", {
  initializers: [initializer("Demo()", args => args.length === 0)],
  state: () => ({ label: window.__label = State("Play") }),
  body: ({ label }) => VStack(namedArguments({ spacing: 12 }), () => [
    Text(label.value).contentTransition(ContentTransition.numericText()).animation(Animation.easeOut(0.3), label.value),
    Text("·"),
  ]).animation(Animation.easeOut(0.3), label.value),
})
mount(Demo(), root)
`

const colorTransitionEntry = `
import { Animation, ContentTransition, State, Text, VStack, defineView, initializer, withAnimation } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const Demo = defineView("Demo", {
  initializers: [initializer("Demo()", args => args.length === 0)],
  state: () => ({ count: window.__count = State(1), on: window.__on = State(false) }),
  body: ({ count, on }) => {
    const color = on.value ? "rgb(255, 0, 0)" : "rgb(0, 0, 255)"
    return VStack(
      Text("control").foregroundStyle(color).className("control"),
      Text(String(count.value)).contentTransition(ContentTransition.numericText()).foregroundStyle(color).className("own"),
      VStack(Text(String(count.value)).contentTransition(ContentTransition.numericText()).className("inherited")).foregroundStyle(color),
    )
  },
})
mount(Demo(), document.querySelector("#root"))
window.__animate = change => withAnimation(Animation.linear(0.6), change)
`

test("a text content transition follows a foreground color that animates, set on the Text or inherited", async () => {
  const { page, errors, close } = await openPage(colorTransitionEntry, ".own")
  try {
    await page.waitForTimeout(300)
    const samples = await page.evaluate(async () => {
      const color = element => getComputedStyle(element).color
      const samples = []
      window.__animate(() => { window.__count.value = 2 })
      const start = performance.now()
      let recolored = false
      while (performance.now() - start < 550) {
        await new Promise(requestAnimationFrame)
        await new Promise(resolve => { const channel = new MessageChannel(); channel.port1.onmessage = resolve; channel.port2.postMessage(0) })
        // The color starts to change while the text is already rolling.
        if (!recolored && performance.now() - start > 150) { recolored = true; window.__animate(() => { window.__on.value = true }) }
        const layers = [...document.querySelectorAll("[data-mun-text-transition-layer]")]
        if (layers.length === 2) samples.push([color(document.querySelector(".control")), ...layers.map(color)])
      }
      return samples
    })
    assert.ok(new Set(samples.map(sample => sample[0])).size > 3, `the color must animate during the roll: ${JSON.stringify(samples)}`)
    for (const [control, ...layers] of samples) assert.deepEqual(layers, [control, control])
    assert.deepEqual(errors, [])
  } finally { await close() }
})

test("a text content transition stays on its moving host and survives a re-trigger", async () => {
  const { page, errors, close } = await openPage(textTransitionEntry, '[data-mun="VStack"]')
  try {
    await page.waitForTimeout(300)
    const frames = await page.evaluate(() => new Promise(resolve => {
      const host = [...document.querySelectorAll("#root span")].find(span => span.textContent === "Play")
      const frames = []
      const sample = () => {
        const overlay = document.querySelector("[data-mun-text-transition-layer]")
        const box = host.getBoundingClientRect()
        const layer = overlay?.getBoundingClientRect()
        frames.push({
          host: box.left,
          dx: layer ? layer.left - box.left : null,
          dy: layer ? layer.top - box.top : null,
          concealed: host.style.getPropertyValue("-webkit-text-fill-color") === "transparent",
          overlayVisible: overlay ? getComputedStyle(overlay).color !== "rgba(0, 0, 0, 0)" : false,
        })
      }
      // Sample after the engine has painted each frame.
      const loop = () => requestAnimationFrame(() => { const channel = new MessageChannel(); channel.port1.onmessage = sample; channel.port2.postMessage(0); if (frames.length < 50) loop() })
      loop()
      window.__label.value = "Pause"
      setTimeout(() => { window.__label.value = "Play" }, 120)
      setTimeout(() => resolve({ frames, color: getComputedStyle(host).color, inline: host.style.getPropertyValue("-webkit-text-fill-color"), overlays: document.querySelectorAll("[data-mun-text-transition-layer]").length }), 900)
    }))
    const layered = frames.frames.filter(frame => frame.dx !== null)
    assert.ok(layered.length >= 5, `the transition must draw an overlay: ${JSON.stringify(frames.frames)}`)
    const hostTravel = Math.max(...layered.map(frame => frame.host)) - Math.min(...layered.map(frame => frame.host))
    assert.ok(hostTravel > 2, `the host must move while the text changes: ${hostTravel}`)
    for (const frame of layered) assert.ok(Math.abs(frame.dx) < 0.5 && Math.abs(frame.dy) < 0.5, `the overlay must sit on the host every frame: ${JSON.stringify(frame)}`)
    const hidden = frames.frames.filter(frame => frame.concealed && !frame.overlayVisible)
    assert.deepEqual(hidden, [], "the text must never be concealed without a visible overlay")
    assert.equal(frames.overlays, 0)
    assert.equal(frames.inline, "", "the original inline fill must be restored")
    assert.equal(frames.color, "rgb(0, 0, 0)")
    assert.deepEqual(errors, [])
  } finally { await close() }
})

const matchedGeometryEntry = `
import { Namespace, State, Text, VStack, defineView, initializer, namedArguments } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const hero = new Namespace("hero")
const Demo = defineView("Demo", {
  initializers: [initializer("Demo()", args => args.length === 0)],
  state: () => ({ open: window.__open = State(false) }),
  body: ({ open }) => open.value
    ? VStack(Text("detail").frame(namedArguments({ width: 400, height: 300 })).matchedGeometryEffect("card", hero).keyed("detail"))
    : VStack(Text("row").frame(namedArguments({ width: 100, height: 40 })).matchedGeometryEffect("card", hero).keyed("row")),
})
mount(Demo(), document.getElementById("root"))
`

test("matchedGeometryEffect grows a replacing View uniformly from the departed frame and crossfades", async () => {
  const { page, errors, close } = await openPage(matchedGeometryEntry, "[data-mun-matched-geometry]")
  try {
    await page.waitForTimeout(100)
    const result = await page.evaluate(() => new Promise(resolve => {
      const departed = document.querySelector("[data-mun-matched-geometry]")
      const before = departed.getBoundingClientRect()
      window.__open.value = true
      const frames = []
      const sample = () => {
        const box = document.querySelector("[data-mun-matched-geometry]").getBoundingClientRect()
        frames.push({ left: box.left, top: box.top, width: box.width, height: box.height, ghosts: document.querySelectorAll("[data-mun-matched-ghost]").length })
        if (frames.length < 90) requestAnimationFrame(sample)
        else resolve({ replaced: !departed.isConnected, before: { left: before.left, top: before.top, width: before.width, height: before.height }, frames })
      }
      requestAnimationFrame(sample)
    }))
    const first = result.frames[0]
    const last = result.frames.at(-1)
    assert.ok(result.replaced, "the detail must be a new element so the crossfade runs")
    assert.ok(Math.abs(first.left - result.before.left) < 8 && Math.abs(first.top - result.before.top) < 8 && Math.abs(first.height - result.before.height) < 12,
      `the first frame must start on the departed row: ${JSON.stringify({ before: result.before, first })}`)
    assert.ok(Math.abs(first.width / first.height - 400 / 300) < 0.05, `the arriving View must scale uniformly: ${JSON.stringify(first)}`)
    assert.ok(result.frames.slice(0, 3).some(frame => frame.ghosts === 1), "a copy of the departed View must crossfade")
    assert.equal(last.ghosts, 0, "the crossfade copy must be removed")
    assert.ok(Math.abs(last.width - 400) < 1 && Math.abs(last.height - 300) < 1, `the View must settle at its own frame: ${JSON.stringify(last)}`)
    assert.deepEqual(errors, [])
  } finally { await close() }
})

const matchedReturnEntry = `
import { Element, Namespace, State, Text, VStack, defineView, initializer, namedArguments } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { afterNextCommit } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/commit-hooks.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const hero = new Namespace("hero")
window.__afterNextCommit = afterNextCommit
const Demo = defineView("Demo", {
  initializers: [initializer("Demo()", args => args.length === 0)],
  state: () => ({ open: window.__open = State(true) }),
  body: ({ open }) => open.value
    ? VStack(Text("detail").frame(namedArguments({ width: 400, height: 300 })).matchedGeometryEffect("card", hero).keyed("detail"))
    : VStack(Text("spacer").frame(namedArguments({ height: 2400 })), Element("p", {}, () => [Element("a", { href: "#row" }, () => [Text("row")]).matchedGeometryEffect("card", hero).keyed("row")])),
})
mount(Demo(), document.getElementById("root"))
`

test("matchedGeometryEffect returns to an inline row on screen when scroll is restored in the same commit", async () => {
  const { page, errors, close } = await openPage(matchedReturnEntry, "[data-mun-matched-geometry]")
  try {
    await page.waitForTimeout(100)
    const result = await page.evaluate(() => new Promise(resolve => {
      const departed = document.querySelector("[data-mun-matched-geometry]").getBoundingClientRect()
      // As the router does on back navigation: restore the list's scroll
      // after the DOM commit, before matched geometry measures.
      window.__afterNextCommit(() => window.scrollTo(0, 99999))
      window.__open.value = false
      const frames = []
      const sample = () => {
        const element = document.querySelector("[data-mun-matched-geometry]")
        const box = element.getBoundingClientRect()
        frames.push({ top: box.top, height: box.height, tag: element.tagName, display: element.style.display })
        if (frames.length < 90) requestAnimationFrame(sample)
        else resolve({ departed: { top: departed.top, height: departed.height }, scrollY, innerHeight, frames })
      }
      requestAnimationFrame(sample)
    }))
    const first = result.frames[0]
    const last = result.frames.at(-1)
    assert.equal(first.tag, "A")
    assert.ok(result.scrollY > 1500, `the commit hook must scroll: ${result.scrollY}`)
    assert.ok(Math.abs(first.top - result.departed.top) < 12 && first.height > 100,
      `the row must start where the departed View was on screen: ${JSON.stringify({ departed: result.departed, first })}`)
    assert.ok(last.height < 40 && last.top > 100 && last.top < result.innerHeight, `the row must settle on screen at its own frame: ${JSON.stringify(last)}`)
    assert.equal(last.display, "", "the temporary inline-block must be removed")
    assert.deepEqual(errors, [])
  } finally { await close() }
})

// esbuild is a vite dependency and is not hoisted to the workspace root.
async function importEsbuild() {
  try { return await import("esbuild") } catch {
    const fromVite = createRequire(createRequire(new URL("../package.json", import.meta.url)).resolve("vite/package.json"))
    return import(pathToFileURL(fromVite.resolve("esbuild")).href)
  }
}

test("rolling clock hands off individual places and reveals the live text on pagehide", async () => {
  const source = `
    import { Animation, ContentTransition } from "${fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url))}"
    import { playWebTextContentTransition } from "${fileURLToPath(new URL("../packages/web/dist/content-transition.js", import.meta.url))}"
    const clock = document.querySelector("#root")
    clock.style.cssText = "font: 50px/1.05 ui-serif; font-variant-numeric: tabular-nums; width: fit-content"
    clock.textContent = "12:58"
    window.roll = to => {
      const from = clock.textContent, box = clock.getBoundingClientRect()
      clock.textContent = to
      return playWebTextContentTransition(clock, from, to, ContentTransition.numericText(), Animation.linear(1), box)
    }
  `
  const { page, errors, close } = await openPage(source, "#root")
  try {
    const result = await page.evaluate(() => {
      window.roll("12:59")
      window.roll("1:00")
      const layer = document.querySelector("[data-mun-text-transition-layer]")
      const colon = layer.querySelector('[data-mun-text-place="steady"]')
      const incoming = layer.querySelector('[data-mun-text-place="in"]')
      const upward = new DOMMatrix(getComputedStyle(incoming).transform).m42 > 0
      const visible = getComputedStyle(colon).opacity
      const blur = getComputedStyle(incoming).filter
      const shaped = incoming.textContent
      window.roll("1:01")
      const steady = [...document.querySelectorAll('[data-mun-text-place="steady"]')]
      const sharp = steady.filter(place => getComputedStyle(place).filter === "none" && getComputedStyle(place).opacity === "1").length
      window.dispatchEvent(new PageTransitionEvent("pagehide"))
      return { visible, upward, blur, shaped, sharp, layers: document.querySelectorAll("[data-mun-text-transition-layer]").length,
        color: document.querySelector("#root").style.color }
    })
    assert.deepEqual(result, { visible: "1", upward: true, blur: "blur(5.25px)", shaped: "1:00", sharp: 3, layers: 0, color: "" })
    assert.deepEqual(errors, [])
  } finally { await close() }
})

// WebKit shapes each inline element on its own. Splitting the row into spans
// made New York draw a lone colon low; the rolling colon must match the live one.
test("rolling clock keeps the colon where the live text draws it in WebKit", async () => {
  const source = `
    import { Animation, ContentTransition } from "${fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url))}"
    import { playWebTextContentTransition } from "${fileURLToPath(new URL("../packages/web/dist/content-transition.js", import.meta.url))}"
    const clock = document.querySelector("#root")
    clock.style.cssText = "position:absolute;left:40px;top:40px;font:300 50.7px/1.05 ui-serif;letter-spacing:-0.01em;font-variant-numeric:tabular-nums;width:fit-content"
    clock.textContent = "1:20"
    window.roll = to => {
      const from = clock.textContent, box = clock.getBoundingClientRect()
      clock.textContent = to
      return playWebTextContentTransition(clock, from, to, ContentTransition.numericText(), Animation.linear(5), box)
    }
  `
  const { page, errors, close } = await openPage(source, "#root", "webkit")
  try {
    const rect = await page.evaluate(() => {
      const node = document.querySelector("#root").firstChild
      const range = document.createRange()
      range.setStart(node, 1); range.setEnd(node, 2)
      const box = range.getBoundingClientRect()
      return { x: Math.floor(box.left), y: 30, width: Math.ceil(box.width), height: 90 }
    })
    const settled = await page.screenshot({ clip: rect })
    await page.evaluate(() => window.roll("1:21"))
    await page.waitForTimeout(400)
    assert.equal(await page.evaluate(() => document.querySelectorAll("[data-mun-text-transition-layer]").length), 1)
    const rolling = await page.screenshot({ clip: rect })
    assert.ok(settled.equals(rolling), "the rolling colon is drawn where the live colon is")
    assert.deepEqual(errors, [])
  } finally { await close() }
})

// The last engine tick lands near, not on, the target. The overlay must render
// the exact final state (no transform, opacity or filter left on arriving
// glyphs) before it hands back to the live text, or the swap visibly jumps.
test("a finished text roll renders its exact final state before revealing the live text", async () => {
  const source = `
    import { Animation, ContentTransition } from "${fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url))}"
    import { playWebTextContentTransition } from "${fileURLToPath(new URL("../packages/web/dist/content-transition.js", import.meta.url))}"
    const label = document.querySelector("#root")
    label.style.cssText = "position:absolute;left:40px;top:40px;font:600 48px/1.1 system-ui;width:fit-content"
    label.textContent = "9"
    window.roll = to => new Promise(resolve => {
      const from = label.textContent, box = label.getBoundingClientRect()
      label.textContent = to
      new MutationObserver((records, observer) => {
        for (const record of records) for (const node of record.removedNodes) {
          if (!node.matches?.("[data-mun-text-transition-layer]")) continue
          observer.disconnect()
          resolve([...node.querySelectorAll('[data-mun-text-place="in"]')].map(place => [place.style.transform, place.style.opacity, place.style.filter].join("|")))
        }
      }).observe(document.body, { childList: true })
      playWebTextContentTransition(label, from, to, ContentTransition.numericText(), Animation.easeOut(0.2), box)
    })
  `
  const { page, errors, close } = await openPage(source, "#root")
  try {
    const arriving = await page.evaluate(() => window.roll("10"))
    assert.ok(arriving.length > 0)
    assert.deepEqual(arriving, arriving.map(() => "||"))
    assert.deepEqual(errors, [])
  } finally { await close() }
})

const controlEntry = `
import { Binding, Rectangle, Slider, State, VStack, ZStack } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const stack = name => ZStack(Rectangle().frame({ width: 100, height: 100 }).style({ transform: "translateZ(200px)" }).className(name))
mount(VStack(
  Slider(Binding(State(0.3)), { min: 0, max: 1, step: 0.01 }),
  VStack(stack("deep").style({ transformStyle: "preserve-3d" })).style({ perspective: "400px" }),
  VStack(stack("flat")).style({ perspective: "400px" }),
), document.getElementById("root"))
`

// jsdom neither rounds a range value to its step nor computes 3D boxes.
test("a fractional Slider keeps its initial value and a preserve-3d ZStack keeps its layers' depth", async () => {
  const { page, errors, close } = await openPage(controlEntry, ".deep")
  try {
    assert.equal(await page.locator("input[type=range]").inputValue(), "0.3")
    const width = name => page.locator(name).evaluate(element => Math.round(element.getBoundingClientRect().width))
    assert.equal(await width(".deep"), 200)
    assert.equal(await width(".flat"), 100)
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
})

const paintOrderEntry = `
import { ForEach, Group, Rectangle, VStack, ZStack, defineView, initializer } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const box = color => Rectangle().fill(color).frame({ width: 40, height: 40 })
const back = () => box("rgb(0, 0, 255)").opacity(0.99)
const front = () => box("rgb(255, 0, 0)")
const view = (name, body) => { const View = defineView(name, { initializers: [initializer(name + "()", args => args.length === 0)], body }); return () => View() }
const Back = view("Back", back), Front = view("Front", front), Both = view("Both", () => Group(back(), front()))
const Placed = view("Placed", () => front().position(100, 20))
const stack = (...layers) => ZStack({ alignment: "topLeading" }, ...layers)
document.body.style.margin = "0"
mount(VStack({ alignment: "leading", spacing: 0 },
  stack(back(), front()),
  stack(Back(), Front()),
  stack(Both()),
  stack(ForEach([back, front], (_, index) => index, layer => layer())),
  stack(ForEach([Back, Front], (_, index) => index, layer => layer())),
  stack(Group(Back()), Front().onAppear(() => {})),
  stack(back(), Placed(), ForEach([1], item => item, () => Placed()), front().position(100, 20)),
), document.getElementById("root"))
`

// Opacity (like a corner clip or a transform) makes a stacking context, which CSS paints above plain siblings.
test("a ZStack paints a plain layer over an earlier translucent one, in custom Views and groups too", async () => {
  const { page, errors, close } = await openPage(paintOrderEntry, '[data-mun="Rectangle"]')
  try {
    const shot = await page.screenshot({ clip: { x: 0, y: 0, width: 40, height: 240 } })
    const pixels = await page.evaluate(async source => {
      const image = new Image(); image.src = source; await image.decode()
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height
      const context = canvas.getContext("2d"); context.drawImage(image, 0, 0)
      return [0, 1, 2, 3, 4, 5].map(row => [...context.getImageData(20, row * 40 + 20, 1, 1).data])
    }, `data:image/png;base64,${shot.toString("base64")}`)
    pixels.forEach((pixel, row) => assert.ok(pixel[0] > 200 && pixel[2] < 60, `the front layer of stack ${row} should show: ${pixel}`))
    // A layer's own .position is never replaced, however deep in custom Views or groups it is written.
    const placed = await page.locator('[data-mun="ZStack"]').last().locator('[style*="translate(-50%"]').evaluateAll(nodes => nodes.map(node => { const box = node.getBoundingClientRect(); return [box.x, box.y] }))
    assert.deepEqual(placed, [[80, 240], [80, 240], [80, 240]], "a position counts from the stack, the seventh one here, not from the page")
    assert.deepEqual(errors, [])
  } finally { await close() }
})

const hitTestingEntry = `
import { Button, Rectangle, ZStack } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const cover = () => Rectangle().fill("red").frame({ width: 40, height: 40 })
const button = name => Button(name, () => document.body.append(name + ";")).frame({ width: 40, height: 40 })
mount(ZStack(
  button("under"),
  ZStack(cover(), cover().overlay(cover())).allowsHitTesting(false),
), document.getElementById("root"))
`

test("allowsHitTesting(false) covers the layers of a nested ZStack and overlay", async () => {
  const { page, errors, close } = await openPage(hitTestingEntry, "button")
  try {
    const box = await page.locator('[data-mun="ZStack"]').first().boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    assert.match(await page.locator("body").innerText(), /under;/)
    assert.deepEqual(errors, [])
  } finally { await close() }
})

const drawnContentEntry = `
import { Button, Circle, Color, HStack, Rectangle, Spacer, Text, VStack, ZStack } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
window.taps = 0
const tap = () => { window.taps += 1 }
const size = { width: 200, height: 100 }
const stack = () => VStack({ spacing: 20 }, Text("AAAA"), Text("BBBB")).frame(size)
const under = upper => ZStack(Rectangle().fill("red").frame(size).onTapGesture(tap), upper)
const cases = {
  "tap on a stack": () => stack().onTapGesture(tap),
  "allowsHitTesting(true)": () => stack().allowsHitTesting(true).onTapGesture(tap),
  "background": () => stack().background("blue").onTapGesture(tap),
  "background View": () => stack().background(Rectangle().fill("blue")).onTapGesture(tap),
  "clear background": () => stack().background(Color.clear).onTapGesture(tap),
  "contentShape": () => stack().contentShape(Rectangle()).onTapGesture(tap),
  "contentShape(Circle)": () => stack().contentShape(Circle()).onTapGesture(tap),
  "contentShape, padding": () => Text("AAAA").contentShape(Rectangle()).padding(30).frame(size).onTapGesture(tap),
  "under a stack": () => under(stack()),
  "under a stack with a background": () => under(stack().background("blue")),
  "under Color.clear": () => under(Color.clear),
  "under pointerEvents none": () => under(VStack(HStack(Text("AAAA"))).style({ pointerEvents: "none" })),
}
let stop
window.show = name => {
  stop?.()
  const box = document.getElementById("root")
  box.style.cssText = "width:200px;height:100px;font:13px/16px sans-serif"
  stop = mount(cases[name](), box)
}
window.show("tap on a stack")
`

test("only what a stack draws, or its contentShape, takes clicks", async () => {
  const { page, errors, close } = await openPage(drawnContentEntry, '[data-mun="VStack"]')
  // Clicks: a corner, a row beside the text, the text, and the gap between the texts. The expected
  // hits are what the same Views do in SwiftUI on macOS 27.
  const points = { corner: [5, 5], beside: [45, 32], text: [100, 32], gap: [100, 50] }
  const expected = {
    "tap on a stack": ["text"],
    "allowsHitTesting(true)": ["text"],
    "background": ["corner", "beside", "text", "gap"],
    "background View": ["corner", "beside", "text", "gap"],
    "clear background": ["text"],
    "contentShape": ["corner", "beside", "text", "gap"],
    "contentShape(Circle)": ["text", "gap"],
    "contentShape, padding": ["gap"],
    "under a stack": ["corner", "beside", "gap"],
    "under a stack with a background": [],
    "under Color.clear": ["corner", "beside", "text", "gap"],
    "under pointerEvents none": ["corner", "beside", "text", "gap"],
  }
  try {
    for (const [name, hits] of Object.entries(expected)) {
      await page.evaluate(name => window.show(name), name)
      const found = []
      for (const [point, [x, y]] of Object.entries(points)) {
        const before = await page.evaluate(() => window.taps)
        await page.mouse.click(x, y)
        if (await page.evaluate(() => window.taps) > before) found.push(point)
      }
      assert.deepEqual(found, hits, name)
    }
    assert.deepEqual(errors, [])
  } finally { await close() }
})

const layersEntry = `
import { ForEach, Group, Rectangle, ZStack, viewFragment } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const box = name => Rectangle().fill("red").frame({ width: 40, height: 40 }).className(name)
mount(ZStack(
  box("layer"),
  viewFragment([box("layer"), box("layer")]).id("branch"),
  Group(box("layer"), Group(box("layer"), box("layer"))),
  ForEach([1, 2, 3], item => item, () => box("layer")),
), document.getElementById("root"))
`

test("every View of an if, Group or ForEach in a ZStack is its own layer", async () => {
  const { page, errors, close } = await openPage(layersEntry, ".layer")
  try {
    const tops = await page.locator(".layer").evaluateAll(layers => layers.map(layer => layer.getBoundingClientRect().top))
    assert.equal(tops.length, 9)
    assert.deepEqual([...new Set(tops)], [tops[0]])
    assert.deepEqual(errors, [])
  } finally { await close() }
})

const replacedElementEntry = `
import { State, Text, ZStack, viewFragment, viewHost } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const more = State(false)
window.keys = 0
window.showMore = value => { more.value = value }
const Root = {}
const Child = {}
mount(viewHost("Root", Root, {}, () => ZStack(
  Text("first"),
  viewFragment(more.value ? [Text("a"), Text("b")] : []).id(more.value ? "more:1" : "more:0"),
  viewFragment([viewHost("Child", Child, {}, () => Text("keys").onKeyPress("k", () => { window.keys += 1 }))]).id("child"),
)), document.getElementById("root"))
`

test("a View keeps its key handler when an if before it adds layers", async () => {
  const { page, errors, close } = await openPage(replacedElementEntry, '[data-mun="KeyPress"]')
  try {
    for (const [index, more] of [false, true, false].entries()) {
      await page.evaluate(value => new Promise(done => { window.showMore(value); requestAnimationFrame(() => requestAnimationFrame(done)) }), more)
      await page.keyboard.press("k")
      assert.equal(await page.evaluate(() => window.keys), index + 1, `after ${more}`)
    }
    assert.deepEqual(errors, [])
  } finally { await close() }
})

const hydratedSpacesEntry = `
import { State, Text, VStack, viewHost } from ${JSON.stringify(fileURLToPath(new URL("../packages/core/dist/compat.js", import.meta.url)))}
import { mount, renderToHTML } from ${JSON.stringify(fileURLToPath(new URL("../packages/web/dist/index.js", import.meta.url)))}
const root = document.getElementById("root")
window.hydrate = initial => {
  const text = State(initial)
  const view = () => viewHost("Root", window.hydrate, {}, () => VStack(Text(text.value).className("text")))
  const host = root.appendChild(document.createElement("div"))
  host.innerHTML = renderToHTML(view())
  const server = host.querySelector(".text")
  const stop = mount(view(), host, { hydrate: true })
  const live = host.querySelector(".text")
  return { kept: live === server, space: () => getComputedStyle(live).whiteSpace, set: value => { text.value = value }, stop }
}
document.body.append(Object.assign(document.createElement("p"), { className: "ready", textContent: "ready" }))
`

test("hydrating marks the root for kept spaces only once a text has some", async () => {
  // Marking it earlier changes an inherited text property and lays the whole server page out again.
  const { page, errors, close } = await openPage(hydratedSpacesEntry, ".ready")
  try {
    assert.deepEqual(await page.evaluate(async () => {
      const spaced = window.hydrate("a   b")
      const plain = window.hydrate("a b")
      const seen = [spaced.kept, spaced.space(), plain.kept, plain.space()]
      plain.set("a\nb")
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
      return [...seen, plain.space()]
    }), [true, "pre-wrap", true, "normal", "pre-wrap"])
    assert.deepEqual(errors, [])
  } finally { await close() }
})
