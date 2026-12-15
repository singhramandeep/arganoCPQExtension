# Argano Oracle CPQ BML Extension

Language support for Oracle CPQ BML (BigMachines Language) in VS Code and Cursor: highlighting, completion, hover, diagnostics, quick fixes, library metadata, offline AI knowledge, and per-customer CPQ environments with validate, save, and deploy. Everything runs locally — the extension talks only to the Oracle CPQ sites you configure.

## High-Level Features

- **BML Language Support**: Syntax highlighting, snippets, formatting, hover documentation, go-to-definition, inlay hints, rename, and static diagnostics with quick fixes (including string-builder refactors, `//bml-ignore`, and `.bmlrules.json`).
- **Customer Environments & Explorer**: Manage multiple customers and `non-prod`/`prod` CPQ environments with OS-secured passwords, guided **Step 1–6** setup, and an Activity Bar Explorer for Util libraries, Commerce libraries, Data Tables, Commerce Attributes (grouped by usage type and data type with Menu items and Date Modified sorting), and read-only **BML Topics**.
- **Metadata Editor & Panel**: Automatic side-by-side Metadata panel and `-meta.json` form editor with Save/Update, Raw JSON toggle, attribute/library dropdowns, and AI summaries from `library-directory.md` with **Copy to Description**.
- **Validate, Save & Deploy**: Server-side validation (including automatic validation on non-prod `.bml` changes), clean pass/fail output summaries, status-bar buttons, keyboard shortcuts (`Ctrl+Alt+V` / `Ctrl+Alt+S` / `Ctrl+Alt+D`, `Cmd` on macOS), and production safety checks.
- **Offline AI Knowledge & Library Directory**: Bundled BML rules, ~190 built-in function catalog, 35 topic guides, `common-variables.md`, and per-environment `library-directory.md` with concise AI summaries so AI assistants reuse existing libraries and validate with a configurable retry cap.
- **Install & Update Onboarding**: Welcome page on fresh install and **What's New** release notes on every upgrade.

## Quick Install

1. Download `argano-oracle-cpq-bml-<version>.vsix` from the [Releases](https://github.com/singhramandeep/arganoCPQExtension/releases) page or your extension owner (requires VS Code 1.91+).
2. Run **Extensions: Install from VSIX...** in VS Code or Cursor, or from a terminal:
   ```text
   code --install-extension argano-oracle-cpq-bml-<version>.vsix --force
   ```
3. Run **Developer: Reload Window**.

## Detailed Documentation

For full setup instructions, feature walkthroughs, commands, keyboard shortcuts, settings, and troubleshooting:

- Open the bundled **[User Guide](resources/guide/user-guide.md)** (or run **BML: Open User Guide** from the Command Palette).
- See **[CHANGELOG.md](CHANGELOG.md)** for release notes and **[DEVELOPMENT.md](DEVELOPMENT.md)** for contributor build/test instructions.
