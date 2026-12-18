# Argano Oracle CPQ BML Extension

Language support for Oracle CPQ BML (BigMachines Language) in VS Code and Cursor: highlighting, completion, hover, diagnostics, quick fixes, library metadata, offline AI knowledge, and per-customer CPQ environments with validate, save, and deploy. The extension talks to the Oracle CPQ sites you configure (over `https://`). Library summaries can use a VS Code language model (Copilot, Claude or another provider), but only after you choose the model or allow it in `argano.bml.ai.librarySummaries`; otherwise no code leaves your machine.

## Features

- **Editing**: syntax highlighting, snippets, completion, hover, signature help, inlay hints, go to definition, workspace symbol search (`Ctrl+T` across every environment), rename, formatting, diagnostics, and quick fixes (`//bml-ignore` and `.bmlrules.json` included).
- **Commerce attributes and return strings**: completion and hover for header and line attributes. Warnings when a `"1~"` or `"<n>~"` return string writes the wrong scope, names an unknown attribute, or overwrites an earlier write. Keywords and local variables are colored separately.
- **Customers and Explorer**: `non-prod` and `prod` environments with OS-secured passwords, Author Name setting, guided setup, and an Activity Bar tree for Util libraries, Commerce libraries, Data Tables (undeployed/missing-index/unused indicators, detail tab with script usage links, BMQL hover popovers, CSV/Excel export, and `.md`/`.pdf` Data Tables Report), Commerce Attributes, and BML topics.
- **Metadata**: a side-by-side Metadata panel and a `-meta.json` form, with attribute and library lists.
- **Validate, save, and deploy**: server validation (including automatic validation after you save a non-prod file), save, and deploy that runs the BML unit tests. Shortcuts: `Ctrl+Alt+V`, `Ctrl+Alt+S`, `Ctrl+Alt+D` (`Cmd` on macOS). Production writes stay off unless you allow them.
- **Script review**: **BML: Review Script** (`Ctrl+Alt+R`, the **Review** status-bar button, or right-click) has an AI model review the open script for best practices, readability, ambiguity, unnecessary checks and maintainability. You get positives, negatives with severity and impact, a rewrite with the reasons it is better, a size comparison and a CPQ server compile check. Show diff and Apply are manual, and the last review is saved per environment.
- **AI assistants**: bundled BML rules, the function catalog, and topic guides. VS Code has the BML Developer agent and lookup tools. Claude Code gets the same tools after **BML: Set Up Claude Code**. A library script is sent to a model only after you pick one, or when `argano.bml.ai.librarySummaries` is `always`. The same holds for **Review Script** and `argano.bml.ai.scriptReview`.
- **Onboarding**: a welcome page on a fresh install and **What's New** on every upgrade.

Screenshots and how to use each feature are in the user guide under [Features](resources/guide/user-guide.md#features).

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
