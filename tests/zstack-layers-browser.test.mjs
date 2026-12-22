import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { chromium } from "@playwright/test"
import { munPlugin } from "@mun-ui/vite"
import { createServer } from "vite"

test("a ZStack overlaps and aligns every View of a ForEach, Group, if and custom View", { timeout: 60000 }, async () => {
  const server = await createServer({
    configFile: false,
    logLevel: "error",
    root: fileURLToPath(new URL("./fixtures/zstack-layers", import.meta.url)),
    plugins: [munPlugin()],
    server: { port: 0, host: "127.0.0.1" },
  })
  await server.listen()
  let browser
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(server.resolvedUrls.local[0])

    // Each layer is `<name>-<size>`; its frame box must sit in the stack's bottom trailing corner.
    const layers = () => page.evaluate(() => {
      const stack = document.getElementById("stack").getBoundingClientRect()
      return Object.fromEntries([...document.querySelectorAll("#stack [id]")].map(node => {
        const box = node.parentElement.getBoundingClientRect()
        return [node.id, { size: box.width, right: stack.right - box.right, bottom: stack.bottom - box.bottom }]
      }))
    })
    const check = async (each, conditional) => {
      const found = await layers()
      const expected = [...each.map(size => `each-${size}`), "group-10", "group-20", ...conditional, "custom-10", "custom-20", "appear-10", "appear-20"]
      const sized = Object.keys(found).filter(id => /^(each|group|if|custom|appear)-/.test(id))
      assert.deepEqual(sized, expected)
      for (const id of expected) assert.deepEqual(found[id], { size: Number(id.split("-")[1]), right: 0, bottom: 0 }, id)
      assert.deepEqual(found["framed-10"], { size: 30, right: 0, bottom: 0 }, "a frame around the group is one layer")
    }
    const conditional = ["if-10", "if-20", "if-30"]

    await check([10, 20, 40], conditional)
    await page.getByRole("button", { name: "Remove", exact: true }).click()
    await page.waitForTimeout(200)
    assert.equal(await page.locator("[data-mun-transition-layer] #each-20").count(), 1, "a removed item keeps its exit transition")
    await page.waitForFunction(() => !document.getElementById("each-20"))
    await page.getByRole("button", { name: "Add", exact: true }).click()
    await page.getByRole("button", { name: "Toggle", exact: true }).click()
    await page.waitForFunction(() => document.getElementById("each-30") && !document.getElementById("if-10"))
    await check([10, 40, 30], [])
    await page.getByRole("button", { name: "Toggle", exact: true }).click()
    await page.waitForFunction(() => document.getElementById("if-10"))
    await check([10, 40, 30], conditional)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
