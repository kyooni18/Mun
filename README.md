# Mün UI

Mün is a **SwiftUI-like frontend language for web and desktop applications**. Author UI and
application behavior in `.mun` using Views, state, bindings, identity and ordered
modifiers. The compiler targets JavaScript and the existing `@mun-ui/web` HTML/DOM
runtime. React, Vue and native toolchains are optional integrations.

```text
.mun -> parser / shared analysis -> JavaScript -> @mun-ui/core -> @mun-ui/web DOM / SSR
JS / TS integration builders ----------------------^
```

The first implemented slice is a counter and async profile form with validation,
cancellation, failure recovery and SSR/hydration. It is a foundation for complete
applications; routing, typed data APIs and other capabilities remain in progress.
See the [language contract](docs/LANGUAGE_REFERENCE.md),
[capability status](docs/CAPABILITIES.md) and [milestone](docs/WEB_MILESTONE.md).

## Quick start

Use Node.js 20.19 or newer and a package manager:

```bash
npm install -g @mun-ui/ui
mun create HelloMun
cd HelloMun
npm run dev
```

`mun new`, `mun create`, `mun init`, and `npm create mun` default to a normal
Vite web project. Dependency installation runs automatically unless you pass
`--no-install`. Edit `src/App.mun`; the Vite plugin compiles the SwiftUI-like
syntax to JavaScript. `npm run build` creates deployable static web assets.

```swift
struct Counter: View {
  @State var count = 0

  var body: some View {
    VStack(spacing: 12) {
      Text("Hello, Mün")
      Text("Count: \(count)")
      Button("Increase") { count += 1 }
    }
  }
}

export default Counter()
```

Standard Views, layouts, modifiers, `State`/`Binding` and animation APIs resolve in
`.mun` files without imports; only what a module uses is bundled. Advanced features
ship in the same install and are opt-in through explicit imports, for example
`import { BlurProfile, progressiveBlur } from "@mun-ui/ui/progressive-blur"`. See
[Built-ins and opt-in features](docs/BUILTINS_AND_OPT_IN.md).

You can also author Views directly in JavaScript or TypeScript, without the
`.mun` compiler. Import the authoring API from `@mun-ui/core` (or `@mun-ui/ui`) and
`mount` / `renderToHTML` from `@mun-ui/web`. Rendering is explicitly separate from
View composition; `@mun-ui/core/compat` remains an alias for existing imports.

## Desktop target

`mun create MyApp --target desktop` uses the same Mün web runtime inside a Tauri 2
system WebView. `mun dev` opens a native window; `mun package` produces an actual
application bundle. The optional `@mun-ui/desktop` module supplies picker-scoped
native file services. See [desktop setup and APIs](docs/DESKTOP.md) and
[validation boundaries](docs/DESKTOP_VALIDATION.md). The older `--target native`
GPU/IR implementation remains explicitly experimental.

## Support tiers

| Tier | Targets | Promise |
| --- | --- | --- |
| 1 | `.mun` → web (DOM + SSR/hydration), desktop (Tauri) | Every change is gated by `pnpm test` and the browser suites in CI; regressions block release. |
| 2 | React, Vue, Astro and Vite adapters | Built and smoke-tested in CI; fixes land, but new features reach them after Tier 1. |
| Frozen | Rust native runtime, compute/GPU islands | Kept compiling; no new features until Tier 1 is complete. |

## Local development

```bash
pnpm install
pnpm build
pnpm dev:create ../HelloMun --no-install
cd ../HelloMun
pnpm install
pnpm dev
```

For an existing project, use `mun link <path> --renderer web` from the checkout.
`pnpm dev:watch` rebuilds workspace packages while developing the framework.
Run `pnpm demo:language-web` for the SSR profile example (enter `fail` to exercise
recovery). Run `pnpm test` for the full suite and `pnpm demo:web:build` for the web demo.

## Experimental native area

The Rust native runtime, Semantic UI IR pipeline, native packaging, and native
hot-reload work are retained as **experimental**, not the default frontend or a
prerequisite for web development. Opt in with:

```bash
mun create NativeExperiment --target native
cd NativeExperiment
mun dev
```

Native `mun dev/run/check/build/package` workflows use `mun.toml` and
`Sources/App.mun`. Their support and limitations are documented in
[Native projects](docs/native-projects.md) and
[Native architecture](docs/NATIVE_ARCHITECTURE.md). Resident Compute Islands are
also optional research infrastructure, not the core authoring model.

## Documentation

- [Getting started](docs/GETTING_STARTED.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Rendering reliability, URL safety and release gates](docs/rendering-reliability.md)
- [API](docs/API.md)
- [Built-ins and opt-in features](docs/BUILTINS_AND_OPT_IN.md)
- [Web/WKWebView parity and limitations](docs/WEB_DESKTOP_PARITY.md)
- [SwiftUI parity](docs/SWIFTUI_PARITY.md)
- [Local development](docs/LOCAL_DEVELOPMENT.md)
- [Migration](docs/MIGRATION.md)
