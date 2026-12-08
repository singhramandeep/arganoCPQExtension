# Argano Oracle CPQ BML Extension

Language support for Oracle CPQ BML (BigMachines Language) in VS Code. Everything runs locally; there is no hosted service.

## User guide

Install steps for a new PC, moving and upgrading, every feature, a copy-paste test workspace and troubleshooting are in the bundled user guide.

Open it from the Command Palette (`Ctrl+Shift+P`): **BML: Open User Guide**.

## What it does

- Syntax highlighting, snippets, completion, hover and signature help, including `util.` / `commerce.` library scripts.
- Diagnostics: syntax, undefined variables, unknown functions, wrong argument counts, unresolved library calls and more.
- Go to definition, references, rename, quick fixes and a formatter.
- Metadata (`-meta.json`): generate, edit in a form, sync on save.
- Customer environments with secure password storage and a red PROD badge.
- Offline AI assistant knowledge for VS Code, Cursor and Antigravity:
  - **VS Code**: bundles `chatInstructions` and local read-only BML lookup tools (`#bmlFunction`, `#bmlDocs`).
  - **Cursor / Antigravity**: auto-syncs a single user-level skill/rule on startup pointing to the extension's bundled docs.
  - Zero workspace files and zero internet use.

## Quick install

Get `argano-oracle-cpq-bml-<version>.vsix` from the extension owner, then:

```text
code --install-extension argano-oracle-cpq-bml-<version>.vsix
```

Reload the VS Code window afterwards. Requires VS Code 1.91 or newer.

Source and build notes are in `DEVELOPMENT.md` in the source repository.
