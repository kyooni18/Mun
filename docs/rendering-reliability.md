# Web rendering and release guarantees

Mün's primary production target is the renderer-independent View graph with
`@mun-ui/web` DOM rendering, SSR and hydration. React, Vue and Astro are optional
adapters. Native Semantic UI IR and resident/accelerated execution are experimental,
opt-in backends, not prerequisites for web rendering. Historical native-first
proposals are not production guarantees.

## Compiler contract

Canonical `.mun` uses SwiftUI-style labels and types: `String`, `Bool`, `Double`,
`.animation(.easeInOut(duration: 0.4), value: expanded)`,
`.scale(scale: 0.8, anchor: .center)`, `.move(edge: .bottom)`,
`.combined(with: .opacity)`, and `Transaction(animation: .linear(duration: 1))`.
Use `Color("#6750A4")`, not a string, as a ShapeStyle. TypeScript constructors,
object-style transactions and positional compatibility overloads are not canonical
`.mun` syntax. Compatibility graph APIs remain available in JavaScript/TypeScript.

The source transform returns **module source**, not a standalone expression. Runtime
symbols introduced by lowering (including `Animation` and `withAnimation`) must be
imported; applications must not need ambient framework globals. Exact-output tests
are accompanied by execution tests for this contract. Semantic node/state IDs are
internal structural paths; body builder child segments are significant. Keyed
state must remain stable across sibling reorders even when path formatting evolves.

## URL attributes

SSR, ordinary DOM attributes, compiled templates, hydration matching and Patch IR
share `packages/web/src/url-policy.ts`. Rejected URLs are omitted; updating a safe
attribute to an unsafe URL **removes** the old attribute. Hydration does not accept
an executable server URL just because it equals the application's requested prop.

* Relative, fragment and protocol-relative URLs are preserved.
* Explicit `http:` and `https:` URLs are accepted.
* Navigation (`href`, `xlink:href`, `action`, `formaction`, `cite`, `ping`) additionally
  supports `mailto:`, `tel:` and `sms:`. `ping` checks every space-separated URL.
* Resources (`src`, `poster`, `background`, `data`, `longdesc`, `manifest`) additionally
  support `blob:` and base64 raster-image data URLs (PNG, GIF, JPEG, WebP, AVIF, BMP,
  ICO). Object `data` does not accept data URLs. HTML/SVG data URLs are rejected.
* Unknown explicit schemes, `javascript:` and `vbscript:` are rejected. Scheme
  recognition follows browser stripping of ASCII tab/newline and leading C0/space,
  and is case-insensitive. Paths containing the word `javascript` are not blocked.
  Attribute escaping prevents HTML entities from becoming a hidden scheme in SSR.

This is a URL-attribute policy, **not a content sandbox**. It does not establish
trust in HTTP origins, blob contents, CSS, raw HTML, custom component
implementations or URL-list grammars such as `srcset`. Use trusted content for those
APIs, validate application-specific destinations, sandbox embedded documents and
apply a suitable CSP.

Ordinary web props now omit `srcdoc`, `innerHTML`, `outerHTML`, `__proto__`,
`constructor` and `prototype` regardless of casing. This also applies to custom
elements. Patch IR rejects these names and requires primitive URL property values.
For an embedded document, use a trusted `src` and an appropriate iframe sandbox.
The explicit `unsafeHTML` API remains available for trusted markup.
Server markup itself must be trusted: hydration cannot undo script execution that
occurred before the framework started. Direct third-party DOM mutation is outside
the renderer's guarantees.

### Explicit trusted HTML (web only)

`Element("div", { unsafeHTML: html })` renders a **trusted string** as raw HTML
in DOM and SSR. This API performs **no sanitization, URL validation or script
filtering** and must never receive untrusted text. Sanitize or otherwise establish
trust before use, and apply an appropriate CSP. Raw markup can escape its
container in server output, so hydration cannot make unsafe input safe. Ordinary
`Text` and Element children remain escaped.

`unsafeHTML` is mutually exclusive with renderer-managed children. It is limited
to ordinary HTML container hosts (`div`, `span`, `section`, `article`, `aside`,
`main`, `header`, `footer`, `nav`, `blockquote`, `figure`, `figcaption`);
void, raw-text, form, table, SVG and custom-element hosts are rejected. The web
renderer owns the content as an opaque subtree. Input and element identity within
that subtree may be replaced when the string changes. Other rendering backends
do not implement this web-specific escape hatch.

## Reconciliation and ownership

Matching hydration avoids DOM writes; structural mismatches fall back to a fresh
client tree. Keyed collections preserve node identity for supported stable keys.
Unmount releases framework event listeners, subscriptions, references and owned
boundaries. Retaining application closures or detached DOM nodes in application
code can still retain memory. Tests cover unsafe URL updates on a retained keyed
node and event/subscription inactivity after unmount, as well as existing hydration,
collection, state ownership, animation and template suites.

## Test discovery and release gates

`pnpm test` builds packages/declarations, checks types and parity, then runs animation,
runtime, package and DX tests, docs checks and release/offline-install verification.
`scripts/test-packages.mjs` discovers every root `tests/*.test.mjs` not assigned to
an explicit runtime, DX or browser command in `package.json`. New package tests no
longer require editing a long allowlist. TypeScript test fixtures use `test:types`;
the animation package retains its own `test:animation` gate.

Browser tests are a separate environment-dependent classification: `test:browser`,
`test:browser:vue`, `test:browser:web`, `test:browser:parity` and
`test:browser:showcase` need their documented running demo URLs and Playwright.
Use `demo:release:build` followed by `test:browser:built:smoke` for self-hosted built
React/web checks. `release:check:full` adds all demos, browser checks and benchmark
budgets. A browser test skipped for a missing URL is not evidence of browser success.

Previously undiscovered tests are now in the package gate:

| File | Diagnosis and resolution |
| --- | --- |
| `lazy-index.test.mjs` | Supported; existing tests pass unchanged. |
| `transition-lifecycle.test.mjs` | Supported DOM/motion lifecycle tests pass unchanged. |
| `native-ui-ir.test.mjs` | Obsolete TypeScript type names, positional animation/transition calls, string ShapeStyles and object transactions migrated to canonical syntax. Diagnostics and internal builder paths updated without removing state isolation, keyed stability or motion assertions. |
| `native-ui-ir-modifier-rejection.test.mjs` | Stale rejection expectations: `minWidth` and default antialiased corner radius are supported. Now asserts preserved semantic width and radius. |
| `web-ui-ir.test.mjs` | Overlay count was accidentally global (now verifies direct grid children). Also exposed a real defect: shape foreground paint was serialized as text color instead of visible background. Fixed in the semantic web serializer. |
| `icon.test.mjs` | Discovered automatically when present; ongoing icon work is independent of this hardening. |

## Performance and maintenance

Preserve compiled Patch IR, local invalidation, keyed reconciliation and template
reuse. Existing opt-in web devtools already expose compiled patches, reconciliation
passes, root requests/passes/escalations and collection fallbacks. Use those counters
before replacing hot paths. `benchmarks/performance.mjs` supports reproducible item,
round and warmup settings via `MUN_BENCH_ITEMS`, `MUN_BENCH_ROUNDS` and
`MUN_BENCH_WARMUP_ROUNDS`; `benchmark:browser` adds real-browser measurements.
Synthetic/JSDOM results are not browser frame-time guarantees.

The 4,947-line DOM module already delegates props, hydration, motion, transition,
focus, lazy indexing and Patch IR. The shared URL policy is another small explicit
boundary, not a renderer rewrite. Collection ownership and scheduling are candidates
for future extraction only with invariant tests and comparative measurements.

### Verification snapshot

On macOS ARM64, Node 26.11.1, pnpm 11.22.0:

* Baseline package gate: 617 passed, 2 failed (missing import expectations).
  Independently running the five tracked omitted files: 14 passed, 25 failed.
  The sixth lead was the separate, untracked icon suite; its work was preserved.
* After hardening, `pnpm test`: animation 116, runtime 105, packages 687 and DX 53
  passed (961 total), zero failures/skips. Types, parity, docs, declarations,
  package exports, clean offline install and create-mun verification passed.
  These counts include the locally present independent icon tests.
* Production React/web demo builds and built Chromium smoke: 2/2 passed.
  Playwright Chromium had to be installed first. CI's React 18/19 and native
  multi-OS matrices were not reproduced locally.
* `MUN_BENCH_ITEMS=100 MUN_BENCH_ROUNDS=3 node --expose-gc benchmarks/performance.mjs`:
  22 guarded comparisons completed. Template construction 4.76 ms versus ordinary
  graph construction 160.69 ms for the existing 10,000-construction fixture;
  JSDOM burst update 1.39 ms. These compare existing strategies, not this patch
  against its parent.
* After `pnpm exec vite build --config benchmarks/browser.vite.config.ts`, run
  `MUN_BROWSER_BENCH_ITEMS=1000 MUN_BROWSER_BENCH_ROUNDS=3 MUN_BROWSER_BENCH_WARMUPS=1 node benchmarks/browser-performance.mjs`.
  Chromium medians: web full update 6.30 ms, compiled web full 4.00 ms,
  compiler-map full 2.10 ms; web reverse 3.20 ms, compiled web reverse 0.50 ms;
  static hydration 4.10 ms, state hydration 5.00 ms. This is a small local sample,
  not a CI performance-budget run or a before/after improvement claim. The
  multi-framework benchmark bundle emits Vite's >500 kB chunk warning.

No hot-path replacement was justified by these measurements. Follow-up work should
capture paired browser measurements and heap snapshots before extracting the
collection/scheduler internals or changing reconciliation algorithms.

### Additional Patch IR and transition hardening

Patch IR now rejects unknown location kinds and dirty indexes outside the allocated
bitset without 32-bit wraparound. A child range must have distinct Comment anchors
in forward sibling order under an Element or DocumentFragment. Replacement arrays
are validated **before that range is mutated**: malformed/non-Node entries,
self/ancestor insertion, unsupported node types and duplicate nodes are rejected.
Fragments are materialized and cross-document nodes remain supported. This is
per-range validation, not transactional rollback across an entire patch batch or
arbitrary custom-element callbacks.

An exactly unchanged range now retains its children in place. This avoids both
unnecessary writes and loss of input focus/custom-element lifecycle continuity.
Other changed ranges retain the existing replacement algorithm; this does not
replace the renderer's optimized keyed reconciliation.

Transition frames preserve an existing opacity of zero rather than interpreting
it as a missing value. Completion, cancellation and disposal explicitly release
both Web Animation listeners, timer handles and completion callbacks. Partially
initialized animations are cancelled immediately before falling back to a timer.

Reproduce the range measurements after building `@mun-ui/web`:

```sh
node benchmarks/patch-ranges.mjs
MUN_PATCH_BASE_REF=730348c node benchmarks/patch-ranges-browser.mjs
```

The Chromium comparison uses 1,000 nodes, five warmups and 21 measured rounds,
comparing this hardening with the prior committed source. Unchanged ranges went
from **2,000 DOM writes/update to zero**, with median DOM-only time from roughly
0.2–0.3 ms to below timer resolution. Changed/reversed ranges still performed 2,000
writes, and measured roughly 0.3 ms before versus 0.4 ms after, reflecting the added
validation cost. These isolated measurements exclude application rendering,
layout and paint; they are not an application FPS claim. JSDOM timings were much
more variable, so browser results and deterministic mutation counts should guide
interpretation. No reverse-reconciliation speedup is claimed.

Follow-up verification: `pnpm test` passed 979 tests (animation 116, runtime 105,
packages 705, DX 53), with zero failures/skips. The focused Patch IR/transition
suites passed 25/25 tests. Eighteen regression tests were added in this follow-up.
Production React/web builds and built Chromium smoke passed again (2/2), along
with declarations, types, parity, documentation, package/export and offline-install
checks. The independent icon work remains outside these commits.
