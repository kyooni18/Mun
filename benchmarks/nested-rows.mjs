import { createRequire } from "node:module"
import { createReadStream } from "node:fs"
import { createServer } from "node:http"
import { extname, join, resolve } from "node:path"
const { chromium } = createRequire(resolve("package.json"))("@playwright/test")
const root = resolve("browser-benchmark-dist/nested-rows")
const server = createServer((q, r) => { const p = new URL(q.url, "http://x").pathname; const f = join(root, p === "/" ? "index.html" : p); r.writeHead(200, { "content-type": extname(f) === ".js" ? "text/javascript" : "text/html" }); createReadStream(f).pipe(r) })
await new Promise(d => server.listen(0, "127.0.0.1", d))
let b; try { b = await chromium.launch() } catch { b = await chromium.launch({ channel: "chrome" }) }
const page = await b.newPage(); page.on("pageerror", e => console.log(String(e)))
await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "networkidle" })
console.log(await page.evaluate(() => window.go()))
await b.close(); server.close()
