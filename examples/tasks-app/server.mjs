import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { createServer as createViteServer } from "vite"
import { munPlugin } from "@mun-ui/vite"

// Demo transport boundary: an in-memory task store plus SSR. No View semantics here.
const root = fileURLToPath(new URL(".", import.meta.url))
const tasks = [{ id: 1, title: "Write the router", done: true }, { id: 2, title: "Ship the example", done: false }]
let nextId = 3
const json = (res, status, body) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body))
async function readBody(req) { let body = ""; for await (const chunk of req) body += chunk; return JSON.parse(body || "{}") }

let vite
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost")
  const detail = /^\/api\/tasks\/(\d+)$/.exec(url.pathname)
  try {
    if (url.pathname === "/api/tasks" && req.method === "GET") return json(res, 200, tasks)
    if (url.pathname === "/api/tasks" && req.method === "POST") {
      const { title } = await readBody(req)
      if (typeof title !== "string" || title.trim().length === 0 || title.length > 80) return json(res, 422, { error: "Invalid title" })
      const task = { id: nextId++, title: title.trim(), done: false }
      tasks.push(task)
      return json(res, 201, task)
    }
    if (detail) {
      const task = tasks.find(item => item.id === Number(detail[1]))
      if (!task) return json(res, 404, { error: "Not found" })
      if (req.method === "PATCH") task.done = Boolean((await readBody(req)).done)
      return json(res, 200, task)
    }
  } catch {
    return json(res, 400, { error: "Bad request" })
  }
  if (req.headers.accept?.includes("text/html")) {
    try {
      const { default: App } = await vite.ssrLoadModule("/App.mun")
      const { renderToHTMLWithState, statePayloadScript } = await vite.ssrLoadModule("@mun-ui/web")
      const { QueryClient } = await vite.ssrLoadModule("@mun-ui/core/query")
      const queries = new QueryClient() // per request
      await queries.query(["tasks"], async () => tasks.map(task => ({ ...task })))
      const { html, payload } = renderToHTMLWithState(App, { url: req.url, queries })
      const template = await readFile(new URL("index.html", import.meta.url), "utf8")
      const page = await vite.transformIndexHtml(req.url, template.replace("<!--mun-html-->", html).replace("<!--mun-state-->", statePayloadScript(payload)))
      return res.writeHead(200, { "Content-Type": "text/html" }).end(page)
    } catch (error) {
      vite.ssrFixStacktrace(error)
      console.error(error)
      return res.writeHead(500).end(String(error))
    }
  }
  vite.middlewares(req, res, () => res.writeHead(404).end())
})
vite = await createViteServer({ root, configFile: false, plugins: [munPlugin()], server: { middlewareMode: true, hmr: { server } }, appType: "custom" })
server.listen(Number(process.env.PORT ?? 4179), "127.0.0.1", () => console.log("Mun tasks: http://127.0.0.1:" + server.address().port))
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, async () => { server.close(); await vite.close(); process.exit(0) })
