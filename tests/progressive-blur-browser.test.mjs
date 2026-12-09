import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import test from "node:test"
import { chromium, expect, webkit } from "@playwright/test"
import { RoundedRectangle } from "../packages/core/dist/index.js"
import { BlurProfile, ProgressiveBlur } from "../packages/progressive-blur/dist/index.js"
import { renderToHTML } from "../packages/web/dist/index.js"

// The opt-in feature is imported from @mun-ui/ui/progressive-blur by a .mun
// module, rendered on the server and hydrated in a real browser.
async function startServer() {
  const server = spawn(process.execPath, ["examples/progressive-blur/server.mjs"], { cwd: new URL("..", import.meta.url), env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "pipe"] })
  let output = ""
  const url = await new Promise((resolve, reject) => {
    server.stdout.on("data", chunk => {
      output += chunk
      const match = /http:\/\/127\.0\.0\.1:\d+/u.exec(output)
      if (match) resolve(match[0])
    })
    server.stderr.on("data", chunk => { output += chunk })
    server.once("error", reject)
    server.once("exit", code => reject(new Error(`Example server exited ${code}: ${output}`)))
  })
  return { server, url }
}

const boxes = page => page.locator("[data-pb-amount]")
const layerOpacity = (page, index) => boxes(page).nth(index).evaluate(box => Number(getComputedStyle(box.firstElementChild).opacity))

test("ProgressiveBlur gives the WebKit filter rounded bounds without a clipped ancestor", {
  skip: !existsSync(webkit.executablePath()) && "Install the WebKit browser with playwright install webkit",
}, async () => {
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage()
    const blurred = renderToHTML(ProgressiveBlur(BlurProfile.uniform(), { radius: 12, in: RoundedRectangle(24) }))
    await page.setContent(blurred)
    const styles = await boxes(page).first().evaluate(box => {
      const layer = getComputedStyle(box.firstElementChild)
      return [getComputedStyle(box).clipPath, layer.backdropFilter, layer.borderRadius]
    })
    assert.deepEqual(styles, ["none", "blur(12px)", "24px"])
  } finally { await browser.close() }
})

test("ProgressiveBlur paints and clips a patterned backdrop in Chromium", async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
  try {
    const page = await browser.newPage({ viewport: { width: 120, height: 80 }, deviceScaleFactor: 1 })
    const blurred = renderToHTML(ProgressiveBlur(BlurProfile.uniform(), { radius: 12, in: RoundedRectangle(24) }))
    await page.setContent(`<body style="margin:0"><div style="position:absolute;inset:0;background:repeating-linear-gradient(to right,#000 0 8px,#fff 8px 16px)"></div>${blurred}</body>`)
    const readPixels = async () => {
      const image = (await page.screenshot()).toString("base64")
      return page.evaluate(async image => {
        const bitmap = new Image()
        bitmap.src = `data:image/png;base64,${image}`
        await bitmap.decode()
        const canvas = document.createElement("canvas")
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const ctx = canvas.getContext("2d")
        ctx.drawImage(bitmap, 0, 0)
        return [ctx.getImageData(52, 40, 1, 1).data[0], ctx.getImageData(3, 2, 1, 1).data[0]]
      }, image)
    }
    const [center, corner] = await readPixels()
    await boxes(page).first().evaluate(box => { box.hidden = true })
    const [plainCenter, plainCorner] = await readPixels()
    assert.ok(center > plainCenter + 40, `filter should blend black and white stripes (${center} vs ${plainCenter})`)
    assert.equal(corner, plainCorner, "the rounded corner should leave its backdrop untouched")
  } finally { await browser.close() }
})

test("ProgressiveBlur: SSR, hydration, every profile and animated amount in Chromium", { timeout: 60_000 }, async () => {
  const { server, url } = await startServer()
  let browser
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })

    // Server HTML alone already paints every profile.
    const plain = await browser.newPage({ javaScriptEnabled: false })
    await plain.goto(url)
    await expect(boxes(plain)).toHaveCount(5)
    assert.equal(await plain.locator('[data-pb-focus="dot"]').count(), 1)
    await plain.close()

    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()) })
    let release
    const attached = new Promise(resolve => { release = resolve })
    await page.route("**/client.ts", async route => { await attached; await route.continue() })
    const navigation = page.goto(url, { waitUntil: "load" })
    await expect(boxes(page)).toHaveCount(5)
    await boxes(page).first().evaluate(node => { window.serverBox = node })
    release()
    await navigation
    await page.waitForFunction(() => document.querySelector("button")?.isConnected)

    // Hydration adopts the server nodes instead of replacing them.
    assert.equal(await boxes(page).first().evaluate(node => node === window.serverBox), true)

    const profiles = await boxes(page).evaluateAll(list => list.map(box => {
      const layers = [...box.children].filter(child => getComputedStyle(child).backdropFilter !== "none")
      return { layers: layers.length, filters: layers.map(layer => getComputedStyle(layer).backdropFilter), masks: layers.map(layer => getComputedStyle(layer).maskImage) }
    }))
    // uniform: one unmasked layer at the full radius.
    assert.deepEqual(profiles[0].filters, ["blur(8px)"])
    assert.deepEqual(profiles[0].masks, ["none"])
    // linear (smooth easing), edge (inverted) and radial use stacked masked layers.
    for (const [index, pattern] of [[1, /linear-gradient\(to right/u], [2, /^linear-gradient\(rgb/u], [3, /radial-gradient/u], [4, /linear-gradient\(to top/u]]) {
      assert.ok(profiles[index].layers > 1, `profile ${index} stacks layers`)
      assert.match(profiles[index].masks[0], pattern)
    }
    // .inverted() moves the strong end of the bottom edge profile away from the edge.
    assert.match(profiles[2].masks.at(-1), /rgba\(0, 0, 0, 0\) 100%\)$/u)
    // The radial profile is clipped to its shape and follows the focus view.
    const radial = boxes(page).nth(3)
    const rounding = await radial.evaluate(box => ({
      wrapperClip: getComputedStyle(box).clipPath,
      layerRadii: Array.from(box.children, layer => getComputedStyle(layer).borderRadius),
    }))
    assert.equal(rounding.wrapperClip, "none", "the wrapper must not create a backdrop root")
    assert.ok(rounding.layerRadii.length > 1)
    assert.ok(rounding.layerRadii.every(radius => radius === "24px"), "each backdrop layer is rounded")
    await page.waitForFunction(() => document.querySelectorAll("[data-pb-amount]")[3].style.getPropertyValue("--pb-cx") !== "")

    // amount 1 -> 0 animates the layers' opacity instead of jumping.
    assert.equal(await layerOpacity(page, 0), 1)
    await page.getByRole("button", { name: "Toggle blur" }).click()
    await expect(boxes(page).first()).toHaveAttribute("data-pb-amount", "0")
    await page.waitForTimeout(120)
    const midway = await layerOpacity(page, 0)
    assert.ok(midway > 0 && midway < 1, `opacity is mid-transition, got ${midway}`)
    await expect.poll(() => layerOpacity(page, 0)).toBe(0)
    for (let index = 0; index < 5; index++) assert.equal(await layerOpacity(page, index), 0)
    // ... and back.
    await page.getByRole("button", { name: "Toggle blur" }).click()
    await page.waitForTimeout(120)
    const rising = await layerOpacity(page, 0)
    assert.ok(rising > 0 && rising < 1, `opacity rises gradually, got ${rising}`)
    await expect.poll(() => layerOpacity(page, 0)).toBe(1)
    assert.equal(await boxes(page).first().evaluate(node => node === window.serverBox), true, "updates patch the hydrated nodes")
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    server.kill()
  }
})
