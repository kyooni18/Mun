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
