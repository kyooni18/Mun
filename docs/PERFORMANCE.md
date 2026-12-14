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
| 1. One-row update, steady | 1k | 1.1 | 0.8 | 0.5 | ≤ 1.0 | yes |
| 1. One-row update, steady | 5k | 4.8 | 3.1 | 1.7 | ≤ 1.0 | no |
| 1. One-row update, steady (quiet A/B) | 10k | 15.1 | 5.6 | 3.2 | ≤ 1.0 | no |
| 1. Select, steady (quiet A/B) | 10k | 8.2 | 2.5 | — | | |
| 2. Hydrate | 5k | 43–68 | 72 | 7.4 | ≤ 10 | no |
| 3. Mount | 5k | 72–117 | 116 | 65 | ≤ 45 | no |
| 4. Bundle, gzip KB | — | 148 | 150 | 28 | ≤ 60 | no |
| Heap, KB | 5k | 3978 | 4115 | 4926 | below Vue | yes |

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

### Goals 2 to 4: measured reasons

- **Hydrate.** In a 5k profile, the render pass takes about 45% of the time,
  per-element prop verification about 15%, and activation about 40%. Activation
  is `rememberDomProps`, seven browser-feature syncs and `addEventListener` per
  button. Vue does the same listener work in 7 ms, so the gap is constant
  per-element overhead across three passes, not architecture. Reaching 10 ms
  needs a shaped-row hydrate that checks the server DOM against the compiled
  row shape and skips graph construction. Delegated or lazy row events would
  change listener semantics and need approval.
- **Mount.** This has the same per-element costs as hydrate without the
  verify pass. Template cloning only works once rows skip the graph, which
  depends on the same shaped-row work.
- **Bundle.** The per-module list is in
  `results/2026-12-15-mun-bundle-modules.txt`. The largest pieces this app does
  not use are GPU islands (7.0 KB gzip), content transitions (7.7), motion and
  animation (about 20), control styles (3.5) and corners (2.6). They are
  imported statically by `dom.ts`. Getting to 60 KB needs these features to
  register themselves when used, which changes when they load and is a design
  change, not a trim.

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
- **Bundle:** the Web renderer statically imports GPU island (about 11 KB gzip)
  and content transition (about 7 KB) support. Loading them lazily would change
  mount timing.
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
