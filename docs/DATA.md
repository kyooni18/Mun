# Data: keyed queries and mutations

`@mun-ui/core/query` gives `.task` a cache with invalidation, cancellation and
typed decoding. It works on server and client and travels in the
[SSR state payload](SSR_STATE.md).

```swift
import { fetchJSON, invalidate, mutate, query, queryRevision } from "@mun-ui/core/query"

func decodeUser(raw) {
  if (typeof raw?.id !== "number" || typeof raw?.name !== "string") { throw new TypeError("Invalid user") }
  return raw
}

struct UserDetail: View {
  var id: Int
  @State var user = null

  func load(signal) async {
    try {
      let value = await query(["user", id], s => fetchJSON(`/api/users/${id}`, { signal: s }, decodeUser), { signal })
      if (!signal.aborted) { user = value }
    } catch (error) { /* AbortError when the task restarted or the View left */ }
  }

  var body: some View {
    Text(user ? user.name : "Loading…")
      .task(id: "\(id):\(queryRevision())") { signal in await load(signal) }
  }
}
```

| API | Behavior |
| --- | --- |
| `query(key, fetcher, { signal, decode, staleTime })` | Fresh cache hit resolves without fetching. Concurrent callers of one key share one request. A caller's abort rejects only that caller; the request aborts when every waiter has left. A `decode` throw rejects and is not cached. |
| `peekQuery(key)` | Synchronous cached value (e.g. a `@State` default after SSR). |
| `invalidate(prefix?)` | Marks keys starting with `prefix` stale and bumps `queryRevision()`. |
| `queryRevision()` | Reactive counter; put it in `.task(id:)` to refetch after invalidation. |
| `mutate(run, { signal, invalidates })` | Runs `run(signal)`, then invalidates the listed prefixes on success. |
| `fetchJSON(url, init, decode?)` | `fetch` + `HTTPError` on non-2xx + JSON + decode. |
| `QueryClient` | An isolated cache. Use one per server request. |

Keys are arrays hashed with sorted object keys, so `["u", { a, b }]` and
`["u", { b, a }]` are the same key; prefix `["user"]` matches `["user", 1]`.

## SSR

```ts
const queries = new QueryClient()            // per request: never share across users
await queries.query(["user", id], () => loadUser(id))
const { html, payload } = renderToHTMLWithState(App, { url: req.url, queries })
```

During that render `peekQuery`/`query` read `queries`. The payload's `data`
seeds the browser's default cache on hydrate, so the first `.task` resolves
from cache instead of refetching. Covered by `tests/query.test.mjs`.

Limits: no garbage collection of unused entries, retries, polling, optimistic
updates or streaming.
