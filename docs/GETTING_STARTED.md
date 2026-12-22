# Getting started

Mün is a SwiftUI-like frontend language for web applications. `.mun` is the
primary format for UI and application behavior. Start with the web
renderer, a normal Vite application, and Node.js 20.19 or newer:

```bash
npm install -g @mun-ui/ui
mun create HelloMun
cd HelloMun
npm run dev
```

The scaffold installs its dependencies. Use `--no-install` to install manually,
or `--pm pnpm` to select pnpm. `mun new` and `npm create mun` use the same web
template. Edit `src/App.mun` to compose stacks, text, buttons, and state using
SwiftUI-like syntax; Vite compiles this to JavaScript and renders it to the DOM.
Run `npm run build` for static deployment and `npm run preview` to preview it.
No native host or Rust installation is needed.

For direct JS/TS authoring, import View builders from `@mun-ui/core` and `mount`
from `@mun-ui/web`. React and Vue are optional integrations, not dependencies of
the web renderer. See the [API reference](./API.md).

For the first complete application slice, run `pnpm demo:language-web` in this
repository and open `http://127.0.0.1:4178/`. It server-renders and hydrates the
Mun-authored counter and profile form. Enter `fail` to try HTTP failure recovery.
See [the current language subset](LANGUAGE_REFERENCE.md) and
[capability status](CAPABILITIES.md) before assuming full Swift semantics.

## Data flow

Data flow in `.mun` files follows SwiftUI. `@State` belongs to each View
instance, and you read and write it as a plain value. Computed properties can
sit before or after `body`. `@Observable` classes hold shared models, and
`@Environment` reads values provided by an ancestor:

```swift
@Observable
final class Store {
  var count = 0
  func add() { count += 1 }
}

struct Counter: View {
  @Environment(Store.self) var store
  @Environment(\.colorScheme) var scheme
  @State private var taps = 0

  var body: some View {
    VStack {
      Text("Store \(store.count), taps \(taps), \(scheme)")
      Button("Add") { store.add(); taps += 1 }
    }
  }

  private var doubled: Int { taps * 2 }
}

export default Counter().environment(Store())
```

The built-in key paths are `colorScheme`, `locale`, and `isEnabled`. For a
custom key, use `.environment(\.key, value)`.

Views can also declare `func` methods, which are called with their argument
labels (`bump(by: 1)`), and can use `Bool.toggle()`. Lifecycle modifiers work
as in SwiftUI:

```swift
struct Feed: View {
  @State private var page = 0
  @State private var items: string[] = []
  @State private var visible = false
  @State private var lastChange = ""

  var body: some View {
    List(items) { item in Text(item) }
      .task(id: page) { items = await load(page: page) }
      .onChange(of: page) { old, new in lastChange = "\(old) -> \(new)" }
      .onAppear { visible = true }
      .onDisappear { visible.toggle() }
  }

  func load(page: number) async -> string[] { /* fetch */ return [] }
}
```

`.task` runs when the View appears, restarts when its `id` changes, and is
cancelled when the View disappears. The closure also receives an
`AbortSignal`, which you can pass to `fetch`.

## Run a single file (experimental)

With [Bun](https://bun.sh) installed, one `.mun` file runs without a project or `node_modules`:

```sh
mun App.mun               # live reload; edits keep @State
mun build App.mun         # App.html, one page that opens from disk
```

The compiler, the web runtime, the animation kernels and their workers come from Mün itself. The
file may import other `.mun`, TypeScript and CSS files next to it, and npm packages if the folder
has them. Without `export default`, the app is the first View that no other View in the file uses.

- An edit runs every module of the app again, so values outside `@State` start over.
- `--isolated` sends the COOP/COEP headers that let very large animations use the shared-memory
  worker. A page opened from disk always animates on the main thread.
- There is no type checking, server rendering or `vite.config`. Use a project for those.

In a checkout, `pnpm player:build` compiles all of it into one executable, `output/player/mun`,
which needs neither Node nor Bun and supports only these two commands.

## Developing from a checkout

```bash
pnpm install
pnpm build
pnpm dev:create ../HelloMun --no-install
cd ../HelloMun
pnpm install
pnpm dev
```

## Native experiments

Native work is retained in an experimental area. Explicitly opt in with
`mun create HelloNative --target native`. See [native projects](./native-projects.md)
for its distinct `mun.toml`/`Sources` workflow and limitations.
