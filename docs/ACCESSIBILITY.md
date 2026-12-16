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
| `.isHeader` | any view | same as `.accessibilityHeading(.h2)` |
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

## Tests

- `tests/form-semantics.test.mjs`: SSR markup for every mapping used in
  `tests/fixtures/forms/Account.mun`, hydration adopting the nodes, and
  `aria-pressed` / `aria-expanded` changing on the same nodes after clicks.
- `tests/form-semantics-browser.test.mjs`: Chromium's accessibility tree (CDP
  `Accessibility.getFullAXTree`) reports link, searchbox, pressed and expanded;
  Space and Enter toggle the state with focus kept on the button.
- `tests/canonical-diagnostics.test.mjs`: an unmapped trait is a compile error.

Not covered by a test: `.isModal`, `.isHeader`, `.isLink`, `.isButton`,
`aria-selected` on a role, `.accessibilityHasPopup` and the remove forms were
checked once in SSR output by hand only.
