# Mün agent reference

Mün is a SwiftUI-like frontend language; `.mun` is primary for UI and behavior.
JavaScript is the compilation and integration target.

## Package boundaries

- `@mun-ui/core` / `@mun-ui/ui`: public View graphs, state, bindings, layout, modifiers,
  controls, identity, and animation. Keep the SwiftUI-like authoring model central.
- `@mun-ui/core/compat`: supported alias for existing graph imports.
- `@mun-ui/web`: primary DOM/HTML renderer, SSR and hydration; no React requirement.
- `@mun-ui/compiler` / `@mun-ui/vite`: the primary `.mun` compilation path to JavaScript.
- React, Vue, Astro: optional integrations, not the definition of a Mün View.
- `native/`: experimental Rust runtime and Semantic UI IR consumer. Native
  scaffolds require `--target native`; don't make Rust a web prerequisite.

JavaScript/TypeScript authoring must work without the custom syntax compiler.
Preserve View identity, reactive state, binding behavior, transaction precedence,
and animation semantics across renderers. Prefer focused regression tests and
standard browser execution over native-first expansion.

The historical web-first Vune commits `798c5a6`, `ac8447e`, and `965276f` provide
architectural context. See [architecture](./ARCHITECTURE.md) for current direction.

## Web semantics without Element

Reach for a control or modifier before `Element(...)`. A form's submit button
is `Button("Save", role: .submit) { }` (also `.reset`, `.destructive`,
`.cancel`); a Button without a role is `type="button"` and never submits.
These are web-only and the native compiler rejects them with an explicit
diagnostic. See [forms](FORMS.md#buttons-in-a-form).

Text fields carry their HTML meaning through modifiers, not attributes:
`.textContentType(.emailAddress)` (autocomplete and, where unambiguous, the
type), `.keyboardType(.numberPad)` (inputmode only),
`.autocorrectionDisabled()`, `.textInputAutocapitalization(.never)`,
`.submitLabel(.go)` (enterkeyhint) and `.fieldName("email")` (name). A password is
`SecureField("Password", text: $password)`. See
[text input semantics](FORMS.md#text-input-semantics).

Do not write `aria-*` attributes. A toggle button is
`.accessibilityAddTraits(on ? [.isToggle, .isSelected] : .isToggle)`, the current
nav Link is `.accessibilityAddTraits(.isSelected)`, a search box is
`.accessibilityAddTraits(.isSearchField)`, a disclosure is
`.accessibilityExpanded(open)` with `.accessibilityControls("id")` pointing at a
view's `.accessibilityIdentifier("id")`, and a tooltip is `.help("...")`. Only
.isSelected, .isToggle, .isModal, .isHeader, .isLink, .isButton and
.isSearchField compile on the web. For landmarks, headings and lists, use
`.accessibilityContainer(.main/.navigation/.header/.footer/.section/.article/.aside/.search/.list/.orderedList/.paragraph)`,
`.accessibilityHeading(.h1...)` and `.accessibilityLiveRegion(.polite)` on a stack
or Text. These render the real tag with no extra box and no visual change. Do
not use `Element("nav")`. A list row must have a stack or Text at its root (wrap
a Button row in an HStack). Put a page header beside `.main`, not inside it. See
[accessibility](ACCESSIBILITY.md).

## Validation

```bash
pnpm build
pnpm test
pnpm demo:web:build
pnpm test:browser:web
```

Use native checks only for changes to the experimental native backend.

Start with [the language contract](LANGUAGE_REFERENCE.md), [capabilities](CAPABILITIES.md)
and [first milestone evidence](WEB_MILESTONE.md) for current implementation limits.
