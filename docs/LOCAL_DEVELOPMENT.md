# Local development

This is the recommended workflow while Mün packages are not published to npm.
The Mün checkout and the application remain completely separate projects.

## 1. Prepare the Mün checkout

```bash
cd ~/Code/Web/React/Mun
pnpm install
pnpm build
```

Internal workspace dependencies use `workspace:*`. This guarantees that
building Mün itself never depends on a previously published `@mun-ui/*`
version. `pnpm pack` rewrites those workspace dependencies to the package
version for release archives.

## 2. Link an existing app

From the Mün checkout:

```bash
pnpm dev:link ~/Code/Web/React/MyApp
```

The command edits the target `package.json` with direct source links:

```json
{
  "dependencies": {
    "@mun-ui/ui": "link:/absolute/path/to/Mun",
    "@mun-ui/react": "link:/absolute/path/to/Mun/packages/react"
  },
  "devDependencies": {
    "@mun-ui/core": "link:/absolute/path/to/Mun/packages/core",
    "@mun-ui/compiler": "link:/absolute/path/to/Mun/packages/compiler",
    "@mun-ui/vite": "link:/absolute/path/to/Mun/packages/vite"
  }
}
```

`link:` packages do not install their own dependency graph, so the linker also
adds the internal packages needed by the selected renderer directly as development
dependencies. It writes `overrides:` to the target `pnpm-workspace.yaml` for all
internal Mün packages as a second guard. This prevents a linked `@mun-ui/vite` from trying to download `@mun-ui/compiler`, or a linked
React renderer from trying to download `@mun-ui/core`, from npm.

Use another renderer explicitly when needed:

```bash
pnpm dev:link /path/to/vue-app --renderer vue
pnpm dev:link /path/to/web-app --renderer web
```

Pass `--no-install` if you only want the manifest changed.

## 3. Keep Mün outputs fresh

```bash
pnpm dev:watch
```

The watch command performs one clean build and then watches the root package and
each TypeScript workspace package. A linked app can stay open in its own Vite
dev server while Mün is edited.

## 4. Create a separate app directly from the checkout

```bash
pnpm dev:create ~/Code/Web/React/MyMunApp
```

This is equivalent to:

```bash
node bin/mun.mjs create ~/Code/Web/React/MyMunApp --local
```

The generated project uses the direct Web renderer, does not install React or
Vue, and is not a Mün workspace member. Its dependencies point back to the
Mün checkout through `link:` paths.

## 5. Local tarballs when links are undesirable

Generate current-version archives:

```bash
pnpm pack:local
```

Then configure another project with the generated archives:

```bash
pnpm local:install /path/to/my-app
```

The installer adds `file:` dependencies and pnpm 11 workspace overrides for all internal
archives, so transitive unpublished packages cannot leak to the registry.

Generated `.tgz` files and `manifest.json` are ignored by Git. Do not commit
local package archives; regenerate them from the current source instead.

## 6. Vite configuration

React:

```ts
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { munPlugin } from '@mun-ui/vite'

export default defineConfig({
  plugins: [munPlugin(), react()],
})
```

The Mün transform must run before the renderer plugin.

## 7. Hot replacement on the web

With the Vite dev server, saving a `.mun` file updates the page without
reloading it. Each edited View's definition is swapped in place, and every
mounted instance of it keeps its `@State`:

- State still declared keeps its value; newly declared State starts from its
  initializer, and removed State is dropped.
- Instances are matched by file and View name. Renaming a View, or moving it
  to another file, mounts it fresh.
- Module-level values (`const`, `Namespace`, module State) are created again
  by the new module. Views from files that were not edited keep using the old
  values.
- Production builds (`vite build`) contain none of this code.

`tests/web-hot.test.mjs` covers the runtime and the plugin. Native builds have
their own hot reload ([DESKTOP.md](DESKTOP.md)).

## 8. TypeScript types for `.mun` imports

TypeScript files that import a `.mun` module get its types from a generated
sidecar, `x.d.mun.ts`, which TypeScript resolves for `import "./x.mun"` when
`allowArbitraryExtensions` is on:

```jsonc
// tsconfig.json
{ "compilerOptions": { "allowArbitraryExtensions": true } }
```

Generate the sidecars with `munPlugin({ declarations: true })` while Vite runs,
or with `mun-types [paths]` (default `src`) before `tsc`; `mun-types --check`
fails in CI when one is stale. TypeScript emits them from the compiled module,
so annotate exported functions in `.mun` to get precise types:

```swift
import type { ViewGraphValue } from "@mun-ui/core"
export function cardView(input: CardInput): ViewGraphValue { ... }
```

Unannotated parameters and results are `any`. Commit the sidecars or ignore
`*.d.mun.ts`; either works, as long as CI runs one of the generators.
