# Language, web and desktop capabilities

Statuses: **verified** means exercised by a named check; **partial** means a
usable subset with stated limits; **missing** means planned without an implemented
contract; **experimental** means an opt-in surface outside the web release contract.
Proposed APIs in [the plan](LANGUAGE_AND_WEB_PLAN.md) are not available merely
because they appear there. Gaps found by porting real screens, ranked by cost,
are in [porting gaps](PORTING_GAPS.md).

| Capability | Status | Evidence and boundary |
| --- | --- | --- |
| `.mun` counter, View methods, `@State`, `$` and `@Binding` | verified | `tests/language-web.test.mjs`; `examples/language-web` |
| Native form submit, empty-field validation, async save and retry | verified | Compiled integration and Chromium tests; validation and behavior live in `.mun` |
| `.task(id:)` abort on restart/removal; stale result suppression | verified | Profile test deliberately uses a transport that ignores abort; application checks signal and request revision |
| Focus, selection and stable input across unrelated updates | verified | Compiled profile integration test and real Chromium check (`test:browser:language-web`) |
| SSR and hydration through one compiled View graph | verified | Compiled profile hydration test; no server lifecycle requests, early text edit adopted into binding, fresh state per render/mount; Chromium tests SSR without JS and delayed attachment |
| Method source ranges, binding roles and async diagnostics | partial | Original AST ranges and source maps tested; web compiler checks syntax, method await boundaries and known member binding roles. Full module/type/async-result checking remains open |
| Custom `Layout` (measure/place) on web, React, Vue | partial | `tests/custom-layout.test.mjs`; Chromium coordinates, resize, add/remove, hydration, focus and error fallback in `test:browser:custom-layout`. Web-family only; no cache, layout values, spacing, `AnyLayout` or layout transitions ([design](CUSTOM_LAYOUT.md)) |
| Web editor diagnostics | partial | Compiler and LSP web-module diagnostics tested. Web modules use web lowering; `@main` compilation units retain explicit native diagnostics. Completion, hover, signature help and highlighting read the catalog of the compiler that builds the document (web compat surface or native) |
| Validated forms (`Form`, `Field` from `@mun-ui/core/form`) | partial | `tests/form.test.mjs`, `tests/tasks-browser.test.mjs`: rules block submit, messages are linked with aria-invalid, aria-describedby and setCustomValidity, the first invalid control is focused, fields are rechecked while typing, server field errors are shown like rule errors, busy state while saving. Web only ([forms](FORMS.md)) |
| Text input semantics (`.textContentType`, `.keyboardType`, `.autocorrectionDisabled`, `.textInputAutocapitalization`, `.submitLabel`, `.fieldName`) and web `SecureField` | verified (partial: see note) | `tests/form-semantics.test.mjs` (SSR attributes on TextField, SecureField and TextEditor; hydration adopts the nodes; a state-dependent `.submitLabel` updates the same node) and `tests/form-semantics-browser.test.mjs` (Chromium: no `type` flips while typing, focus and caret kept, Korean and Japanese IME through CDP keep the composition and do not submit). Not tested: mobile keyboards, password-manager autofill, `SecureField(_:text:prompt:)` (not on the web). Web only; native gives explicit diagnostics ([forms](FORMS.md#text-input-semantics)) |
| State semantics (`.accessibilityAddTraits` / `.accessibilityRemoveTraits`, `.accessibilityExpanded`, `.accessibilityHasPopup`, `.accessibilityControls`, `.help`) | verified (partial: see note) | `tests/form-semantics.test.mjs` (SSR `aria-pressed`, `aria-current`, `type="search"`, `aria-expanded`, `aria-controls` → `id`, `title`; hydration adopts the nodes; pressed and expanded change on the same nodes), `tests/form-semantics-browser.test.mjs` (Chromium accessibility tree: link, searchbox, pressed, expanded; Space/Enter keep focus), `tests/canonical-diagnostics.test.mjs` (unmapped trait is a compile error). Not tested: `.isModal`, `.isLink`/`.isButton`, `aria-selected`, `.accessibilityHasPopup` and the remove forms (checked once by hand in SSR); Safari and Firefox; real screen readers. Web only; native gives explicit diagnostics ([accessibility](ACCESSIBILITY.md)) |
| Pointer shape (`.pointerStyle(_:)`: `.horizontalText`, `.verticalText`, `.link`, `.grabIdle`, `.grabActive`, `.columnResize`, `.rowResize`, `.rectSelection`, `.zoomIn`, `.zoomOut`, `.default`, nil) | partial | `tests/modifier-regressions.test.mjs` (CSS `cursor` in web, React and Vue output; nil sets none). Checked in WKWebView by Andesite-Mun `scripts/cursor-check.sh` (computed cursor). The CSS cursor WebKit maps to the AppKit cursor (`text` → I-beam, `pointer` → pointing hand, `col-resize` → left-right resize). `.frameResize(position:directions:)`, `.columnResize(directions:)` and `.image(_:hotSpot:)` are not supported; native gives no pointer. Touch screens show none |
| Landmarks, headings, live regions, lists (`.accessibilityContainer`, `.accessibilityHeading`, `.accessibilityLiveRegion`) | verified (partial: see note) | `tests/form-semantics.test.mjs` (SSR `header`/`h1`/`nav`/`main`/`section`/`ul role=list`/`li`/`role=status` with no wrapper; hydration adopts every node; a heading level change replaces only that node), `tests/form-semantics-browser.test.mjs` (Chromium accessibility tree: banner, navigation, main, heading levels 1–3, list/listitem, status; computed styles keep Text font, zero margins and padding, no bullets), `tests/canonical-diagnostics.test.mjs` (unmapped kind or level is a compile error). Not tested: `.footer`, `.article`, `.aside`, `.search`, `.orderedList`, `.paragraph`, `.note`/`.group`, `List` rows, `.assertive` (checked once by hand in SSR); Safari (the `role="list"` workaround is unrun) and Firefox; real screen readers. A runtime tag change replaces the node (focus inside is lost). Web only; native gives explicit diagnostics ([accessibility](ACCESSIBILITY.md#landmarks-and-semantic-tags)) |
| Button roles (`role: .submit/.reset/.destructive/.cancel`) | partial | `tests/form-semantics.test.mjs` (SSR markup, hydration, submit once per click, reset restores bindings and clears messages) and `tests/form-semantics-browser.test.mjs` (Chromium click and Enter; reset restores TextField, Toggle, Switch, Slider, menu and segmented Picker, RadioGroup and ContentEditable through their bindings). Reset skips `Stepper` (no element holds its value; [forms](FORMS.md#limits)). Web only; native gives an explicit diagnostic ([forms](FORMS.md#buttons-in-a-form)) |
| URL router (`NavigationRouter`, `Route`, `RouteLink`) | partial | `tests/router.test.mjs`: typed params, SSR by URL, hydration adoption, History push/back, route loaders that hold navigation and abort on supersede, per-entry window scroll restoration, nested layout routes, base path, loader timeout. No inner scroll-view restoration ([router](ROUTER.md)) |
| `.matchedGeometryEffect(id:in:)` shared-element motion | partial | Chromium test in `tests/layout-browser.test.mjs`; used across routes in `examples/tasks-app`. Web only. Uniform-scale FLIP plus a crossfading copy of the departed View. No `properties`, `anchor` or `isSource`, and no native lowering |
| Control breadth: `.toggleStyle(.switch)`, `.pickerStyle(.segmented/.radioGroup/.inline/.palette)`, `ScrollView([.horizontal, .vertical])`, `ForEach(0..<n)` / `ForEach(a...b)` | partial | `tests/control-breadth.test.mjs`. Web only: radio-style pickers are native radio groups styled with CSS. The radio group name comes from the title and option values, so two identical untitled pickers would share a group |
| Keyed query/mutation API | partial | `tests/query.test.mjs`: cache, dedupe, per-caller abort, prefix invalidation, decode, SSR seeding ([data](DATA.md)). No GC, retries, polling or optimistic updates |
| Typed HTTP boundary | partial | `fetchJSON(url, init, decode)` checks status and runs an application decoder; no schema library or server-only loader boundary |
| SSR state payload | partial | `tests/ssr-state.test.mjs`: `renderToHTMLWithState` + `statePayloadScript`; hydrate adopts JSON-serializable `@State` by render order and View name ([SSR state](SSR_STATE.md)). No streaming, server loaders or server mutation |
| Forms, IME, autofill and accessibility coverage | partial | Native form/submit/input with accessible name and live status. Validation is application code; IME, autofill, field-error framework and screen-reader testing remain |
| General builder/module/model language | partial | Existing builder branches/loops, observable classes and ES modules retained; not a full Swift implementation or complete type checker |
| Web hot replacement (Vite dev) | partial | `tests/web-hot.test.mjs`: an edited View swaps its definition in place; kept `@State` survives, new State starts fresh, every mounted root re-renders; dev-only plugin wrapper. Module-level values are re-created; [local development](LOCAL_DEVELOPMENT.md#7-hot-replacement-on-the-web) |
| Tauri 2 desktop / WKWebView | partial | Real macOS development, HMR, scoped native IO and packaged offline launch; [desktop validation](DESKTOP_VALIDATION.md). Windows/Linux and actual OS IME validation remain open |
| Native Semantic UI IR, Rust and resident compute | experimental | Explicit native APIs/commands retained independently of the web language path |

This is the first vertical slice, not completion of Phases 1–8. See
[acceptance criteria and evidence](WEB_MILESTONE.md).

Reproduce the first slice with `pnpm demo:language-web` and
`pnpm test:browser:language-web`. `pnpm demo:language-web:build` builds the production
client bundle; the example SSR server is a development host, not a production
server adapter. Chromium is the real-browser acceptance target for this milestone;
Firefox, WebKit, IME, autofill and assistive-technology checks remain open.

## WebView parity evidence

[Web/desktop parity](WEB_DESKTOP_PARITY.md) records 109 passing contracts in real
WKWebView and Chromium, with a complete inventory of 52 Views and 127 modifiers.
This is representative coverage, not universal support: the matrix explicitly
labels 16 unsupported behaviors, 20 partial implementations and 19 untested APIs.
OS IME, clipboard, undo/redo and assistive-technology checks remain unverified.
