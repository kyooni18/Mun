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

## Nested routes

A route with `children` is a layout. Its content receives the matched child's
View as the third argument and places it where the child belongs:

```swift
Route("/projects/:id<int>", (p, data, child) => ProjectShell(id: p.id, content: child), { children: [
  Route("", p => Overview()),
  Route("tasks/:task<int>", p => TaskPane(project: p.id, task: p.task))
] })
```

- Child patterns are relative to the parent's. `Route("")` is the index child.
- A child's params include the parent's (`p.id` above).
- A layout matches only when one of its children matches the rest of the
  path. With no index child, `/projects/3` falls through to the next route.
- The layout keeps its DOM nodes and State while only the child changes.
  Moving between projects re-renders it with new params.
- Each route on the matched chain may have a `load`. They run in parallel
  and navigation waits for all of them; each content gets its own data.
- `route.match(url)` on a layout returns the merged params of the deepest
  match. `href` only builds the route's own pattern.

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
- `{ load, timeout: 3000 }` commits after 3 s without that loader's data, as
  if it had failed. The load keeps running, so it can still fill the query
  cache.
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

## Base path

To serve the app under a sub-path such as `/app/`, either put
`<base href="/app/">` in the page or call `setRouterBase("/app")` before
rendering. On the server, call `setRouterBase`, since there is no document.
Routes, `navigate` and `RouteLink` keep using app-relative paths (`"/"`,
`"/tasks/3"`):

- the base is removed from the URL before routes match;
- `navigate` and `RouteLink` add it to history entries and `href`s;
- `routeHref(path)` gives the full URL for any other link;
- `withRouterLocation` (SSR) accepts the full request URL.

## SSR and hydration

`renderToHTML(App, { url: req.url })` fixes the router location for that
synchronous render. The client reads `window.location` on mount, so with the
same URL it resolves the same route and hydration adopts the server DOM.
`tests/router.test.mjs` covers server render, hydration identity, link clicks
and history back.

## Limits

Loaders are not cancelled when their router unmounts, and scroll inside inner scroll views is not restored. The existing
`NavigationStack(path:destinations:)` in-memory stack is unchanged.
