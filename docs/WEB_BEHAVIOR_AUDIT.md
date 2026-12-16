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
| Compiler | `Toggle(isOn:) { label }`, `Button(action:) { label }`, `Link(_:destination:)`, `List(data, id:) { }` | Compiled, then threw `MunInitializerError` when the View was created | Fixed |
| Compiler | `.sheet(isPresented:) { }`, `.alert(_:isPresented:) { actions }` | `is not a function` | Fixed (modal dialog in a `display: contents` host; an alert's actions dismiss it) |
| Compiler | `Button(role:)`, `Image(systemName:)`, `Label(_:systemImage:)` | Threw at View creation | Button roles are now supported on web ([forms](FORMS.md#buttons-in-a-form)); SF Symbols are still rejected at compile time |
| Compiler | `LinearGradient(colors: [.red, .blue], ...)` as a builder child | `[.red, .blue]` was a syntax error; the gradient itself already painted | Fixed |
| Compiler | `.rotationEffect(.degrees(x))`, `.radians(x)`, `.padding([.top, .leading], n)`, `Slider(value:in: 0...100, step:)`, `ForEach(0..<n)` / `1...n` | Syntax errors | Fixed (ranges lower to a sequence carrying `min`/`max`) |
| Compiler | Nested quotes in string interpolation (`"\(x ? "a" : "b")"`), a `body` that is a bare `if` | "Unclosed ( block" / "Expression expected" | Fixed (bare `if` builds into a `Group`) |
| Compiler | Other implicit-member calls with arguments (`.thinMaterial(1)`) | TypeScript parse error | LIMITED: still rejected; write the owning type |
| Controls | `Picker("t", selection: $x) { Text("A").tag("a") }`, `Stepper("t", value: $n, in: 1...5, step: 2)` | Compiled with a misleading "requires a Binding" diagnostic | Fixed |
| Renderers | React: handlers for one event, long-press state across re-render, tap after a long press, bare `TextField` `onSubmit`, `fill`/`stroke` | Replaced, lost, reported, ignored | Fixed in the React renderer |
| Renderers | Vue: the same set | Handlers already composed through `cloneVNode`; the rest matched React | Fixed in the Vue renderer |
| Renderers | React/Vue `.transition(_:)` | Normalized to a Transition in core; neither renderer animates removal | LIMITED: no removal animation in React/Vue |
| Focus | Tab order skips disabled controls; `focusable(_:_:)` reports focus; `FocusScope` traps Tab and restores focus on removal | Chromium: a, c, d, f | PASS (WebKit skips buttons in Tab traversal by default, as Safari does) |
| Drag and drop | `draggable` + `dropDestination(_:_:_:)` with a real drag | Payload delivered; `isTargeted` true then false | PASS |
| Media | `Video(_:true)`, `Audio(_:true)` | `<video controls>` / `<audio controls>` | PASS (element check, no playback) |
| Media | `Image(dataURL)` with an SVG data URL | No `src` | By design: the URL policy accepts only base64 raster data URLs |
| Lazy | `LazyVStack` of 200 rows scrolled with the wheel | Windowed to 16 rows; WebKit raised "ResizeObserver loop completed with undelivered notifications" | Fixed (row measuring runs on the next frame) |
| Lazy | `LazyHStack`, `Grid(columns: 3)` | Laid out as specified | PASS |
| Safe area | `ignoresSafeArea()`, `safeAreaPadding(10)` | `env(safe-area-inset-*)` margins and padding | PASS (no insets exist in a desktop browser, so only the CSS was observed) |
| Transitions | `contentTransition(.numericText())` with a State change | Text updated; no visual assertion | PASS (value only; the animation was not inspected) |
| Controls | `RadioGroup` arrow keys and disabled rows, `TextEditor` and `TextField` input including `é` and external reset, `Menu` arrow/Enter | Worked | PASS |
| Controls | `Stepper` increment/decrement, bounds, labels | Worked | PASS (the old "increment-only" limitation was stale and is removed) |
| Transforms | `scaleEffect`, `rotationEffect`, `offset` on bare `Text`, `Link`, `Button`, `Toggle` | Transformed | PASS (the old "bare inline Text is not transformed" limitation was stale and is removed) |

## Rejected by the compiler (loud, not fixed)

`.background(_:in:)` and implicit-member calls with arguments other than the
angle forms above.

## Not probed

Hot reload, devtools, desktop APIs, progressive-blur, the Astro adapter, video
and audio playback, and the visual quality of `contentTransition`.
