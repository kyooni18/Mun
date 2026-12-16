# Accessibility semantics on the web

Mün controls already render as the HTML element a browser and a screen reader
expect: a `Button` is a `<button>`, a `Link` an `<a href>`, a `TextField` an
`<input>`. The modifiers below add the state and meaning that SwiftUI expresses
with accessibility traits, without `Element(...)` and without hand-written
`aria-*` attributes. Everything here is rendered the same by SSR and the DOM
renderer, so hydration adopts the server nodes, and state changes update
attributes on the same node (focus and caret stay put).

All of it is web only. The native compiler rejects these modifiers with an
explicit diagnostic instead of ignoring them.

## Traits

`.accessibilityAddTraits(_:)` and `.accessibilityRemoveTraits(_:)` take one trait
or an array, and the argument may depend on state:

```swift
Button("Bold") { bold.toggle() }
  .accessibilityAddTraits(bold ? [.isToggle, .isSelected] : .isToggle)
Link("Account", destination: "/settings/account")
  .accessibilityAddTraits(.isSelected)
TextField("Search settings", text: $query)
  .accessibilityAddTraits(.isSearchField)
```

A trait means different HTML depending on the control it modifies, so Mün
resolves it against that control and against the earlier traits in the chain:

| Trait | On | HTML |
| --- | --- | --- |
| `.isToggle` | Button | `aria-pressed="false"` (a toggle button) |
| `.isToggle` + `.isSelected` | Button | `aria-pressed="true"` |
| `.isSelected` | Link | `aria-current="page"` |
| `.isSelected` | a view with role tab, option, row, gridcell, treeitem or columnheader | `aria-selected="true"` |
| `.isSelected` | anything else | `aria-current="true"` |
| `.isModal` | any view | `aria-modal="true"` |
| `.isHeader` | any view | an `<h2>`, same as `.accessibilityHeading(.h2)` (see [Headings](#headings)) |
| `.isLink` | Button | `role="link"` |
| `.isButton` | Link | `role="button"` |
| `.isSearchField` | TextField | `type="search"` (the search box role) |

`.accessibilityRemoveTraits(.isSelected)`, `(.isToggle)` and `(.isModal)` undo the
same trait set earlier in the chain: removing `.isSelected` from a toggle button
leaves `aria-pressed="false"`, and removing `.isToggle` drops `aria-pressed`.

Any other trait name (`.isImage`, `.isStaticText`, `.updatesFrequently`, ...) is
a compile error that lists the supported traits, because the web has no
faithful mapping for it; silently ignoring it would make the page claim less
than the source says. A trait that does not fit the control it is on (for
example `.isSearchField` on a Text, or `.isLink` on a TextField) compiles, and the
renderer warns once in the console and adds nothing.

Notes and limits:

- `.isModal` only sets `aria-modal`. It does not trap focus or make the rest of
  the page inert; use `.sheet` for a real modal.
- `.isHeader` gives level 2, as VoiceOver treats SwiftUI's header trait. Use
  `.accessibilityHeading(.h1...)` when the level matters.
- `aria-pressed` and `aria-current` are checked in Chromium's accessibility
  tree; Safari/VoiceOver and Firefox/NVDA have not been checked.

## Expanded, popup and controls

These have no SwiftUI modifier (SwiftUI reads disclosure state from
`DisclosureGroup` and menus itself), so they are Mün extensions named in the
same `accessibility...` family:

```swift
Button(advanced ? "Hide advanced" : "Show advanced") { advanced.toggle() }
  .accessibilityExpanded(advanced)
  .accessibilityControls("advanced")
VStack { if advanced { AdvancedSettings() } }
  .accessibilityIdentifier("advanced")
```

| Modifier | HTML |
| --- | --- |
| `.accessibilityExpanded(Bool)` | `aria-expanded="true"` / `"false"` |
| `.accessibilityHasPopup(.menu)` (`.listbox`, `.tree`, `.grid`, `.dialog`, or no argument for true) | `aria-haspopup`; `false` removes it |
| `.accessibilityControls("id")` | `aria-controls="id"` |

`.accessibilityIdentifier("id")` now also sets the element's `id` (it already set
`data-accessibility-id`), so `.accessibilityControls` can point at it. Keep
identifiers unique on the page, as SwiftUI asks.

## Tooltips

`.help("Show fewer details per row")` is the HTML `title` attribute: a hover
tooltip on desktop browsers and, when the control has no other description,
its accessible description. Touch screens never show it, so do not put
anything there that a user needs.

## Landmarks and semantic tags

`.accessibilityContainer(_:)` changes the tag of the View's own element. It
does not add a `role` to a `div`, and it adds no wrapper box:

```swift
VStack {
  Text("Account settings").accessibilityHeading(.h1)
  HStack { Link("Account", destination: "#account") }
    .accessibilityContainer(.navigation)
}
.accessibilityContainer(.header)
VStack { ... }.accessibilityContainer(.main)
```

| Kind | HTML |
| --- | --- |
| `.main` `.header` `.footer` `.section` `.article` `.aside` `.search` | the element of the same name |
| `.navigation` | `<nav>` |
| `.list` / `.orderedList` | `<ul role="list">` / `<ol role="list">`, with rows as `<li>` (see [Lists](#lists)) |
| `.paragraph` | `<p>`, on a Text only (a `<p>` cannot hold a stack's block content) |
| `.note` / `.group` | `role="note"` / `role="group"` on the existing element (there is no such tag) |

SwiftUI has no landmarks; its `.accessibilityElement(children: .contain)` has no
tag, so this is a Mün extension named in the `accessibility...` family. Any
other kind is a compile error that lists the supported ones.

What can be retagged: a stack (`VStack`, `HStack`, `ZStack`), a `Text`, or a user
View whose body has one of those at its root. A `Button`, `Link`, `TextField`,
`Image` or a `Group` of several Views keeps its tag; the renderer warns once in
the console and ignores the modifier. When `.frame`, `.background` or another
wrapping modifier comes earlier in the chain, the semantic element is inside
that wrapper box, which is harmless for assistive technology.

`<header>` and `<footer>` are banner and contentinfo landmarks only when they
are not inside `<main>`, `<article>`, `<section>`, `<aside>` or `<nav>` (HTML-AAM).
Put the page header beside `.main`, not inside it. `<search>` is new HTML
(Chromium 118, Safari 17, Firefox 118); older browsers treat it as an unknown
inline element with no landmark, and the reset below keeps its layout.

## Headings

`.accessibilityHeading(.h1)` ... `(.h6)` renders a real `<h1>`...`<h6>`
(`.unspecified` and `.isHeader` give `<h2>`). The level may depend on state:

```swift
Text("Sessions").accessibilityHeading(compact ? .h3 : .h2)
```

Pixels do not change: the control style sheet resets every retagged element
with zero-specificity rules, so any modifier (`.font`, `.padding`, ...) still
wins:

```css
:where([data-mun-tag]) { margin: 0; padding: 0; font: inherit; color: inherit; border: 0; quotes: none }
:where([data-mun-tag="span"]) { display: inline }
:where([data-mun-tag="div"]) { display: block }
```

`data-mun-tag` records the element the View had before it was retagged. The
sheet is installed when the first such element renders. For SSR without a flash
of browser heading styles, embed `controlStylesCSS` in the HTML shell, as
[WEB_CONTROL_STYLES.md](WEB_CONTROL_STYLES.md) shows.

**A tag that changes at runtime replaces that node.** The DOM cannot change an
element's tag in place, so when `compact` flips above, the `<h2>` is removed and
a new `<h3>` is inserted with the same children. Its siblings and parents are
kept. Focus inside the replaced node is lost, so do not make the tag of a
container that holds a focused text field depend on state.

## Live regions

`.accessibilityLiveRegion(.polite)` gives `role="status"`, and `(.assertive)`
gives `role="alert"`. `(.off)` gives no role. Screen readers announce changes
to the element's text. SwiftUI posts announcements imperatively
(`AccessibilityNotification.Announcement`), so this is a Mün extension.

## Lists

Inside `.accessibilityContainer(.list)` or `(.orderedList)`, each row becomes an
`<li>`, with no extra box: the row's own stack or Text is retagged. This applies
to the direct children, including the rows of a `ForEach`:

```swift
VStack(spacing: 2) {
  ForEach(sessions, id: \.self) { session in HStack { Text(session) } }
}
.accessibilityContainer(.list)
```

`List { ... }.accessibilityContainer(.list)` keeps the `<ul>` that `List` already
renders and makes its rows `<li>`. A `ForEach` outside such a container renders
exactly as before. A row that is a bare `Button` or `Link` cannot become an
`<li>`. Wrap it in an `HStack`, or the console warns and the row stays as it is.

The list gets `role="list"` because Safari drops list semantics from a list
with `list-style: none`. The reset removes bullets and padding:

```css
:where(ul[data-mun-tag], ol[data-mun-tag], li[data-mun-tag], ul[data-mun="List"][role="list"]) { list-style: none }
```

## Tests

- `tests/form-semantics.test.mjs`: SSR markup for every mapping used in
  `tests/fixtures/forms/Account.mun`, hydration adopting the nodes, and
  `aria-pressed` / `aria-expanded` changing on the same nodes after clicks.
- `tests/form-semantics-browser.test.mjs`: Chromium's accessibility tree (CDP
  `Accessibility.getFullAXTree`) reports link, searchbox, pressed and expanded;
  Space and Enter toggle the state with focus kept on the button.
- `tests/form-semantics.test.mjs` (landmarks test): SSR emits `header`, `h1`,
  `nav`, `main`, `section`, a `role="status"` span, and after a click an `h2` and
  a `ul role="list"` of `li`. Hydration adopts every server node. A heading level
  change replaces only the heading; its sibling `li` nodes and the `main` and
  `h1` nodes are the same objects.
- `tests/form-semantics-browser.test.mjs` (landmarks test): Chromium's tree has
  banner, heading level 1, navigation, main, heading level 2 (then 3), list with
  two listitems, and status. Computed styles show an `h1`/`h3` with the same font
  as a plain Text and zero margins, `ul`/`li` without padding or bullets, and a
  `.padding` modifier on a retagged `header` still applied.
- `tests/canonical-diagnostics.test.mjs`: an unmapped trait, container kind or
  heading level is a compile error, and native rejects all of these modifiers.

Not covered by a test for landmarks and lists: `.footer`, `.article`, `.aside`,
`.search`, `.orderedList`, `.paragraph`, `.note`, `.group`, `List` with
`.accessibilityContainer(.list)`, `.accessibilityLiveRegion(.assertive)`, and a
user View retagged through its body were checked once in SSR output by hand.
Safari/VoiceOver and Firefox/NVDA were not checked; the Safari `role="list"`
workaround is based on WebKit's documented behaviour, not on a run.

Not covered by a test: `.isModal`, `.isLink`, `.isButton`,
`aria-selected` on a role, `.accessibilityHasPopup` and the remove forms were
checked once in SSR output by hand only.
