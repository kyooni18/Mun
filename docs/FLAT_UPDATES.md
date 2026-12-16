# Mün web update measurements

## Results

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

The generic cases still exceed the report's first targets of 5 ms for one
change and 10 ms for a full update. A 0.1 ms result is near browser timer
resolution. Treat the percentage for that case as approximate. CPU load,
garbage collection and browser versions affect these measurements. The
original and updated builds ran sequentially. The supplied report used a
different browser and did not include its harness. This run makes no
comparison against Vue or React.

## Reproduce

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
verification, startup, layout and paint. There is no heap measurement.

## What changed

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
