# Performance

Measured results for the authored `.mun` Web path against Vue, React and the
pre-optimization runtime. Everything in the tables is measured; statements under
"Roadmap" are expectations that have not been measured.

## Method

`node benchmarks/compare/run.mjs` builds one production bundle per
implementation and drives the same keyed list (select, edit, insert, remove,
reorder, clear) in headless Chromium. SSR is timed in Node. Numbers are medians
of 15 samples after 3 warmups. Each update sample is the **first** update after a
fresh mount. p99 equals the maximum at this sample count.

Steady-state rows (`op:steady`) time updates 2 to 50 after one mount;
`op:burst` sends two updates before awaiting; `op:focused` runs in a
scrolled container with a focused row button, and fails if focus is lost.
Samples alternate between implementations in one browser run, so machine
load affects both sides alike. A/B comparisons below were measured this way.

Environment: Apple M4 Pro, macOS 27.3.0, Node 26.15.0, Chromium 156, Vue 3.5.44,
React 19.3.1, React Compiler 1.0.0. Raw data, including p95 and deviation, is in
`benchmarks/compare/results/`. Headless timings are not display-refresh timings,
and times below about 0.5 ms are at the timer's resolution.

## 5,000 rows, median ms

"Before" is commit `35cf08e`, the base of this work.

| Operation | Before | Now | Vue | Now / Vue | Target / Vue |
|---|---|---|---|---|---|
| Server render | 14.7 | 4.1 | 1.3 | 3.2× | 1.00× |
| Mount | 80.1 | 72.0 | 41.5 | 1.7× | 1.00× |
| Hydrate | 85.3 | 43.0 | 4.6 | 9.3× | 1.00× |
| Update one row | 54.0 | 6.6 | 1.4 | 4.7× | 0.70× |
| Update a tenth | 54.2 | 8.5 | 1.9 | 4.5× | |
| Update every row | 58.4 | 22.5 | 4.0 | 5.6× | 1.00× |
| Select | 56.8 | 5.4 | 1.4 | 3.9× | |
| Append 100 | 55.9 | 8.6 | 1.5 | 5.7× | |
| Prepend 1 | 58.4 | 7.7 | 1.4 | 5.5× | |
| Remove 1 | 57.6 | 7.9 | 1.1 | 7.2× | |
| Swap 2 | 58.4 | 7.8 | 1.7 | 4.6× | 1.00× |
| Reverse | 187 | 13.6 | 7.6 | 1.8× | 1.00× |
| Clear | 15.0 | 10.8 | 5.7 | 1.9× | |
| Heap (KB) | 3661 | 3978 | 4925 | 0.81× | 1.00× |

Bundle, gzip: entry 154 KB before, 148 KB now (158 KB with lazy chunks); Vue
28 KB, React 79 KB.

Only the memory target is met. At 10,000 rows the ratios are similar: one-row
update 126 → 13.6 ms (Vue 2.6), reverse 1104 → 30.9 ms (Vue 14.8), hydrate
205 → 94 ms (Vue 10.5).

Against React, Mün now wins swap and reverse (7.8 and 13.6 ms against 36 and
37 ms at 5,000 rows) and is slower at most other operations.

## Comprehensive pass, 2026-12-15

Rerun at 100, 1k, 5k and 10k rows (`results/2026-12-15-*`). The machine was
under heavy outside load (load average 5 to 10), and the 10k run was hit
hardest, so its absolute numbers are inflated about 5× for every
implementation. Samples are interleaved, so ratios hold better than absolute
times. Baseline is `113ff70`.

| Goal | Rows | Before | After | Vue | Target | Met |
|---|---|---|---|---|---|---|
| 1. One-row update, steady | 1k | 1.1 | 0.6 | 0.4 | ≤ 1.0 | yes |
| 1. One-row update, steady | 5k | 4.8 | 2.0 | 1.1 | ≤ 1.0 | no |
| 1. One-row update, steady | 10k | 15.1 | 3.6 | 2.1 | ≤ 1.0 | no |
| 1. Select, steady | 10k | 8.2 | 1.6 | 2.0 | ≤ 1.0 | no (beats Vue) |
| 2. Hydrate | 1k | 8.3 | 2.7 | 1.2 | ≤ 10 | yes |
| 2. Hydrate | 5k | 43–68 | 11.2 | 4.9 | ≤ 10 | no (A/B: 10.5) |
| 3. Mount | 5k | 72–117 | 54.4 | 44.8 | ≤ 45 | no |
| 4. Bundle, entry gzip KB | — | 148 | 104.6 ([105.7 on 2026-12-24](#entry-bundle-2026-12-24)) | 28.4 | ≤ 60 | no |
| Heap, KB | 5k | 3978 | 2551 | 4925 | below Vue | yes |
| Heap, KB | 10k | — | 4456 | 9587 | below Vue | yes |

"After" is the final run (`results/2026-12-15-final-compare.txt`, 11 rounds,
load average about 15) unless marked A/B. `benchmark:browser` output is in
`results/2026-12-15-final-browser.txt`.

Cost of the lazy rows: updating every row (`full`) at 5k went from about 24 to
27 ms, because that update builds every unbuilt row at once. Mün was already
5× behind Vue there.

"Quiet A/B" rows are from interleaved runs of the commit before and after
each change, taken when load was lower.

### Goal 1: what changed, and why 1 ms is missed

Each change below was kept only after an interleaved A/B showed it was faster
at 10k rows:

1. Ownership is edge-counted, and a new container that replaces a singly held
   one takes over its edge. A new array with one changed row costs one row of
   ownership work (steady 10.2 → 7.2 ms).
2. The compiler hoists row-independent memo reads (`model.value.selected`) into
   one `outer` call, so a row whose item, index and outer reads are unchanged,
   and whose State was not mutated through a proxy, reuses its key and values
   (14.5 → 9.4 ms).
3. Memo rows are plain objects rather than closures (9.3 → 8.0 ms).
4. Runs of reused rows become one range item, which is checked by a DOM
   pointer chase rather than row by row (6.8 → 5.6 ms).

What remains is five linear passes of about 0.5 ms each at 10k rows: the
app's own `rows.map`, the State snapshot, reading the new array's
descriptors for ownership, the split-row loop and the range pointer check.
The app replaces the whole array on every update, so each update has to look
at every row at least once. Vue pays the same pass. Time therefore still
grows with list size, at about 0.55 µs per row against Vue's 0.32 µs. Making
it flat would need the mutation itself to name the changed rows (for example
`rows[i] = …` through the proxy), which this app does not do.

The first update after mount stays about 3× slower than steady updates,
because State proxies are created the first time user code reads the rows.

Semantic note: a row whose raw object is mutated directly, rather than through
its State proxy, is not redrawn until its identity changes. Proxy mutations
still invalidate every row.

### Goal 1, second pass, 2026-12-24

Interleaved Chromium runs of the build before and after (two runs of 9 mounts
with 49 steady updates each; both medians shown, load average 3 to 4):

| Steady update | Rows | Before | After | Vue |
|---|---|---|---|---|
| One row | 5k | 2.6, 2.6 | 1.1, 1.2 | 2.1, 2.0 |
| One row, two updates in a burst | 5k | 3.8, 3.8 | 1.8, 1.8 | 2.1, 2.0 |
| Select | 5k | 3.7, 3.5 | 1.3, 1.4 | 3.4, 3.5 |
| One row | 10k | 3.8, 3.9 | 1.4, 1.4 | 2.5, 2.4 |
| Select | 10k | 4.0, 2.5 | 1.8, 2.2 | 4.2, 4.0 |

Mount, hydration and the first update after a mount did not move beyond noise.
The comparison entry grew by 721 bytes gzip (136,775 → 137,496) and the heap by
about 1% at 5k rows.

The profile had two descriptor walks of the new array (ownership, then
`ForEach`), a WeakMap lookup per row, and an entry, key string and occurrence
count rebuilt per row. Now the ownership walk remembers the values it read and
`ForEach` compares them with the array; a value at its previous index takes over
the previous child without a lookup; and rows whose keys did not move are copied
from the last render, so only differing rows are evaluated.

The 1.0 ms target at 5k is missed by 0.1 to 0.2 ms. The largest remaining cost is
following `nextSibling` through the rows to prove nobody moved them (about
0.2 ms at 5k), then one ownership walk, one comparison and the app's own `map`.
A mutation in place (`rows[i].label = …`) still re-evaluates every row.

A non-enumerable named property on a plain dense array is no longer tracked for
in-place mutation: finding one takes `Reflect.ownKeys`, which costs more than
the rest of the walk.

### Goals 2 and 3, second pass, 2026-12-24

Interleaved headless Chromium runs at 5,000 rows, before and after (two runs of
31 samples, both medians shown, load average 1 to 3):

| ms | Before | After | Vue | Hand-written DOM |
|---|---|---|---|---|
| Mount, script only | 14.6, 14.8 | 11.3, 11.3 | 6.4, 6.4 | 4.4, 4.4 |
| Mount with layout | 53.7, 53.4 | 50.2, 50.1 | 44.5, 44.1 | 48.1, 47.9 |
| Hydrate, script only | 11.8, 11.8 | 8.9, 9.0 | 6.0, 6.0 | — |
| Hydrate with layout | 47.9, 48.2 | 8.9, 9.0 | 6.0, 6.0 | — |

Hydration meets its 10 ms target. Mount with layout misses 45 ms by about 5 ms:
39 of its 50 ms are the browser's style and layout of the new rows. Under a load that made
Vue 20% slower too, hydration measured 10.5 to 11.3 ms.
Steady updates did not move (one row 0.9, select 0.5 → 0.4, reverse 6.5 → 6.4 ms).
The comparison entry grew by 698 bytes gzip (137,496 → 138,194).

- Hydrating marked the root for preserved spaces, which changed an inherited
  text property and laid the whole server page out again. The root is now marked
  only once a text has such spaces. The script-only number never showed this.
- Mounted rows were parsed in a `<template>`, where Chromium does not use its
  fast parser for simple HTML. They are parsed in a `<div>` now (self time 5.1 →
  2.6 ms), except table parts, whose tags a `<div>` drops.
- The hydration cursor steps past a run of kept rows once, instead of into and
  out of each row.

`benchmarks/modifiers.mjs`, 10,000 items, two interleaved runs in ms. Plain
React styles took 15 to 23 ms in that session:

| | Before | After |
|---|---|---|
| Depth 1 | 31.2, 33.1 | 22.4, 22.7 |
| Depth 5 | 58.5, 62.1 | 33.1, 33.1 |
| Depth 10 | 94.1, 98.2 | 47.7, 46.4 |
| Depth 20 | 167.4, 172.4 | 75.6, 74.1 |
| Ten chained steps, construction only | 80.4, 81.4 | 33.4, 33.3 |
| The same steps as one flat list | 51.5, 52.2 | 40.2, 40.1 |

Every step changed the prototype of a finished object, copied its modifier list
with `concat`, and parsed the type names of its arguments again. A step is now
built with its prototype in place, copies with a spread, and the parsed type
names are remembered. A chain still copies its list at every step.

Nothing is resolved at compile time yet. The static modifier specialization
(`lowerStaticSemanticSpecializations`) changed a `.ts` sample but not the same
source as `.mun`. Its runtime entry, `modifiedContentCompiled`, also skips
normalization that the methods do (`frame`, `foregroundStyle`, `transition`), so
turning it on for `.mun` needs that parity first.

### Goals 2 to 4: what changed

Lazy rows were approved as a semantic change. A compiler-proven row (memo plus
static shape, plain attributes, text and event handlers only) is not built into
the graph on hydrate or mount. One capture listener per event type on the
container builds a row when an event first reaches it. Because listeners added
during the capture phase still fire in the same dispatch, no event is replayed.
A patch to the row builds it the same way.

- **Hydrate** (5k: 47.3 → 10.5 ms in A/B). Rows after the first are checked by
  comparing the server row's `outerHTML` with the shape's HTML writer, then
  reused unbuilt. A row whose HTML differs is built and patched normally, which
  a test covers. The remaining time is the first row, the string comparisons,
  and the page shell. Vue still takes half the time because it does not check
  rows at all.
- **Mount** (5k: 79.3 → 51.7 ms in A/B). Rows after the first are written as
  one HTML string and parsed at once. They also skip the
  initial binding walk. In a profile, the parse is now the largest part. The
  gap left to Vue is about 10 ms of State snapshotting, keyed entry building
  and teardown bookkeeping.
- **Bundle** (151.7 → 104.6 KB). The GPU island runtime now loads on first use,
  and the content transition runtime loads when a view first declares a
  transition. Element motion and the animation engine were reachable only
  through content transitions, so they left the entry chunk too. Semantic
  change: a canvas or a transition used in the same task as the first mount
  starts after its chunk arrives, and a text change in that window is not
  animated. What is left is the core graph, State, modifiers and views
  (about 30 KB) and the DOM renderer with collections (about 35 KB), which
  this app does use. Reaching 60 KB would require splitting the renderer
  itself, for example making hydration, controls and corners separate
  entries. That is an API change and was not made.

## Entry bundle, 2026-12-24

Modifiers are methods on View nodes, so a bundler cannot tell which ones an app
uses, and every production entry carried the code behind all of them. The
renderer now reaches nine parts through small slots in
`packages/web/src/features.ts`, and core four more through
`packages/core/src/modifier-features.ts`. `munPlugin()` leaves them out of a
client build and adds back the ones the app's source mentions. gzip bytes of the initial
JavaScript, application build, `node benchmarks/bundle-size.mjs`:

| App | Before | After |
|---|---|---|
| `hello` (VStack, Text, Button, State) | 144,090 | 77,944 |
| `compare` (the benchmark rows) | 144,536 | 88,623 |

The compare harness builds a library with whitespace kept, so its entry figure
is higher: 138.2 KB before, 105.7 KB after (108,242 bytes). It now counts every
chunk the entry imports statically. Vue's is 28.4. The 60 KB target is still
missed.

What left the `hello` entry, gzip bytes per module (each compressed alone, so
they do not add up to the difference above):

| Feature | Loaded when the source mentions | Modules |
|---|---|---|
| `motion` | animation, transition, transaction, keyframes, matched geometry, Toggle, Switch | web `motion` 5,628, `element-motion` 3,069, `path-interpolation` 1,958, `matched-geometry` 1,426, `transition` 1,154; animation `engine` 5,466, `path` 3,300, `color` 2,064, `transform` 1,895, `kinetics` 969, the rest about 5,000 |
| `control-styles` | a named control style, control size, `redacted`, button roles, menus, dialogs, semantic host tags | `control-styles` 5,150 |
| `controls` | Menu, context menu, RadioGroup, navigation | `controls` 2,413, `menu` 1,167 |
| `text-layout` | `truncationMode`, `minimumScaleFactor`, `allowsTightening` | `text-layout` 2,496 |
| `corners` | Capsule, rounded rectangles, continuous corners | core `corners` 2,233, `continuous-corners` 634 |
| `effects` | scale, rotation, offset, transform, `colorMultiply`, `luminanceToAlpha`, scroll bounce | `visual-effects` 1,886 |
| `presentation` | sheet, alert, dialog, popover, full-screen cover | `presentation` 1,782 |
| `collections` | `ForEach`, `List`, `.map(` | see the second table |
| `lazy` | the Lazy stacks and grids | see the second table |
| core `input` | `onKeyPress`, `onContinuousHover`, `onExitCommand`, `focused` | `input-events` 1,380, `focus-state` 1,016 |
| core `dialogs` | `sheet`, `alert`, `confirmationDialog`, `contextMenu` | `presentation-dialogs` 975, `context-menu` 561, `overlay-layers` 738 |
| core `text-input` | `textContentType`, `keyboardType`, `submitLabel`, `fieldName`, autocorrection, autocapitalization | `text-input` 1,005 |
| core `traits` | `accessibilityAddTraits`, `accessibilityRemoveTraits` | `accessibility-traits` 985 |
| none: only if imported | | `ssr` 2,979, core `router` 1,714, core `query` 928 |

The slots add about 1,960 bytes that every app pays (web `features` 1,278; core
`feature`, `modifier-features`, `on-demand` and `deferred-modifiers` 682).

The later splits of the same day took `hello` from 99,265 to 77,944 bytes. Every
module that changed by more than 100, gzip bytes in the `hello` entry:

| Module | Before | After |
|---|---|---|
| web `dom-collections` | 7,440 | 0 |
| web `dom-collection-base` (what every host needs of it) | 0 | 1,447 |
| core `views` (Views the app does not name) | 5,646 | 1,441 |
| web `dom` | 16,870 | 14,523 |
| web `dom-motion` | 2,960 | 1,006 |
| core `input-events` | 1,380 | 0 |
| core `focus-state` | 1,016 | 0 |
| web `dom-lazy`, `lazy-index`, `lazy-rows` | 2,496 | 0 |
| web `text-input` | 1,225 | 220 |
| core `accessibility-traits`, `web-accessibility-traits` | 1,112 | 0 |
| core `presentation-dialogs` | 975 | 0 |
| core `overlay-layers` | 840 | 102 |
| web `row-html` | 590 | 0 |
| core `context-menu` | 561 | 0 |
| core `graph/nodes` | 2,096 | 1,582 |
| web `features` | 1,455 | 1,278 |
| core `graph/modifiers` | 6,035 | 5,907 |
| core slots | 0 | 682 |

- The names are matched as text in the app's modules and in packages that import
  `@mun-ui/`. A needless match only costs bytes.
- A feature the plugin missed, for example a modifier called by a computed name,
  loads on first use. Menus, dialogs and styles appear when it arrives. An
  animation that starts before that is applied without motion. A lazy stack stays
  empty until then. A View body cannot wait, so a missed core modifier shows its
  content unmodified and mounts it once more when the code is there.
- The dev server, SSR builds and builds without `munPlugin()` still have every
  feature from the start.
- To add a feature: a slot in `features.ts` (core: `modifier-features.ts`),
  `features/<name>.ts`, `lazy/<name>.ts`, a line in `all-features.ts`, and its
  names in `WEB_FEATURES` or `CORE_FEATURES` in `packages/compiler/src/vite.ts`.
  Core also needs a line in `on-demand.ts`, the only core module that may contain
  `import()`: with one elsewhere, esbuild bundles lose module initializers.

What an app still pays for without using: the one-line methods of all modifiers
(`graph/modifiers` 5.9 KB) and their CSS (part of `shared` 8.6), trimmed circles
(`circle-path` 0.8), and small renderer parts (accessibility 1.6, hydration 1.4).
The rest is the DOM renderer (`dom` 14.5, `props` 3.5, `dom-host-patch` 3.3,
`dom-reconcile` 3.1), State (5.7), initializers (4.8) and layout boxes (4.5),
which this app uses. Reaching 60 KB needs a smaller renderer, not another split.

For the later splits, 1,000 rows before and after: mount 9.5 and 9.7 → 9.4 ms,
hydrate 1.8 and 1.9 → 1.7, heap 1,016 → 1,018 KB, modifier depth 20 at 10,000
items 57.0 and 55.1 → 55.6 ms. For the first one:

Rendering did not change: with the runs' order swapped, 5,000 rows mount in
46.5 and 45.9 ms (46.5 and 46.0 before), hydrate in 7.6 and 7.6 (7.6 and 7.5),
and the heap is 13 KB smaller. `benchmarks/modifiers.mjs` is within 3% at
10,000 items.

## What changed

- Updated View bodies patch the live DOM; no candidate DOM is built.
- Compiler-proven rows with unchanged inputs are skipped, and are server-rendered
  from their static shape (see [COMPILER_OPTIMIZATION.md](COMPILER_OPTIMIZATION.md)).
  Without the compiler, the same app updates one row in 19 ms instead of 6.6 ms.
- Hydration no longer discards server DOM when a class resolves to nothing.
- Element creation, subtree binding and release allocate less.
- The SwiftUI API manifest is no longer bundled into applications.

## Remaining costs

- **Updates are O(rows).** `State.set` re-attaches ownership across the whole new
  value, keys are recollected, and every row's memo inputs are evaluated.
- **Hydration** builds the full View graph and activates every element.
- **Mount** builds the graph and then the DOM.
- **Modifier order (December 2026)** added 4.8 KB gzip to the comparison entry
  (125.7 → 130.5 KB). Mount, update and `benchmarks/modifiers.mjs` times did not
  move beyond noise.
- **Adaptive system colors (December 2026)** added about 0.6 KB gzip to the
  comparison entry (130.5 → 131.0 KB). The browser selects the palette in CSS
  without re-rendering the view.
- **Responsive 3D perspective (December 2026)** added 254 bytes gzip to the
  comparison entry (135,032 → 135,286 bytes). Only rotations without a known
  frame size observe the layout. The interleaved 5k-row Chromium comparison
  measured mount at 109.1 → 109.7 ms, hydration at 23.3 → 22.0 ms and
  steady one-row updates at 4.0 → 3.7 ms.
- **Multiline and image placeholders (December 2026)** added another 79
  bytes gzip to the comparison entry (135,286 → 135,365 bytes). They paint
  through the existing redaction scope. An interleaved comparison against
  the original entry under higher system load measured mount at 230.6 →
  231.7 ms, hydration at 39.6 → 49.2 ms and steady one-row updates at
  5.3 → 4.5 ms. Hydration samples overlapped, and the earlier run measured
  a change in the opposite direction.
- **Hit testing (December 2026)** adds one style sheet. Mounting 5,000 rows
  without any stack took 49.8 → 50.8, 50.0 → 51.4 and 55.7 → 56.2 ms in three
  interleaved Chromium runs (medians of 25 rounds), because its `>*` rules are
  looked up for every element. Updates and hydration did not move beyond noise.
  The comparison entry grew by about 0.8 KB gzip.
- **Typed web modifier arguments (December 2026)** added 1,251 bytes gzip to
  the comparison entry (131,039 → 132,290 bytes). Literal color and font
  chains can be folded to CSS during compilation. Under variable system load,
  an interleaved 5k-row Chromium run (five rounds after two warmups) measured
  mount at 1,136.5 → 1,163.4 ms, hydration at 192.9 → 239.8 ms and steady
  one-row updates at 43.2 → 22.6 ms. The identical SSR renderer used by both
  labels measured 96.1 → 141.8 ms and produced the same number of bytes.
  A separate interleaved run measured Chromium renderer-thread CPU time with
  DevTools `Performance.getMetrics` in `threadTicks` mode. Median CPU time
  across eight samples per label was 214.0 → 216.3 ms for mount with layout,
  52.3 → 54.3 ms for hydration and 10.9 → 10.3 ms per row update. The before
  and after sample ranges overlap for all three operations. Three paired Node
  modifier runs at 10k items also had overlapping CPU-time ranges at every
  depth. Their medians at depths 1, 5, 10 and 20 were 151.0, 259.5, 424.1 and
  691.3 ms before, and 152.1, 271.9, 420.3 and 617.5 ms after.
- **SwiftUI effects and text rules (December 2026)** added 1.2 KB (core) and 1.3 KB (web) gzip of
  unminified code. Four interleaved Node modifier runs at 10k items measured the same or faster at
  every depth, within noise (depth 1: 33.0-37.8 -> 33.6-37.0 ms in the last three). Chromium medians of
  seven runs were 8.9 -> 9.0 ms for a compiled full update, 10.1 -> 10.8 ms for static hydration and
  12.0 -> 12.3 ms for hydration with State, with overlapping ranges. A shadow on a View that paints no
  box of its own is now a `drop-shadow()` filter. Its paint cost was not measured.
- The Mün React and Vue adapters mount and hydrate faster than Mün's own Web
  renderer (19 and 22 ms hydration against 43 ms), which points at overhead in
  the Web renderer itself.

## Roadmap

In order of expected effect, none of it measured:

1. Profile the Web renderer's hydration against the React adapter and remove
   per-element activation that static rows do not need.
2. Attach State ownership lazily or only for changed entries. This changes
   ownership timing and needs its own design.
3. Carry row changes from the State mutation to the collection, so unchanged
   rows are not visited.
4. Split optional Web features behind entry points.

## Compatibility

No public API was removed. The compiler emits one new internal helper,
`memoizedCollectionContent`. The React adapter no longer writes object props on
custom elements under React 18, matching React 19 and the other renderers. The
Node test suite passes under React 18.3.1 and 19.3.1.
