# Custom layout (`Layout`)

A custom layout arranges its children with code, which VStack, HStack, ZStack and Grid
cannot express. Examples are rings, flow/tag layouts, and masonry. It follows
SwiftUI's two-phase `Layout` protocol. It is **web-family only**:
`@mun-ui/web`, `@mun-ui/react` and `@mun-ui/vue`. Examples:
[RadialLayout.mun](../examples/custom-layout/RadialLayout.mun) and
[FlowLayout.mun](../examples/custom-layout/FlowLayout.mun).

## Authoring

```swift
struct RadialLayout: Layout {
  var radius: Double = 80                         // container argument with a default

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    // Measurement: answer the parent's proposal; children can be measured.
    let largest = 0
    subviews.forEach(view => {
      const size = view.sizeThatFits(.unspecified)
      largest = Math.max(largest, size.width, size.height)
    })
    return CGSize(width: radius * 2 + largest, height: radius * 2 + largest)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    // Placement: give every child a position, an anchor and a size proposal.
    subviews.forEach((view, index) => {
      const angle = (Math.PI * 2 / subviews.count) * index - Math.PI / 2
      view.place(at: CGPoint(x: bounds.midX + Math.cos(angle) * radius, y: bounds.midY + Math.sin(angle) * radius),
                 anchor: .center, proposal: .unspecified)
    })
  }
}

// Used like any container:
RadialLayout(radius: 90) { ForEach(hours, id: \.self) { Text("\(hour)") } }
```

- Stored properties become container arguments. Other `func`s are helpers shared by both phases.
- Method bodies use the same statement language as View methods.
- `subview.sizeThatFits(_:)` measures a child against a `ProposedViewSize`:
  - `nil` (unspecified) means ideal size;
  - `.zero` means minimum size;
  - `.infinity` means maximum size;
  - finite values are measured as given.
- `place(at:anchor:proposal:)` sets a child's position. `anchor` is a named `UnitPoint` (default `.topLeading`) or `CGPoint(x:y:)` in unit coordinates. Children left unplaced are centered.
- From JavaScript, call `defineLayout(name, props => ({ sizeThatFits, placeSubviews }))` from `@mun-ui/core`.

## How it renders

The container is a `div[data-mun="Layout"]`. Its children are:

- a zero-height, `aria-hidden` probe that measures the offered width;
- one slot `div` per child. Slots are keyed, and each `ForEach` row gets its own slot.

| Concern | Design |
| --- | --- |
| Proposal | Width is the container's content width, read from the probe. Height is unspecified, as in a vertically scrolling page. The layout's bounds are centered horizontally in the offered width. |
| Measuring a child | The slot is laid out at `left/top: 0`. Its width depends on the proposal: `max-content` for unspecified or ∞, `min-content` for 0, and a px width or `max-width` for a finite proposal (flexible children such as TextField take the full px). The slot is then read with `getBoundingClientRect`. Results are cached within one pass. |
| Placement | The slot gets absolute `left/top/width/height`. The container gets `display:block` and an explicit height. Its size is mirrored in `data-mun-layout-size="WxH"`. |
| Server rendering / no JS | The fallback arrangement is CSS: a wrapping, centered flex row with an 8px gap. Every child is visible and in source order. |
| First-paint flash | The engine attaches through an element ref, and the first pass runs synchronously inside the renderer's commit or hydration. The first painted frame is already the measured arrangement. |
| Hydration | The server markup carries the same probe, slots and keys, so hydration adopts those nodes (verified to be the same DOM nodes). The ref then runs the first pass. |
| Relayout | Four sources trigger a relayout: <ul><li>a `ResizeObserver` on the probe, which reacts only to a changed offered width;</li><li>a `MutationObserver` on the subtree (children added or removed, text, attributes);</li><li>`document.fonts` `loadingdone`;</li><li>image `load` events.</li></ul> `relayout(element)` forces a pass. |
| No measure↔place loops | <ul><li>The engine's own style writes are filtered out of mutation records, and pending records are discarded after each pass.</li><li>The observed probe has a fixed zero height, so its size never depends on placement.</li><li>A frame allows at most 6 passes. Later passes wait for the next animation frame, and a warning is logged once.</li></ul> |
| State, focus, a11y order | Placement only writes inline geometry. Child DOM nodes are never moved or recreated, so state, focus, selection and source/tab/reading order are preserved. |
| Errors | User code may throw, or return a size or position that is not finite or is negative. In either case the container's original styles are restored, which shows the fallback arrangement. The container gets `data-mun-layout-error`, and `console.error` reports the error once. The rest of the screen keeps rendering. |
| Cleanup | Unmounting detaches the ref, which disconnects both observers and removes the listeners. Detach is deferred by one microtask, so a re-render that swaps the ref keeps the engine. |

## Not supported

- **Native and Semantic UI IR:** `compileMunUiProgram` and every native backend reject `struct X: Layout` with an error of this form: `File.mun:N: custom Layout 'X' is unsupported by the Mün semantic UI IR and native backends`.
- **Out of scope for now:** layout caches, `LayoutValueKey`, spacing negotiation (`ViewSpacing`), `AnyLayout` and animated layout transitions.
  - The `cache: inout ()` parameter is accepted and ignored.
  - The third argument passed to `sizeThatFits` and `placeSubviews` (`LayoutContext`) is reserved for cache, layout values and spacing.
  - A placement records the proposal it used, so a future transition can interpolate between two placement sets.
- **Proposals:** height proposals are always unspecified, and the subview proposal you pass to `place` is applied as the slot's size proposal.
