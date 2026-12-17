# Mün, React and Vue on the same list workload

For 10,000 spans, changing one label with `ForEach.text` and shallow State
took **1.0 ms** at the median. Replacing every label took **3.7 ms**.
The ordinary JavaScript `.map()` path with deep State took **5.7 ms** and
**7.7 ms** respectively. Choose the specialized path for lists where each
position holds a single text value.

## Using the optimization

```js
import { Element, ForEach, State, defineView, initializer } from "@mun-ui/core"
import { mount } from "@mun-ui/web"

const labels = State(["Ready", "Running", "Done"], { shallow: true })
const Status = defineView("Status", {
  initializers: [initializer("Status()", args => args.length === 0)],
  body: () => Element("ul", null, ForEach.text(labels, "li")),
})

const stop = mount(Status(), document.querySelector("main"))
labels.value = ["Ready", "Paused", "Done"]
// Call stop() when disposing the view.
```

- Shallow State preserves the supplied reference. Replace `.value` with a new
  array to notify subscribers. In-place edits, including `push`, do not notify.
  Leave the option off to track nested mutations.
- `ForEach.text` takes a string or number array or its State. It renders one
  text-only element per position. The default tag is `span`. The other choices
  are `li`, `p` and `div`. Text uses the normal escaping rules.
- Use positional identity for fixed slots. For sortable records, editable rows
  or per-item state, use regular `ForEach(items, item => item.id, renderRow)`
  with stable item IDs.
- In a compiled `.mun.ts` view, the equivalent positional expression is
  `ForEach(labels, (_value, index) => index, value => Element("li", null, value))`.
  Pass the State itself so the collection can subscribe directly.

The compiler recognizes an exact index selector and an eligible host with
a pure text expression. The web renderer uses the existing row order for
equal-length replacements and validates the input before committing writes.
It skips equal primitive values, evaluates changed rows and retains the text
nodes. Structural changes and unsupported shapes use existing reconciliation.
The observer invalidates cached DOM assumptions after external edits. Without
an observer the renderer rechecks the live DOM. Immutable replacements still
require a linear scan. Fewer DOM writes do not make the scan constant time.

## Measurements

Each cell shows median / p95 in milliseconds. Each configuration has 150 timed
updates. Values near 0.1 ms are limited by browser timer resolution.

### 10,000 rows

| Rendering path | 1 change | 1,000 changes | 10,000 changes |
| --- | ---: | ---: | ---: |
| React | 1.7 / 4.5 | 2.0 / 2.5 | 4.8 / 5.9 |
| Vue | 1.6 / 6.1 | 2.2 / 3.5 | 8.0 / 12.6 |
| Mün JS map, deep | 5.7 / 12.6 | 5.9 / 7.4 | 7.7 / 11.5 |
| Mün JS map, shallow | 3.6 / 4.5 | 3.7 / 5.4 | 5.6 / 6.7 |
| Mün compiled ForEach, deep | 1.7 / 2.8 | 2.2 / 4.2 | 4.4 / 5.7 |
| Mün compiled ForEach, shallow | 1.0 / 1.3 | 1.2 / 2.3 | 3.7 / 4.2 |
| Mün JS ForEach.text, shallow | 1.0 / 1.1 | 1.2 / 2.3 | 3.7 / 4.2 |

### 1,000 rows

| Rendering path | 1 change | 100 changes | 1,000 changes |
| --- | ---: | ---: | ---: |
| React | 0.2 / 1.1 | 0.2 / 0.3 | 0.5 / 1.3 |
| Vue | 0.2 / 0.6 | 0.2 / 0.4 | 0.8 / 1.2 |
| Mün JS map, deep | 0.7 / 1.4 | 0.7 / 0.9 | 0.8 / 1.4 |
| Mün JS map, shallow | 0.4 / 0.9 | 0.4 / 0.8 | 0.6 / 0.8 |
| Mün compiled ForEach, deep | 0.2 / 0.3 | 0.2 / 0.4 | 0.4 / 0.5 |
| Mün compiled ForEach, shallow | 0.1 / 0.4 | 0.1 / 0.3 | 0.4 / 0.4 |
| Mün JS ForEach.text, shallow | 0.1 / 0.3 | 0.1 / 0.2 | 0.4 / 0.5 |

### 100 rows

| Rendering path | 1 change | 10 changes | 100 changes |
| --- | ---: | ---: | ---: |
| React | 0.1 / 0.2 | <0.1 / 0.1 | 0.1 / 0.2 |
| Vue | <0.1 / 0.2 | <0.1 / 0.1 | 0.1 / 0.2 |
| Mün JS map, deep | 0.1 / 0.7 | 0.1 / 0.2 | 0.1 / 0.2 |
| Mün JS map, shallow | 0.1 / 0.2 | 0.1 / 0.2 | 0.1 / 0.2 |
| Mün compiled ForEach, deep | <0.1 / 0.2 | <0.1 / 0.1 | <0.1 / 0.2 |
| Mün compiled ForEach, shallow | <0.1 / 0.1 | <0.1 / 0.1 | 0.1 / 0.3 |
| Mün JS ForEach.text, shallow | <0.1 / 0.1 | <0.1 / 0.1 | <0.1 / 0.1 |

## How to interpret the results

The uploaded report set historical targets of 1.1 and 0.7 ms for one change,
and 2.5 and 4.0 ms for a full update at 10,000 rows. Mün's shallow text list
met the 1.1 and 4.0 ms targets in this environment. The two tighter targets
remain open. Use the same-run measurements above for comparisons between
frameworks. The original browser and Vue versions differ from this run.

These are synchronous or queued DOM update timings for index-keyed spans in
a div. The benchmark compares React 19.3.1 with `createElement`, `useState`
and `flushSync`, Vue 3.5.44 with `h`, `shallowRef` and `nextTick`, and this
Mün source revision. The build uses Vite 8.3.8 with esbuild minification and
production settings, Node 24.22.3 and headless Chromium 156.0.8078.79.
The compiler runs on the authored Mün source during the build. The harness
checks that it emits the expected collection plan.

Each round starts from a fresh list, warms up for 15 updates and records
50 more. The harness rotates run order across three rounds. It replaces
the array with one changed middle string, every tenth string changed or
all strings changed. Input creation is outside timing. Timing includes
the setter and settling the framework's DOM work. After every update the
runner checks root identity, row count, every row's identity, position
and text. It checks teardown after each round. The table reports the
upper middle sample and nearest-rank p95 over the pooled timings.

The test excludes startup, initial rendering, array generation, verification,
layout, paint, memory, hydration and reordering. The optimized Mün paths
specialize the list shape. The comparison does not include Vue SFC
compilation, React Compiler or React memoization. These results apply to
this workload only.

## Reproducing the comparison

From the source root with Node and pnpm installed, run the following commands
with a local Chromium executable. Omit `MUN_CHROMIUM_EXECUTABLE` if Playwright
already has Chromium installed.

```sh
pnpm install --frozen-lockfile
pnpm --filter "@mun-ui/compiler..." --filter "@mun-ui/web..." build
export MUN_CHROMIUM_EXECUTABLE=/usr/bin/chromium
for size in 10000 1000 100; do
  MUN_SIZE=$size MUN_RESULTS="measurements-$size.json" node benchmarks/compare-frameworks.mjs
done
```

Add `--quick` for a smoke test. It uses fewer samples and warmups.


## Development dependency update

The workspace now uses Vite 8.3.8. This addresses GHSA-p4f5-76q4-ffq7
in the development server. The final frozen installation passed `pnpm audit`
with zero known advisories. This check covers published dependency advisories.
