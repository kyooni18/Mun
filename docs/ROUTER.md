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

## SSR and hydration

`renderToHTML(App, { url: req.url })` fixes the router location for that
synchronous render. The client reads `window.location` on mount, so with the
same URL it resolves the same route and hydration adopts the server DOM.
`tests/router.test.mjs` covers server render, hydration identity, link clicks
and history back.

## Limits

No nested routes/layout outlets, no route-level loaders (use `.task` and the
data API), no scroll restoration and no base-path option yet. The existing
`NavigationStack(path:destinations:)` in-memory stack is unchanged.
