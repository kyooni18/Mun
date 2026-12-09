# SSR state payload

The server serializes each View's `@State` values; the hydrating client adopts
them instead of recomputing defaults. This keeps non-deterministic or
server-derived initial state (`Math.random()`, `Date.now()`, data the server
loaded) identical across the hydration boundary.

```ts
import { renderToHTMLWithState, statePayloadScript } from "@mun-ui/web"

const { html, payload } = renderToHTMLWithState(App, { url: req.url })
res.end(template.replace("<!--mun-html-->", html + statePayloadScript(payload)))
```

```ts
// client: reads <script id="mun-state"> automatically
mount(App, document.getElementById("app")!, { hydrate: true })
```

- Views are matched by render order and View name. If the client tree diverges
  from the server tree, adoption stops at the first mismatch and the remaining
  Views keep their defaults.
- Only JSON-serializable values are sent; others keep their default. A State
  holding a class instance (an observable model) is updated field by field so
  its prototype and methods survive.
- `<` is escaped, so payload strings cannot close the script element.
- `mount(..., { hydrate: true, state: payload })` passes a payload explicitly;
  `state: null` ignores any payload in the document.
- The payload has an optional `data` field reserved for the keyed data cache.

Covered by `tests/ssr-state.test.mjs`.
