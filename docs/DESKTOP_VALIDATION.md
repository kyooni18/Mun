# Desktop implementation and validation — 2026-11-11

Follow-up: [web/WKWebView parity work](WEB_DESKTOP_PARITY.md) fixed shared
compiler/rendering issues and restored the full `pnpm test` gate to green. The
original checkpoint below is retained as history, including its baseline failures.

Scope: Mün's framework, CLI and optional native-services package. The small
`examples/desktop` application is a framework integration fixture. No Andesite
or AndesiteApp repository was modified.

## Implementation

- `bin/desktop.mjs`, `bin/mun.mjs`: explicit target discovery, web/desktop command
  dispatch, synchronized Vite/Tauri development lifecycle, doctor and packaging.
- `templates/desktop/`, `templates/project/package.json`: explicit desktop
  scaffolds and web marker; existing native scaffolds remain independent.
- `packages/desktop/`: optional typed JavaScript API and reusable Tauri Rust
  plugin/host. Picker-issued session grants, directory-capability IO, bounded
  UTF-8 reads, atomic/conflict-checked writes and window lifecycle.
- `packages/compiler/src/pipeline.ts`: fix closure-effect inference so nested
  async actions do not erase enclosing HTML builder children. No new syntax or
  second compilation pipeline.
- `examples/desktop/`: `.mun` sidebar/list/editor/state/actions; bootstrap only
  mounts the existing web renderer. Uses browser-native textarea editing.
- `tests/desktop.test.mjs`, `tests/fixtures/desktop/`,
  `scripts/test-desktop.mjs`, Rust scope tests: scaffolding, routing, API errors,
  scope attacks and actual system-WebView development/release regressions.
- README, architecture, capabilities, language and desktop documentation;
  release verification includes the optional package and Rust host files.

Tauri 2 was selected over direct Wry because it already supplies asset serving,
capabilities, native lifecycle and packaging. The GPU/IR target is retained as
experimental legacy. See [desktop architecture and usage](DESKTOP.md).

## Commands and results

Environment: Apple Silicon macOS 27.3, Xcode beta macOS SDK, Node 26.13.0,
Rust 1.96.0, Tauri 2.12.5, system WKWebView reporting AppleWebKit/605.1.15.
The advertised minimum is macOS 13/Safari 16; that oldest version was not tested.

| Check | Result |
| --- | --- |
| Initial `pnpm test` before changes | Build/types/parity, 116 animation and 107 runtime tests passed; package suite 748/758 passed, 10 failed |
| Final `pnpm test` | Build/types/parity, 116 animation and 107 runtime tests passed; package suite 751/761 passed, **same 10 failures**; this run preceded the additional web-dispatch test, which passed separately |
| `node --test tests/desktop.test.mjs tests/mun-cli.test.mjs` | 24 passed, including existing scaffolds/local links and 3 desktop/routing tests |
| `node --test tests/language-web.test.mjs` | 4 passed, including nested async action rendering regression |
| `node --test tests/layout-browser.test.mjs tests/language-web-browser.test.mjs` | 5 real Chromium checks passed after build completion |
| `pnpm test:dx` | 53 passed after compiler fix |
| `cargo test --manifest-path packages/desktop/host/Cargo.toml` | 2 meaningful behavioral tests passed: authorization/read/write/conflicts/revocation and symlink/FIFO protection |
| `cargo test --manifest-path native/Cargo.toml -p mun-runtime` | 194 passed, 5 existing ignored tests; no failures |
| `node scripts/test-desktop.mjs` | Real WKWebView dev/HMR/shutdown and bundled release under network denial passed |
| `node bin/mun.mjs doctor --project examples/desktop` | All environment/dependency checks passed |
| `node bin/mun.mjs package --project examples/desktop` | Produced real `Mün Notes.app`; latest bundled size 9.11 MiB |
| `node scripts/verify-release.mjs` | All package archives, including desktop host sources, and offline installs passed; later clean-install rendering check fails on existing strict `<span>react</span>` expectation |

The 10 baseline package failures concern six compiler specialization assertions,
two renderer-conformance HTML assertions and two Vue HTML assertions. They were
present before the desktop implementation and remain outside this change.
The release smoke also assumes unstyled Text HTML while Text now emits layout
styles. The full repository gate was therefore **not green at this checkpoint**. The
follow-up above resolves these expectations and the missing typed-style import.

An initial parallel browser check raced the build's cleanup and reported a
missing `@mun-ui/execution` entry. It was rerun after the build finished and all
five browser checks passed. Browser tests require installed build artifacts.
The URL-driven `tests/web-browser.test.mjs` skipped without its optional server;
the self-hosted language/input/layout suites above actually ran.

The native host suite validates `.mun` Views, 1,000 sidebar items, async foreign
calls, state updates, stable textarea nodes, focus/Unicode selection, a
210,000-character document, synthetic composition, Canvas and SVG, Retina scale
factor 2, structured invalid-grant/path errors and real Tauri permission denials.
It blocks new windows/remote navigation and captures runtime/CSP errors. The
release test starts a real `.app` executable using `sandbox-exec` with network
access denied and no Node/Vite dependency; scripts/styles load from
`tauri://localhost`. The test-only report command exists only in a temporary app.

Manual computer-use validation of the actual release bundle confirmed launch,
reactive updates, the macOS folder picker, reading a disposable local document,
multiline Unicode paste, undo/redo, saving, and window closing. The saved file's
bytes were checked on disk. Only disposable test documents were edited.

## Observed performance

A measured WKWebView smoke run, with 1,000 rows and 210,000 characters:

| Observation | Development | Release |
| --- | ---: | ---: |
| Document navigation to first settled two-frame render | 79 ms | 103 ms |
| Mount through two animation frames | 17 ms | 86 ms |
| Replace entire long document and settle two frames | 84 ms | 83 ms |
| Navigation through completed assertions | 362 ms | 381 ms |

Release process spawn through test completion and exit was about 1.08 seconds.
The debug Rust host RSS snapshot was 140,800 KiB (about 137.5 MiB); this **excludes
separate WebKit processes** and is not total application memory. These are single
smoke-run observations on this machine, with a warmed toolchain and concurrent
work. Two-frame intervals include scheduling time. They are neither startup
benchmarks nor hardware keystroke latency measurements. No performance guarantee
or cross-platform comparison is claimed.

## Remaining verification and limitations

- **Actual Korean IME composition is not verified.** The native textarea retains
  Unicode and synthetic composition, but automated key synthesis produced Latin
  input rather than exercising the OS Korean input method. A manual Korean-input
  session is still required: compose syllables, commit with Enter, edit in the
  middle, change selection, and check undo/redo and save/reopen.
- Windows/Linux were not executed. Their Tauri backends and dependency diagnostics
  are implemented; platform builds, dialogs and packaging need platform CI.
- Developer ID signing, notarization, Gatekeeper distribution, minimum-version
  macOS, screen readers and a full IME matrix remain unverified.
- Grants are session-only. Native filesystem watching, clipboard IPC, native menu
  APIs, keyboard shortcut registration, drag/drop and notifications are future
  work. Existing browser clipboard/edit-menu behavior is available.
- Typed foreign-module checking is still incomplete. There is no rich Markdown
  editor, collaboration layer, vault indexing or downstream application here.
- `.mun` development reloads can lose drafts. The fixture's dirty guard covers
  document/folder switching and ordinary window close, not process termination,
  system shutdown or development reloads.
- Atomic saves preserve permission bits but replace file identity and do not
  promise extended-attribute preservation or transactional exclusion of external
  writers. UTF-8 files are limited to 8 MiB; directory listing to 10,000 entries.

## Run the framework fixture

```sh
cd ~/Code/Mun
pnpm install
pnpm build
pnpm --dir examples/desktop install
node bin/mun.mjs dev --project examples/desktop
node bin/mun.mjs package --project examples/desktop
```

Bundle: `examples/desktop/src-tauri/target/release/bundle/macos/Mün Notes.app`.
For a new app, use `node bin/mun.mjs create /tmp/MyApp --target desktop --local`,
then `cd /tmp/MyApp && pnpm dev` or `pnpm package`.
