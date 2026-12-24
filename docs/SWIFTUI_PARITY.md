# SwiftUI API parity

Mün's canonical authoring surface follows SwiftUI: when an API exists in Mün,
a call uses SwiftUI's public name, argument labels, argument order, defaults,
overload shape and closure roles. The pipeline is unchanged by this goal:

```text
.mun source → Mün parser/compiler → Semantic UI IR → mun-runtime → native renderer
```

Native is the primary target. Web, React and Vue are compatibility backends:
their limitations are recorded separately and never downgrade a native claim.

The generated [parity report](SWIFTUI_PARITY_REPORT.md) lists every claimed
overload, its terms, and every deliberately unsupported API.

## Vocabulary

Each overload carries three independent facts.

**Source contract** — does Mün accept SwiftUI's spelling?

- *source-contract parity*: the SDK title with every label, order, default and
  closure role, accepting the same argument families.
- *source-contract subset*: the SDK title, but narrower arguments (for example
  a string literal where SwiftUI takes `LocalizedStringKey`). The manifest says
  exactly what is left out, and anything outside the subset is a compile-time
  diagnostic, never a runtime failure.

**Native semantics** — what does the native runtime do with it?

- *native semantic parity*: observable behavior matches SwiftUI on macOS
  (layout, state, accessibility, input) within the documented global
  divergences.
- *deliberate divergence*: implemented on purpose with a documented
  difference (for example, `Picker` always uses the radio-group style).
- *compatibility-only*: no native implementation. The API exists only for the
  legacy graph (`.mun.ts`, React, Vue, DOM), and canonical `.mun` rejects it.

**Web** — *web parity*, *web approximation* (browser semantics stand in), or
*web unsupported*.

The native divergences in the report cover localization, the fixed dark
appearance, default metrics and typography.

On the web, named system colors use the standard macOS SwiftUI palette in both
appearances. They follow the browser’s color scheme and a
`.preferredColorScheme(.light)` or `.preferredColorScheme(.dark)` scopes the
override to its view and descendants. Explicit CSS color strings keep their CSS
meaning. The DOM renderer installs the default scheme once per document. An SSR
HTML shell can include `<meta name="color-scheme" content="light dark">` in its
head so the first paint follows the scheme.

## Native Button layout

Native buttons follow macOS SwiftUI control metrics. The label defaults to
13pt and accepts inherited and local font modifiers. The automatic style
uses 12pt horizontal and 4pt vertical insets around the label with Mün's
bezel paint. The plain style leaves the label's own paint and dimensions.
A fixed frame outside the button sets its reported size. A larger, fixed-size
label can overflow the frame and still follows its alignment, as in SwiftUI.

## Source of truth

The contract has three parts, and checks keep them consistent:

| Part | Where | What it holds |
| --- | --- | --- |
| SDK snapshot | `api/swiftui-symbols.snapshot.json` | Public SwiftUI + SwiftUICore declarations from the installed Xcode SDK |
| Parity manifest | `packages/core/src/api-manifest.ts` (`@mun-ui/core/swiftui-manifest`) | Claimed overloads, their parameters and the three facts above; Mün extensions; compatibility-only spellings; unsupported APIs |
| Native lowering | `nativeViews`, `nativeModifiers` and the value tables in `packages/compiler/src` | One implementation per claimed native signature |

The manifest is not a runtime API. It lives on its own subpath, so canonical
`@mun-ui/core` exports stay backend-neutral.

### The SDK snapshot

The snapshot is generated, never written from memory:

```sh
pnpm snapshot:swiftui
```

This runs `swift-symbolgraph-extract` for SwiftUI and SwiftUICore against the
selected Xcode's macOS SDK, with the target pinned to the SDK version. Its
header records:

- Xcode version and build;
- SDK name, version and build;
- target and modules;
- the full public symbol count and digest;
- the digest of the stored entries.

The stored entries are a deterministic reference subset, one sorted entry per
line: nominal types, initializers, static members, and members of `View`,
`Shape`, `Text`, `Image`, `Color`, `Animation` and `AnyTransition`, each with
its declaration and macOS availability. Two runs on the same Xcode produce
byte-identical files. `--full-output <path>` writes the complete extraction
for investigation.

Regenerate it only when the project moves to a new reference SDK, and commit
it with the manifest changes that the new SDK requires. Ordinary builds and
tests never regenerate it.

### Checks

`pnpm test:parity` runs as part of `pnpm test` and CI. It runs three steps:

1. `pnpm check:swiftui-manifest` compares every native claim with the
   compiler's lowering tables, in both directions, so no claim lacks an
   implementation and no implementation is unclaimed. It also:
   - compiles each compatibility-only spelling and expects a
     "compatibility-only" diagnostic;
   - checks that unsupported APIs are not also claimed;
   - checks the legacy graph's mapping.
2. `pnpm check:swiftui-snapshot` verifies each SDK-shaped claim against the
   snapshot:
   - the type exists, and the exact title exists;
   - labels and order, SDK defaults versus optional parameters, Binding
     parameters, and closure parameters all match;
   - the API is available on macOS;
   - SDK deprecation is acknowledged in the manifest;
   - every "unsupported" entry is real macOS SwiftUI API.

   A hand-edited snapshot fails its digest.
3. `node scripts/swiftui-parity-report.mjs --check` fails when the generated
   report is stale. Regenerate it with `pnpm report:swiftui-parity`.

The report deliberately has no coverage percentage. SwiftUI's surface is open
ended, so counts of claimed and listed-unsupported APIs are reported instead.

### Rendering on the web

The checks above compare names and signatures. Whether a modifier *looks* like
SwiftUI is checked by a table of snippets, `tests/swiftui-rendering/table.mjs`:

```sh
pnpm build && pnpm test:browser:swiftui        # any machine
pnpm snapshot:swiftui-rendering                # Mac only, after changing the table
```

The first command compiles each snippet through the Vite plugin, renders it in
headless Chromium and compares it with `swiftui.json`, which holds what SwiftUI
made of the same snippet: its layout size, the area it paints, colours of flat
areas, and the average colour. System colours are compared exactly with
`Color.resolve(in:)` in light and dark; everything else has a tolerance for fonts
and antialiasing. `--filter <text>` runs some rows, and `--images <folder>` (on
both commands) keeps the pictures, named by row number.

Known differences are listed in the table with the work item that will fix them.
The run fails on a difference that is not listed and on a listed one that is gone.
A row marked `deliberate` stays different:

- `Image(systemName:)` is a compile error on the web, including when chained with
  `.imageScale`, `.symbolRenderingMode` or `.symbolVariant`. Use a Mün vector symbol
  for scalable artwork.
- `Color.accentColor` requires an app or system accent source. On the web, use
  an explicit color such as `Color.blue`.
- The compiler rejects `.safeAreaInset` and `.glassEffect` on the web. Use a
  stack for a bar beside the content or a translucent background for a glass-like fill.
- `buttonStyle` and `controlSize` are [web themes](WEB_CONTROL_STYLES.md) and do
  not copy the size of macOS buttons. An unstyled Button, including one with
  `.keyboardShortcut(.defaultAction)`, looks as the browser draws it.
- A stack without `spacing:` follows SwiftUI on macOS: 8 points between Views, none between two
  Texts in a `VStack`, about 5 from a box down to a Text, and a `Spacer`'s minimum length is that
  spacing. On the web the pair rules look at sibling elements, so Texts inside a nested stack or a
  `Label` count as boxes, lazy stacks use 8 throughout, and server HTML (and the React and Vue
  renderers) has the flat 8 until the web runtime mounts. `--mun-spacing` in CSS changes the web default. Native applies
  the same neighbour rules at layout.
- A `Text` cut by `.lineLimit` keeps the width of its text. In SwiftUI the ellipsis can widen it.

Named web fonts use macOS SwiftUI metrics to match the rendering reference.
Browser font families supply the glyphs, and native font metrics remain target-specific.
`Text` without a font takes the page's font, so
the test page sets the macOS body text: `13px/16px system-ui`. `ImageRenderer`
cannot draw glass, AppKit-backed controls or a material over a page; those rows
compare the size only, or the size and area.

## Diagnostics

The web compiler resolves implicit members using the modifier argument's type.
For example, `.foregroundStyle(.red.opacity(0.5))` supplies a color, and
`.font(.title.bold())` supplies a font. An unknown modifier such as
`.color(.red)` reports its source position and suggests `.foregroundStyle(.red)`.

A canonical call resolves against the manifest's overloads for that name. A
call that fits none of them is a compile error naming the closest overload and
the reason, followed by `Mün supports: …` and every valid signature:

| Problem | Example message |
| --- | --- |
| Unknown or wrong label | `it has no argument label 'value:' (labels: isOn:)` |
| Order | `argument 'maxWidth:' must come before 'minHeight:'`, `the unlabeled argument must come before 'isOn:'` |
| Missing or extra argument | `it requires 'text:'`, `it has too many arguments` |
| Missing label | `argument 1 needs the label 'minLength:'` |
| Value for a Binding | `A Binding is required, but 'on' is a value — pass $on` |
| Binding for a value | `'value:' takes a value, not a Binding — remove the $` |
| Closure role | `'perform:' requires a closure`, `it does not take a trailing closure` |
| Argument type | `'value:' expects Double, received String` |
| Known SwiftUI overload Mün lacks | `Toggle(_:systemImage:isOn:) is a SwiftUI initializer that Mün does not implement` |
| Unimplemented parameter | `.frame(idealWidth:) is not implemented in native Mün …` |
| Compatibility-only API in `.mun` | `… is compatibility-only …`, with the canonical replacement |
| Unknown SwiftUI View/modifier | the unsupported reason from the manifest |

## The Mün language boundary

Canonical `.mun` is Swift-derived. The table classifies every construct.

| Construct | Status |
| --- | --- |
| `struct Name: View { var body: some View { … } }`, `@main` | Swift-derived (canonical entry) |
| `@State var`, `@Binding var`, `let`, `var`, inferred types from literals | Swift-derived |
| `private` / `fileprivate` members | Swift-derived; see below |
| `String`, `Int`, `Double`, `Bool`, `[T]`, `[K: V]`, `T?`, `nil`, `[:]` | Swift-derived (canonical types) |
| `if` / `else if` / `else`, ternary, `switch` with literal cases | Swift-derived |
| String interpolation `"\(value)"`, `$state`, `.toggle()` | Swift-derived |
| Trailing closures on Views and modifiers, implicit member expressions (`.leading`) | Swift-derived |
| `Window(_:width:height:content:)`, `Color("#RRGGBB")` | Intentional Mün extensions |
| Record literals `{ id: "a", title: "A" }` and keyed collection actions (`tasks.move(id, by: 1)`) | Intentional Mün syntax (Mün has no value structs yet) |
| `export default App()` | TS/JS compatibility syntax (prefer `@main`) |
| Top-level `const flag = State(false)` with `flag.value` | TS/JS compatibility syntax (prefer `@State`) |
| `string`, `number`, `boolean`, `T[]`, `Array<T>`, `Record<K, V>`, `T \| null` | TS compatibility spellings: a diagnostic in canonical `.mun`, accepted by the legacy `.mun.ts`/React/Vue pipelines |
| `.mun.ts` files, `@mun-ui/core/compat` | Legacy compatibility; never needed for canonical `.mun` |

Rules with defined meanings:

- **Types.** Both spellings normalize to one internal type. A declared
  `@State` type is checked against its initial value (`Int` requires an
  integer), and a `@Binding` against the state passed to it. Arithmetic on
  `Int` uses Double semantics (no integer division); this is a deliberate
  divergence.
- **`private`/`fileprivate`.** The member is internal to its View. It is not a
  memberwise-initializer parameter, so it needs a default value. Passing it
  from a caller is diagnosed, and it cannot be a `@Binding`.

  Swift would make the memberwise initializer file-private instead. Mün's
  stricter rule has the same effect for single-file Views.
- **`@State` ownership.** `@State` is View-owned identity storage, and it is
  never a memberwise parameter. A caller that needs to drive a value passes a
  `@Binding`. Swift lets a caller seed the initial value; Mün deliberately
  doesn't.
- **`switch`.**
  - The subject is a scalar, and cases are String, number or Bool literals or
    comma lists of them. Cases are lowered as equality conditions.
  - The switch must be exhaustive: a `default:`, or both `true` and `false`.
  - Ranges, `where`, `fallthrough`, repeated cases and empty cases are
    diagnosed.
- **Entry.** `@main` selects the entry View. `export default` is accepted, but
  naming a different View from `@main` is an error.

## Subsystems

| Subsystem | Status |
| --- | --- |
| Lifecycle: `onAppear(perform:)`, `onDisappear(perform:)` | Native. Actions run when a View starts or stops being semantically present: an active branch, a live collection item, or a new `.id(_:)` identity. Each runs once per change, never per frame. Disappearances run before appearances. A bounded fixpoint stops cascades and reports a diagnostic. |
| Environment | Lexical only: `foregroundStyle` and `disabled` propagate to descendants. There is no general `EnvironmentValues`/`@Environment` yet. |
| `.task`, navigation, presentation (sheet/alert), toolbars, gestures, PreferenceKey | Not implemented and listed as unsupported. They will be designed in the IR first: navigation before toolbars, and PreferenceKey only when a concrete View needs it. |
| Styles | Only `.pickerStyle(.radioGroup)`. No protocol-level `ButtonStyle`/`ToggleStyle` claims. |

## Native modifier semantics

Modifier order is observable, as in SwiftUI. Mün's native box model has stages
in this order:

1. padding
2. frame
3. background
4. cornerRadius
5. opacity and offset

A modifier written after a later stage wraps the View in a layer. So
`.padding().background(c)` paints the padding and `.background(c).padding()`
does not.

`foregroundStyle` and `disabled` propagate lexically to descendants. Shapes,
`Color`, `ScrollView`, `Spacer` and `ProgressView` take the space they are
offered, and `TextField` takes the offered width. The window centers its root
View and fills only the axes on which the root is flexible.

A native window cannot be resized below what its root View needs: the minimum
is derived from the layout (authored `minWidth`/`minHeight`, fixed frames,
spacing and padding), as described in `NATIVE_ARCHITECTURE.md`. This is
native-only. The web target has no window to constrain: a page or an embedded
island keeps the size its host gives it, and `mount()` sets no content-derived
minimum.

## Stack width on the web

A stack hugs its content unless a child takes the offered width. It decides
before the body of a custom View runs, so the compiler marks each View whose
body asks for no width (`packages/compiler/src/view-width.ts`). When it cannot
tell, for example with a shape, `Element`, `.frame(maxWidth:)` or a CSS length,
the stack takes the offered width. `.frame(width:)` on either the View or the
stack settles it.

## Modifier order on the web

The web renderers merge a chain into the style of one element as long as CSS
paints it in the written order: padding, background and border, filter, clip,
opacity, transform. Repeats on that element combine: paddings and offsets add,
scales and opacities multiply, shadows collect. A modifier that has to draw
outside what the element already has gets a plain wrapper `<div>` in front of
it, for example the second padding of `.padding().background(c).padding()`.

- Controls: font, text, image and control-style modifiers, accessibility labels
  and `.keyboardShortcut` still reach the View itself through a wrapper.
  `.disabled`, gestures and `.className` apply to the outermost box.
- An element that a class or its own style places (`.className`, `.margin`,
  `width`, `flex` or `position` in a style) is never wrapped, because the
  wrapper would not be placed. Its chain is merged as before.
- `.opacity` fades the View as one picture. SwiftUI fades each layer by itself
  unless `.compositingGroup()` is applied, so nested backgrounds show through each other there.

## Effects and text on the web

- `.border` and `.stroke` take no space. They are CSS outlines: `.border` inside the edge, `.stroke`
  centred on it. A focused element shows its focus ring instead of its `.border`; the React and Vue
  renderers keep the border there, so a focusable View with a `.border` needs its own focus style.
- `.shadow` follows what is drawn. A `Text` gets a `text-shadow`, a View with a background or a corner
  radius a `box-shadow`, and anything else (a stack, a framed shape, a clipped View, a second shadow on a
  Text) `filter: drop-shadow()`, which costs more to paint. Give a large animated View a background.
- `.brightness` adds to each channel, with a `contrast()` between two `brightness()` filters.
- `.position` takes the offered space, and its coordinates count from the top-left corner of that space.
- `.cornerRadius` clips the content, including a menu that opens inside it.
- `Text` keeps its line breaks and spaces. The rule is inherited from the element given to `mount`, so
  raw elements inside keep them too. `white-space` on any element below wins. Server-rendered HTML
  has the rule from the moment it hydrates; the React and Vue renderers do not set it.
- `Text + Text` and a Text inside a Text's string, `Text("\(Text("Bold").bold()) plain")`, make one Text whose
  runs keep their own font and colour. A run takes the modifiers SwiftUI declares on `Text` (font, weight,
  colour, underline, kerning and the like); any other one is a compile error that says to put it on the whole.
  `Image` inside a Text is not supported. The compiler finds a Text by its syntax and by the declarations in
  the same file (`let x: Text`, `func f() -> Text`). `a + b` where both names come from another file is not
  recognised, so declare one of them in the file (`let title: Text = a`). Native rejects joined Texts.
- `.lineLimit(2...4)` reserves two lines and cuts after four.
- `Font.system(size:)` has the line height of the macOS system font, to within 2 points.
- `.aspectRatio` and `.scaledToFit` fit a `Color` or shape by height only inside a `.frame(width:height:)`
  with both numbers. Elsewhere the offered width decides.

## Hit testing on the web

As in SwiftUI, a stack, `Spacer`, `Color.clear` or the space a `.frame` or
`.padding` adds to a stack takes no clicks; what is drawn does. Clicks in the
gaps reach the layer below. `.contentShape(Rectangle())` before a gesture makes
the whole area a target, and any other shape limits it to that shape.
`packages/web/src/hit-testing.ts` does this with one zero-specificity style
sheet, so app CSS wins.

What differs from SwiftUI:

- A `Button`, other controls and a `ScrollView` are hit over their whole box,
  also with a plain style. Padding on a `Text` or another leaf is hit too.
- The ring of a `.border` on a stack is not hit.
- A `.background` or `.contentShape` after a gesture can extend that gesture when both are on
  one element. A child outside a non-rectangular `.contentShape` is still hit.
- A View at `.opacity(0)` is still hit. Use `.allowsHitTesting(false)`.
- A stack with a `.className` is left to the app's CSS, and one whose `.style` sets a background or
  scrolls is hit everywhere. `pointer-events: none` in a class around Mün stacks does not reach
  their children; `.allowsHitTesting(false)` does.
- The React and Vue renderers keep the CSS behaviour: the whole box is hit and `.contentShape` has no
  effect.

## Matched geometry

`.matchedGeometryEffect(id:in:)` gives Views a shared identity. When a pass
removes the View that held an id and another View now holds it, or one View's
frame changes, the new frame animates from the old one. This works across
route changes:

```swift
const titles = new Namespace("task-title")   // module level, shared by both routes

RouteLink(task.title, "/tasks/\(task.id)").matchedGeometryEffect(id: task.id, in: titles)
// on the detail route
Text(task.title).matchedGeometryEffect(id: task.id, in: titles)
```

Frames are compared where they appear in the window, so a title returning to
a list row that the router scrolls back into view flies to the row on screen.
An inline element, such as a link, animates as `inline-block` until it comes
to rest.

Differences from SwiftUI:
- `Namespace` is a value (`new Namespace("name")`, or just a string), not the
  `@Namespace` property wrapper. A module-level namespace can be shared by
  Views that never exist at the same time.
- The arriving View scales by one factor (the height ratio) from the departed
  View's top-leading corner, so text zooms instead of stretching. When the
  departed View was a different element, a copy of it follows the arriving
  View and fades out while the arriving View fades in. Reduced motion skips
  the crossfade.
- The animation uses the pass's `withAnimation` animation, or
  `Animation.default` when there is none. A transaction that disables
  animations turns it off.
- The last frame of an id is kept until the id appears again. A detail route
  that loads its data first still grows from the row the user clicked.
- `properties:`, `anchor:` and `isSource:` are rejected. Native Mün has no
  lowering for this modifier.

## Animation scope

On the Web, `.animation(_:value:)` applies to everything inside the View it is
attached to, including the body of a custom View, the layout of a container's
children and their transitions. For each change, the innermost `.animation`
whose value changed wins. One whose value did not change defers to the next one
outside it, then to `withAnimation`. `.animation(null, value:)` turns motion
off for its content.

- A bare `.animation()` covers only the modifiers before it, not nested Views.
- `matchedGeometryEffect` still uses the `withAnimation` curve or the default
  spring, not an enclosing `.animation(_:value:)`.

## Content transitions

`.contentTransition(_:)` accepts the SwiftUI `ContentTransition` values
(`.identity`, `.opacity`, `.interpolate`, `.numericText()`,
`.numericText(countsDown:)`, `.numericText(value:)`) and the Mün extensions
`.blurReplace(radius:)`, `.push(from:)` and `.scale(_:)`. The change animates
when it comes from `.animation(_:value:)` or from a state write inside
`withAnimation { }`.

On the Web, `.numericText` works like an odometer. The old and new strings
are aligned by place from the right, and only the places whose character
changed roll: the old glyph slides out and fades while the new one slides in.
Unchanged digits and separators such as `:` stay still. When the text gets
longer (`9` → `10`), the new leading place rolls in. With no argument, the
direction follows the numeric change (up when the value grows); `countsDown:`
sets it explicitly. Reduced motion swaps the text without animating it. Native
Mün validates the transition but swaps the content without animating it.

```swift
struct Countdown: View {
  @State var secs = 30

  var body: some View {
    VStack(spacing: 12) {
      Text("0:\(secs < 10 ? "0" : "")\(secs)")
        .font(.largeTitle)
        .contentTransition(.numericText(countsDown: true))
        .animation(.easeOut(duration: 0.3), value: secs)
      Button("Tick") { secs -= 1 }
        .disabled(secs == 0)
    }
  }
}
```

Going from `0:10` to `0:09`, both digit places roll down and `0:` stays put.

Words and labels work letter by letter. `.numericText` matches the letters
the old and new text share, in order from the left, and keeps them on
screen; if the new text is wider or narrower, they slide to their new
position. Only the other letters roll: the old ones roll out and the new ones
roll in at their final position. Words roll up unless `countsDown: true` is
given. `.interpolate` matches letters the same way, but the changed letters
fade in place instead of rolling. A shared letter that would have to travel
more than about two letter widths on its own isn't kept: it fades out and a
new copy appears, so letters don't slide across each other. If the letters
can't be measured, or the text is very long, `.numericText` rolls the whole
string and `.interpolate` cross-fades it.

```swift
struct PlayButton: View {
  @State var playing = false

  var body: some View {
    VStack(spacing: 12) {
      Text(playing ? "Pause" : "Play")
        .font(.title)
        .contentTransition(.numericText())
        .animation(.easeOut(duration: 0.3), value: playing)
      Button("Toggle") { playing.toggle() }
    }
  }
}
```

Going from `Play` to `Pause`, `P` and `a` stay on screen while `l` and `y`
roll out and `u`, `s` and `e` roll in. From `Loading` to `Done`, only the `o`
stays.

## Expansion order

To promote another SwiftUI API:

1. Find its declaration in the snapshot. Copy the title and every parameter;
   don't reconstruct them from memory.
2. Add the overload to the manifest with its three facts. A parameter that
   isn't implemented stays in the parameter list and is rejected by lowering
   with a diagnostic.
3. Implement it in the runtime/IR, and add the native lowering keyed by the
   signature.
4. Add a compiled-source example or contract test and negative diagnostics.
5. Run `pnpm test:parity`, `pnpm report:swiftui-parity`, the cargo workspace
   tests and `node scripts/verify-native-contracts.mjs`.

## Web shapes and materials

The web renderer accepts `.background(style, in: shape)` with the default
`FillStyle`, along with `Ellipse()`, `UnevenRoundedRectangle(...)` and
`EdgeInsets(...)` for padding. The uneven rounded rectangle uses CSS logical
corners and uses `corner-shape: squircle` for continuous corners where the
browser implements it.

On the web, `Circle().trim(from:to:)` measures clockwise from the circle’s
right edge. A solid-color fill closes the arc with a chord. The
`.stroke(_:style:)` overload uses `StrokeStyle` for a centered circle outline,
including its cap and dash pattern. These path operations preserve the
proposed frame and keep a circular outline inside rectangular frames.

`.background` and `.fill` accept the five SwiftUI materials from
`.ultraThinMaterial` through `.ultraThickMaterial`. White, black and grey
backdrops come out within 3 levels of SwiftUI in both color schemes. Coloured
backdrops are less exact, because CSS clamps colours between filters and one
filter serves both schemes: a saturated backdrop in dark mode is paler
than in SwiftUI (pure red behind a regular material gives red 146 against 189).
The rendering table samples blue/orange, purple/green and plain backdrops,
including forced dark mode. The
[initial light-mode comparison](swiftui-material-comparison.png) shows the
earlier tint and blur settings.

`.rotation3DEffect` accepts Swift's `axis: (x:y:z:)` syntax. An immediately
preceding fixed-width and fixed-height frame gives the renderer the size
SwiftUI uses to scale perspective. For other views, the browser updates
perspective from the larger layout dimension when the view is resized.
Server-rendered HTML for those views uses the default CSS distance until the
browser measures the layout.

On the web, `.redacted(reason: .placeholder)` paints one bar per line of text
and replaces the paint of raster images and vector symbols with a tint over
their existing boxes. These effects keep their layout and follow nested
`.unredacted()` scopes. As in SwiftUI, every bar but the last fills the width
and the last one follows the text alignment. One difference is deliberate:
SwiftUI lays placeholder text out again with one width for every character, so
its last bar, and sometimes the number of lines, differs from the real text.
Mün keeps the real text's lines, so nothing moves when the content arrives. A
line holding a single word is not stretched.

## Compatibility backends and animation

The legacy View graph (`@mun-ui/core/compat`) serves `.mun.ts`, React, Vue and the
DOM renderer. Its modifiers are listed in the report as compatibility-only, and
Mün-only legacy modifiers are listed too: `margin`, `gap`, `className`,
`withProps`, a parameterless `.animation()` and others.

For these backends, `Animation`, `Transaction`, `withAnimation` and
`withTransaction` live in core. A state write snapshots the active transaction,
so asynchronous renderer updates keep the animation chosen at mutation time.
The DOM renderer interpolates numeric, color and transform values with
`@mun-ui/animation`, retargeting live springs. React and Vue use a style-transition
fallback. These are web approximations. Native motion is implemented in
`mun-runtime` from the Semantic UI IR's motion plans.
