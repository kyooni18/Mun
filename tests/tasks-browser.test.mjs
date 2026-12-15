import assert from "node:assert/strict"
import test from "node:test"
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"

// End to end in Chromium against the real tasks server: open a task from a
// scrolled list, then go back. The loader, scroll restoration and matched
// geometry must work together, which no jsdom test can check.
test("tasks example: a scrolled list opens a task with no placeholder, the title grows from its row and returns to it", { timeout: 90_000 }, async () => {
  const { chromium } = await import("@playwright/test")
  const server = spawn(process.execPath, ["server.mjs"], { cwd: fileURLToPath(new URL("../examples/tasks-app/", import.meta.url)), env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"] })
  const browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
  try {
    const base = await new Promise((resolve, reject) => {
      server.once("exit", code => reject(new Error(`tasks server exited with ${code}`)))
      server.stdout.on("data", chunk => { const found = /http:\/\/127\.0\.0\.1:\d+/.exec(String(chunk)); if (found) resolve(found[0]) })
    })
    for (let i = 0; i < 40; i++) {
      await fetch(`${base}/api/tasks`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: `Task number ${i + 3}` }) })
    }
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
    const errors = []
    page.on("pageerror", error => errors.push(String(error)))
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()) })
    await page.goto(`${base}/`, { waitUntil: "networkidle" })

    const link = page.locator('a[href="/tasks/30"]')
    await link.scrollIntoViewIfNeeded()
    const listScroll = await page.evaluate(() => scrollY)
    const row = await link.boundingBox()
    assert.ok(listScroll > 100, `the list must be scrolled: ${listScroll}`)

    // Sample the title frame by frame from the click onward.
    const sampleTitle = selector => page.evaluate(selector => {
      window.__frames = []
      const tick = () => {
        const element = document.querySelector(selector)
        if (element) {
          const box = element.getBoundingClientRect()
          window.__frames.push({ path: location.pathname, top: box.top, height: box.height, loading: document.body.textContent.includes("Loading") })
        }
        if (window.__frames.length < 45) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, selector)

    await sampleTitle("h2[data-mun-matched-geometry]")
    await link.click()
    await page.waitForURL("**/tasks/30")
    await page.waitForTimeout(900)
    const forward = await page.evaluate(() => window.__frames)
    assert.ok(forward.every(frame => !frame.loading), "the loader must prevent the loading placeholder")
    assert.ok(Math.abs(forward[0].top - row.y) < 8 && Math.abs(forward[0].height - row.height) < 6,
      `the title must start on its row on screen: ${JSON.stringify({ row, first: forward[0] })}`)
    const heading = forward.at(-1)
    assert.ok(heading.top < 150 && heading.height > row.height + 4, `the title must settle as the heading: ${JSON.stringify(heading)}`)

    await sampleTitle('a[href="/tasks/30"]')
    await page.goBack()
    await page.waitForTimeout(900)
    const back = await page.evaluate(() => window.__frames)
    assert.equal(await page.evaluate(() => scrollY), listScroll, "going back must restore the list's scroll")
    assert.ok(Math.abs(back[0].top - heading.top) < 8, `the row must start where the heading was: ${JSON.stringify({ heading, first: back[0] })}`)
    assert.ok(Math.abs(back.at(-1).top - row.y) < 2, `the row must settle where it was: ${JSON.stringify({ row, last: back.at(-1) })}`)

    // Form: an empty submit focuses the invalid field and explains why; a valid one saves.
    await page.getByRole("button", { name: "Add task" }).click()
    const input = page.getByPlaceholder("New task")
    await page.getByText("Enter a title.").waitFor()
    assert.equal(await input.evaluate(el => [document.activeElement === el, el.getAttribute("aria-invalid"), el.validationMessage].join("|")), "true|true|Enter a title.")
    await input.fill("Water plants")
    assert.equal(await page.getByText("Enter a title.").count(), 0, "typing a valid title clears the error")
    await page.getByRole("button", { name: "Add task" }).click()
    await page.getByRole("link", { name: "Water plants" }).waitFor()
    assert.equal(await input.inputValue(), "")
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    server.kill()
  }
})
