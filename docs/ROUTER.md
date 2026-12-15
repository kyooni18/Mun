# Web router

Tier 1 (web). `NavigationRouter`, `Route` and `RouteLink` are imported from
`@mun-ui/core/router` (a subpath, so apps without routing pay nothing); they are library Views, not compiler builtins, so
they are not listed in the native SwiftUI API manifest.

```swift
import { NavigationRouter, Route, RouteLink } from "@mun-ui/core/router"

struct App: View {
  var body: some View {
    Element("main") {
      RouteLink("Home", "/")
      RouteLink("User 7", "/users/7")
      NavigationRouter([
        Route("/", () => Home()),
        Route("/users/:id<int>", params => UserDetail(id: params.id))
      ], { fallback: path => Text("Not found: \(path)") })
    }
  }
}
```

## Patterns and typed params

- `:name` matches one segment as a `String`; `:name<int>` matches an integer and
  passes a `number`. A segment that does not decode makes the route not match.
- Segments are URI-decoded. Query and hash are ignored for matching.
- In TypeScript the content closure is typed from the pattern:
  `Route("/u/:id<int>/:tab", p => …)` gives `p: { id: number; tab: string }`.
- `route.href(params)` builds an encoded path from a route.

## Navigation and history

- `RouteLink(label, to, attributes?)` renders `<a href>`. A plain left click
  calls `navigate(to)`; modified clicks (meta/ctrl/shift/alt, middle button) keep
  browser behavior.
- `navigate(to, { replace })` uses `history.pushState`/`replaceState`.
- Back/forward: the router listens for `popstate` and re-renders the match.
- `currentLocation()` returns the current path+query+hash and subscribes the
  reading View.

## Loaders

`Route(pattern, content, { load })` loads data before navigation to the route
commits:

```swift
const loadTask = (id, signal) => query(["tasks", id], s => fetchJSON(`/api/tasks/${id}`, { signal: s }, decodeTask), { signal })

Route("/tasks/:id<int>", params => TaskDetail(id: params.id), { load: (params, signal) => loadTask(params.id, signal) })
```

- `navigate`, `RouteLink` and back/forward keep the current route on screen
  until `load(params, signal)` settles. For `navigate` the URL also waits;
  back/forward has already changed it.
- The resolved value is passed to content as a second argument,
  `(params, data) => …`. With the query cache, content can instead read
  `peekQuery(key)` so it renders with data on its first pass.
- A rejected load still navigates; the route's content shows its own error.
- A newer navigation aborts `signal`, and an aborted load never commits.
- `pendingLocation()` returns the URL being loaded (or `null`) and subscribes
  the reading View, for example `Element("main", { "aria-busy": pendingLocation() !== null })`.
- Loaders do not run during SSR or the first client render; prefetch on the
  server instead (see `examples/tasks-app/server.mjs`).
- A loader is found among the routes of routers that have rendered at least
  once.

## Scroll restoration

The router takes over `history.scrollRestoration` and keeps the window's
scroll position for each history entry, in `sessionStorage`, so it survives
a reload:

- A pushed entry starts at its `#hash` target, or at the top.
- Back/forward returns to the saved position of the entry being shown.
- `navigate(to, { replace: true })` keeps the current position.

Scroll is restored after the new route is in the document and before
`.matchedGeometryEffect` measures. A title going back to its list row
therefore lands on the row where you left it, not where the row would be at
the top of the page. Only window scroll is kept; inner scroll views are not.

## SSR and hydration

`renderToHTML(App, { url: req.url })` fixes the router location for that
synchronous render. The client reads `window.location` on mount, so with the
same URL it resolves the same route and hydration adopts the server DOM.
`tests/router.test.mjs` covers server render, hydration identity, link clicks
and history back.

## Limits

No nested routes/layout outlets, no loader timeout or cancel-on-unmount, no inner scroll-view restoration and no base-path option yet. The existing
`NavigationStack(path:destinations:)` in-memory stack is unchanged.
