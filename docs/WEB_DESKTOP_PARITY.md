# Web and WKWebView parity

The 2026-11-11 run passed **109/109 representative contracts in Chromium and
109/109 in a real packaged Tauri WKWebView**, with matching normalized results.
There were no recorded uncaught exceptions, promise rejections or CSP violations.
The native app loaded its JavaScript from `tauri://localhost` with network access
denied and the browser preview server stopped.

This is **not** a claim that every View, modifier, argument, or SwiftUI behavior
is implemented. The runtime inventory contains 52 Views and 127 modifiers:

| API status | Count | Meaning |
| --- | ---: | --- |
| PASS (scoped) | 124 | The linked representative contracts passed in both engines |
| LIMITED | 20 | A useful subset or approximation exists; read the limitation |
| UNSUPPORTED | 16 | The named behavior is absent, even if a CSS metadata hook exists |
| NOT RUN | 19 | This suite has no behavioral contract for the API |
| FAIL | 0 | No current contract fails |

See the [complete contract and API matrix](WKWEBVIEW_PARITY_RESULTS.md). It lists
every runtime API, the exact assertions covering it, and all unsupported/partial
behaviors. It is separate from the older SwiftUI/native-IR manifest: that
manifest's native support labels are not WebView verification evidence.

## Framework fixes

- Static modifier specialization preserves runtime overload normalization for
  tap gestures, callback/View layers, Color backgrounds and default shadows.
  Ordinary literal CSS backgrounds retain their compact compiled fast path.
  Spread calls retain their runtime argument/default semantics.
- Typed shorthand such as `.foregroundStyle(.red)` and `.font(.headline)` imports
  the generated `Color` and `Font` references. The real `.mun` fixture verifies
  rendered styles and tap-driven State updates together.
- `Menu` renders its label in a real `summary` trigger. It opens and closes as a
  browser disclosure; it is not a complete native or ARIA keyboard menu.
- `elementRef` reaches the DOM and composes with internal lifecycle and other
  callback/object refs. Reactive renders retain stable refs; disposal clears
  them and runs lifecycle cleanup, including when another cleanup throws.
- View-backed backgrounds/overlays do not enlarge the base View. Decorative
  layers use absolute grid alignment; the base retains its sizing proposal.
  DOM and SSR share these styles. Tests cover oversized decorations, flexible
  inputs and hydration retaining the original DOM node.

These fixes live in the existing compiler/core/web renderer and apply to web
and desktop. No second renderer, framework dependency, native UI runtime, or
application-specific state implementation was introduced. The experimental
GPU/IR target is unchanged.

Existing compiler/renderer/release checks had stale expectations for unstyled
Text spans. Those expectations now reflect Text's established `max-width` and
`overflow-wrap` behavior, which the actual browser layout checks also verify.
The shorthand regression additionally exposed the missing import bug above;
it was fixed rather than merely changing its expected output.

## What the suite actually checks

The table-driven CSS and attribute cases inspect computed values/DOM attributes,
not just generated strings. They do **not** establish pixel equivalence, glyph
rasterization, filter paint quality or screen-reader behavior. Other scenarios
assert measured stack/grid/layer geometry, wrapping/clamping, two-way controls,
keyed identity, native DOM focus and selection, modal/popover state, lifecycle,
SVG namespace/path geometry, Canvas pixel readback and animation interpolation.

A compiled `.mun` View owns the counter, text binding and reordered list. Broader
runtime cases use normal core Views in `defineView` bodies where reactive reads
are needed. Built-in JavaScript View constructors eagerly create graph nodes;
`lazyView` is a virtualization primitive, not a deferred reactive callback.

The same production frontend bundle runs in both engines. Playwright controls
Chromium only; the macOS result comes from the actual Tauri WKWebView process.
The temporary host's report command exists only in the isolated test app. It
is not installed in generated application hosts or exposed by `@mun-ui/desktop`.

## Remaining boundaries

Unsupported built-in effects include automatic text shrinking/tightening,
color multiplication, luminance-to-alpha, style-selector themes, symbol variants
and accessibility sort priority. Setting metadata is not treated as implementing
the effect. Native navigation-stack behavior, full Stepper/menu/radio keyboard
semantics and several SwiftUI layout/graphics behaviors remain partial.

Transforms on bare inline Text follow CSS's non-transformable inline-box
limitation; framed/block/inline-block content is covered. This is shared by web
and desktop, not a WKWebView-only regression.

The matrix explicitly leaves content transitions, transition lifecycle,
environment propagation, additional font options, safe areas, some grid options,
custom modifier composition, images/icons/labels, horizontal/lazy grids, and
media playback unverified by this suite. Existing tests may cover parts of these
APIs elsewhere; they are not promoted to WKWebView PASS without running there.

Synthetic composition, drag/drop, pointer and keyboard events test runtime event
handling. They are **not** proof of real Korean OS IME composition, clipboard,
undo/redo, native file-picker UI, OS drag/drop, physical keyboard navigation or
assistive technology. Those checks remain NOT RUN here. This is not a Markdown
editor validation or a production-quality editor claim.

Platform evidence: Apple Silicon macOS 27.3 (26C5035r), Node 26.13.0, Rust 1.96.0,
Chromium 156.0.8078.4 and system WKWebView reporting AppleWebKit/605.1.15.
WKWebView reported Retina scale 2; Chromium used scale 1. The advertised oldest
macOS target, Windows, Linux, and other browser versions were not tested.

The fixture exercised a 232,001 UTF-16-unit document and a 1,000-row virtual list,
including row 300 after scrolling with fewer than 40 mounted rows. Per-contract
elapsed times and launch-through-suite-exit time are recorded in JSON. They
include deliberate waits and are **not** startup/input-latency benchmarks.
The separate desktop smoke observed 1,079 ms from release-process launch through
assertions and exit, 95 ms from frontend navigation start through the first two
render frames, and 83 ms for replacing its long document and waiting two frames.
These are single local samples, not cold-start or keystroke-latency benchmarks.
A development-host RSS sample was 140,784 KiB; it excludes WKWebView's separate
WebContent/GPU processes and must not be reported as total application memory.
No production throughput claim is made.

## Reproduction

From the Mün repository, with a logged-in macOS desktop and the toolchain from
[desktop prerequisites](DESKTOP.md):

```sh
pnpm install
pnpm build
pnpm --dir examples/desktop install
pnpm exec playwright install chromium
pnpm test:desktop:parity
```

The command builds `examples/desktop/src-tauri/target/release/bundle/macos/MunParity.app`,
runs both engines, and writes `/tmp/mun-wkwebview-parity.json`, `.md`, and `.log`.
`MUN_PARITY_REPORT=/absolute/path/report.json` selects another report location.
Any failed contract, differing observation, missing host result, or nonlocal
bundled resource fails the command. It requires macOS; it does not silently
substitute Playwright WebKit or label an unavailable platform PASS.

`pnpm test:desktop:host` separately checks actual desktop development, `.mun`
reload/HMR, scoped IPC errors, shutdown and offline packaged launch. `pnpm test`
is the repository-wide regression/release gate. Application authors continue to
use `mun create MyApp --target desktop`, `mun dev`, and `mun package`; see
[desktop usage](DESKTOP.md) for source-checkout commands.

## Regression commands and results

| Command | Result after fixes |
| --- | --- |
| Initial desktop/language-web/layout baseline | 11 passed |
| `pnpm test` | Passed: build, types, manifest checks, 116 animation, 107 runtime, 762 package and 53 DX tests; documentation and clean offline release-package install/smoke checks passed |
| `pnpm test:desktop:parity` | 109/109 contracts per engine; all matching; real offline WKWebView bundle |
| `node --test tests/layout-browser.test.mjs tests/language-web-browser.test.mjs` | 5 passed in Chromium |
| `pnpm test:desktop:host` | Development/HMR, scoped IPC, shutdown and offline packaged launch passed in real WKWebView |

Only existing compile-time checks were adjusted; no new compile-only suite was
added. Existing reference tests were extended for composed refs. The new
WebView suite is a table of representative style/attribute contracts plus
shared runtime integration scenarios, with every uncovered API listed explicitly.
