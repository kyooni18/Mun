# Mün web update measurements

## Second pass

The first optimized release and this revision were measured again in the same
Linux workspace with headless Chromium 156.0.8078.79 and Node 24.22.3. Each
pair is median / p95 in milliseconds across 150 verified updates of 10,000
rows. The comparison is against the first optimized release. Earlier results
against the uploaded source are recorded separately below.

| Operation | First pass, rerun | Second pass | Median reduction |
| --- | ---: | ---: | ---: |
| Unkeyed, one change | 10.4 / 16.8 | 5.2 / 14.2 | 50% |
| Unkeyed, full replacement | 13.3 / 19.2 | 8.8 / 17.6 | 34% |
| Keyed, one change | 16.4 / 24.4 | 6.6 / 9.4 | 60% |
| Keyed, full replacement | 19.9 / 29.8 | 8.5 / 13.5 | 57% |
| Swap two keyed rows | 27.4 / 43.1 | 7.5 / 12.0 | 73% |
| Reverse keyed rows | 30.5 / 40.4 | 11.9 / 16.4 | 61% |

Both full replacement medians reached the report's first 10 ms target.
Single replacements remain above the first 5 ms target. The renderer still
builds and validates the incoming row list. It cannot infer which expressions
changed from arbitrary JavaScript callbacks. Tail latency still matters,
especially for full replacements.

### Implementation and tradeoffs

- The first eligible local update binds live text nodes. Subsequent updates
  compare immutable row descriptions with cached values and write only changes.
  The cache stores one set of references and values per eligible list.
  Animated transactions, additional props, changes in shape and unrecognized
  graph objects use existing reconciliation paths.
- A MutationObserver invalidates the cache when descendants or text change.
  The renderer checks pending records before reuse, disconnects for its own
  writes and releases bindings on fallback or disposal. Without observer
  support, each pass validates live nodes again.
- Keyed permutations index only mismatched positions. Swapping adjacent
  elements takes one move and swapping distant elements takes two. General
  permutations use the existing longest-increasing-subsequence or bulk
  reorder logic. The benchmark uses the unique row value as its key, swaps
  positions 123 and 9,876 or reverses all rows, and verifies that each
  original element followed its key.
- Successful SSR activation now clears the hydration flag and drops temporary
  prop snapshots immediately. Previously, local updates could remain in
  hydration mode until another full root pass.

### Updates after hydration and retained memory

The optional `hydrated` mode starts from server-rendered unkeyed spans. It
verifies that activation preserved the original nodes. Timing covers subsequent
State updates only. The first pass spent 59.4 / 96.6 ms on one change and
75.4 / 152.2 ms on a full replacement. This revision took 5.8 / 13.1 ms
and 7.3 / 13.9 ms respectively. These numbers do not measure hydration time.

The `memory` mode uses Chromium's garbage collector and DOM and heap counters.
Each cycle mounts 10,000 keyed rows, updates the middle value three times and
unmounts. JavaScript heap samples in KiB exclude native storage.

| Sample | First pass | Second pass | DOM nodes in both |
| --- | ---: | ---: | ---: |
| After first unmount | 1,947 | 1,962 | 7 |
| Mounted, cycle 11 | 2,974 | 3,623 | 20,010 |
| After eleventh unmount | 2,305 | 2,325 | 7 |

The faster path used 649 KiB more JavaScript heap while mounted in this run.
Node counts returned to baseline and post-unmount heap grew by similar
amounts in both builds. This short run does not rule out long-term leaks.

Run `node benchmarks/flat-updates.mjs plain keyed reorder` for the main table
and `node benchmarks/flat-updates.mjs memory hydrated` for the additional
checks. Set `MUN_CHROMIUM_EXECUTABLE` for a system browser. Use the same
two benchmark files for both builds. Times vary with system load and
browser scheduling. No cross-framework ranking is implied.

## First pass against the original source

Headless Chromium 156.0.8078.79 on Linux, Node 24.22.3, production Vite build
with esbuild minification. Times are milliseconds for 10,000 spans. Both
builds used the same benchmark on the same machine, starting with the
uploaded Mün 0.2.5 source. Values in each pair are median / p95.

| Workload | Original | Updated | Median reduction |
| --- | ---: | ---: | ---: |
| Unkeyed array, single | 21.5 / 35.7 | 11.1 / 28.2 | 48% |
| Unkeyed array, full | 25.0 / 40.6 | 12.9 / 20.0 | 48% |
| Keyed array, single | 27.2 / 33.3 | 16.1 / 24.5 | 41% |
| Keyed array, full | 36.1 / 55.7 | 18.4 / 23.6 | 49% |
| Synthetic compiled template, single | 2.5 / 3.9 | 0.1 / 0.2 | ~96% |
| Synthetic compiled template, full | 4.1 / 6.6 | 3.6 / 5.5 | 12% |

In the first pass the generic cases exceeded the report's first targets of 5 ms for one
change and 10 ms for a full update. A 0.1 ms result is near browser timer
resolution. Treat the percentage for that case as approximate. CPU load,
garbage collection and browser versions affect these measurements. The
original and updated builds ran sequentially. The supplied report used a
different browser and did not include its harness. This run makes no
comparison against Vue or React.

## Reproduce the first pass

Run from the workspace root with the repository's Node and pnpm prerequisites.

```sh
pnpm install --frozen-lockfile
pnpm --filter @mun-ui/web... build
pnpm exec playwright install chromium
node benchmarks/flat-updates.mjs
```

For a local Chromium, set `MUN_CHROMIUM_EXECUTABLE` to its path and skip
the browser install. Pass one or more of `plain keyed compiled` to select
workloads. For a baseline, copy both `benchmarks/flat-*` files to the original
checkout and run the same steps. On constrained machines, run the package
tests separately with `MUN_TEST_CONCURRENCY=1 pnpm test:packages`.

Each configuration mounts three times. Each round warms up for 15 updates
and measures 50, yielding 150 samples. The harness reports the upper median
and nearest-rank p95. Timing starts after construction of the replacement
array and ends after the queued update. After every update, the harness
checks row count, order, DOM identity and every text value. Timings exclude
verification, startup, layout and paint. The first pass did not measure heap usage.

## First pass changes

- The JavaScript workloads replace an array of strings with one or all
  values changed. Keys, when present, are stable numeric indices. State map
  reads preserve holes and getter receivers. Frozen Element nodes share a
  prototype from construction. A private brand distinguishes owned nodes
  from arbitrary graph objects and proxies. The DOM path validates prop-free
  rows in live order, stages changed text, then writes only those nodes.
  Reordering, richer props and other shapes retain existing fallback paths.
  Arbitrary array replacement still requires linear work.
- The synthetic workload supplies a compiled template and a hand-written
  evaluator with two State dependencies, one for the middle row and one for
  the remainder. It isolates renderer costs. It does not measure an authored
  `.mun` application or include compiler execution. The renderer stores slot
  indices per dependency, merges them into a reusable bitset, skips clean
  words, and updates its value cache only after patching succeeds. An
  exception from a DOM setter can still leave earlier writes visible.
  Compiler-generated evaluators also skip clean groups of 32 expressions.
- The [web rendering guarantees](rendering-reliability.md) describe the
  stricter handling of markup, reserved properties and URL setters.

## Dependency checks

The workspace audit initially reported one high-severity advisory in
`ws` via jsdom and four moderate advisories in `css-what` and `semver`
via the optional Astro toolchain. The lockfile uses `ws` 8.23.2, `semver`
7.8.6 and `css-what` 8.1.0. The updated frozen install passed and
`pnpm audit` reported zero known advisories, including dev dependencies.

SVGO 4 and css-select 6 still request css-what 7. The workspace overrides
that major version. An SVG with a child selector and class rule retained its
red fill after optimization through both ESM and CommonJS. Retest and remove
the override when upstream permits a patched version. The override applies
to this workspace only. Applications consuming published packages manage
their own dependency resolution.
