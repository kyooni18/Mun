import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import test from "node:test"
import { chromium, expect } from "@playwright/test"

const cli = fileURLToPath(new URL("../bin/mun.mjs", import.meta.url))
// Without Bun this is skipped locally but fails in CI, where it must not go missing.
const hasBun = spawnSync("bun", ["--version"]).status === 0

// A helper View first, no `export default`, and enough springs for the WASM engine.
const source = `import { defaultEngine } from "@mun-ui/animation"
import { count } from "./count"
import "./app.css"

globalThis.engine = defaultEngine

struct Label: View {
  let text: String
  var body: some View { Text(text).className("label") }
}

struct Swarm: View {
  @State var taps = 0

  var body: some View {
    VStack {
      Button("Go") { taps += 1 }
      Label(text: "Taps: \\(taps)")
      ForEach(Array.from({ length: count }, (_, i) => i), id: \\.self) { i in
        Text("•").offset(x: taps * 50, y: 0).animation(.spring(response: 2, dampingFraction: 0.5), value: taps)
      }
    }
  }
}
`

test("one .mun file runs as a standalone page and live-reloads with its State", { skip: !hasBun && !process.env.CI && "needs Bun", timeout: 60_000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), "mun-player-"))
  const app = join(directory, "App.mun")
  writeFileSync(app, source)
  writeFileSync(join(directory, "count.ts"), "export const count: number = 400\n")
  writeFileSync(join(directory, "app.css"), ".label { color: rgb(1, 2, 3) }\n")
  const browser = await chromium.launch({ headless: true, ...(process.env.MUN_CHROMIUM_EXECUTABLE ? { executablePath: process.env.MUN_CHROMIUM_EXECUTABLE } : {}) })
  let server
  t.after(async () => {
    server?.kill()
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  })

  await t.test("mun build App.mun emits one file that opens from disk", async () => {
    const output = join(directory, "app.html")
    const built = spawnSync(process.execPath, [cli, "build", app, output], { encoding: "utf8" })
    assert.equal(built.status, 0, built.stderr)
    assert.doesNotMatch(readFileSync(output, "utf8"), /import\.meta\.url/)
    const page = await browser.newPage()
    await page.goto(pathToFileURL(output).href)
    await page.getByRole("button", { name: "Go" }).click()
    await expect(page.locator(".label")).toHaveText("Taps: 1")
    await expect(page.locator(".label")).toHaveCSS("color", "rgb(1, 2, 3)")
    await expect.poll(() => page.evaluate(() => globalThis.engine.stats.backend)).toBe("wasm-simd")
  })

  await t.test("mun App.mun swaps edits in place", async () => {
    server = spawn("bun", [fileURLToPath(new URL("../bin/player/cli.mjs", import.meta.url)), app, "--port", "0", "--isolated"], { stdio: ["ignore", "pipe", "pipe"] })
    const url = await new Promise((resolve, reject) => {
      let output = ""
      for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => {
        output += chunk
        const match = /http:\/\/\S+/.exec(output)
        if (match) resolve(match[0])
      })
      server.once("exit", () => reject(new Error(output)))
    })
    const page = await browser.newPage()
    await page.goto(url)
    await page.evaluate(() => { globalThis.sameDocument = true })
    await page.getByRole("button", { name: "Go" }).click()
    await expect(page.locator(".label")).toHaveText("Taps: 1")

    writeFileSync(app, source.replace("Taps: ", "Count: "))
    await expect(page.locator(".label")).toHaveText("Count: 1")
    writeFileSync(join(directory, "app.css"), ".label { color: rgb(4, 5, 6) }\n")
    await expect(page.locator(".label")).toHaveCSS("color", "rgb(4, 5, 6)")

    writeFileSync(app, source.replace("VStack {", "VStack( {"))
    await expect(page.getByRole("alert")).toContainText("App.mun")
    writeFileSync(app, source)
    await expect(page.getByRole("alert")).toHaveCount(0)
    await expect(page.locator(".label")).toHaveText("Taps: 1")
    assert.equal(await page.evaluate(() => globalThis.sameDocument), true)

    // The page is cross-origin isolated, so the shared-memory worker must start.
    assert.equal(await page.evaluate(async () => (await globalThis.engine.prepareWorker())?.kind), "worker-wasm")
  })
})
