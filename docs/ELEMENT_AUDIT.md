# Element audit: misutgaru ports

This is the Stage 0 inventory for porting misutgaru screens to Mün without `Element(...)`.
It counts every `Element` call in misutgaru's `.mun` files, says why each one exists, and
checks which of the CSS behind them a Mün modifier can express today. Stages 1–3 (HTML
semantics on controls, a style system, then re-porting) are planned from these numbers.

Snapshot: misutgaru `7846e087f3` (working tree; the `.mun` files are all tracked and clean),
Mün `e083ca5`. "Pre-email" means misutgaru `31367c110f^`, the commit before Settings → Email
became the first whole page written in Mün.

## Summary

- **545 `Element` calls in 52 of 55 `.mun` files.** Against them: 41 stack calls
  (`VStack`/`HStack`/`ZStack`/…), 110 raw HTML controls built with `Element`
  (65 of them `<button>`), and 89 call sites that go through small local helpers.
- **By primary reason:** Semantics 204 (37%), Layout 187 (34%), Styling 104 (19%),
  Other 50 (9%).
- **The CSS is the hard part.** 299 calls carry a class whose rules the audit could resolve.
  Only **41** of them use CSS that typed modifiers can express fully today. The rest
  are blocked by four things that recur:
  - theme tokens: 335 of 2,016 declarations use `var(--…)`, 167 of them `--MI_THEME-*`;
  - state selectors: 195 declarations sit under `:hover`, `:active`, `:focus-visible`,
    `:disabled`, `:has()` and similar;
  - descendant selectors: 413 declarations are written on a parent class but style its children;
  - container and media queries: 62 declarations under `@container`, 64 under `@media`.
- **`Element` is also where raw CSS gets in.** 137 `.style({...})` modifier calls (on top of
  38 `style:` attributes) put CSS such as `position: sticky`, `container-type` and
  `backdrop-filter` into the ports, often on a bare `Element("div", {})`.
- **Top 3 components:** `MkPostForm.mun` 122, `MkNote.mun` 35, `MkTimeline.mun` 33.
  `MkNote.parts.mun` is close behind with 32.

## Method

The counts come from a script, not line greps. It works in four steps:

1. **Tokenize.** Mask strings, template literals (recursing into `${}`), comments and regex
   literals, so a `(` inside a string never counts.
2. **Find each call.** Locate `Element(` and match it to its closing parenthesis. Calls that
   span several lines, nest inside each other or end in a trailing `{ … }` closure are
   handled. Each site is counted once, at its `Element(` token.
3. **Read the call.**
   - The tag is the first argument. A dynamic tag such as `isLink ? 'a' : 'button'` is
     recorded as `a|button`.
   - Attribute keys and values come from the object literal, including spreads (`...attrs`)
     and `null` props.
   - The children are recorded as a trailing closure, N positional arguments, or none.
4. **Find helpers.** A helper is a function whose body returns `Element(` directly, such as
   `const icon = cls => Element('i', {...})`. The helper's own `Element` is counted once,
   where it is defined. Its uses are counted separately (89 uses), not as extra calls.

Per file, the script also counts stack calls (`VStack`, `HStack`, `ZStack`, `Lazy*`,
`Grid`, `GridRow`, `ScrollView` followed by `(` or `{`, so import lists do not count),
Mün controls, and raw controls (`Element` with a `button`, `input`, `select`, `textarea`,
`a`, `label` or `form` tag).

**Classification.** Each call gets one primary category. The rules are applied in order, and
the first match wins:

1. **Semantics.** The call has a semantic or interactive tag (`button`, `a`, `input`,
   `select`, `textarea`, `label`, `form`, `option`, `section`, `header`, `nav`, `p`, `code`,
   `h1`, …). Or it carries an accessibility or behaviour attribute: `role`, `aria-*`
   (except `aria-hidden` on icons), `type`, `href`, `htmlFor`, `inert`, `tabIndex`,
   `disabled`, `checked`, or a `title` used as a tooltip.
2. **Other.**
   - Media with no Mün view (`iframe`, `video`).
   - A tag an existing Mün view already covers: `img`→`Image`, `hr`→`Divider`,
     `svg`/`path`/`circle`→`Icon`/`Path`/`Circle`, `b`/`strong`/`small`/`br`→`Text`
     modifiers.
3. **Styling.** An `<i>` icon-font glyph, or a class or inline style whose own declarations
   are mostly visual: colour, font, background, border, shadow.
4. **Layout.** A class or inline style whose own declarations are mostly layout: display,
   flex, gap, padding, margin, size, position, overflow, grid. A bare `div {}` or `span {}`
   wrapper also counts here.
5. **Other (fallback).** DOM events or refs with nothing else, `data-*` hooks, and opaque
   spreads.

Secondary tags record everything else that applies, such as `pseudo-state`, `@container`,
`var()`, `styles-descendants`, `events/ref` and `helper`.

**CSS resolution.** For each class reference the script finds where the class comes from:

- `c.foo`, where `c` is an imported `*.module.scss`;
- in `MkPostForm.mun`, `c` is the `<style module>` block of `MkPostForm.vue`, which passes it
  in;
- `_foo` is a global class from `src/style.scss`;
- `ti ti-*` is the Tabler icon font.

A small SCSS parser expands `&` nesting and keeps the surrounding `@media`, `@container` and
`@supports` context. Each declaration is then rated by whether a typed Mün modifier
(`.padding`, `.frame`, `.background`, `.foregroundStyle`, `.cornerRadius`, `.shadow`, stack
alignment, …) can express it today:

- **yes:** a typed modifier expresses it;
- **partial:** a modifier exists but cannot take the value, for example `%`, `calc()`, logical
  insets, or `flex` shorthands;
- **no:** nothing expresses it.

A "yes" is downgraded to **blocked** when any of these hold:

- the value uses `var()`;
- the declaration is under a pseudo-class or pseudo-element;
- it is inside `@media` or `@container`;
- the class is an ancestor in the selector, so the rule styles a descendant.

**Limits.**

- `@extend` is not followed. For example, `_buttonPrimary` inherits `_button`, but the
  inherited rules are not counted.
- 14 calls receive their class as a parameter or use plain global names (`mkup-*`) that live
  in a Vue host, so their CSS is unresolved.
- The pre-email classification resolves classes against today's SCSS.
- Patterns overlap: one call can match several of the patterns below.

### Reconciling the earlier figures

`docs/PORTING_GAPS.md` reported "468 `Element(...)` calls against 44 stacks, 35 raw
`<button>`s" across the 43 ports before the Email page.

| Earlier figure | What this audit finds at `31367c110f^` |
|---|---|
| 468 calls | 469 parsed calls (grep: 459 lines, 469 occurrences) in 41 of 44 `.mun` files. One of the 469 is `test/hybrid/Counter.mun`, a test fixture rather than a port, so the 43 ports have **468**. Reproduced exactly. |
| 44 stacks | 41 stack calls by the parser. A plain word match for `VStack\|HStack\|ZStack\|LazyVStack\|LazyHStack` finds 46, of which 3 are names in `navbar.mun`'s import list. The 44 was most likely a word count that included imports or comments. |
| 35 raw `<button>`s | **Not reproduced.** The same snapshot has 60 `Element('button')` calls (59 lines), 53 of them with a `type` attribute, spread over 26 files. No reading of the source gives 35. The earlier figure looks wrong or used a different filter. |

Changes since then: the Email page added 23 calls, and other edits added 53 more. HEAD has
545 calls and 65 `<button>`s. The stack count is unchanged at 41.

## Counts per category

| Primary | HEAD | Pre-email | What it means |
|---|--:|--:|---|
| Semantics | 204 | 176 | A semantic tag, or ARIA/`type`/`href`/`inert` that no Mün view emits |
| Layout | 187 | 165 | A box whose job is flex/gap/padding/position, or a bare wrapper |
| Styling | 104 | 83 | A box that exists to carry a class for colour, font or background, plus icon-font glyphs |
| Other | 50 | 45 | Tags a Mün view already covers (43), media (2), DOM hooks, `data-*` and spreads (5) |
| **Total** | **545** | **469** | |

Secondary tags at HEAD:

| Tag | Calls |
|---|--:|
| css-module | 261 |
| Layout | 161 |
| var() | 140 |
| Styling | 125 |
| pseudo-state | 85 |
| global-class | 78 |
| aria-hidden | 64 |
| events/ref | 47 |
| existing-api | 43 |
| styles-descendants | 43 |
| icon-font | 42 |
| @media | 41 |
| inline-style | 38 |
| @container | 30 |
| helper | 29 |
| dynamic-tag | 4 |

The `Semantics` and `Layout` tags in this table are secondary. They mark calls whose primary
is something else but which also carry that concern. For example, a `<button>` is Semantics
first, and 125 such calls also carry styling classes.

## What the CSS needs

The table counts unique declarations (class, property, value, context) that the resolved
classes use:

| Property | Decls | Today | Notes |
|---|--:|---|---|
| background | 115 | `.background` | 31 inside a pseudo-state. Values use `var()`, `color-mix()` and `hsl(from …)`. |
| display | 112 | stacks / `Grid` / `.hidden` | 22 are `inline-block`, `block` or `inline`, which no view expresses |
| padding | 94 | `.padding` | Often `var(--MI-margin)` or `calc()` |
| width | 90 | `.frame` | 44 partial: `%`, `calc()`, `max-content` |
| font-size | 87 | `.font` / `.fontSize` | |
| border-radius | 86 | `.cornerRadius` | Mostly `var(--MI-radius)` |
| position | 72 | `.overlay` / `ZStack` / `.position` | `sticky` cannot be expressed |
| height | 67 | `.frame` | |
| color | 59 | `.foregroundStyle` | Almost all theme tokens |
| gap | 56 | stack spacing | |
| transition | 48 | partial | `.animation` reacts to state changes, not to `:hover` |
| margin | 48 | `.margin` | Mün extension |
| flex | 39 | partial | `.frame(maxWidth: .infinity)` / `.layoutPriority` |
| outline / outline-offset | 46 | **no** | Focus rings: 30 of the 46 sit inside a state selector, mostly `:focus-visible` |
| cursor | 19 | **no** | |
| inset-inline-end / logical insets | 16+ | partial | No logical edges |
| flex-wrap | 12 | **no** | Wrapping row, as in `_buttons` and the post-form footer |
| animation / `content` | 20 | **no** | `@keyframes`, `::before`/`::after` |
| backdrop-filter, user-select, appearance, container-type | — | **no** | |

Overall: 751 of 2,016 declarations (37%) can be written as a typed modifier exactly as they
stand. Another 502 have a modifier but are blocked by a theme token, a state, a query or a
descendant selector. 535 are partial and 225 have no Mün equivalent.

Selectors seen: `:hover`, `:active`, `:focus`, `:focus-visible`, `:focus-within`,
`:disabled`, `:not()`, `:has()`, `:is()`, `:where()`, `:empty`, `::before`, `::after`.
Value functions: `var()` 335, `calc()` 46, `currentColor` 25, plus `color-mix()`,
`hsl(from …)` and `light-dark()`.

Three classes show the shape of the problem:

- `_buttonPrimary` (`style.scss`):
  - the colours are `var(--MI_THEME-fgOnAccent)` on `var(--MI_THEME-accent)`;
  - `:not(:disabled):hover` lightens the background with `hsl(from var(--MI_THEME-accent) h s calc(l + 3))`;
  - `:active` darkens it, adds an inset shadow and scales to 0.98;
  - a three-part transition runs on `var(--MI-dur)`.

  Expressible today: none of it as typed modifiers. `.background` cannot take a state, and
  `.scaleEffect` cannot be tied to `:active`.
- `mun-form.module.scss .inputCore`:
  - `appearance: none`, height 38, padding `0 12px 0 38px`, border and radius;
  - `:hover`, `:focus` and `[aria-invalid="true"]` each change `border-color`.

  Expressible today: size and padding. The state-dependent border is not expressible.
- `mun-form.module.scss .switchBody`:
  - `margin-inline-start`, `padding-block-start`, `overflow-wrap: anywhere`;
  - `@media (any-pointer: coarse) { padding-block-start: 11px }`.

  Expressible today: no logical edges and no pointer media query.

## Top 10 patterns

Each pattern below shows a real call, then the API that would replace it. **exists** means
the API can be used today. **new** means it is proposed for Stage 1 or 2.

1. **Class-styled layout box (107 calls, 18 files).**
   Example: `pages/settings/email.mun:58`,
   `Element('div', { className: c.prefix })`. The class sets `display: flex`,
   `align-items: center`, `position: absolute`, `top: 0`, `left: 0`, `z-index: 1`,
   `height: 38px` and `pointer-events: none`.
   Replace with an `HStack` inside `.overlay(alignment: .leading)`, plus
   `.frame(height: 38)` and `.allowsHitTesting(false)` (**exists**). This works only after
   stacks stop forcing inline width and alignment (Stage 2, area c below).
2. **Bare wrapper `div {}` / `span {}` (69 calls, 19 files), usually followed by
   `.style({...})`.** Example: `components/MkTimeline.mun:25`, `Element("div", {}) { … }`,
   with siblings such as
   `.style({ position: "sticky", top: "calc(var(--MI-stickyTop, 0px) - 0.5px)", width: "100%" })`.
   - A plain wrapper becomes a `VStack`, `HStack` or `Group` (**exists**).
   - The `.style` payloads need sticky positioning and container queries, which are **new**.
3. **Raw action button (63 calls, 30 files).** Example: `components/MkNote.mun:112`,
   `Element("button", { type: "button", className: "_textButton", onClick: … })`.
   Of the 65 buttons, 45 use `_button`, 8 `_textButton` and 3 `_buttonPrimary`; 31 have
   `aria-label`, 9 `title`, 6 `aria-pressed` and 6 `aria-expanded`. 57 carry a class with
   state selectors.
   - `Button` and `.accessibilityLabel` already **exist**.
   - A `.mun`-authored `ButtonStyle` with pressed, hovered, focused and disabled states is
     **new**.
   - So is a pressed/expanded state value (`.accessibilityValue` exists but maps to
     `aria-valuetext`, which is wrong for toggles).
4. **Class-styled visual box (62 calls, 24 files).** Example:
   `pages/settings/email.mun:46`, `Element('div', { className: c.info + ' _selectable' })`.
   The class sets `background: var(--MI_THEME-infoBg)`, `color: var(--MI_THEME-infoFg)`,
   `border-radius: var(--MI-radius)`, `font-size: 90%` and `user-select: text`.
   - `.background`, `.foregroundStyle` and `.cornerRadius` **exist**, but they only take
     literal colours or raw CSS strings.
   - Theme tokens resolved through the environment are **new**.
   - Text selection is **new**.
5. **Semantics on generic or structural elements (55 calls).**
   - `role`/`aria-*` on a `div` or `span` (28). Example:
     `components/MkRemoteCaution.mun:13`, `Element('div', { className: c.root, role: 'note' }, …)`.
   - `<section>`, `<header>`, `<nav>`, `<ul>`/`<li>`, `<dl>`, `<details>` (27). Example:
     `components/MkMediaDownload.mun:39`, a `<section role="dialog" aria-modal>`.

   `Section`/`List` (always `<section>`/`<ul>`) and `.accessibilityHeading`
   (`role="heading"`) **exist**. A way to make a stack itself a landmark, a live region or
   a real heading tag is **new**.
6. **DOM events and refs (47 calls, 15 files).** Example:
   `components/MkNote.parts.mun:331`, a `span` with `onPointerenter` for hover previews.
   Others use composition events (IME), `onContextmenu`, drag events and `ref` for
   positioning popups.
   - `.onHover`, `.onTapGesture`, `.onLongPressGesture`, `.draggable`, `.dropDestination`
     and `.elementRef` **exist**.
   - `.contextMenu` is registered as unsupported.
   - TextField has no composition events.
7. **Text-level tags (45 calls, 15 files).** `<p>` 14, `<b>`/`<strong>` 11, `<code>` 4,
   `<small>`, `<del>`, `<time>`, `<ruby>`, `<br>`, `h1`/`h2`. Example:
   `components/MkCwButton.mun:20`, `Element('b')`.
   - `Text(…).bold()`, `.monospaced()`, `.strikethrough()` and `.font(.caption)` **exist**.
   - Paragraph, code, time and ruby semantics are **new** and low priority.
8. **Icon-font glyphs (42 calls, 32 files).** Example: `components/MkGoogle.mun:24`,
   `Element('i', { className: 'ti ti-search', 'aria-hidden': 'true' })`.
   - `Icon` **exists** but only takes URLs, `VectorSymbol`, SVG nodes or Lucide data.
   - An app-registered symbol catalog that maps names to the app's own glyphs is **new**.
     The Tabler font stays app-owned, so no new dependency is needed.
9. **Media and vector (32 calls, 14 files).** `img` 20, an inline spinner `svg`, `hr`,
   2 `iframe`s and 1 `video`. Example: `components/MkTimeline.mun:153`, a hand-built
   `svg`/`g`/`circle` spinner.
   - `Image`, `Path`, `Circle`, `Divider` and `ProgressView` **exist**.
   - `<iframe>` and `<video>` have no view. That is **new**, web-only and needs a native
     diagnostic.
10. **Form controls (30 calls, 8 files).** Example: `components/MkGoogle.mun:18–19`, a
    `<form role="search">` with `<input type="search" name="q">`. Also `<select>`, a
    `<datalist>`, checkbox `<input>`s and `<label htmlFor>`.
    - `TextField`, `TextEditor`, `Picker`, `Toggle`, `Form` and `Field` **exist**.
    - `TextField` input types (search, email, url), `name`, autocomplete and datalist
      suggestions are **new**. `PORTING_GAPS.md` lists this as gap #5.

Smaller patterns:

- **Links (23 calls).** `Link` exists. About half go through `services.link(path)`, which
  spreads the router's `href` and `onClick`; that needs an app-routed `Link`.
- **`type: 'submit'` buttons (2).** `pages/settings/email.mun:64` and
  `components/MkGoogle.mun:23`. Mün's `Button` always renders `type="button"`, and the
  compiler rejects `Button(role:)`.
- **No `type: 'reset'` button anywhere.**

## Top 3 components

| | `MkPostForm.mun` | `MkNote.mun` | `MkTimeline.mun` |
|---|---|---|---|
| Element calls | 122 | 35 | 33 |
| Semantics / Styling / Layout / Other | 36 / 20 / 62 / 4 | 20 / 0 / 9 / 6 | 7 / 1 / 16 / 9 |
| Stacks | 0 | 22 (VStack 9, HStack 13) | 1 |
| Raw controls | button 11, input 7, label 2, select 1, textarea 1 | a 9, button 4 | button 5, a 1 |
| Helper uses | 39 (`icon` 24, `field` 5, `infoBanner` 4, …) | 0 | 0 |
| `.style({...})` calls | 0 | 38 | 22 |
| Main blockers | 79 calls use classes from `MkPostForm.vue`'s `<style module>`. 18 sit under `@container` queries, 20 have state selectors, 30 use `var()`. It has a datalist, a fieldset and checkbox inputs. | Links through `services.link` (8). `<details>`/`<summary>` for collapsed content. Colour comes from a hand-written `theme` object of `var(--MI_THEME-*)` strings in `MkNote.parts.mun`. | Bare wrappers styled by `.style` (sticky header, `container-type`, `backdrop-filter`, mask). A hand-built SVG spinner. Retry and ad buttons with `_button`. |
| Ported in | `11c668a132` | `12fc0d283c` | `815b4c2de8` |

`MkPostForm.mun` has no stacks at all. Its layout lives entirely in the host's CSS, so it is
the best test of Stage 2. `MkNote.mun` already uses stacks and typed modifiers heavily, so it
shows what stops a nearly native port: links, `details` and theme tokens.

## Priority for stages 1–3

The order follows calls unblocked per unit of work, and what each later stage depends on.

**Stage 1 — HTML semantics on controls**

1. **Submit buttons in `Form`.** This is small and unblocks the Email page's last raw
   control. Two calls are affected today, but every future form needs it.
2. **`TextField` input types, `name` and autocomplete (gap #5), plus composition (IME)
   events.** 16 raw `input`/`textarea`/`select`/`datalist` calls, 4 of them with
   composition handlers. It unblocks the post form's inputs and search.
3. **Button state semantics:** `aria-pressed`, `aria-expanded`, `aria-haspopup`,
   `aria-current`. These appear 16 times on the raw buttons. This is a prerequisite for
   re-porting the 63 raw action buttons.
4. **Landmarks, live regions (`role=status`/`alert`) and real heading tags on stacks and
   Text.** About 55 calls.
5. **Tooltips:** `.help`, currently registered as unsupported. 23 calls carry `title`,
   and 4 exist only for it.

**Stage 2 — style system**

1. **Stacks yield to author CSS (area c).** Without this, no class-styled box can become a
   stack without fighting inline `width`/`align-items`. It unblocks pattern 1 (107) and
   pattern 2 (69).
2. **Theme tokens through the environment, with an app-owned mapping (area d).** About 140
   calls use `var()`, and `MkNote.parts.mun`'s `theme` object is the hand-written version.
3. **State styles: `ButtonStyle` / `TextFieldStyle` / `LabelStyle` written in `.mun`, with
   pressed, hover, focus and disabled states (area e).** 85 calls have pseudo-state CSS.
4. **Layout gaps:**
   - a wrapping row (`flex-wrap`, 12 declarations);
   - sticky position;
   - logical edges;
   - `@container`/`@media` conditions (30 + 41 calls);
   - percentage and `calc()` frames.
5. **Symbol catalog for icon fonts.** 42 calls; small and isolated.

**Stage 3 — re-port and verify**

1. `pages/settings/email.mun`: 23 calls. It has a Vue original to compare against, and it
   exercises Form, submit, Field, Switch, sections and theme tokens.
2. `MkNote.mun`, then `MkNote.parts.mun` (35 + 32 calls). Mostly links, details and tokens.
3. `MkTimeline.mun` (33). Needs sticky position, container queries and `ProgressView`.
4. `MkPostForm.mun` last (122). It depends on almost every Stage 2 item.

## Per-file before-counts (HEAD)

Columns:

- **Stacks:** parsed stack calls.
- **Raw controls:** `Element` calls with a control tag. The dynamic `a|button` counts once
  for each tag, so the column totals 110.
- **Mün controls:** Mün views such as `Text`, `Icon`, `ForEach` and `TextField`, for
  context.
- **Helper uses:** calls through a local `Element` helper. They are not counted as extra
  `Element` calls.

| File | Element calls | Semantics / Styling / Layout / Other | Stacks | Raw controls (Element) | Mün controls | Helper uses |
|---|--:|---|---|---|---|--:|
| `components/MkPostForm.mun` | 122 | 36 / 20 / 62 / 4 | — | button 11, input 7, label 2, textarea 1, select 1 | Text 3, Group 1, ForEach 1 | 39 |
| `components/MkNote.mun` | 35 | 20 / 0 / 9 / 6 | HStack 13, VStack 9 | a 9, button 4 | Text 23, Icon 10, ForEach 3, Group 1 | 0 |
| `components/MkTimeline.mun` | 33 | 7 / 1 / 16 / 9 | HStack 1 | button 5, a 1 | Text 4, Icon 3, ForEach 1 | 0 |
| `components/MkNote.parts.mun` | 32 | 11 / 3 / 8 / 10 | HStack 1 | button 3, a 3, input 1 | Text 16, ForEach 2, Image 1, Icon 1 | 0 |
| `components/MkMediaDownload.mun` | 26 | 15 / 5 / 5 / 1 | — | button 2, label 1, input 1, a 1 | — | 7 |
| `ui/_common_/sidebar.mun` | 26 | 9 / 6 / 9 / 2 | — | button 7 | Text 6, ForEach 1 | 0 |
| `components/global/MkPageHeader.mun` | 25 | 8 / 8 / 9 / 0 | — | button 3, select 1 | Text 5, ForEach 1 | 0 |
| `pages/settings/email.mun` | 23 | 6 / 5 / 12 / 0 | — | button 1, label 1 | Text 7, Form 1, Field 1, TextField 1, ForEach 1 | 4 |
| `components/MkMenu.mun` | 20 | 7 / 5 / 8 / 0 | — | a 1, button 1 | — | 14 |
| `components/MkNote.mfm.mun` | 15 | 7 / 1 / 3 / 4 | HStack 1 | a 1 | Link 2, Icon 1 | 18 |
| `components/MkNote.preview.mun` | 15 | 8 / 0 / 4 / 3 | VStack 1, HStack 1 | a 1 | Text 7, Icon 5, Image 1, ForEach 1 | 4 |
| `pages/settings/notification-config.mun` | 9 | 7 / 1 / 1 / 0 | — | select 2, label 1, button 1 | ForEach 2, Text 2 | 0 |
| `ui/_common_/titlebar.mun` | 9 | 1 / 2 / 5 / 1 | — | button 1 | — | 0 |
| `components/MkNote.media.mun` | 8 | 5 / 0 / 2 / 1 | HStack 5, VStack 2 | button 2, a 1 | Icon 7, Text 6, Image 3, ForEach 2, Group 1 | 0 |
| `pages/admin/database.mun` | 8 | 3 / 1 / 3 / 1 | — | — | ForEach 1 | 0 |
| `ui/_common_/PreferenceRestore.mun` | 8 | 4 / 1 / 3 / 0 | — | button 2 | — | 0 |
| `components/global/MkFeedback.mun` | 7 | 3 / 3 / 0 / 1 | VStack 1 | button 1 | Text 3 | 0 |
| `components/MkTabs.mun` | 7 | 2 / 3 / 2 / 0 | HStack 1 | button 1 | ForEach 1, Text 1 | 0 |
| `components/MkUserPopupCard.mun` | 7 | 1 / 6 / 0 / 0 | — | button 1 | — | 0 |
| `pages/not-found.mun` | 7 | 3 / 2 / 1 / 1 | — | a 1 | Text 3 | 0 |
| `ui/_common_/ReloadSuggestion.mun` | 7 | 3 / 2 / 2 / 0 | — | button 1 | — | 2 |
| `ui/_common_/ThemePreviewing.mun` | 7 | 2 / 1 / 4 / 0 | — | button 1, a 1 | — | 0 |
| `pages/settings/mute-editor.mun` | 6 | 2 / 3 / 0 / 1 | — | label 1, button 1 | Text 4, Group 1, TextEditor 1 | 0 |
| `ui/_common_/announcements.mun` | 6 | 1 / 2 / 3 / 0 | — | a 1 | — | 0 |
| `ui/_common_/bottom-nav.mun` | 6 | 2 / 2 / 2 / 0 | — | button 1 | ForEach 1, Text 1 | 0 |
| `ui/_common_/stream-indicator.mun` | 6 | 2 / 2 / 2 / 0 | — | button 2 | — | 1 |
| `components/MkLightbox.item.fileinfo.mun` | 5 | 3 / 1 / 1 / 0 | — | — | Text 2 | 0 |
| `components/MkNote.poll.mun` | 5 | 4 / 0 / 1 / 0 | VStack 1 | button 2 | Text 7, ForEach 1, Icon 1 | 0 |
| `components/MkRemoteCaution.mun` | 5 | 2 / 2 / 1 / 0 | — | a 1 | — | 0 |
| `components/MkSwitch.mun` | 5 | 2 / 2 / 1 / 0 | — | button 2 | — | 0 |
| `components/MkCwButton.mun` | 4 | 1 / 2 / 0 / 1 | — | button 1 | Text 2 | 0 |
| `components/MkGoogle.mun` | 4 | 3 / 1 / 0 / 0 | — | form 1, input 1, button 1 | — | 0 |
| `components/MkNote.reactions.mun` | 4 | 2 / 0 / 0 / 2 | HStack 1 | a 1, button 1 | Text 2, ForEach 1 | 0 |
| `pages/settings/profiles.mun` | 4 | 3 / 0 / 1 / 0 | — | button 1 | Text 2, ForEach 1 | 0 |
| `components/MkFeatureBanner.mun` | 3 | 0 / 1 / 1 / 1 | — | — | Text 1 | 0 |
| `components/MkPositionSelector.mun` | 3 | 2 / 1 / 0 / 0 | — | button 1 | — | 0 |
| `pages/settings/instance-mute.mun` | 3 | 0 / 2 / 1 / 0 | — | — | Text 1 | 0 |
| `components/global/MkPageHeader.actions.mun` | 2 | 1 / 1 / 0 / 0 | — | button 1 | ForEach 1 | 0 |
| `components/MkControlMotion.mun` | 2 | 1 / 0 / 1 / 0 | — | button 1 | ForEach 1, Text 1 | 0 |
| `components/MkWindow.header.mun` | 2 | 0 / 1 / 1 / 0 | — | — | ForEach 1 | 0 |
| `ui/_common_/mobile-post-button.mun` | 2 | 1 / 1 / 0 / 0 | — | button 1 | — | 0 |
| `ui/_common_/nav-label.mun` | 2 | 0 / 1 / 1 / 0 | — | — | Text 3 | 0 |
| `components/MkAnimatedNumber.mun` | 1 | 0 / 0 / 1 / 0 | — | — | Text 1 | 0 |
| `components/MkCodeInline.mun` | 1 | 1 / 0 / 0 / 0 | — | — | — | 0 |
| `components/MkDivider.mun` | 1 | 0 / 0 / 0 / 1 | — | — | — | 0 |
| `components/MkFeaturedPhotos.mun` | 1 | 0 / 1 / 0 / 0 | — | — | — | 0 |
| `components/MkMaterial.mun` | 1 | 0 / 1 / 0 / 0 | — | — | — | 0 |
| `components/MkPolkadots.mun` | 1 | 0 / 1 / 0 / 0 | — | — | — | 0 |
| `components/MkUserOnlineIndicator.mun` | 1 | 1 / 0 / 0 / 0 | — | — | — | 0 |
| `pages/settings/word-mute.mun` | 1 | 0 / 0 / 1 / 0 | — | — | — | 0 |
| `ui/_common_/navbar.mun` | 1 | 1 / 0 / 0 / 0 | VStack 2, ZStack 1 | — | Text 12, Button 8, Divider 2, Icon 1, Image 1 | 0 |
| `packages/frontend/test/hybrid/Counter.mun` | 1 | 1 / 0 / 0 / 0 | — | button 1 | Text 1 | 0 |
| `components/MkModalBackdrop.mun` | 0 | 0 / 0 / 0 / 0 | — | — | — | 0 |
| `components/MkUserPopupBlur.mun` | 0 | 0 / 0 / 0 / 0 | — | — | — | 0 |
| `ui/_common_/navbar.blur.mun` | 0 | 0 / 0 / 0 / 0 | — | — | — | 0 |
| **55 files** | **545** | | **41** | **110** | | **89** |

## Appendix: every call

One row per `Element` call site at HEAD, generated by the audit script. Locations are relative to `packages/frontend/src/` in misutgaru.

<details>
<summary>545 calls: location, tag, attributes, primary category, secondary tags, reason</summary>

| # | Location | Tag | Attributes | Primary | Secondary | Reason |
|--:|---|---|---|---|---|---|
| 1 | `components/MkAnimatedNumber.mun:17` | `span` | — | Layout | — | bare inline run (text grouping) |
| 2 | `components/MkCodeInline.mun:12` | `code` | className | Semantics | css-module, var(), helper, Styling, Layout | &lt;code&gt; |
| 3 | `components/MkControlMotion.mun:37` | `button` | ...attributes, ...pressEvents(value | Semantics | — | &lt;button&gt; |
| 4 | `components/MkControlMotion.mun:50` | `span` | — | Layout | — | bare inline run (text grouping) |
| 5 | `components/MkCwButton.mun:19` | `button` | type, aria-expanded, onClick | Semantics | — | &lt;button&gt; + type,aria-expanded |
| 6 | `components/MkCwButton.mun:20` | `b` | — | Other | existing-api | existing API: Text.bold() |
| 7 | `components/MkCwButton.mun:22` | `span` | className | Styling | css-module | visual CSS: font-variant-numeric |
| 8 | `components/MkCwButton.mun:24` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden, css-module, @media, var(), Layout | icon font glyph via class |
| 9 | `components/MkDivider.mun:12` | `hr` | className, style | Other | existing-api, css-module, inline-style, var(), helper, Layout | existing API: Divider |
| 10 | `components/MkFeatureBanner.mun:18` | `div` | — | Layout | — | bare block wrapper |
| 11 | `components/MkFeatureBanner.mun:19` | `img` | src, alt, className | Other | existing-api, css-module, Layout | existing API: Image/Icon |
| 12 | `components/MkFeatureBanner.mun:20` | `div` | className | Styling | css-module | visual CSS: line-height,font-size,overflow-wrap,text-wrap |
| 13 | `components/MkFeaturedPhotos.mun:13` | `div` | className, aria-hidden, style | Styling | aria-hidden, css-module, inline-style, @media, Layout | visual CSS: background-position,background-size,animation,background-image |
| 14 | `components/MkGoogle.mun:18` | `form` | className, role, onSubmit | Semantics | css-module, pseudo-state, var(), Styling, Layout | &lt;form&gt; + role |
| 15 | `components/MkGoogle.mun:19` | `input` | className, type, name, value, placeholder, aria-label, enterKeyHint | Semantics | css-module, var(), Styling, Layout | &lt;input&gt; + type,name,value,placeholder,aria-label |
| 16 | `components/MkGoogle.mun:23` | `button` | className, type | Semantics | css-module, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type |
| 17 | `components/MkGoogle.mun:24` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 18 | `components/MkLightbox.item.fileinfo.mun:18` | `dl` | className | Semantics | css-module, global-class, Styling, Layout | &lt;dl&gt; |
| 19 | `components/MkLightbox.item.fileinfo.mun:36` | `div` | — | Layout | — | bare block wrapper |
| 20 | `components/MkLightbox.item.fileinfo.mun:37` | `dt` | className | Semantics | css-module, Styling, Layout | &lt;dt&gt; |
| 21 | `components/MkLightbox.item.fileinfo.mun:38` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 22 | `components/MkLightbox.item.fileinfo.mun:41` | `dd` | — | Semantics | — | &lt;dd&gt; |
| 23 | `components/MkMaterial.mun:31` | `div` | className | Styling | — | class className |
| 24 | `components/MkMediaDownload.mun:8` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden, helper | icon font glyph via class |
| 25 | `components/MkMediaDownload.mun:10` | `button` | type, className, onClick, disabled | Semantics | global-class, pseudo-state, helper, Styling, Layout | &lt;button&gt; + type,disabled |
| 26 | `components/MkMediaDownload.mun:39` | `section` | className, role, aria-modal, aria-labelledby, aria-describedby, tabIndex, data-media-download, ref, onKeydown | Semantics | events/ref, css-module, @media, var(), styles-descendants, Styling, Layout | &lt;section&gt; + role,aria-modal,aria-labelledby,aria-describedby,tabIndex |
| 27 | `components/MkMediaDownload.mun:46` | `header` | className | Semantics | css-module, @media, styles-descendants, Styling, Layout | &lt;header&gt; |
| 28 | `components/MkMediaDownload.mun:47` | `h2` | id | Semantics | — | &lt;h2&gt; |
| 29 | `components/MkMediaDownload.mun:48` | `button` | type, className, aria-label, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type,aria-label |
| 30 | `components/MkMediaDownload.mun:49` | `div` | className | Layout | css-module, @media | layout CSS: min-height,overflow-y,padding,padding-inline |
| 31 | `components/MkMediaDownload.mun:50` | `p` | id, className | Semantics | css-module, Styling, Layout | &lt;p&gt; |
| 32 | `components/MkMediaDownload.mun:52` | `ul` | className | Semantics | css-module, Styling, Layout | &lt;ul&gt; |
| 33 | `components/MkMediaDownload.mun:53` | `li` | className | Semantics | css-module, var(), Styling | &lt;li&gt; |
| 34 | `components/MkMediaDownload.mun:54` | `label` | className | Semantics | css-module, pseudo-state, @media, var(), styles-descendants, Styling, Layout | &lt;label&gt; |
| 35 | `components/MkMediaDownload.mun:55` | `input` | type, checked, disabled, onChange | Semantics | — | &lt;input&gt; + type,checked,disabled |
| 36 | `components/MkMediaDownload.mun:59` | `span` | className, aria-hidden | Layout | aria-hidden, css-module, @media, var(), styles-descendants | layout CSS: display,align-items,justify-content,width,height,flex |
| 37 | `components/MkMediaDownload.mun:60` | `img` | src, alt, loading, referrerPolicy | Other | existing-api | existing API: Image/Icon |
| 38 | `components/MkMediaDownload.mun:61` | `span` | className | Layout | css-module | layout CSS: display,flex-direction,min-width,gap |
| 39 | `components/MkMediaDownload.mun:62` | `span` | className | Styling | css-module | visual CSS: overflow-wrap,font-weight |
| 40 | `components/MkMediaDownload.mun:63` | `span` | className | Styling | css-module | visual CSS: font-size,overflow-wrap |
| 41 | `components/MkMediaDownload.mun:64` | `span` | className | Styling | css-module | visual CSS: font-size,overflow-wrap |
| 42 | `components/MkMediaDownload.mun:65` | `span` | className | Styling | css-module | visual CSS: font-size,overflow-wrap |
| 43 | `components/MkMediaDownload.mun:66` | `div` | className | Layout | css-module, styles-descendants | layout CSS: padding |
| 44 | `components/MkMediaDownload.mun:67` | `p` | — | Semantics | — | &lt;p&gt; |
| 45 | `components/MkMediaDownload.mun:68` | `a` | className, href, target, rel | Semantics | css-module, var(), Styling, Layout | &lt;a&gt; + href,target,rel |
| 46 | `components/MkMediaDownload.mun:69` | `p` | — | Semantics | — | &lt;p&gt; |
| 47 | `components/MkMediaDownload.mun:70` | `footer` | className | Semantics | css-module, @media, var(), Styling, Layout | &lt;footer&gt; |
| 48 | `components/MkMediaDownload.mun:71` | `p` | className, role, aria-live, aria-atomic | Semantics | css-module, Styling, Layout | &lt;p&gt; + role,aria-live,aria-atomic |
| 49 | `components/MkMediaDownload.mun:72` | `div` | className | Layout | css-module, @media, styles-descendants | layout CSS: display,justify-content,flex-wrap,gap |
| 50 | `components/MkMenu.mun:12` | `div` | className | Styling | helper | class className |
| 51 | `components/MkMenu.mun:13` | `i` | className | Styling | icon-font, helper | icon font glyph via class |
| 52 | `components/MkMenu.mun:16` | `span` | className, ref | Layout | events/ref, css-module, helper | layout CSS: display |
| 53 | `components/MkMenu.mun:18` | `span` | className | Styling | css-module, global-class, var(), helper, Layout | visual CSS: color,font-size,animation |
| 54 | `components/MkMenu.mun:26` | `span` | className, data-testid, ref, onClick | Styling | events/ref, css-module, var(), helper, Layout | visual CSS: --height,outline,background,background-clip,border,border-radius |
| 55 | `components/MkMenu.mun:36` | `div` | role, tabIndex, className | Semantics | css-module, var(), Styling, Layout | role,tabIndex |
| 56 | `components/MkMenu.mun:37` | `div` | role, tabIndex, className | Semantics | css-module, Styling, Layout | role,tabIndex |
| 57 | `components/MkMenu.mun:37` | `span` | — | Layout | — | bare inline run (text grouping) |
| 58 | `components/MkMenu.mun:38` | `span` | role, tabIndex, aria-busy, className | Semantics | css-module, pseudo-state, @media, var(), styles-descendants, Styling, Layout | role,tabIndex,aria-busy |
| 59 | `components/MkMenu.mun:40` | `div` | role, tabIndex | Semantics | — | role,tabIndex |
| 60 | `components/MkMenu.mun:73` | `span` | className | Layout | css-module, pseudo-state, var() | layout CSS: display,position,width,height,vertical-align,top |
| 61 | `components/MkMenu.mun:74` | `span` | className, style | Layout | css-module, inline-style | layout CSS: margin-inline-start |
| 62 | `components/MkMenu.mun:75` | `a\|button` | &lt;attrs&gt; | Semantics | dynamic-tag | &lt;a\|button&gt; |
| 63 | `components/MkMenu.mun:82` | `div` | ref, data-pb-focus, tabIndex, className, style, onKeydown, onContextmenu, onMousemove, onMouseleave | Semantics | events/ref, css-module, inline-style, pseudo-state, var(), styles-descendants, Styling, Layout | tabIndex |
| 64 | `components/MkMenu.mun:98` | `div` | className, style, onMousemove | Styling | events/ref, css-module, inline-style, pseudo-state, Layout | visual CSS: cursor,background,clip-path,polygon |
| 65 | `components/MkMenu.mun:106` | `div` | className, aria-hidden | Layout | aria-hidden, css-module, @media, var(), styles-descendants | layout CSS: position,inset,z-index,display |
| 66 | `components/MkMenu.mun:109` | `div` | className, aria-hidden | Layout | aria-hidden, css-module, @media, var(), styles-descendants | layout CSS: position,inset,z-index,display |
| 67 | `components/MkMenu.mun:111` | `div` | role, ref, className, onFocusin | Semantics | events/ref, css-module, var(), styles-descendants, Styling, Layout | role |
| 68 | `components/MkMenu.mun:116` | `div` | className, ref | Layout | events/ref, css-module | layout CSS: position,z-index |
| 69 | `components/MkMenu.mun:117` | `div` | className, ref, aria-hidden | Layout | events/ref, aria-hidden, css-module, var() | layout CSS: position,padding |
| 70 | `components/MkNote.media.mun:50` | `span` | title | Semantics | — | title tooltip (.help is registered as unsupported, no web implementation) |
| 71 | `components/MkNote.media.mun:67` | `button` | type, className, aria-label, onClick, onContextmenu | Semantics | events/ref, global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-label |
| 72 | `components/MkNote.media.mun:134` | `video` | preload, src, muted, playsInline, aria-label | Semantics | — | aria-label |
| 73 | `components/MkNote.media.mun:137` | `div` | — | Layout | — | bare block wrapper |
| 74 | `components/MkNote.media.mun:235` | `div` | — | Layout | — | bare block wrapper |
| 75 | `components/MkNote.media.mun:259` | `button` | type, className, onClick | Semantics | global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type |
| 76 | `components/MkNote.media.mun:274` | `a` | href, title, download, onClick | Semantics | — | &lt;a&gt; + href |
| 77 | `components/MkNote.media.mun:315` | `div` | ref | Other | events/ref | DOM events/ref: ref |
| 78 | `components/MkNote.mfm.mun:26` | `br` | — | Other | existing-api | existing API: Text with \n |
| 79 | `components/MkNote.mfm.mun:36` | `span` | &lt;props&gt; | Other | helper | attrs: &lt;props&gt; |
| 80 | `components/MkNote.mfm.mun:112` | `ruby` | — | Semantics | — | &lt;ruby&gt; |
| 81 | `components/MkNote.mfm.mun:112` | `rt` | — | Semantics | — | &lt;rt&gt; |
| 82 | `components/MkNote.mfm.mun:117` | `ruby` | — | Semantics | — | &lt;ruby&gt; |
| 83 | `components/MkNote.mfm.mun:117` | `rt` | — | Semantics | — | &lt;rt&gt; |
| 84 | `components/MkNote.mfm.mun:144` | `b` | — | Other | existing-api | existing API: Text.bold() |
| 85 | `components/MkNote.mfm.mun:145` | `del` | — | Semantics | — | &lt;del&gt; |
| 86 | `components/MkNote.mfm.mun:146` | `i` | — | Styling | icon-font | icon font glyph via class |
| 87 | `components/MkNote.mfm.mun:147` | `small` | — | Other | existing-api | existing API: Text.font(.caption) |
| 88 | `components/MkNote.mfm.mun:148` | `div` | — | Layout | — | bare block wrapper |
| 89 | `components/MkNote.mfm.mun:158` | `a` | &lt;s.link(to)&gt; | Semantics | — | &lt;a&gt; |
| 90 | `components/MkNote.mfm.mun:163` | `span\|div` | — | Layout | dynamic-tag | bare inline run (text grouping) |
| 91 | `components/MkNote.mfm.mun:179` | `code` | — | Semantics | — | &lt;code&gt; |
| 92 | `components/MkNote.mfm.mun:207` | `span` | — | Layout | — | bare inline run (text grouping) |
| 93 | `components/MkNote.mun:98` | `div` | — | Layout | — | bare block wrapper |
| 94 | `components/MkNote.mun:99` | `small` | — | Other | existing-api | existing API: Text.font(.caption) |
| 95 | `components/MkNote.mun:101` | `a` | ...services.link(services.userPage(appear.user)), ref | Semantics | events/ref | &lt;a&gt; |
| 96 | `components/MkNote.mun:112` | `button` | type, className, onClick | Semantics | global-class, pseudo-state, var(), Styling | &lt;button&gt; + type |
| 97 | `components/MkNote.mun:167` | `button` | type, className, onClick | Semantics | global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type |
| 98 | `components/MkNote.mun:199` | `div` | — | Layout | — | bare block wrapper |
| 99 | `components/MkNote.mun:213` | `span` | title | Semantics | — | title tooltip (.help is registered as unsupported, no web implementation) |
| 100 | `components/MkNote.mun:218` | `span` | title | Semantics | — | title tooltip (.help is registered as unsupported, no web implementation) |
| 101 | `components/MkNote.mun:221` | `span` | title | Semantics | — | title tooltip (.help is registered as unsupported, no web implementation) |
| 102 | `components/MkNote.mun:240` | `span` | — | Layout | — | bare inline run (text grouping) |
| 103 | `components/MkNote.mun:242` | `a` | ...services.link(services.userPage(note.user)), ref | Semantics | events/ref | &lt;a&gt; |
| 104 | `components/MkNote.mun:251` | `button` | type, className, ref, aria-label, onClick | Semantics | events/ref, global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-label |
| 105 | `components/MkNote.mun:282` | `span\|a` | — | Semantics | dynamic-tag | &lt;span\|a&gt; |
| 106 | `components/MkNote.mun:297` | `span` | — | Layout | — | bare inline run (text grouping) |
| 107 | `components/MkNote.mun:299` | `span` | — | Layout | — | bare inline run (text grouping) |
| 108 | `components/MkNote.mun:307` | `img` | src, alt, ref | Other | existing-api, events/ref | existing API: Image/Icon |
| 109 | `components/MkNote.mun:317` | `a` | &lt;services.link(services.notePage(note))&gt; | Semantics | — | &lt;a&gt; |
| 110 | `components/MkNote.mun:339` | `img` | src, alt | Other | existing-api | existing API: Image/Icon |
| 111 | `components/MkNote.mun:367` | `button` | type, className, aria-expanded, onClick | Semantics | global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-expanded |
| 112 | `components/MkNote.mun:405` | `b` | — | Other | existing-api | existing API: Text.bold() |
| 113 | `components/MkNote.mun:448` | `div` | — | Layout | — | bare block wrapper |
| 114 | `components/MkNote.mun:453` | `a` | ? | Semantics | — | &lt;a&gt; |
| 115 | `components/MkNote.mun:466` | `div` | — | Layout | — | bare block wrapper |
| 116 | `components/MkNote.mun:467` | `b` | — | Other | existing-api | existing API: Text.bold() |
| 117 | `components/MkNote.mun:471` | `div` | — | Layout | — | bare block wrapper |
| 118 | `components/MkNote.mun:472` | `b` | — | Other | existing-api | existing API: Text.bold() |
| 119 | `components/MkNote.mun:508` | `a` | ? | Semantics | — | &lt;a&gt; |
| 120 | `components/MkNote.mun:672` | `div` | — | Layout | — | bare block wrapper |
| 121 | `components/MkNote.mun:680` | `a` | ? | Semantics | — | &lt;a&gt; |
| 122 | `components/MkNote.mun:688` | `a` | ? | Semantics | — | &lt;a&gt; |
| 123 | `components/MkNote.mun:695` | `details` | — | Semantics | — | &lt;details&gt; |
| 124 | `components/MkNote.mun:696` | `summary` | — | Semantics | — | &lt;summary&gt; |
| 125 | `components/MkNote.mun:701` | `details` | — | Semantics | — | &lt;details&gt; |
| 126 | `components/MkNote.mun:702` | `summary` | — | Semantics | — | &lt;summary&gt; |
| 127 | `components/MkNote.mun:707` | `a` | ? | Semantics | — | &lt;a&gt; |
| 128 | `components/MkNote.parts.mun:48` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 129 | `components/MkNote.parts.mun:64` | `time` | title, dateTime | Semantics | — | &lt;time&gt; |
| 130 | `components/MkNote.parts.mun:81` | `button` | type, className, aria-expanded, onClick, onPointerdown, onPointerup, onPointercancel, onPointerleave | Semantics | events/ref, global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-expanded |
| 131 | `components/MkNote.parts.mun:119` | `button` | type, className, disabled, aria-label, title, ref, aria-pressed, onClick, onPointerdown, onPointerup, onPointercancel, onPointerleave | Semantics | events/ref, global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,disabled,aria-label,aria-pressed |
| 132 | `components/MkNote.parts.mun:133` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 133 | `components/MkNote.parts.mun:164` | `a\|span` | &lt;props&gt; | Semantics | dynamic-tag | &lt;a\|span&gt; |
| 134 | `components/MkNote.parts.mun:178` | `img` | src, alt, draggable | Other | existing-api, events/ref | existing API: Image/Icon |
| 135 | `components/MkNote.parts.mun:200` | `span` | — | Layout | — | bare inline run (text grouping) |
| 136 | `components/MkNote.parts.mun:201` | `span` | — | Layout | — | bare inline run (text grouping) |
| 137 | `components/MkNote.parts.mun:226` | `a` | &lt;props&gt; | Semantics | — | &lt;a&gt; |
| 138 | `components/MkNote.parts.mun:228` | `span` | — | Layout | — | bare inline run (text grouping) |
| 139 | `components/MkNote.parts.mun:247` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 140 | `components/MkNote.parts.mun:265` | `a` | ...services.link(, ref | Semantics | events/ref | &lt;a&gt; |
| 141 | `components/MkNote.parts.mun:266` | `img` | src, alt | Other | existing-api | existing API: Image/Icon |
| 142 | `components/MkNote.parts.mun:298` | `img` | src, title, alt, draggable, onClick | Other | existing-api, events/ref | existing API: Image/Icon |
| 143 | `components/MkNote.parts.mun:303` | `img` | src, alt, title, decoding, draggable, onError, onClick | Other | existing-api, events/ref | existing API: Image/Icon |
| 144 | `components/MkNote.parts.mun:328` | `img` | src, alt, decoding, onClick, onPointerenter | Other | existing-api, events/ref | existing API: Image/Icon |
| 145 | `components/MkNote.parts.mun:331` | `span` | onClick, onPointerenter | Other | events/ref | DOM events/ref: onPointerenter |
| 146 | `components/MkNote.parts.mun:333` | `img` | src, alt, decoding, onClick, onPointerenter | Other | existing-api, events/ref | existing API: Image/Icon |
| 147 | `components/MkNote.parts.mun:346` | `code` | — | Semantics | — | &lt;code&gt; |
| 148 | `components/MkNote.parts.mun:353` | `pre` | — | Semantics | — | &lt;pre&gt; |
| 149 | `components/MkNote.parts.mun:353` | `code` | lang | Semantics | — | &lt;code&gt; + lang |
| 150 | `components/MkNote.parts.mun:372` | `input` | type, value, onInput, onKeydown | Semantics | events/ref | &lt;input&gt; + type,value |
| 151 | `components/MkNote.parts.mun:380` | `button` | type, className, onClick | Semantics | global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type |
| 152 | `components/MkNote.parts.mun:437` | `span` | onPointerenter, onPointerleave | Other | events/ref | DOM events/ref: onPointerenter,onPointerleave |
| 153 | `components/MkNote.parts.mun:442` | `span` | — | Layout | — | bare inline run (text grouping) |
| 154 | `components/MkNote.parts.mun:447` | `span` | — | Layout | — | bare inline run (text grouping) |
| 155 | `components/MkNote.parts.mun:451` | `span` | — | Layout | — | bare inline run (text grouping) |
| 156 | `components/MkNote.parts.mun:465` | `svg` | width, height, viewBox, aria-hidden | Other | existing-api, aria-hidden | existing API: Icon/VectorSymbol/Path |
| 157 | `components/MkNote.parts.mun:465` | `path` | d, fill | Other | existing-api | existing API: Path |
| 158 | `components/MkNote.parts.mun:477` | `span` | — | Layout | — | bare inline run (text grouping) |
| 159 | `components/MkNote.parts.mun:478` | `span` | — | Layout | — | bare inline run (text grouping) |
| 160 | `components/MkNote.poll.mun:52` | `p` | — | Semantics | — | &lt;p&gt; |
| 161 | `components/MkNote.poll.mun:56` | `button` | type, className, onClick | Semantics | global-class, pseudo-state, var(), Styling | &lt;button&gt; + type |
| 162 | `components/MkNote.poll.mun:86` | `button` | type, className, aria-disabled, aria-pressed, onClick | Semantics | global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-disabled,aria-pressed |
| 163 | `components/MkNote.poll.mun:92` | `span` | aria-hidden | Semantics | aria-hidden | aria-hidden (decorative; .accessibilityHidden exists) |
| 164 | `components/MkNote.poll.mun:97` | `span` | — | Layout | — | bare inline run (text grouping) |
| 165 | `components/MkNote.preview.mun:72` | `div` | — | Layout | helper | bare block wrapper |
| 166 | `components/MkNote.preview.mun:93` | `a` | &lt;props&gt; | Semantics | — | &lt;a&gt; |
| 167 | `components/MkNote.preview.mun:95` | `div` | — | Layout | — | bare block wrapper |
| 168 | `components/MkNote.preview.mun:107` | `article` | — | Semantics | — | &lt;article&gt; |
| 169 | `components/MkNote.preview.mun:108` | `header` | — | Semantics | — | &lt;header&gt; |
| 170 | `components/MkNote.preview.mun:109` | `h1` | title | Semantics | — | &lt;h1&gt; |
| 171 | `components/MkNote.preview.mun:125` | `p` | — | Semantics | — | &lt;p&gt; |
| 172 | `components/MkNote.preview.mun:128` | `p` | — | Semantics | — | &lt;p&gt; |
| 173 | `components/MkNote.preview.mun:131` | `p` | title | Semantics | — | &lt;p&gt; |
| 174 | `components/MkNote.preview.mun:138` | `img` | src, alt | Other | existing-api | existing API: Image/Icon |
| 175 | `components/MkNote.preview.mun:141` | `p` | title | Semantics | — | &lt;p&gt; |
| 176 | `components/MkNote.preview.mun:170` | `div` | — | Layout | — | bare block wrapper |
| 177 | `components/MkNote.preview.mun:172` | `iframe` | src, sandbox, scrolling, allow | Other | media | media &lt;iframe&gt;: no Mün view |
| 178 | `components/MkNote.preview.mun:195` | `iframe` | allow, sandbox, scrolling, src | Other | media | media &lt;iframe&gt;: no Mün view |
| 179 | `components/MkNote.preview.mun:212` | `span` | — | Layout | — | bare inline run (text grouping) |
| 180 | `components/MkNote.reactions.mun:43` | `a` | ? | Semantics | — | &lt;a&gt; |
| 181 | `components/MkNote.reactions.mun:69` | `button` | type, className, aria-pressed, aria-disabled, ref, onClick, onContextmenu | Semantics | events/ref, global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-pressed,aria-disabled |
| 182 | `components/MkNote.reactions.mun:120` | `img` | src, title, alt, draggable | Other | existing-api, events/ref | existing API: Image/Icon |
| 183 | `components/MkNote.reactions.mun:123` | `img` | src, alt, title, decoding, draggable, onError | Other | existing-api, events/ref | existing API: Image/Icon |
| 184 | `components/MkPolkadots.mun:13` | `div` | className, aria-hidden, style | Styling | aria-hidden, inline-style | class cls |
| 185 | `components/MkPositionSelector.mun:18` | `div` | className, role, aria-label | Semantics | css-module, helper, Styling, Layout | role,aria-label |
| 186 | `components/MkPositionSelector.mun:21` | `button` | type, className, role, aria-checked, aria-label, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type,role,aria-checked,aria-label |
| 187 | `components/MkPositionSelector.mun:25` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 188 | `components/MkPostForm.mun:18` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden, helper | icon font glyph via class |
| 189 | `components/MkPostForm.mun:25` | `div` | className | Layout | css-module, @container, var(), styles-descendants | layout CSS: display,flex,flex-wrap,align-items,gap,padding-inline-start |
| 190 | `components/MkPostForm.mun:28` | `img` | className, src, alt, style | Other | existing-api, css-module, inline-style, Layout | existing API: Image/Icon |
| 191 | `components/MkPostForm.mun:33` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 192 | `components/MkPostForm.mun:34` | `span` | className | Layout | css-module, @container | layout CSS: padding-left,display |
| 193 | `components/MkPostForm.mun:36` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 194 | `components/MkPostForm.mun:37` | `span` | className | Layout | css-module, @container | layout CSS: padding-left,display |
| 195 | `components/MkPostForm.mun:43` | `div` | className | Layout | css-module, @container | layout CSS: display,min-height,align-items,margin-inline-start,gap,flex-wrap |
| 196 | `components/MkPostForm.mun:56` | `div` | className | Styling | css-module, @container, var(), Layout | visual CSS: outline,outline-offset,filter,line-height,font-weight,border-radius |
| 197 | `components/MkPostForm.mun:56` | `i` | className, style, aria-hidden | Styling | icon-font, aria-hidden, inline-style, Layout | icon font glyph via class |
| 198 | `components/MkPostForm.mun:74` | `div` | className | Layout | css-module, @container | layout CSS: flex,display,grid-auto-flow,grid-template-columns,grid-auto-rows |
| 199 | `components/MkPostForm.mun:75` | `div` | className | Layout | css-module, @container | layout CSS: flex,margin-left,display,grid-auto-flow,grid-template-columns,grid-auto-rows |
| 200 | `components/MkPostForm.mun:83` | `div` | className | Layout | css-module, var() | layout CSS: margin |
| 201 | `components/MkPostForm.mun:85` | `button` | type, aria-label, onClick | Semantics | — | &lt;button&gt; + type,aria-label |
| 202 | `components/MkPostForm.mun:86` | `div` | className | Layout | css-module, @container | layout CSS: padding,margin-bottom,overflow |
| 203 | `components/MkPostForm.mun:87` | `span` | style | Layout | inline-style | layout CSS: margin-right |
| 204 | `components/MkPostForm.mun:88` | `div` | className | Layout | css-module | layout CSS: display,top |
| 205 | `components/MkPostForm.mun:89` | `span` | className | Layout | css-module | layout CSS: margin-right,padding |
| 206 | `components/MkPostForm.mun:90` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 207 | `components/MkPostForm.mun:91` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 208 | `components/MkPostForm.mun:92` | `span` | style | Styling | inline-style | visual CSS: opacity |
| 209 | `components/MkPostForm.mun:93` | `button` | type, className, style, aria-label, onClick | Semantics | global-class, inline-style, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-label |
| 210 | `components/MkPostForm.mun:94` | `button` | type, className, style, aria-label, onClick | Semantics | global-class, inline-style, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type,aria-label |
| 211 | `components/MkPostForm.mun:119` | `div` | className, style | Layout | css-module, inline-style | layout CSS: width,position,display |
| 212 | `components/MkPostForm.mun:120` | `input` | className, value, placeholder, disabled, aria-label, required, aria-invalid, aria-describedby, onInput, onKeydown, onKeyup, onCompositionend, ref | Semantics | events/ref, css-module, pseudo-state, @container, var(), Styling, Layout | &lt;input&gt; + value,placeholder,disabled,aria-label,aria-invalid,aria-describedby |
| 213 | `components/MkPostForm.mun:128` | `div` | id, className | Styling | css-module, Layout | visual CSS: font-size,overflow-wrap |
| 214 | `components/MkPostForm.mun:133` | `div` | className | Layout | css-module | layout CSS: width,position,padding-top |
| 215 | `components/MkPostForm.mun:135` | `div` | className, style | Layout | css-module, inline-style | layout CSS: position,top,left,width,height |
| 216 | `components/MkPostForm.mun:137` | `textarea` | className, value, disabled, readOnly, placeholder, aria-label, aria-invalid, aria-describedby, data-testid, onInput, onKeydown, onKeyup, onPaste, onCompositionupdate, onCompositionend, ref | Semantics | events/ref, css-module, pseudo-state, @container, var(), Styling, Layout | &lt;textarea&gt; + value,disabled,placeholder,aria-label,aria-invalid,aria-describedby |
| 217 | `components/MkPostForm.mun:148` | `input` | className, value, placeholder, list, aria-label, disabled, style, onInput, onCompositionend, ref | Semantics | events/ref, css-module, inline-style, pseudo-state, @container, var(), Styling, Layout | &lt;input&gt; + value,placeholder,aria-label,disabled |
| 218 | `components/MkPostForm.mun:155` | `datalist` | id | Semantics | — | &lt;datalist&gt; |
| 219 | `components/MkPostForm.mun:157` | `option` | value | Semantics | — | &lt;option&gt; + value |
| 220 | `components/MkPostForm.mun:171` | `div` | id, className | Layout | css-module, var(), styles-descendants | layout CSS: display,flex-wrap,justify-content,gap,padding |
| 221 | `components/MkPostForm.mun:173` | `strong` | role | Semantics | — | role |
| 222 | `components/MkPostForm.mun:185` | `button` | type, className, aria-expanded, onClick | Semantics | css-module, global-class, pseudo-state, var(), helper, Styling, Layout | &lt;button&gt; + type,aria-expanded |
| 223 | `components/MkPostForm.mun:186` | `b` | &lt;null&gt; | Other | existing-api | existing API: Text.bold() |
| 224 | `components/MkPostForm.mun:187` | `span` | style | Layout | inline-style | layout CSS: margin-left |
| 225 | `components/MkPostForm.mun:193` | `div` | className | Layout | css-module, var() | layout CSS: padding,max-height,overflow,margin |
| 226 | `components/MkPostForm.mun:196` | `div` | className | Layout | css-module | layout CSS: padding,max-height,overflow,display |
| 227 | `components/MkPostForm.mun:197` | `div` | className | Layout | css-module | layout CSS: flex-shrink,width,height,margin |
| 228 | `components/MkPostForm.mun:198` | `div` | className | Layout | css-module | layout CSS: flex,min-width |
| 229 | `components/MkPostForm.mun:199` | `div` | className | Layout | css-module | layout CSS: display,align-items,gap,margin-bottom,overflow |
| 230 | `components/MkPostForm.mun:200` | `span` | className | Layout | css-module | layout CSS: min-width,overflow |
| 231 | `components/MkPostForm.mun:201` | `span` | className | Layout | css-module | layout CSS: min-width,overflow |
| 232 | `components/MkPostForm.mun:202` | `span` | className | Styling | css-module, Layout | visual CSS: opacity,font-size |
| 233 | `components/MkPostForm.mun:203` | `p` | className | Semantics | css-module, Styling, Layout | &lt;p&gt; |
| 234 | `components/MkPostForm.mun:204` | `span` | style | Layout | inline-style | layout CSS: margin-right |
| 235 | `components/MkPostForm.mun:206` | `div` | className | Styling | css-module | visual CSS: cursor,overflow-wrap |
| 236 | `components/MkPostForm.mun:207` | `i` | className, style, aria-hidden | Styling | icon-font, aria-hidden, inline-style, Layout | icon font glyph via class |
| 237 | `components/MkPostForm.mun:209` | `span` | style | Styling | inline-style, Layout | visual CSS: opacity,font-style |
| 238 | `components/MkPostForm.mun:210` | `div` | style | Styling | inline-style | visual CSS: opacity,font-size |
| 239 | `components/MkPostForm.mun:215` | `div` | className | Styling | css-module, var(), helper, Layout | visual CSS: font-size,background,color,border-radius |
| 240 | `components/MkPostForm.mun:218` | `button` | type, className, onClick | Semantics | global-class, pseudo-state, var(), helper, Styling | &lt;button&gt; + type |
| 241 | `components/MkPostForm.mun:224` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 242 | `components/MkPostForm.mun:225` | `button` | type, className, aria-label, onClick | Semantics | css-module, global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-label |
| 243 | `components/MkPostForm.mun:227` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 244 | `components/MkPostForm.mun:227` | `b` | &lt;null&gt; | Other | existing-api | existing API: Text.bold() |
| 245 | `components/MkPostForm.mun:230` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 246 | `components/MkPostForm.mun:255` | `div` | className | Layout | css-module | layout CSS: padding,position |
| 247 | `components/MkPostForm.mun:256` | `div` | className | Layout | css-module | layout CSS: display,flex-wrap,gap |
| 248 | `components/MkPostForm.mun:257` | `div` | className, role, tabIndex, draggable, title, onClick, onContextmenu, onKeydown, onDragstart, onDragover, onDragenter, onDrop | Semantics | events/ref, css-module, pseudo-state, Styling, Layout | role,tabIndex |
| 249 | `components/MkPostForm.mun:265` | `img` | className, src, alt, draggable, decoding | Other | existing-api, events/ref, css-module, var(), Layout | existing API: Image/Icon |
| 250 | `components/MkPostForm.mun:266` | `div` | className | Styling | css-module, var(), Layout | visual CSS: object-fit,pointer-events,background,color |
| 251 | `components/MkPostForm.mun:267` | `div` | className | Layout | css-module, styles-descendants | layout CSS: display,position,inset,z-index |
| 252 | `components/MkPostForm.mun:268` | `p` | className | Semantics | css-module, var(), Styling, Layout | &lt;p&gt; |
| 253 | `components/MkPostForm.mun:275` | `div` | style | Layout | inline-style | layout CSS: padding |
| 254 | `components/MkPostForm.mun:276` | `div` | className | Styling | css-module, global-class, var(), Layout | visual CSS: font-size,background,color,border-radius,user-select,-webkit-user-select |
| 255 | `components/MkPostForm.mun:277` | `div` | style | Styling | inline-style | visual CSS: font-weight |
| 256 | `components/MkPostForm.mun:278` | `div` | &lt;null&gt; | Layout | — | bare block wrapper |
| 257 | `components/MkPostForm.mun:279` | `div` | &lt;null&gt; | Layout | — | bare block wrapper |
| 258 | `components/MkPostForm.mun:280` | `button` | type, className, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type |
| 259 | `components/MkPostForm.mun:281` | `button` | type, className, style, aria-label, onClick | Semantics | global-class, inline-style, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-label |
| 260 | `components/MkPostForm.mun:282` | `div` | className | Layout | css-module, global-class | layout CSS: display,flex-direction,gap |
| 261 | `components/MkPostForm.mun:283` | `div` | className, style, onContextmenu | Layout | events/ref, css-module, inline-style, pseudo-state, var(), styles-descendants | layout CSS: position,overflow,top,left,width,height |
| 262 | `components/MkPostForm.mun:288` | `div` | className | Layout | css-module, @container | layout CSS: position,z-index,padding,display,align-items,gap |
| 263 | `components/MkPostForm.mun:289` | `div` | className | Layout | css-module, @container | layout CSS: position,top,left |
| 264 | `components/MkPostForm.mun:290` | `button` | type, className, aria-label, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type,aria-label |
| 265 | `components/MkPostForm.mun:291` | `div` | className, style, onClick | Styling | css-module, inline-style, var(), Layout | visual CSS: background-color,background-size,background-position,background-repeat,border-radius,background-image |
| 266 | `components/MkPostForm.mun:292` | `div` | className | Styling | css-module, @container, var(), Layout | visual CSS: color,font-size,text-align |
| 267 | `components/MkPostForm.mun:293` | `div` | className | Styling | css-module, Layout | visual CSS: white-space,text-overflow |
| 268 | `components/MkPostForm.mun:294` | `i` | className, style, aria-hidden | Styling | icon-font, aria-hidden, inline-style, Layout | icon font glyph via class |
| 269 | `components/MkPostForm.mun:295` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 270 | `components/MkPostForm.mun:296` | `span` | style | Styling | inline-style | visual CSS: opacity |
| 271 | `components/MkPostForm.mun:297` | `div` | className | Layout | css-module, @container | layout CSS: margin-top,display,flex-wrap,gap,justify-content |
| 272 | `components/MkPostForm.mun:298` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 273 | `components/MkPostForm.mun:299` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 274 | `components/MkPostForm.mun:300` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 275 | `components/MkPostForm.mun:301` | `div` | className | Layout | css-module, @container | layout CSS: position,top,right |
| 276 | `components/MkPostForm.mun:313` | `label` | className | Semantics | css-module, helper, Styling, Layout | &lt;label&gt; |
| 277 | `components/MkPostForm.mun:313` | `span` | className | Styling | css-module | visual CSS: font-size,font-weight |
| 278 | `components/MkPostForm.mun:314` | `span` | className | Layout | css-module, styles-descendants, helper | layout CSS: position |
| 279 | `components/MkPostForm.mun:315` | `select` | className, value, onChange | Semantics | css-module, pseudo-state, var(), Styling, Layout | &lt;select&gt; + value |
| 280 | `components/MkPostForm.mun:316` | `option` | value | Semantics | — | &lt;option&gt; + value |
| 281 | `components/MkPostForm.mun:324` | `fieldset` | className, disabled, aria-label | Semantics | css-module, Styling, Layout | &lt;fieldset&gt; + disabled,aria-label |
| 282 | `components/MkPostForm.mun:325` | `p` | className, role | Semantics | css-module, var(), styles-descendants, Styling, Layout | &lt;p&gt; + role |
| 283 | `components/MkPostForm.mun:326` | `ul` | className | Semantics | css-module, styles-descendants, Styling, Layout | &lt;ul&gt; |
| 284 | `components/MkPostForm.mun:331` | `li` | &lt;null&gt; | Semantics | — | &lt;li&gt; |
| 285 | `components/MkPostForm.mun:332` | `div` | className | Layout | css-module | layout CSS: flex,min-width |
| 286 | `components/MkPostForm.mun:333` | `input` | className, value, placeholder, required, aria-label, aria-invalid, aria-describedby, onInput, onCompositionend | Semantics | events/ref, css-module, pseudo-state, var(), Styling, Layout | &lt;input&gt; + value,placeholder,aria-label,aria-invalid,aria-describedby |
| 287 | `components/MkPostForm.mun:339` | `span` | id, className, role | Semantics | css-module, var(), Styling, Layout | role |
| 288 | `components/MkPostForm.mun:340` | `button` | type, className, aria-label, onClick | Semantics | global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-label |
| 289 | `components/MkPostForm.mun:342` | `button` | type, className, disabled, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type,disabled |
| 290 | `components/MkPostForm.mun:344` | `label` | className | Semantics | css-module, Styling, Layout | &lt;label&gt; |
| 291 | `components/MkPostForm.mun:345` | `input` | type, checked, onChange | Semantics | — | &lt;input&gt; + type,checked |
| 292 | `components/MkPostForm.mun:346` | `span` | &lt;null&gt; | Layout | — | bare inline run (text grouping) |
| 293 | `components/MkPostForm.mun:347` | `div` | className | Layout | css-module | layout CSS: display,flex-wrap,gap,margin |
| 294 | `components/MkPostForm.mun:349` | `div` | className | Layout | css-module | layout CSS: display,flex,min-width,flex-wrap,align-items,gap |
| 295 | `components/MkPostForm.mun:350` | `input` | ...expiration, className, type, value, onChange | Semantics | css-module, pseudo-state, var(), Styling, Layout | &lt;input&gt; + type,value |
| 296 | `components/MkPostForm.mun:351` | `input` | ...expiration, className, type, value, onChange | Semantics | css-module, pseudo-state, var(), Styling, Layout | &lt;input&gt; + type,value |
| 297 | `components/MkPostForm.mun:352` | `div` | className | Layout | css-module | layout CSS: display,flex,min-width,flex-wrap,align-items,gap |
| 298 | `components/MkPostForm.mun:353` | `input` | ...expiration, className, type, min, value, onInput | Semantics | css-module, pseudo-state, var(), Styling, Layout | &lt;input&gt; + type,value |
| 299 | `components/MkPostForm.mun:355` | `div` | id, className, role | Semantics | css-module, var(), Styling, Layout | role |
| 300 | `components/MkPostForm.mun:364` | `div` | className | Layout | css-module, @container | layout CSS: padding,min-height,max-height,overflow,display |
| 301 | `components/MkPostForm.mun:365` | `div` | className | Layout | css-module | layout CSS: flex-shrink,width,height,margin |
| 302 | `components/MkPostForm.mun:366` | `div` | className | Layout | css-module | layout CSS: flex,min-width |
| 303 | `components/MkPostForm.mun:367` | `div` | className | Layout | css-module | layout CSS: display,align-items,gap,margin-bottom,overflow |
| 304 | `components/MkPostForm.mun:368` | `span` | className | Layout | css-module | layout CSS: min-width,overflow |
| 305 | `components/MkPostForm.mun:369` | `p` | className | Semantics | css-module, Styling, Layout | &lt;p&gt; |
| 306 | `components/MkPostForm.mun:370` | `span` | style | Layout | inline-style | layout CSS: margin-right |
| 307 | `components/MkPostForm.mun:372` | `div` | &lt;null&gt; | Layout | — | bare block wrapper |
| 308 | `components/MkPostForm.mun:380` | `div` | className | Layout | css-module | layout CSS: z-index,min-height,display,flex-wrap,gap |
| 309 | `components/MkPostForm.mun:389` | `div` | className, ref | Layout | events/ref, css-module, @container | layout CSS: display,padding |
| 310 | `components/MkRemoteCaution.mun:13` | `div` | className, role | Semantics | css-module, var(), helper, Styling, Layout | role |
| 311 | `components/MkRemoteCaution.mun:14` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden, css-module, Layout | icon font glyph via class |
| 312 | `components/MkRemoteCaution.mun:15` | `span` | className | Layout | css-module | layout CSS: flex,min-width |
| 313 | `components/MkRemoteCaution.mun:17` | `a` | className, href, rel, target | Semantics | css-module, pseudo-state, var(), Styling, Layout | &lt;a&gt; + href,rel,target |
| 314 | `components/MkRemoteCaution.mun:19` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 315 | `components/MkSwitch.mun:15` | `button` | type, role, id, className, aria-checked, aria-describedby, aria-label, title, disabled, data-testid, onClick | Semantics | css-module, global-class, pseudo-state, @media, var(), styles-descendants, Styling, Layout | &lt;button&gt; + type,role,aria-checked,aria-describedby,aria-label,disabled |
| 316 | `components/MkSwitch.mun:22` | `span` | className, aria-hidden | Layout | aria-hidden, css-module, @media, var(), styles-descendants | layout CSS: justify-content,display,box-sizing,align-items,width,height |
| 317 | `components/MkSwitch.mun:23` | `span` | className | Styling | css-module, @media, var(), Layout | visual CSS: background,border-radius,forced-color-adjust |
| 318 | `components/MkSwitch.mun:36` | `button` | type, className, aria-label | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type,aria-label |
| 319 | `components/MkSwitch.mun:37` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 320 | `components/MkTabs.mun:19` | `div` | className | Styling | css-module, pseudo-state, @media, var(), styles-descendants, Layout | visual CSS: --bar-gap,--bar-inset,--bar-radius,--bar-fill,--bar-tail,--bar-extra |
| 321 | `components/MkTabs.mun:21` | `div` | className, aria-hidden | Layout | aria-hidden, css-module, @media, var(), styles-descendants | layout CSS: display,position,z-index,inset |
| 322 | `components/MkTabs.mun:34` | `div` | className, role, aria-label, ref, onKeydown, onWheel | Semantics | events/ref, css-module, var(), styles-descendants, Styling, Layout | role,aria-label |
| 323 | `components/MkTabs.mun:54` | `button` | ...pressEvents(value, type, className, aria-label, aria-pressed, ref, onClick | Semantics | events/ref, css-module, global-class, pseudo-state, @container, @media, var(), styles-descendants, Styling, Layout | &lt;button&gt; + type,aria-label,aria-pressed |
| 324 | `components/MkTabs.mun:63` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 325 | `components/MkTabs.mun:66` | `span` | className | Layout | css-module, @container | layout CSS: overflow,display |
| 326 | `components/MkTabs.mun:68` | `span` | className, aria-hidden | Styling | aria-hidden, css-module, Layout | visual CSS: inset-inline,inset-block-end,border-radius,background,pointer-events,inset-block |
| 327 | `components/MkTimeline.mun:25` | `div` | — | Layout | — | bare block wrapper |
| 328 | `components/MkTimeline.mun:29` | `div` | — | Layout | — | bare block wrapper |
| 329 | `components/MkTimeline.mun:52` | `div` | — | Layout | — | bare block wrapper |
| 330 | `components/MkTimeline.mun:64` | `div` | — | Layout | — | bare block wrapper |
| 331 | `components/MkTimeline.mun:67` | `button` | type, className, onClick, onPointerdown, onPointerup, onPointercancel, onPointerleave | Semantics | events/ref, global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type |
| 332 | `components/MkTimeline.mun:99` | `div` | data-scroll-anchor | Other | — | attrs: data-scroll-anchor |
| 333 | `components/MkTimeline.mun:124` | `div` | — | Layout | — | bare block wrapper |
| 334 | `components/MkTimeline.mun:133` | `span` | — | Layout | — | bare inline run (text grouping) |
| 335 | `components/MkTimeline.mun:134` | `span` | — | Layout | — | bare inline run (text grouping) |
| 336 | `components/MkTimeline.mun:135` | `span` | — | Layout | — | bare inline run (text grouping) |
| 337 | `components/MkTimeline.mun:151` | `div` | — | Layout | — | bare block wrapper |
| 338 | `components/MkTimeline.mun:152` | `div` | — | Layout | — | bare block wrapper |
| 339 | `components/MkTimeline.mun:153` | `svg` | viewBox, aria-hidden | Other | existing-api, aria-hidden | existing API: Icon/VectorSymbol/Path |
| 340 | `components/MkTimeline.mun:154` | `g` | transform | Other | existing-api | existing API: Path |
| 341 | `components/MkTimeline.mun:155` | `circle` | cx, cy, r, style | Other | existing-api, inline-style | existing API: Circle |
| 342 | `components/MkTimeline.mun:160` | `svg` | viewBox, aria-hidden | Other | existing-api, aria-hidden | existing API: Icon/VectorSymbol/Path |
| 343 | `components/MkTimeline.mun:161` | `g` | transform | Other | existing-api | existing API: Path |
| 344 | `components/MkTimeline.mun:162` | `path` | d, style | Other | existing-api, inline-style | existing API: Path |
| 345 | `components/MkTimeline.mun:184` | `button` | type, className, aria-label, aria-busy, aria-disabled, onClick, ref | Semantics | events/ref, global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-label,aria-busy,aria-disabled |
| 346 | `components/MkTimeline.mun:190` | `span` | role | Semantics | — | role |
| 347 | `components/MkTimeline.mun:195` | `strong` | — | Other | existing-api | existing API: Text.bold() |
| 348 | `components/MkTimeline.mun:219` | `div` | — | Layout | — | bare block wrapper |
| 349 | `components/MkTimeline.mun:221` | `div` | — | Layout | — | bare block wrapper |
| 350 | `components/MkTimeline.mun:222` | `div` | — | Layout | — | bare block wrapper |
| 351 | `components/MkTimeline.mun:226` | `button` | type, className, onClick | Semantics | global-class, pseudo-state, var(), Styling | &lt;button&gt; + type |
| 352 | `components/MkTimeline.mun:233` | `div` | — | Layout | — | bare block wrapper |
| 353 | `components/MkTimeline.mun:234` | `div` | — | Layout | — | bare block wrapper |
| 354 | `components/MkTimeline.mun:235` | `a` | &lt;services.adLink(shown)&gt; | Semantics | — | &lt;a&gt; |
| 355 | `components/MkTimeline.mun:236` | `img` | src, alt | Other | existing-api | existing API: Image/Icon |
| 356 | `components/MkTimeline.mun:240` | `button` | type, className, aria-label, onClick | Semantics | global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-label |
| 357 | `components/MkTimeline.mun:241` | `i` | className | Styling | icon-font | icon font glyph via class |
| 358 | `components/MkTimeline.mun:267` | `button` | type, className, onClick, onPointerdown, onPointerup, onPointercancel, onPointerleave | Semantics | events/ref, global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type |
| 359 | `components/MkTimeline.mun:276` | `div` | — | Layout | — | bare block wrapper |
| 360 | `components/MkUserOnlineIndicator.mun:13` | `div` | className, role, aria-label, ref | Semantics | events/ref, css-module, var(), helper, Styling, Layout | role,aria-label |
| 361 | `components/MkUserPopupCard.mun:12` | `div` | className, style | Styling | inline-style | visual CSS: background-image |
| 362 | `components/MkUserPopupCard.mun:15` | `span` | className | Styling | — | class mkup-followed |
| 363 | `components/MkUserPopupCard.mun:16` | `div` | className, aria-hidden | Styling | aria-hidden | class mkup-description mkup-description-backdrop mkup-description |
| 364 | `components/MkUserPopupCard.mun:19` | `div` | style | Styling | inline-style | visual CSS: opacity |
| 365 | `components/MkUserPopupCard.mun:20` | `button` | className, type, aria-label, onClick | Semantics | global-class, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-label |
| 366 | `components/MkUserPopupCard.mun:25` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 367 | `components/MkUserPopupCard.mun:27` | `div` | className | Styling | — | class mkup-card |
| 368 | `components/MkWindow.header.mun:18` | `span` | className | Layout | css-module | layout CSS: display,align-items,gap,min-width,height |
| 369 | `components/MkWindow.header.mun:24` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 370 | `components/global/MkFeedback.mun:16` | `span` | role, className, aria-label | Semantics | css-module, Styling, Layout | role,aria-label |
| 371 | `components/global/MkFeedback.mun:20` | `span` | aria-hidden, className | Styling | aria-hidden, css-module, pseudo-state, @media, var(), Layout | visual CSS: inline-size,block-size,border-radius,border,border-top-color,border-inline-end-color |
| 372 | `components/global/MkFeedback.mun:31` | `img` | src, alt, draggable, className | Other | existing-api, events/ref, css-module, var() | existing API: Image/Icon |
| 373 | `components/global/MkFeedback.mun:33` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden, css-module | icon font glyph via class |
| 374 | `components/global/MkFeedback.mun:38` | `div` | role, className | Semantics | css-module, Styling, Layout | role |
| 375 | `components/global/MkFeedback.mun:42` | `button` | type, className, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type |
| 376 | `components/global/MkFeedback.mun:43` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 377 | `components/global/MkPageHeader.actions.mun:16` | `button` | type, className, aria-label, style, onClick, onTouchstart, ref | Semantics | events/ref, global-class, inline-style, pseudo-state, Styling, Layout | &lt;button&gt; + type,aria-label |
| 378 | `components/global/MkPageHeader.actions.mun:24` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 379 | `components/global/MkPageHeader.mun:24` | `header` | className | Semantics | css-module, pseudo-state, @container, @media, var(), styles-descendants, Styling, Layout | &lt;header&gt; |
| 380 | `components/global/MkPageHeader.mun:26` | `div` | className, aria-hidden | Layout | aria-hidden, css-module, @media, var(), styles-descendants | layout CSS: display,position,z-index,inset |
| 381 | `components/global/MkPageHeader.mun:30` | `div` | className | Layout | css-module, @container, @media, var(), styles-descendants | layout CSS: display,align-items,min-height,gap,flex-wrap |
| 382 | `components/global/MkPageHeader.mun:34` | `button` | type, className, aria-label, onClick | Semantics | css-module, global-class, pseudo-state, @container, @media, var(), Styling, Layout | &lt;button&gt; + type,aria-label |
| 383 | `components/global/MkPageHeader.mun:42` | `h1` | className | Semantics | css-module, Styling, Layout | &lt;h1&gt; |
| 384 | `components/global/MkPageHeader.mun:51` | `div` | className | Layout | css-module, @container | layout CSS: display,flex,min-width,max-width,order,flex-basis |
| 385 | `components/global/MkPageHeader.mun:56` | `div` | className | Layout | css-module | layout CSS: display,align-items,flex,margin-inline-start,max-width,overflow-x |
| 386 | `components/global/MkPageHeader.mun:62` | `div` | className | Layout | css-module, @media, styles-descendants | layout CSS: position,display,align-items,box-sizing,height,padding-inline |
| 387 | `components/global/MkPageHeader.mun:78` | `div` | className | Layout | css-module, @container, @media, var(), styles-descendants | layout CSS: display,position,flex,min-width,margin-inline-end |
| 388 | `components/global/MkPageHeader.mun:79` | `span` | className, aria-hidden | Styling | aria-hidden, css-module, @media, var(), styles-descendants, Layout | visual CSS: border-radius,font-size,letter-spacing,font-weight,outline,outline-offset |
| 389 | `components/global/MkPageHeader.mun:80` | `span` | className | Styling | global-class, Layout | visual CSS: white-space,word-wrap,text-overflow |
| 390 | `components/global/MkPageHeader.mun:81` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 391 | `components/global/MkPageHeader.mun:83` | `select` | className, aria-label, data-testid, value, onChange | Semantics | css-module, styles-descendants, Styling, Layout | &lt;select&gt; + aria-label,value |
| 392 | `components/global/MkPageHeader.mun:92` | `option` | value, selected | Semantics | — | &lt;option&gt; + value |
| 393 | `components/global/MkPageHeader.mun:107` | `button` | type, className, aria-label, aria-pressed, ref, onClick | Semantics | events/ref, css-module, global-class, pseudo-state, @media, var(), Styling, Layout | &lt;button&gt; + type,aria-label,aria-pressed |
| 394 | `components/global/MkPageHeader.mun:112` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 395 | `components/global/MkPageHeader.mun:114` | `span` | className, aria-hidden | Styling | aria-hidden, css-module, var(), Layout | visual CSS: inset-block-start,inset-inline-end,border-radius,background,box-shadow |
| 396 | `components/global/MkPageHeader.mun:125` | `h1` | className | Semantics | css-module, @container, var(), styles-descendants, Styling, Layout | &lt;h1&gt; |
| 397 | `components/global/MkPageHeader.mun:126` | `button` | type, className, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type |
| 398 | `components/global/MkPageHeader.mun:128` | `span` | className | Layout | css-module | layout CSS: position,flex |
| 399 | `components/global/MkPageHeader.mun:130` | `span` | className | Layout | css-module | layout CSS: position,z-index,width,height |
| 400 | `components/global/MkPageHeader.mun:135` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 401 | `components/global/MkPageHeader.mun:137` | `span` | className | Layout | css-module | layout CSS: display,min-width |
| 402 | `components/global/MkPageHeader.mun:138` | `span` | className | Styling | global-class, Layout | visual CSS: white-space,word-wrap,text-overflow |
| 403 | `components/global/MkPageHeader.mun:146` | `span` | className | Styling | css-module, global-class, Layout | visual CSS: font-size,font-weight,white-space,word-wrap,text-overflow |
| 404 | `pages/admin/database.mun:18` | `dl` | className | Semantics | css-module, global-class, @container, var(), Styling, Layout | &lt;dl&gt; |
| 405 | `pages/admin/database.mun:20` | `div` | — | Layout | — | bare block wrapper |
| 406 | `pages/admin/database.mun:21` | `dt` | className | Semantics | css-module, Styling | &lt;dt&gt; |
| 407 | `pages/admin/database.mun:22` | `dd` | className | Semantics | css-module, global-class, Styling, Layout | &lt;dd&gt; |
| 408 | `pages/admin/database.mun:23` | `span` | className | Styling | css-module, @container | visual CSS: font-size,text-align |
| 409 | `pages/admin/database.mun:24` | `strong` | className | Other | existing-api, css-module | existing API: Text.bold() |
| 410 | `pages/admin/database.mun:25` | `span` | className, aria-hidden | Layout | aria-hidden, css-module, var() | layout CSS: grid-column,height |
| 411 | `pages/admin/database.mun:26` | `span` | className, style | Layout | css-module, inline-style, var() | layout CSS: display,height,width |
| 412 | `pages/not-found.mun:19` | `div` | — | Layout | — | bare block wrapper |
| 413 | `pages/not-found.mun:21` | `img` | className, src, alt, draggable | Other | existing-api, events/ref, css-module, var(), Layout | existing API: Image/Icon |
| 414 | `pages/not-found.mun:23` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden, css-module | icon font glyph via class |
| 415 | `pages/not-found.mun:25` | `h1` | className | Semantics | css-module, Styling, Layout | &lt;h1&gt; |
| 416 | `pages/not-found.mun:26` | `p` | className, role | Semantics | css-module, Styling, Layout | &lt;p&gt; + role |
| 417 | `pages/not-found.mun:27` | `a` | href, className, onClick | Semantics | css-module, pseudo-state, @media, var(), Styling, Layout | &lt;a&gt; + href |
| 418 | `pages/not-found.mun:28` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 419 | `pages/settings/email.mun:18` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden, helper | icon font glyph via class |
| 420 | `pages/settings/email.mun:44` | `div` | className | Layout | global-class | layout CSS: display,flex-direction,gap |
| 421 | `pages/settings/email.mun:46` | `div` | className | Styling | css-module, global-class, var(), Layout | visual CSS: font-size,background,color,border-radius,user-select,-webkit-user-select |
| 422 | `pages/settings/email.mun:48` | `div` | — | Layout | — | bare block wrapper |
| 423 | `pages/settings/email.mun:51` | `div` | className | Layout | css-module | layout CSS: position |
| 424 | `pages/settings/email.mun:52` | `div` | className, inert | Semantics | css-module, global-class, Styling, Layout | inert |
| 425 | `pages/settings/email.mun:53` | `section` | className | Semantics | css-module, Styling | &lt;section&gt; |
| 426 | `pages/settings/email.mun:54` | `div` | className | Layout | css-module | layout CSS: padding,margin,padding-top |
| 427 | `pages/settings/email.mun:57` | `div` | className | Layout | css-module | layout CSS: position |
| 428 | `pages/settings/email.mun:58` | `div` | className | Layout | css-module | layout CSS: display,align-items,position,z-index,top,left |
| 429 | `pages/settings/email.mun:64` | `button` | type, className | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type |
| 430 | `pages/settings/email.mun:71` | `section` | className | Semantics | css-module, var(), Styling | &lt;section&gt; |
| 431 | `pages/settings/email.mun:76` | `section` | className | Semantics | css-module, var(), Styling | &lt;section&gt; |
| 432 | `pages/settings/email.mun:77` | `div` | className | Layout | css-module | layout CSS: padding,margin |
| 433 | `pages/settings/email.mun:78` | `div` | className | Layout | global-class | layout CSS: display,flex-direction,gap |
| 434 | `pages/settings/email.mun:85` | `div` | className | Styling | css-module, var(), Layout | visual CSS: cursor,--color,background-image |
| 435 | `pages/settings/email.mun:97` | `div` | className | Styling | css-module, var(), Layout | visual CSS: font-size,color |
| 436 | `pages/settings/email.mun:99` | `div` | className | Styling | css-module, var(), Layout | visual CSS: font-size,color |
| 437 | `pages/settings/email.mun:137` | `div` | className | Layout | css-module | layout CSS: position,display |
| 438 | `pages/settings/email.mun:138` | `span` | className | Layout | css-module | layout CSS: flex,width,min-height |
| 439 | `pages/settings/email.mun:141` | `span` | className | Layout | css-module, @media, var() | layout CSS: margin-inline-start,padding-block-start,min-width |
| 440 | `pages/settings/email.mun:142` | `span` | className | Layout | css-module, styles-descendants | layout CSS: display |
| 441 | `pages/settings/email.mun:143` | `label` | htmlFor | Semantics | — | &lt;label&gt; + htmlFor |
| 442 | `pages/settings/instance-mute.mun:36` | `div` | className | Layout | global-class | layout CSS: display,flex-direction,gap |
| 443 | `pages/settings/instance-mute.mun:37` | `div` | className | Styling | css-module, global-class, var(), Layout | visual CSS: font-size,background,color,border-radius,user-select,-webkit-user-select |
| 444 | `pages/settings/instance-mute.mun:38` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden, css-module, Layout | icon font glyph via class |
| 445 | `pages/settings/mute-editor.mun:21` | `div` | className | Styling | global-class | visual CSS: user-select,-webkit-user-select |
| 446 | `pages/settings/mute-editor.mun:22` | `label` | — | Semantics | — | &lt;label&gt; |
| 447 | `pages/settings/mute-editor.mun:26` | `div` | className | Styling | css-module, var(), Layout | visual CSS: font-size,color |
| 448 | `pages/settings/mute-editor.mun:28` | `br` | — | Other | existing-api | existing API: Text with \n |
| 449 | `pages/settings/mute-editor.mun:32` | `button` | type, onClick | Semantics | — | &lt;button&gt; + type |
| 450 | `pages/settings/mute-editor.mun:33` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 451 | `pages/settings/notification-config.mun:32` | `div` | className | Layout | global-class | layout CSS: display,flex-direction,gap |
| 452 | `pages/settings/notification-config.mun:33` | `select` | value, aria-label, onChange | Semantics | — | &lt;select&gt; + value,aria-label |
| 453 | `pages/settings/notification-config.mun:35` | `option` | value, selected | Semantics | — | &lt;option&gt; + value |
| 454 | `pages/settings/notification-config.mun:39` | `label` | — | Semantics | — | &lt;label&gt; |
| 455 | `pages/settings/notification-config.mun:41` | `select` | value, onChange | Semantics | — | &lt;select&gt; + value |
| 456 | `pages/settings/notification-config.mun:42` | `option` | value, disabled, selected | Semantics | — | &lt;option&gt; + value,disabled |
| 457 | `pages/settings/notification-config.mun:44` | `option` | value, selected | Semantics | — | &lt;option&gt; + value |
| 458 | `pages/settings/notification-config.mun:49` | `button` | type, onClick | Semantics | — | &lt;button&gt; + type |
| 459 | `pages/settings/notification-config.mun:50` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 460 | `pages/settings/profiles.mun:21` | `div` | className | Layout | global-class, var() | layout CSS: display,flex-direction,gap |
| 461 | `pages/settings/profiles.mun:48` | `details` | — | Semantics | — | &lt;details&gt; |
| 462 | `pages/settings/profiles.mun:49` | `summary` | className | Semantics | css-module, pseudo-state, var(), Styling, Layout | &lt;summary&gt; |
| 463 | `pages/settings/profiles.mun:50` | `button` | type, onClick | Semantics | — | &lt;button&gt; + type |
| 464 | `pages/settings/word-mute.mun:49` | `div` | className | Layout | global-class | layout CSS: display,flex-direction,gap |
| 465 | `ui/_common_/PreferenceRestore.mun:13` | `div` | className, role | Semantics | css-module, var(), helper, Styling, Layout | role |
| 466 | `ui/_common_/PreferenceRestore.mun:14` | `span` | className | Layout | css-module | layout CSS: margin-left |
| 467 | `ui/_common_/PreferenceRestore.mun:15` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 468 | `ui/_common_/PreferenceRestore.mun:17` | `span` | className | Layout | css-module | layout CSS: padding |
| 469 | `ui/_common_/PreferenceRestore.mun:18` | `span` | className | Layout | css-module | layout CSS: min-width,flex,overflow |
| 470 | `ui/_common_/PreferenceRestore.mun:19` | `button` | type, className, onClick | Semantics | global-class, pseudo-state, var(), Styling | &lt;button&gt; + type |
| 471 | `ui/_common_/PreferenceRestore.mun:20` | `span` | aria-hidden | Semantics | aria-hidden | aria-hidden (decorative; .accessibilityHidden exists) |
| 472 | `ui/_common_/PreferenceRestore.mun:21` | `button` | type, className, onClick | Semantics | global-class, pseudo-state, var(), Styling | &lt;button&gt; + type |
| 473 | `ui/_common_/ReloadSuggestion.mun:12` | `button` | type, className, onClick | Semantics | css-module, global-class, pseudo-state, var(), helper, Styling | &lt;button&gt; + type |
| 474 | `ui/_common_/ReloadSuggestion.mun:15` | `div` | className, role | Semantics | css-module, var(), helper, Styling, Layout | role |
| 475 | `ui/_common_/ReloadSuggestion.mun:16` | `span` | className | Layout | css-module | layout CSS: margin-left |
| 476 | `ui/_common_/ReloadSuggestion.mun:16` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 477 | `ui/_common_/ReloadSuggestion.mun:17` | `span` | className | Styling | css-module, Layout | visual CSS: font-weight,animation |
| 478 | `ui/_common_/ReloadSuggestion.mun:18` | `span` | className | Layout | css-module | layout CSS: min-width,flex,overflow |
| 479 | `ui/_common_/ReloadSuggestion.mun:20` | `span` | aria-hidden | Semantics | aria-hidden | aria-hidden (decorative; .accessibilityHidden exists) |
| 480 | `ui/_common_/ThemePreviewing.mun:15` | `div` | className | Layout | css-module, var(), helper | layout CSS: display,vertical-align,width,height,overflow,contain |
| 481 | `ui/_common_/ThemePreviewing.mun:16` | `span` | className, aria-hidden | Layout | aria-hidden, css-module | layout CSS: margin-left |
| 482 | `ui/_common_/ThemePreviewing.mun:16` | `i` | className | Styling | icon-font | icon font glyph via class |
| 483 | `ui/_common_/ThemePreviewing.mun:17` | `span` | className | Layout | css-module | layout CSS: padding |
| 484 | `ui/_common_/ThemePreviewing.mun:18` | `span` | className | Layout | css-module | layout CSS: min-width,flex,overflow |
| 485 | `ui/_common_/ThemePreviewing.mun:19` | `button` | className, style, onClick | Semantics | global-class, inline-style, pseudo-state, var(), Styling | &lt;button&gt; |
| 486 | `ui/_common_/ThemePreviewing.mun:21` | `a` | className, style, href, ? | Semantics | global-class, inline-style, pseudo-state, var(), Styling | &lt;a&gt; + href |
| 487 | `ui/_common_/announcements.mun:21` | `i` | className, style | Styling | icon-font, inline-style | icon font glyph via class |
| 488 | `ui/_common_/announcements.mun:25` | `div` | className | Styling | css-module, var(), helper | visual CSS: font-size,background |
| 489 | `ui/_common_/announcements.mun:27` | `a` | className, href, onClick | Semantics | css-module, @container, var(), styles-descendants, Styling, Layout | &lt;a&gt; + href |
| 490 | `ui/_common_/announcements.mun:36` | `span` | className | Layout | css-module | layout CSS: margin-left |
| 491 | `ui/_common_/announcements.mun:37` | `span` | className | Layout | css-module, pseudo-state | layout CSS: padding,display |
| 492 | `ui/_common_/announcements.mun:38` | `span` | className | Layout | css-module, @container | layout CSS: display,min-width,flex,overflow |
| 493 | `ui/_common_/bottom-nav.mun:27` | `nav` | className, aria-label | Semantics | css-module, @media, var(), Styling, Layout | &lt;nav&gt; + aria-label |
| 494 | `ui/_common_/bottom-nav.mun:43` | `button` | ...pressEvents(value, type, className, aria-label, title, aria-current, aria-expanded, aria-haspopup, data-testid, onClick | Semantics | css-module, global-class, pseudo-state, @media, var(), styles-descendants, Styling, Layout | &lt;button&gt; + type,aria-label,aria-current,aria-expanded,aria-haspopup |
| 495 | `ui/_common_/bottom-nav.mun:53` | `span` | className, aria-hidden | Layout | aria-hidden, css-module, @media, var() | layout CSS: position,top,width,height |
| 496 | `ui/_common_/bottom-nav.mun:57` | `span` | className | Styling | css-module, @media, var(), Layout | visual CSS: font-size,line-height,border-radius,background,border,transition |
| 497 | `ui/_common_/bottom-nav.mun:58` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 498 | `ui/_common_/bottom-nav.mun:60` | `span` | className, aria-hidden | Layout | aria-hidden, css-module, pseudo-state, var() | layout CSS: position,top,width,box-sizing,min-width,height |
| 499 | `ui/_common_/mobile-post-button.mun:21` | `button` | ...pressEvents(value, type, className, aria-label, disabled, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type,aria-label,disabled |
| 500 | `ui/_common_/mobile-post-button.mun:27` | `i` | className | Styling | icon-font | icon font glyph via class |
| 501 | `ui/_common_/nav-label.mun:26` | `span` | className | Styling | — | class className + (long ? " " + longClassName : "") |
| 502 | `ui/_common_/nav-label.mun:28` | `span` | — | Layout | — | bare inline run (text grouping) |
| 503 | `ui/_common_/navbar.mun:138` | `div` | aria-hidden, style | Semantics | aria-hidden, inline-style, Styling, Layout | aria-hidden (decorative; .accessibilityHidden exists) |
| 504 | `ui/_common_/sidebar.mun:21` | `nav` | className, aria-label | Semantics | css-module, pseudo-state, @media, var(), styles-descendants, Styling, Layout | &lt;nav&gt; + aria-label |
| 505 | `ui/_common_/sidebar.mun:25` | `div` | className | Layout | css-module, @media, var(), styles-descendants | layout CSS: display,grid-template-columns,align-items,padding-inline,position,height |
| 506 | `ui/_common_/sidebar.mun:26` | `div` | className, aria-hidden | Layout | aria-hidden, css-module, pseudo-state, @media, var() | layout CSS: grid-column,position,aspect-ratio,margin,padding,box-sizing |
| 507 | `ui/_common_/sidebar.mun:27` | `span` | className | Styling | css-module, var() | visual CSS: white-space,transition,opacity |
| 508 | `ui/_common_/sidebar.mun:30` | `button` | type, className, aria-label, title, aria-haspopup, onClick | Semantics | css-module, global-class, pseudo-state, var(), styles-descendants, Styling, Layout | &lt;button&gt; + type,aria-label,aria-haspopup |
| 509 | `ui/_common_/sidebar.mun:35` | `img` | className, src, alt, decoding | Other | existing-api, css-module, Layout | existing API: Image/Icon |
| 510 | `ui/_common_/sidebar.mun:36` | `span` | className | Layout | css-module, var(), styles-descendants | layout CSS: display,min-width,flex,gap |
| 511 | `ui/_common_/sidebar.mun:37` | `strong` | — | Other | existing-api | existing API: Text.bold() |
| 512 | `ui/_common_/sidebar.mun:38` | `span` | — | Layout | — | bare inline run (text grouping) |
| 513 | `ui/_common_/sidebar.mun:44` | `button` | type, className, title, aria-label, aria-expanded, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type,aria-label,aria-expanded |
| 514 | `ui/_common_/sidebar.mun:53` | `button` | type, className, aria-label, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type,aria-label |
| 515 | `ui/_common_/sidebar.mun:58` | `div` | className | Layout | css-module | layout CSS: position,min-height |
| 516 | `ui/_common_/sidebar.mun:59` | `div` | className | Layout | css-module, @media, var(), styles-descendants | layout CSS: height,box-sizing,overflow,padding,overflow-x,padding-top |
| 517 | `ui/_common_/sidebar.mun:66` | `div` | className, role, aria-label, onContextmenu | Semantics | events/ref, css-module, var(), Styling, Layout | role,aria-label |
| 518 | `ui/_common_/sidebar.mun:70` | `div` | className | Layout | css-module, var() | layout CSS: display,align-items,justify-content,padding-inline-start,padding,padding-inline-end |
| 519 | `ui/_common_/sidebar.mun:71` | `span` | className | Styling | css-module, var(), Layout | visual CSS: white-space,transition,text-overflow,opacity |
| 520 | `ui/_common_/sidebar.mun:72` | `button` | type, className, title, aria-label, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + type,aria-label |
| 521 | `ui/_common_/sidebar.mun:84` | `div` | className, aria-hidden | Layout | aria-hidden, css-module, @media | layout CSS: position,display,top,height |
| 522 | `ui/_common_/sidebar.mun:89` | `div` | className | Layout | css-module, var(), styles-descendants | layout CSS: position,inset,padding |
| 523 | `ui/_common_/sidebar.mun:91` | `div` | className, aria-hidden | Styling | aria-hidden, css-module, @media, Layout | visual CSS: inset-inline,pointer-events,inset-block |
| 524 | `ui/_common_/sidebar.mun:95` | `button` | ...pressEvents(value, type, className, title, aria-label, data-testid, onClick | Semantics | css-module, global-class, pseudo-state, @media, var(), Styling, Layout | &lt;button&gt; + type,aria-label |
| 525 | `ui/_common_/sidebar.mun:101` | `span` | className | Styling | css-module, var(), Layout | visual CSS: white-space,transition,opacity |
| 526 | `ui/_common_/sidebar.mun:124` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden | icon font glyph via class |
| 527 | `ui/_common_/sidebar.mun:135` | `button` | ...pressEvents(value, type, className, title, aria-label, aria-current, aria-pressed, onClick | Semantics | css-module, global-class, pseudo-state, var(), styles-descendants, Styling, Layout | &lt;button&gt; + type,aria-label,aria-current,aria-pressed |
| 528 | `ui/_common_/sidebar.mun:152` | `span` | className, aria-hidden | Styling | aria-hidden, css-module, pseudo-state, var(), styles-descendants, Layout | visual CSS: border-radius,background,color,font-size,font-weight,inset-inline-end |
| 529 | `ui/_common_/sidebar.mun:183` | `button` | type, className, aria-label, title, onClick | Semantics | css-module, global-class, pseudo-state, @media, var(), Styling, Layout | &lt;button&gt; + type,aria-label |
| 530 | `ui/_common_/stream-indicator.mun:14` | `i` | className, aria-hidden | Styling | icon-font, aria-hidden, helper | icon font glyph via class |
| 531 | `ui/_common_/stream-indicator.mun:17` | `div` | className, onClick | Styling | css-module, global-class, var(), helper, Layout | visual CSS: font-size,background,border-radius,box-shadow |
| 532 | `ui/_common_/stream-indicator.mun:18` | `div` | — | Layout | — | bare block wrapper |
| 533 | `ui/_common_/stream-indicator.mun:19` | `div` | className | Layout | css-module, global-class | layout CSS: margin-top,display,gap,flex-wrap |
| 534 | `ui/_common_/stream-indicator.mun:20` | `button` | className, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; |
| 535 | `ui/_common_/stream-indicator.mun:21` | `button` | className | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; |
| 536 | `ui/_common_/titlebar.mun:13` | `div` | className | Styling | css-module, var(), helper, Layout | visual CSS: --height,background,font-size |
| 537 | `ui/_common_/titlebar.mun:14` | `div` | className | Layout | css-module, var() | layout CSS: display,justify-content,align-items,height |
| 538 | `ui/_common_/titlebar.mun:15` | `img` | src, alt, className | Other | existing-api, css-module, Layout | existing API: Image/Icon |
| 539 | `ui/_common_/titlebar.mun:16` | `span` | className | Layout | css-module | layout CSS: display |
| 540 | `ui/_common_/titlebar.mun:17` | `div` | className | Layout | css-module, var() | layout CSS: position,top,left,display,justify-content,align-items |
| 541 | `ui/_common_/titlebar.mun:18` | `span` | className | Layout | css-module | layout CSS: margin-right |
| 542 | `ui/_common_/titlebar.mun:20` | `button` | className, aria-label, onClick | Semantics | css-module, global-class, pseudo-state, var(), Styling, Layout | &lt;button&gt; + aria-label |
| 543 | `ui/_common_/titlebar.mun:21` | `i` | className | Styling | icon-font | icon font glyph via class |
| 544 | `ui/_common_/titlebar.mun:23` | `span` | className | Layout | css-module | layout CSS: margin-left |
| 545 | `packages/frontend/test/hybrid/Counter.mun:12` | `button` | id, onClick | Semantics | — | &lt;button&gt; |

</details>
