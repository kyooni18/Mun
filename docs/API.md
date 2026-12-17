# Mün API

## View authoring: `@mun-ui/core` and `@mun-ui/ui`

Both public entry points expose the SwiftUI-inspired JavaScript View API:

- `Text`, `Button`, `VStack`, `HStack`, `ZStack`, collections, and controls;
- `State`, `Binding`, and declarative custom Views;
- layout, style, identity, and presentation modifiers;
- `Animation`, `Transition`, transactions, and shared motion semantics.

`@mun-ui/core/compat` remains a supported alias for the same graph implementation.
Renderers do not need to be imported to construct a View.

### Immutable arrays and text lists

`State(value, { shallow: true })` preserves the original reference and only
notifies on replacement with a different value under `Object.is`. Replace the
array to publish changes. The default `State(value)` tracks nested mutations.

`ForEach.text(labels, "li")` accepts an array of strings or numbers or its
State. It creates one text element per index. Supported tags are `span`
(the default), `li`, `div` and `p`. Use a regular `ForEach` and a stable
key selector when identity should follow a record through a reorder.
See the [example and performance comparison](FRAMEWORK_COMPARISON.md).

## Web rendering: `@mun-ui/web`

- `mount(view, container, options?)`: mount a View to a DOM element; returns cleanup.
- `renderToHTML(view)`: render a View graph to HTML on the server.
- `renderMunUiProgramToHTML(program)`: experimental Semantic UI IR rendering.

Custom layouts: `defineLayout(name, props => ({ sizeThatFits, placeSubviews }))`
(from `@mun-ui/core`) returns a container for the web, React and Vue renderers. In
`.mun`, use `struct X: Layout`. `ProposedViewSize`, `CGSize`, `CGPoint`, `CGRect`,
`relayout(element)` and `isLayoutAttached(element)` support it. See
[custom layout](CUSTOM_LAYOUT.md).

DOM rendering, CSS, browser events, and hydration live in the web package rather
than requiring a native host. React, Vue, and Astro integrations remain optional.

### Raw elements and browser integrations

- `Element("div") { Text("Child") }` omits props; use `Element("div", { ... }) { ... }` when you need attributes. In TypeScript the child builder is a function: `Element("div", () => Text("Child"))`.
- The web renderer owns the descendants of mounted elements by default. To embed a canvas, map, or other third-party widget, render an empty `Element("div", { "data-mun-unmanaged": "true", ref: attachWidget })`. Keep the marker set and do not render Mün children or set `unsafeHTML` on the host. Mün still updates host props and removes the host on unmount. Dispose the widget in the ref cleanup.
- A stable callback `ref` is not called again when Mün retains the same element and callback. Replacing either one or unmounting the element runs cleanup first: Mün calls the returned cleanup function, or calls the old ref with `null` if it did not return one.
- To prevent FLIP from scaling the contents of a particular raw web element during intrinsic size changes, set `"data-mun-layout-animation": "none"` on that element. This skips its own automatic geometry animation, not explicit property animations or an ancestor's geometry animation. For a panel that still needs to resize smoothly, animate its height or max-height in CSS.

## Optional syntax: `@mun-ui/compiler` and `@mun-ui/vite`

The `.mun` compiler supports SwiftUI-like builder and custom View syntax and
lowers it to JavaScript. Use `munPlugin()` from `@mun-ui/vite` in a Vite frontend.
`compileMunFile`, `transformMunSource`, `createMunSemanticModel`, and
`diagnoseMunSource` support tooling and programmatic compilation.
In the web compiler, `ForEach(rows, id: \.0) { row in ... }` keys tuple rows by
their first field, just as `id: \.name` keys objects by their `name` field.

## Experimental native API

`compileMunUiProgram` and the Semantic UI IR types remain available for the
opt-in Rust runtime. Native development and packaging are experimental; see
[native architecture](./NATIVE_ARCHITECTURE.md). They do not define the default
web authoring or rendering surface.
