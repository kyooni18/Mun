# Desktop applications

Mün has three explicit targets:

| Target | Execution | Project marker |
| --- | --- | --- |
| Web (default) | `.mun` → web compiler → core → DOM in a browser | `package.json` with `mun.target: "web"`; older Vite scaffolds are detected by `@mun-ui/vite` |
| Desktop | The **same** compiler, core and DOM renderer in a Tauri 2 system WebView | `package.json` with `mun.target: "desktop"`, plus `src-tauri/` |
| Native legacy | Experimental Semantic UI IR → Rust/winit/wgpu renderer | `mun.toml` or explicit native target |

Desktop does not use Semantic UI IR, React, Vue, Electron, a second renderer,
or a Rust UI/state implementation. DOM layout, text editing, selection, input,
transactions, View identity, animation and reconciliation stay in the existing
web runtime. Rust supplies application lifecycle and explicitly authorized OS
services. Ordinary state changes never travel over IPC.

Sharing a renderer does not establish complete API or browser-engine parity.
See the [real WKWebView contract matrix and limitations](WEB_DESKTOP_PARITY.md).

Tauri 2 supplies WKWebView on macOS, WebView2 on Windows and WebKitGTK on Linux.
Direct Wry could embed the same frontend, but would require Mün to maintain
application bundling, asset serving, permission dispatch and lifecycle plumbing.
The working Tauri integration showed no reason to take on that work. See
[Tauri architecture](https://v2.tauri.app/concept/architecture/) and
[capabilities](https://v2.tauri.app/security/capabilities/).

## Create, develop and package

With the CLI and matching Mün packages published/installed:

```sh
mun create MyApp --target desktop
cd MyApp
mun doctor
mun dev
mun build
mun package
```

For the current source checkout (before publication):

```sh
cd ~/Code/Mun
pnpm install
pnpm build
node bin/mun.mjs create /tmp/MyMunApp --target desktop --local
cd /tmp/MyMunApp
pnpm dev
pnpm package
```

Local source linking requires pnpm, as it does for existing Mün web scaffolds.
Registry scaffolds support `--pm pnpm|npm|yarn|bun`; `--no-install` leaves usable
files and prints installation steps. `mun link <project> --local-root <checkout>`
also links the optional desktop package when present. App authors ordinarily edit
`src/App.mun`, styles and Tauri configuration; they need not write Rust.

| Command | Desktop behavior |
| --- | --- |
| `mun dev` | Starts project Vite, loads its resolved loopback URL in the native window, shows compiler diagnostics, supports Vite updates/reloads |
| `mun run` | Same interactive development workflow; no browser to start manually |
| `mun check` | Compiles the production frontend through Vite; this is not a complete foreign-module type check |
| `mun build` | Builds frontend and optimized runnable host in `src-tauri/target/release/` |
| `mun package` | Builds frontend and application bundles; macOS produces `src-tauri/target/release/bundle/macos/<productName>.app` |
| `mun doctor` | Checks Node, package manager, installed/built JS dependencies, Rust/Cargo and platform prerequisites |

`--project <directory>` works from outside the app. Build artifacts follow
`CARGO_TARGET_DIR` if set. Production assets are embedded by Tauri, use relative
Vite paths and load through the local application protocol. No Node, Vite,
external CDN or network connection is required at runtime.

The CLI owns Vite and the Tauri child process group. Closing the app, build
failure or Ctrl-C closes the server and host children. Desktop Vite binds
`127.0.0.1`, honors the project's configured port and uses `strictPort`; the
actual resolved URL is passed to Tauri so configuration cannot silently drift.
A busy port fails instead of navigating to an unrelated server. Development
uses `--no-watch` for the Rust host: frontend edits reload normally; restart
`mun dev` after changing Rust or Tauri permissions/configuration. `.mun` updates
currently trigger a full page reload where Vite has no accepting HMR boundary;
in-memory drafts are not preserved across such reloads.

The frontend uses the existing single `mount(App, root)` call. The host crate is
shipped in `@mun-ui/desktop/host`; generated Cargo manifests reference that
installed package. Commit your JavaScript and Cargo lockfiles. This package must
be available when building, but is not needed separately beside the final app.

## Native services from .mun

The optional `@mun-ui/desktop` module is imported using the existing ES-module
boundary. Async actions/methods and `try/catch` already compile to JavaScript:

```swift
import { openFolder, readText, writeText } from '@mun-ui/desktop'

struct Document: View {
  @State var location = null
  @State var draft = ''
  @State var original = ''
  @State var status = ''

  func open() async {
    try {
      let selected = await openFolder()
      if (!selected) { return }
      location = selected
      original = await readText(location, 'Notes.md')
      draft = original
    } catch (error) { status = error.message }
  }

  func save() async {
    try {
      await writeText(location, 'Notes.md', draft, original)
      original = draft
      status = 'Saved'
    } catch (error) { status = error.message }
  }

  var body: some View {
    VStack {
      Button('Open') { await open() }
      Button('Save') { await save() }
      Text(status)
    }
  }
}
```

This short API example omits the application-level pending/dirty guards. The
[small integration example](../examples/desktop/src/App.mun) includes those guards,
reverts, picker cancellation, stale-save protection and text editing. It is a
framework fixture, not a Markdown editor or an implementation of a downstream
application.

| API | Contract |
| --- | --- |
| `isDesktop()` | Synchronous host detection; safe in a browser/SSR |
| `openFolder()`, `openFile()` | Promise of `{ id, name, kind }`; native Cancel resolves `null` |
| `listDirectory(grant, relativePath = '')` | One directory level; entries contain `name` and `kind`; symlinks omitted; 10,000-entry limit |
| `readText(grant, relativePath = '')` | UTF-8, regular files, maximum 8 MiB; file grants require the empty path |
| `writeText(grant, relativePath, text, expectedText)` | Replaces an existing authorized file atomically; refuses if current content differs from `expectedText` |
| `revokeLocation(grant)` | Removes that session's authorization |
| `windowInfo()` | `{ label, title, scaleFactor }` |
| `onCloseRequested(handler)` | Async subscription; return false to prevent closing; returns an unlisten function |
| `closeWindow()` | Requests closing the current window |

Use `.task`'s abort signal to dispose lifecycle subscriptions, as in the example.
Do not treat an OS process kill or application termination as a guaranteed close
callback. Persist valuable drafts according to your application's own policy.

Requests reject with `DesktopError` and a `code` such as `NOT_DESKTOP`,
`PERMISSION_DENIED`, `INVALID_GRANT`, `INVALID_ARGUMENT`, `TOO_LARGE`, `CONFLICT`
or `IO`. Display the message and preserve the draft. Native dialog cancellation
is `null`, not an error. File operations complete as one request; they do not
promise abort-after-dispatch semantics. Grants last only for the host process and
must be reopened after restart. Revoke unused grants; at most 128 are retained.

The TypeScript API has declarations, but the `.mun` compiler still does **not**
check imported result shapes or all argument types. Runtime validation and Rust
argument types enforce this boundary. No Swift `throws`, new import syntax or
complete typed foreign-module system is implied.

## Permissions and trust

`src-tauri/capabilities/main.json` lists individual command permissions, scoped
to the local `main` window. Remove `allow-write-text` for a read-only app, or
remove picker/list permissions an app does not use. There are no filesystem,
shell, HTTP, arbitrary-window-creation or remote-origin permission grants.
Window close/destroy and event listen/unlisten permissions support the lifecycle
API. Tauri denies an omitted command before it reaches the implementation.

A native dialog authorizes a location; the frontend receives a random session
ID, never authority to choose an absolute path. Directory handles use `cap-std`
for sandboxed, directory-relative IO, including symlink-race protection. Parent
traversal, absolute paths and platform drive prefixes are rejected. A file grant
cannot enumerate or read sibling files. Symlinks escaping the selected directory
are rejected. Tests cover read, write and enumeration escapes and revoked grants.

Saves write and sync a temporary file in the scoped parent directory, retain
permission bits, then rename it over the destination. They replace the file's
inode; extended attributes, external hard-link relationships and simultaneous
external-writer coordination are not preserved. The expected-text comparison is
a useful conflict check, not a filesystem-wide compare-and-swap lock. Special
files and non-UTF-8 documents are not editor inputs.

The production CSP allows bundled scripts, local/data images and fonts, inline
styles needed by the renderer, and Tauri IPC. It disallows remote script loading,
frames, plugins and form submission. Host navigation accepts only the local app
origin (plus the exact loopback Vite origin in development). New windows and
downloads are denied. Release devtools are disabled. Frontend logs and source
maps remain ordinary Vite development diagnostics.

All local app code is trusted with the app's selected capabilities. CSP is not
an HTML sanitizer. Document text must remain text; never execute document scripts
or insert unsanitized Markdown/HTML into the privileged WebView. If future apps
need active untrusted content, isolate it in a separate unprivileged surface.
Tauri capabilities do not make a local XSS harmless. Hard links already inside
an authorized folder are part of that folder's filesystem authority.

## Text and browser integration

`TextEditor` from `@mun-ui/core/web-primitives` uses a real `textarea` with a
Binding. Browser text layout, Unicode, selection, clipboard, undo/redo and IME
remain browser/OS responsibilities. The host introduces no custom glyph shaping
or editing engine. Stable View identity keeps the same textarea during ordinary
state updates. This does not claim a production-quality Markdown editor.

Existing ES module imports, `Element(tag, props, children…)`, refs and View
lifecycle permit a browser library to own an isolated leaf element. Use an
explicit `null` props argument when constructing an Element without attributes.
A JS/TS adapter can mount/dispose an editor library at that leaf and expose a
Mün-facing View/function; keep document state and application behavior in `.mun`.
Do not let both Mün and a foreign editor reconcile the same descendants. No
specific rich editor library has been integrated or verified by this change.

## Platform dependencies and signing

Use Node supported by Vite 8 (20.19+, 22.12+, or a current LTS), a package
manager, and Rust stable. The default desktop frontend requires macOS 13+ (Safari 16+), since the existing
web runtime uses modern JavaScript built-ins. On macOS install/select Xcode developer tools and its
SDK; WKWebView comes with macOS. Windows needs MSVC C++ Build Tools and the
WebView2 runtime. Linux needs WebKitGTK 4.1, GTK 3 development libraries and the
usual C/C++/SSL build dependencies. `mun doctor` gives checks and remedies; see
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for distribution
specific instructions. macOS is tested; Windows/Linux are supported by the host
architecture but have not been executed in this implementation session.

`mun package --sign 'Developer ID Application: …'` forwards
`APPLE_SIGNING_IDENTITY` to Tauri. Existing `bundle.macOS` configuration and
Tauri signing/notarization environment variables remain available. Developer ID
signing/notarization require your credentials and have not been validated here.
`--notarize-profile` belongs to legacy native packaging and is explicitly rejected
for desktop; use Tauri's documented Apple credentials instead. Local bundles are
not a claim of Gatekeeper-ready distribution.

## Compatibility and validation

Existing `mun.toml` projects and `mun run File.mun` keep the experimental GPU/IR
workflow. They are never silently interpreted as web source. The nearest project
marker wins; contradictory desktop/web and native markers in one directory cause
an actionable error. Default web creation is unchanged, and `mun dev/run/build`
now dispatch correctly for older web Vite scaffolds too. `inspect`/`fmt` retain
native-specific behavior and report this distinction in web/desktop projects.

Port a legacy app in a **separate desktop project**. Adapt unsupported native
syntax using the [web language contract](LANGUAGE_REFERENCE.md), then validate
behavior. There is no automatic source migration or claimed identical language
subset. The legacy renderer has not been deleted or changed.

Validation commands from the Mün checkout:

```sh
pnpm build
pnpm --dir examples/desktop install
pnpm test:desktop
pnpm test:desktop:host
node bin/mun.mjs dev --project examples/desktop
node bin/mun.mjs package --project examples/desktop
```

The host suite creates an isolated scaffold, uses the real OS WebView, exercises
`.mun` async calls and HMR, checks shutdown and scope errors, then packages and
launches a release `.app` under network denial on macOS. Its report command is
compiled **only into the disposable test app**, never into the shipped host.
It checks a 1,000-row list, 210,000-character input, focus/selection, synthetic
composition, Canvas/SVG and console/CSP failures. Logs and timing observations
are written under `/tmp/mun-desktop-integration*`. Synthetic composition is not
proof of real Korean IME behavior. See [implementation validation](DESKTOP_VALIDATION.md)
for actual results and outstanding checks.
