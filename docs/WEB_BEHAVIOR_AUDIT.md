# Web behavior audit (2026-11-12)

Runtime probes in Playwright Chromium and WebKit with real input, then
regression contracts in `tests/fixtures/desktop-parity` that run in Chromium
and the real Tauri WKWebView (136/136). This table records what was probed;
it is not a claim that unlisted behavior works.

| Area | Probe | Result | Status |
| --- | --- | --- | --- |
| Animation | `.scaleEffect(...).animation(_:value:)` | Stalled only in a hidden document | Fixed in 8c19e06 (separate change) |
| Compiler | `.onTapGesture { }`, `.onHover { }`, `.onSubmit { }`, `.onLongPressGesture { }`, `.overlay { }`, `.background { }`, `.mask { }`, `withAnimation { }` | Rejected with "',' expected" | Fixed |
| Identity | `if`/`else` branches | Shared one identity: `@State` leaked, no `onAppear`/`onDisappear` | Fixed |
| Gestures | `.onLongPressGesture(minimumDuration:) { }` | Action landed in the wrong slot, never fired | Fixed |
| Gestures | `.onHover` + `.onLongPressGesture`, `Button` + `.onTapGesture` | Later handler replaced the earlier one | Fixed (handlers compose) |
| Gestures | Tap after a recognized long press | Tap also fired | Fixed |
| Forms | `.onSubmit` on a `TextField` | Never fired (no form, no submit event) | Fixed |
| Layers | `.overlay(alignment:) { }`, `.overlay { }`, `.mask { }` | Closure content dropped | Fixed |
| Hit testing | `allowsHitTesting(false)` on an upper `ZStack` layer | Layer cell still swallowed input | Fixed |
| Hit testing | Empty area of an upper stack (`VStack { Spacer(); Text }`) over a control | Blocks the control | LIMITED: a container box is a hit target on web |
| Presentation | `Sheet` dismissed through its binding | Focus dropped on `body` | Fixed (Safari does not focus buttons on click, so there is nothing to restore after a mouse click) |
| Transitions | `.transition(.opacity)`, `.move(edge:)`, `.combined(with:)` | Reached the renderer as a string, never animated | Fixed |
| Environment | Ancestor `.environment` value change | Child Views kept the old value | Fixed |
| Hydration | Transformed bare `Text`, keyboard `Menu` | Browser-derived behavior not applied to adopted elements | Fixed |
| Layout | `frame({ maxWidth: Infinity })` from JS | Ignored | Fixed |
| Layout | `List` / `Section` rows | Flowed inline on one line | Fixed |
| Shapes | `Rectangle`, `Circle`, `Capsule`, `RoundedRectangle` | Painted nothing, zero size; `.fill`/`.stroke` missing; `RoundedRectangle(cornerRadius:)` threw | Fixed |
| Shapes | Bare shape in an `HStack`/`VStack` without a frame | No size | LIMITED: give it a frame or use it as a layer |
| Color | `Color.red.frame(...)`, `ZStack { Color.black; ... }` | Not a View at runtime | Fixed |
| Lists | `ForEach` insert/remove/reorder keeps child `@State` | Works | PASS |
| Scrolling | Vertical `ScrollView` with wheel input | Works | PASS |
| Lifecycle | Listener cleanup on dispose | No leaked document/window listeners | PASS |
| Animation | Interrupt mid-flight, unmount mid-animation | Retargets, no errors | PASS |

## Compiles, then throws when the View is created (not fixed)

`Toggle(isOn:) { label }`, `Button(action:) { label }`, `Button(_:role:)`,
`Image(systemName:)`, `Label(_:systemImage:)`, `.sheet(isPresented:) { }`,
`.alert(_:isPresented:) { }`, `Link(_:destination:)`, `List(data, id:) { }`,
`LinearGradient(colors:...)` as a builder child.

## Rejected by the compiler (loud, not fixed)

`.rotationEffect(.degrees(x))`, `Slider(value:in:)` and `ForEach(0..<n)`
ranges, `Picker(_:selection:)`, `Stepper(_:value:)`, `.padding([.top, .leading], n)`,
`.background(_:in:)`, a top-level `if` in `body`, nested quotes inside string
interpolation, `Rectangle().fill(.blue)` with implicit-member shorthand
(`.fill(Color.blue)` works).

## Not probed

Focus/keyboard traversal, drag and drop, `Image`/`Video`/`Audio`,
`LazyHStack`/`LazyGrid`, safe-area modifiers, `contentTransition`, hot reload,
devtools, desktop APIs, progressive-blur, and the React/Vue/Astro adapters.
The React and Vue renderers keep their own modifier tables and did not
receive the web fixes above.
