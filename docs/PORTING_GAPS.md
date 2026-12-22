# Porting gaps

Gaps found by porting real misutgaru screens from Vue to `.mun`, ranked by how
much they cost the port. Each entry names the screen that found it and the
workaround it forced. Fix from the top; add a row whenever a port needs a
workaround.

Evidence so far: 43 component ports, and the first whole page
(`pages/settings/email.mun`, misutgaru `31367c110f`). Across the 43 component
ports: 468 `Element(...)` calls against 44 stacks, 35 raw `<button>`s, and no
`TextField` or `@Binding` before the Email page.

| # | Gap | Found by | Workaround in the port | Cost |
|---|-----|----------|------------------------|------|
| 1 | **`.mun` modules have no TypeScript types.** Consumers keep one global `declare module '*.mun'` listing every export of every file by hand (`src/types/mun.d.ts`, 54 lines). | every island | Add a line per export; types drift silently | **fixed**: generated `x.d.mun.ts` sidecars (`munPlugin({ declarations: true })` or `mun-types`) with `allowArbitraryExtensions`; see [local development](LOCAL_DEVELOPMENT.md#8-typescript-types-for-mun-imports) |
| 2 | **`@State` cannot be seeded from a prop.** `@State var draft = input.email` fails with "Cannot find 'input' in scope"; there is no `init` / `State(initialValue:)`. | Email | Each value is a `null` override over the prop, read through a computed property, written through `Binding(get, set)` | **fixed**: an initial value may read properties; it is evaluated once per View identity, as in SwiftUI. Use `.id(...)` to reset |
| 3 | **Computed property without a type annotation becomes a stored property.** `var types { a ?? b }` compiles silently into a required initializer parameter, and fails only at runtime ("No matching initializer … (input, services, types)"). | Email | Annotate: `var types: [String] { … }` | **fixed**: now a compile error naming the property |
| 4 | **Island ceremony.** Each island is three files: the `.vue` host, a `hybrid/*.ts` bridge with a hand-written `import.meta.hot.accept`, and the `.mun` view. Inputs must be frozen snapshots, with localized text copied key by key. | every island | Copy the pattern | medium per page |
| 5 | ~~**`TextField` is always `type="text"`.**~~ **Fixed:** `.textContentType(.emailAddress)` gives `type="email" autocomplete="email"`, `.keyboardType` sets `inputmode`, and `SecureField` is `type="password"` ([text input semantics](FORMS.md#text-input-semantics)). | Email | Fixed (verified in SSR, hydration and Chromium) | — |
| 6 | **The vendored copy ships stale `dist`.** misutgaru's `packages/modules/Mun` had current `src` but `dist` without `form.js`, so `@mun-ui/core/form` failed to resolve. | Email | Rebuilt the vendored packages by hand | low once fixed; confusing when hit |
| 7 | **Wrong `ForEach(id:)` argument found only at runtime.** `id: x => x` (a closure, not a key path) passes the compiler. | Email | `id: \.self` | low |
| 8 | **The settings search index reads only `.vue` templates.** Inner `SearchMarker`s with their own keywords and scroll targets cannot live in `.mun`. | Email | Keywords merged onto the outer marker; jump-to-section is lost | low, misutgaru-side |
| 9 | **Form reset skips `Stepper`.** It has no element holding its value, so `Button(role: .reset)` leaves it unchanged. | Stage 1 review | Set the Stepper's `@State` in the reset Button's action | low |
| 10 | ~~**`.animation(_:value:)` on a custom View does not reach the modifiers inside its body.** The change commits instantly, or uses the ambient `withAnimation` curve instead.~~ **Fixed:** the animation drives everything inside the View it is attached to; the innermost `.animation` whose value changed wins ([animation scope](SWIFTUI_PARITY.md#animation-scope)). | Tangram demo | Fixed (verified in Chromium) | — |
| 11 | ~~**`ZStack { ForEach }` lays the items out in rows.** The whole `ForEach` counts as one child, so its items do not overlap.~~ **Fixed:** every View of a `ForEach`, `Group`, `if` or custom View overlaps and follows the stack's alignment. | Tangram demo | Fixed (verified in Chromium) | — |
| 12 | ~~**`GeometryReader` does not fill the offered height,** and content sized from the proxy stops it from shrinking on resize.~~ **Fixed:** it fills both axes and follows a resize both ways. Without a definite height (a scrolling page) it hugs its content. | Tangram demo | Fixed (verified in Chromium) | — |
| 13 | ~~**The first `.background(color)` change after mount jumps.** Every later change interpolates.~~ **Fixed:** the first change interpolates too, and an image or gradient keeps its `alignment` when it changes. | Tangram demo | Fixed (verified in Chromium) | — |
| 14 | ~~**`Button(action:) { label }` renders an empty button.** No diagnostic for the trailing label closure.~~ **Fixed:** the trailing closure is the label when the action is a name (`action: save`) too, with or without `role:`, and `Button("Title", action: save)` compiles. | Tangram demo | Fixed (verified in Chromium) | — |
| 15 | ~~**Unsupported names pass the build and fail at runtime.**~~ **Fixed:** `new Namespace(...)` resolves to the web runtime built-in. `.contentShape` after `GeometryReader` gives a source-located unsupported-modifier diagnostic. | Tangram demo | Fixed (verified through Vite) | — |
| 16 | ~~**`.contentTransition(.numericText())` keeps the old text colour.** The overlay copies the colour at the start, so text is unreadable while the foreground also animates.~~ **Fixed:** the moving text has the live colour on every frame, set on the `Text` or inherited, also when the colour changes mid-roll. | Tangram demo | Fixed (verified in Chromium and WebKit) | — |
| 17 | **A stack that changes size in an animation stretches its content.** `ZStack { if on { big }; small }`: when `on` turns off in `withAnimation`, the stack's size change is a scale, so `small` is drawn enlarged and shrinks back. SwiftUI never scales the content. | Tangram demo | A fixed `.frame` that keeps the stack's size constant | medium: visible on any animated insert or removal |
| 18 | **A fixed frame shrinks beside a flexible View.** In `VStack { a.frame(height: 100); b.frame(maxHeight: .infinity) }` the first frame gets less than 100 (the same for `width` in an `HStack`, and beside a `ScrollView` or `GeometryReader`). SwiftUI never shrinks a fixed frame. | `GeometryReader` fix (row 12) | `.layoutPriority(20)` on the fixed frame | medium: silent |
| 19 | **A stack does not see a `GeometryReader` inside a custom View's body.** `VStack { Chart() }` hugs its height when `Chart`'s body is the reader, because View bodies are not evaluated to choose a stack's height. | `GeometryReader` fix (row 12) | `Chart().frame(maxWidth: .infinity, maxHeight: .infinity)` | medium: silent |
| 20 | **A keyword in a comment changes how a builder compiles.** With `// for height.` above `Fill(name: "right")` in a `VStack`, the call compiles to `Fill(name, "right")` and throws "No matching initializer". `needsStatementAwareViewBody` in `packages/compiler/src/pipeline.ts` tests for keywords without skipping comments. | `GeometryReader` fix (row 12) | Reword the comment | low, but confusing when hit |
| 21 | ~~`.background(x, alignment: .bottomTrailing)` does not compile.~~ **Fixed:** the compiler lowers the alignment separately from the background style. | `.background` fix (row 13) | Fixed (verified in Chromium against SwiftUI) | — |
| 22 | **A native `Button` always draws its own bezel**, takes only a literal title at 16pt, and keeps its intrinsic size inside a smaller `.frame`. | settings-dungeon demo | A Button at `.opacity(0.01)` with the look in a layer above it, `.allowsHitTesting(false)` | medium: every custom control |
| 23 | **On the web a stack of custom Views takes the full offered width** where native hugs its content. | settings-dungeon demo | An explicit `.frame(width:)` on the stack | low |
| 24 | **On the web the empty area of a framed stack is a hit target** and swallows clicks meant for the layer below. | settings-dungeon demo | `.allowsHitTesting(false)` on the upper layer | low once known |
| 25 | **Native needs literal font sizes and animation arguments**, and its actions have no local variables. | settings-dungeon demo | An `if` with two `Text`s; scratch `@State` values | medium |
| 26 | **On the web a `Color` or shape does not expand its stack.** `VStack { Color.red; Text("A") }` and `ZStack { Color.blue; Text("A") }` hug the text; SwiftUI fills the offered size. `acceptsProposal` in `packages/core/src/graph/proposal.ts` does not count them as flexible. | Modifier order work | `.frame(maxWidth: .infinity, maxHeight: .infinity)` on the stack | medium: silent |
| 27 | **On the web a `ScrollView` fills the offered width** where SwiftUI takes the width of its content. | Modifier order work | An explicit `.frame(width:)` | low |
| 28 | **An `.overlay` larger than its View is not centred on it.** `Text("A").overlay(alignment: .top) { big }` puts `big` at the leading edge. | Modifier order work | An `.offset` | low |

## Not gaps

- `Element(...)` with CSS-module class names is mostly a migration choice: ports
  keep the existing SCSS so pixels match. It is not missing API by itself.
