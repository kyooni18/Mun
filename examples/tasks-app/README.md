# Tasks example

`pnpm build && pnpm demo:tasks`, then open http://127.0.0.1:4179.

- **Router**: `/` lists tasks. `/tasks/:id<int>` shows one task and toggles it with a `.switch` Toggle. Unknown paths use the fallback. The detail route's `load` fills the query cache before navigation commits, so the title grows out of its list row (`.matchedGeometryEffect`) with no loading placeholder.
- **Data**: `query(["tasks"])` / `query(["tasks", id])` with decoders from `decode.js`. Saving runs `mutate(…, { invalidates: [["tasks"]] })`, and `.task(id: queryRevision())` then refetches.
- **Forms**: native `<form>` submit with title validation (empty, over 80 characters) and a live status line.
- **SSR**: `server.mjs` prefetches the list into a per-request `QueryClient` and renders with `renderToHTMLWithState`. The client hydrates from `#mun-state` without refetching.

Covered by `tests/tasks-example.test.mjs`.

`pnpm run test:browser:tasks` drives this example in Chromium against the real
server. It opens a task from a scrolled list and goes back, checking the
loader, scroll restoration and the title's shared-element motion together. Set
`MUN_CHROMIUM_EXECUTABLE` to use an installed Chrome.
