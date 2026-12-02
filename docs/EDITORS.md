# Editor integrations

Mün ships a small stdio Language Server Protocol server. It shares the
compiler's diagnostics, formatting, semantic completion, and hover data, so the
same server can be used from Vim, Neovim, Zed, Helix, or another LSP client.

Install project-local editor configuration from a Mün project:

```bash
npx mun editor install --editor all
```

The command writes `.mun/editors/` snippets for Vim, Neovim, Zed, and Helix,
and merges Mün file associations and the extension recommendation into
`.vscode/`. Pass `--global` to write the corresponding user configuration
locations instead. Vim's generated snippet activates when `vim-lsp` is
installed; Neovim uses the built-in `vim.lsp.start` API.

The server can also be run directly by any LSP client:

```bash
mun lsp --stdio
```

The generic server command is `mun lsp --stdio`. It serves `.mun` documents;
other files (including `.vue` and `.mun.ts`) are ignored. Implemented requests:
diagnostics, completion, hover, signature help, definition, references,
document highlight, rename, formatting, quick fixes, document and workspace
symbols, semantic tokens, folding and selection ranges, with incremental
document updates.

The server indexes the `.mun` files of the nearest project root: a directory
with `mun.toml` (native) or `package.json` (web and desktop). Definition,
references, rename and workspace symbols therefore cover closed files. While
typing, diagnostics are republished after a short idle delay; in a `mun.toml`
project an edit also refreshes the other open files of that compilation unit.

## VS Code

Build a local installable VSIX without a global `vsce` dependency:

```bash
pnpm vscode:package
code --install-extension dist/mun-language-support-<version>.vsix
```

Or export to a specific path with `mun editor export vscode ./mun.vsix`.
The extension provides Mün/HTML syntax highlighting, diagnostics, formatting,
completion, hover, signature help, definition, rename, and semantic tokens.
