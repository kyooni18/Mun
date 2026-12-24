# Changelog

## Unreleased

- `Text("a").bold() + Text("b")` and `Text("\(Text("a").bold()) b")` make one Text with a font and colour per
  run. They used to compile and show `[object Object]` ([text](SWIFTUI_PARITY.md#effects-and-text-on-the-web)).
- `.dropDestination(for: String.self) { items, location in } isTargeted: { over in }` compiles in `.mun`;
  it used to stop with "Cannot find 'items' in scope". **Behaviour change** on the web: a `String`
  destination receives text such as `"123"` as a string, `location` is in the destination's own
  coordinates (it used to be the window's), and an outer `.draggable` no longer replaces the payload
  of an inner one.
- **Layout change:** on the web (DOM, SSR, React, Vue) modifiers keep their order and repeats, as in
  SwiftUI. A chain used to be merged into one style where the last value won. What an app may notice:
  - `.background(c).padding()` no longer paints the outer padding, and `.padding().background(c).padding()`
    has both paddings.
  - Repeated `padding`, `offset`, `rotationEffect`, `scaleEffect`, `opacity` and `shadow` combine.
  - `.frame(width: 40).padding(8)` is 56 wide; the padding used to come out of the 40.
  - `.opacity`, `.offset`, turns, scales, clips and filters no longer affect a `.background` written after them.
  - The innermost `foregroundStyle` wins, also when it is in a View's body.
  - `.background { View }` paints behind the content; it used to cover it.
  - Padding, background and other drawing modifiers after `.onAppear`, `.task`, `.onChange`, `.onKeyPress`
    and the like work; they used to have no effect.

  A chain gets an extra wrapper element only where its order needs one ([modifier order](SWIFTUI_PARITY.md#modifier-order-on-the-web)).
- **Layout change:** a `ForEach`, a `Group` or an `if` with several Views inside a `ZStack` now
  overlaps its Views and follows the stack's `alignment`, as in SwiftUI. They used to form rows;
  wrap them in a `VStack` to keep that.
- **Behaviour change:** in `@mun-ui/web` the empty area of a stack no longer takes clicks, as in
  SwiftUI, so controls in a layer below it work. `.onTapGesture` and `.onHover` on a stack no longer
  fire there; put `.contentShape(Rectangle())` before them to keep that. `.contentShape(_:eoFill:)`
  is new ([hit testing](SWIFTUI_PARITY.md#hit-testing-on-the-web)).
- **Motion change:** the first `.background(color)` change after mount animates like every later one;
  it used to jump. A `.background` image or gradient keeps its `alignment` when it changes.
- **Motion change:** text in a `.contentTransition` follows a `foregroundStyle` that animates at the same
  time, set on the `Text` or on a container. It used to keep the old colour or fade in from transparent.
- Experimental: `mun App.mun` runs a single file with live reload and `mun build App.mun` writes one
  self-contained HTML page. Both need Bun and no project. `pnpm player:build` compiles them into one
  executable.
- The shared-memory animation and execution workers start in browsers. They awaited a Node import
  before listening, so the page's first message was lost and startup never finished.
- `.contextMenu { }` on the web: Buttons, Toggles, Pickers, Sections, Dividers and submenus, opened
  by secondary click (text fields keep the platform's menu). The items are built only while it is open.
- `Menu { content } label: { }`.
- `setMenuPresenter(request => …)` in `@mun-ui/web` lets a host draw `Menu` and `.contextMenu` as
  native menus. It receives the items as data (title, enabled, checked, destructive, `help`, and the
  `data-mun-symbol` of an icon) and resolves to the chosen `id`; the action is looked up again in the
  rendered View at that moment. Without one the page draws the menu, now styled as a popup.
- A `.mun` `body` that lists several Views (`var body: some View { Text("a") Text("b") }`) renders
  all of them; only the first was rendered before.
- `Picker { }` rows may come from `ForEach` and from `if` blocks.
- Settings-style forms: `Form { … }` (no submit action; a container of Sections), `Form` usable in
  `.mun` without an import, `.formStyle(.grouped)` (web: macOS grouped cards, switch Toggles,
  stacked Stepper arrows, borderless trailing text fields), `Section { } header: { } footer: { }`,
  `LabeledContent(_:content:)` / `LabeledContent(_:value:)`, and
  `TextField`/`SecureField(_:text:prompt:)` on the web. `Section` now renders its parts in
  `[data-mun-section-header]`, `[data-mun-section-content]` and `[data-mun-section-footer]`
  elements. Controls do not show their own title inside a Form; wrap them in `LabeledContent`.
- `.confirmationDialog(_:isPresented:titleVisibility:actions:message:)`, `.sheet(item:)`,
  `@Environment(\.dismiss)` inside a sheet and `.keyboardShortcut(.defaultAction / .cancelAction)`.
- Alerts follow SwiftUI: Return presses the default button, Escape the cancel button, focus starts
  on a TextField, the default or the cancel button, a click outside no longer dismisses, a click on
  a TextField or padding inside no longer dismisses, and an alert without actions has "OK". Alerts
  now have the macOS alert look (`--mun-alert-width`, `--mun-alert-accent`, `--mun-tint`).
- A sheet with a cancel button is not dismissed from outside; no sheet closes on a click in its
  own padding.
- `.alert(…) { actions } message: { … }` compiles, and `Text` in a message is shown (it was dropped).
- `if` inside `.sheet`, `.alert` and `.confirmationDialog` content no longer yields an empty dialog.
- `Button(role: .cancel)` carries `data-mun-role="cancel"`.
- `.onKeyPress(_:action:)` and `.onKeyPress(_:phases:action:)` in `@mun-ui/web` and native.
  Handlers hear their whole window; the innermost one wins, and a focused control keeps
  the keys it uses itself (typing, a radio group's arrows).
- `.onContinuousHover { phase in }` in both: `phase.isActive` and `phase.location.x/y`,
  local to the View. The last location is kept when the pointer leaves. Only `.local`.
- `Window(_:width:height:)` renders in `@mun-ui/web`, so a native entry also mounts in a page.
- Native actions accept `if / else if / else`, and `.allowsHitTesting(_:)` with a literal.
- Web: Swift's `if condition { }` without parentheses works inside action closures. It used to
  fail with "'(' expected", although the same statement worked in a view builder.
- Native: `==`/`!=` compare numbers by value. A computed `1` never equalled a literal `1`
  (`n += 1` stores 1.0), so `if n === 1` silently took the other branch.
- Native: Text and shapes paint in authored order. All text used to be drawn after all shapes,
  so a `Rectangle` later in a `ZStack` never covered the text beneath it.
- Web: a `ZStack` paints its layers in authored order. A layer with a corner clip, opacity or
  transform used to cover plain layers after it (a `Text` over a `RoundedRectangle` vanished). This also
  holds for layers inside a `ForEach`, `Group`, `if` or custom View.
- Web: a callback ref is detached from a replaced element before it is attached to the new one.
  In the old order the View lost it, and with it its `.onKeyPress` or `.onContinuousHover`.
  A View carried past a sibling that an `if` just emptied also keeps its listeners and refs.
- Web: `.allowsHitTesting(false)` also covers a `ZStack` or `.overlay` inside it. Their layers
  switched hit testing back on for themselves, so the content still swallowed clicks.
- Native: a window hidden behind others no longer uses a full CPU core while an animation repeats.
  It pauses, and draws again as soon as the platform reports it visible.
- Native: comments between the modifiers of a View compile, as they already did on the web.
- Native: a computed argument such as `Font.system(size: big ? 24 : 13)` is reported as such
  instead of "does not match a supported signature".

## 0.2.5

- Comments may stand anywhere between, beside or after sibling views in a `.mun` view builder.
  A `// note` line used to become a statement of its own and comment out the view after it
  ("',' expected"), and one after the last view of `body` commented out the closing braces.
- The Vite plugin reports a `.mun` syntax error with its line, column and a code frame.
- `Slider("Title", value:in:step:)`: SwiftUI's titled form. The title is the accessible name
  and is not drawn, as on iOS.
- `@mun-ui/web` Slider shows a fractional initial value. `value` was written before `max` and
  `step`, so the browser rounded 0.3 to 0.
- ZStack layers share the stack's 3D space when it is styled `transform-style: preserve-3d`;
  the cell around each layer used to flatten them. Other stacks stay flat.
- Web: `truncationMode(.head/.middle)` no longer cuts text that exactly fits its box (whole-pixel `clientWidth` rounding).
- A `Button` is as flexible as its label, as in SwiftUI: a label framed with
  `maxWidth: .infinity` (or an HStack holding a Spacer) makes the button take the offered
  width, so its hover fill and click area span the row. Other labels still hug.
- `Divider()` in `@mun-ui/web`, React and Vue is now a hairline that follows the stack's axis
  (vertical in an HStack) instead of a raw `<hr>` with browser margins. `--mun-separator`
  sets its colour.
- `.pointerStyle(_:)` (SwiftUI, macOS 15): sets the pointer over a View in `@mun-ui/web`,
  React and Vue output: `.horizontalText` → I-beam, `.link` → pointing hand, `.columnResize`,
  `.rowResize`, `.grabIdle`/`.grabActive`, `.rectSelection`, `.zoomIn`/`.zoomOut`, `.verticalText`,
  `.default` → arrow; nil leaves the container's pointer.
- A comment on the first line of a struct's `var body` no longer makes the view render
  nothing. The body was emitted as `return // comment` with the view on the next line, which
  JavaScript ends at the comment (automatic semicolon insertion), with no error at build or run
  time. Leading comments are now left out of the emitted `return`.
- `@mun-ui/web` `.dropDestination`: the innermost destination owns a drag (events stop
  propagating to outer destinations) and `isTargeted` changes only when the drag enters or
  leaves the element, not when it crosses one of its children, so it no longer flickers.
- A `//` or `/* */` comment directly above a non-async `func` in a class or `@Observable`
  model no longer turns the method into a trailing-closure call (the build failed with
  "',' expected" and no position). Same-line trailing comments are still not skipped there.
- `.mun` built-ins resolve from one compiler registry shared with the language server.
  Lexical scoping lets declarations and imports shadow built-ins, only referenced
  built-ins are imported, and unknown, native-only or un-imported opt-in names are
  reported at their source position (any name, including lowercase typos). `Color.red` and similar value types used to lower
  to an unimported identifier.
- Progressive blur is the first opt-in feature of `@mun-ui/ui`: `@mun-ui/ui/progressive-blur`
  and `@mun-ui/ui/progressive-blur/plan`. `@mun-ui/progressive-blur` keeps working and is the
  same module instance.
- Progressive blur stacks 3 backdrop layers instead of 3–8. Layer strength now grows
  1:3:9 rather than evenly, which keeps the ramp free of ghosted text at a fraction of
  the compositing cost. Adds `layerShares` to the planner.
- `@mun-ui/web` hydration keeps a `ref` and event handlers when a later modifier (for example
  `clipShape`) adds props to the same element during candidate hydration.
- `@mun-ui/web` keeps listeners, refs and animations of a live View that is carried into a
  replacement ancestor element (regressed with the unchanged-style no-op path).
- Struct fields typed `String`/`Int`/`Bool` satisfy TypeScript-typed initializer
  parameters (`Text(title)` no longer reports "No matching initializer").
- `react`, `react-dom` and `vue` are optional peers of their adapters; new projects
  depend on `@mun-ui/ui`.

- Added the first renderer-neutral compiled template/slot IR. Proven intrinsic
  host structure is frozen once at module evaluation, dynamic children retain
  their original graph identity paths as slots, and React/Vue/Web DOM plus Web
  SSR materialize templates through cached renderer-native factories with a
  generic core fallback. Slot identity paths are indexed once at template
  definition, and intrinsic containers can stay templated even when an opaque
  custom View child remains dynamic.
- Added proof-driven compiler AOT optimization: `createNodeCompiled` bypasses
  runtime overload/label/type resolution for proven calls, Swift-style labeled
  arguments are normalized to runtime slots, simple ViewBuilder closures are
  elided, static modifier chains use compact compiled descriptors, and immutable
  View subtrees are hoisted to module scope.
- Added conservative compile-time State dependency metadata with an explicit
  completeness bit. React/Vue skip runtime read discovery only for compiler-
  proven closed bodies and automatically fall back when helpers, shared State,
  or opaque property access can hide reads.
- Expanded performance coverage with raw React/raw Vue client baselines for
  full, single-item, and keyed-reverse updates plus compiled-initializer timing;
  client ratio budgets are configurable CI regression guards.
- Added a pnpm 11-native local-development workflow for completely separate projects: `dev:link`, local scaffolding, workspace-file overrides, direct bundler plumbing links, watch mode, portable local tarballs, and `create-mun` release verification.
- Made the canonical `mun` package renderer-independent at install time: React and the React renderer are optional compatibility peers instead of mandatory dependencies; React, Vue, and Web source-linked consumers now all pass standalone Vite production builds.
- Removed stale local archives and `.pi`/AppleDouble metadata from source, switched every monorepo-internal dependency to `workspace:*`, and isolated legacy React regression tests under the explicit compatibility entry point.
- Hardened canonical Mün parsing/lowering against ordinary TypeScript methods, generators, generics, regex literals, multiline State, qualified View calls, statement-bearing ViewBuilders, and raw-HTML/entity edge cases.
- Made top-level State ownership binding-aware and scope-aware; shared/exported/mutable State remains module-scoped and emits `MUN_STATE_SCOPE` warnings in compiler and VS Code diagnostics.
- Unified concrete View identity and typed `ForEach` keys across React, Vue, and Web, including same-display-name remounts and lazy offscreen State preservation.
- Hardened the Web renderer's commit/ref lifecycle, native event aliases, boolean/ARIA attributes, SVG/XML namespaces, hydration prop reconciliation, and lazy State cleanup.
- Added context-aware source maps, cache-safe TypeScript specialization reuse, renderer parity/browser CI, the medium Showcase fixture, expanded performance workloads, and release-package verification.
- Aligned `Grid`/`LazyGrid` TypeScript overload order with runtime initializer indices, added minified production-bundle Chromium validation for all seven browser fixtures, and made DOM benchmark rounds sequential to remove cross-instance JSDOM scheduling noise.
- Replaced the State/Action Vite macro scanner with a TypeScript AST transform and source maps; generic State calls, lexical scopes, and function-valued actions are preserved.
- Added regression coverage for `examples/App.ts`, transparent Group fragments, shared mutable State ownership, required Component props, JSX modifier typing, JSDOM interaction, and presentation accessibility.
- Added Escape/focus handling for Sheet, a single alertdialog host for Alert, and keyboard/menuitem semantics for Menu.
- Added State owner reconciliation and cleanup for replacement, nested, shared, circular, and unsubscribed object graphs; split mixed macro declarations and added column-level source-map anchors plus diagnostics.
- Added unique Alert IDs, stacked-presentation hydration tests, expanded Menu keyboard behavior, repeated dynamic-dependency tests, fragment stress cases, and SSR hydration coverage.
- Unified experimental geometry naming around `CoordinateNode` and measured `LayoutNode`; expanded the modifier benchmark matrix and added a CI benchmark guard.
- Moved layout experiments, coordinate/observer infrastructure, plugin metadata, and the block-builder transform behind `@mun-ui/ui/experimental`.
- Standardized repository commands on pnpm and added React 18/19 CI coverage plus an opt-in Playwright browser suite.

## 0.1.0

- Made arrays and plain objects stored in `State()` mutation-aware, including nested plain-object updates such as `items.value.push(...)` and `items.value[0].done = true`.
- Kept React elements, frozen values, class instances, `Map`, `Set`, and other special objects outside the mutable-container proxy path.
- Fixed `Spacer(minLength)` so an explicit minimum length is not lost to flex shrinking.
- Expanded React interoperability coverage for `memo`, `forwardRef`, `Raw(...)`, and directly-created React component elements inside Mün layout containers.
- Revalidated TypeScript build, runtime tests, macro transforms, and the React/Vite demo in CI.

## 1.0.0-alpha.3

- Switched Mün state subscriptions to React `useSyncExternalStore` semantics.
- Preserved top-level `State()` declaration order inside macro-generated per-view state factories so later state initializers can reference earlier state values.
- Added typed React props support to `view()` and allowed scoped state factories to initialize from props.
- Expanded runtime coverage for controls, collections, navigation, presentation, SSR portal safety, and state subscription behavior.
- Revalidated TypeScript build, runtime tests, macro transforms, and the React/Vite demo in CI.

## 1.0.0-alpha.2

- Replaced the Vue runtime with React and React DOM.
- Reimplemented Mün elements as React elements while preserving method-style modifiers.
- Reimplemented coordinate-free stack, grid, spacer, scroll, and shape primitives.
- Added React component layout hosts so normal React components remain first-class Mün layout items.
- Reworked `State`, `Action`, and `view` macros for per-component-instance React state.
- Ported controls: Image, Label, Link, ProgressView, Picker, Slider, and Stepper.
- Ported collections: List, Section, LazyVStack, LazyHStack, and LazyGrid.
- Ported navigation and presentation with React Context and React portals.
- Replaced the example app and CI with React/Vite coverage.

## 0.9.x and earlier

The 0.x line was Vue-based. Mün 1.0 intentionally changes renderer rather than maintaining a dual-runtime compatibility layer.
