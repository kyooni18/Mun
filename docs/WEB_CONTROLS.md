# Web and desktop control behavior

These controls run through the same Mün DOM renderer in browsers and desktop
WebViews. Their state changes stay in the frontend. They do not use Rust IPC.

## Menu and RadioGroup

`Menu(label, content)` uses an HTML details/summary trigger with a menu of
buttons and links. Arrow keys, Home and End move focus, disabled items are
skipped, and printable keys search labels. Escape restores trigger focus.
Selection, moving focus outside, Tab, and an outside pointer dismiss the menu.
This is a browser menu: native OS menu integration, nested submenu semantics,
and a dedicated menu-item checkbox/radio API are not implemented.

`RadioGroup(binding, options)` gives each mounted group its own native radio
name and one tab stop. Arrow keys select the next or previous enabled option,
wrap at the ends, and update the Binding. Home and End select the first and
last enabled options. Use `.accessibilityLabel(...)` to name the group.

## Stepper

The existing `Stepper(binding, step?)` overload is preserved. Both overloads
now provide increment and decrement buttons. The options overload additionally
supports finite bounds, a positive step, an accessible label, and formatting:

```mun
@State var quantity = 2

Stepper(value: $quantity, options: {
  step: 2, min: 1, max: 9, label: 'Quantity',
  format: value => `${value} items`
})
```

An operation clamps to the configured bounds and the corresponding button is
disabled at its limit. Bounds do not silently rewrite an initial or externally
assigned Binding value. Hold-to-repeat and native platform stepper styling are
not part of this contract.

## NavigationStack

The original `NavigationStack { ... }` remains a container, and a
`NavigationLink(destination, label)` remains an ordinary anchor outside a
configured stack. An optional path Binding and destination registry add local
push/pop navigation:

```mun
import { NavigationStack, NavigationLink } from '@mun-ui/core'

struct Settings: View {
  var body: some View { Text('Settings') }
}

struct App: View {
  @State var path = []
  var body: some View {
    NavigationStack(path: $path, destinations: {
      settings: () => Settings()
    }) {
      NavigationLink(destination: 'settings', label: 'Open settings')
    }
  }
}
```

Only a registered destination is intercepted. Unregistered links keep their
anchor behavior; modified clicks and explicit new-window targets also keep
normal browser behavior. The path must be an array of registered string names.
A Back button pops the path. Programmatic path changes also update the stack.
Inactive screens remain mounted, hidden and inert, so returning preserves their
DOM and View state. Navigating forward focuses the destination panel; returning
restores focus to the initiating link when it is still available.

The path is local application state. Browser history, URL/deep-link routing,
swipe-to-pop, route transition animation, and SwiftUI's arbitrary typed
navigation values are not implemented. Popped screens are disposed; retained
screens consume memory until popped. The route registry uses existing Mün
object and function expressions, with no new syntax or foreign typing claims.

The four `controls.*` scenarios in `tests/fixtures/desktop-parity/controls.ts`
exercise these interactions; navigation mounts a compiled `.mun` View. Run
`pnpm test:desktop:parity` on macOS to execute the same production frontend in
Chromium and the packaged Tauri WKWebView. A passing scenario verifies its
listed behavior, not all platform or SwiftUI overloads.
