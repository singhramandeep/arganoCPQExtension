# Argano Oracle CPQ BML Extension

Language support for Oracle CPQ BML (BigMachines Language) in VS Code and Cursor: highlighting, completion, hover, diagnostics, quick fixes, library metadata, offline AI knowledge, and per-customer CPQ environments with validate, save, and deploy. The extension talks to the Oracle CPQ sites you configure (over `https://`). Library summaries can use a VS Code language model (Copilot, Claude or another provider), but only after you choose the model or allow it in `argano.bml.ai.librarySummaries`; otherwise no code leaves your machine.

## High-Level Features

- **BML Language Support**: Syntax highlighting, snippets, formatting, hover documentation, go-to-definition, inlay hints, rename, and static diagnostics with quick fixes (including string-builder refactors, `//bml-ignore`, and `.bmlrules.json`).
- **Customer Environments & Explorer**: Manage multiple customers and `non-prod`/`prod` CPQ environments with OS-secured passwords, guided **Step 1–6** setup, and an Activity Bar Explorer for Util libraries, Commerce libraries, Data Tables, Commerce Attributes (grouped by usage type and data type with Menu items and Date Modified sorting), and read-only **BML Topics**.
- **Metadata Editor & Panel**: Automatic side-by-side Metadata panel and `-meta.json` form editor with Save/Update, Raw JSON toggle, attribute/library dropdowns, and AI summaries from `library-directory.md` with **Copy to Description**.
- **Validate, Save & Deploy**: Server-side validation (including automatic validation on non-prod `.bml` changes), clean pass/fail output summaries, status-bar buttons, keyboard shortcuts (`Ctrl+Alt+V` / `Ctrl+Alt+S` / `Ctrl+Alt+D`, `Cmd` on macOS), and production safety checks.
- **Offline AI Knowledge & Library Directory**: Bundled BML rules, ~190 built-in function catalog, 35 topic guides, `common-variables.md`, and per-environment `library-directory.md` with concise AI summaries so AI assistants reuse existing libraries and validate with a configurable retry cap.
- **Install & Update Onboarding**: Welcome page on fresh install and **What's New** release notes on every upgrade.

## Screenshots

**AI-assisted BML generation, metadata, and validation:** describe what you need in Chat to generate a Commerce library and its `-meta.json`, inspect it in the side-by-side Metadata panel, and validate it directly against CPQ.

![AI chat generating a BML commerce library with side-by-side Metadata panel and CPQ validation output](resources/guide/images/ai-chat-generate.png)

**Explorer:** customers, environments, Util and Commerce libraries, and Data Tables in the Argano CPQ activity bar.

![Argano CPQ Explorer with Util Libraries, Commerce Libraries and Data Tables](resources/guide/images/explorer.png)

**Completion:** `util.` lists the Util libraries of the same environment.

![Completion list of util libraries after typing util.](resources/guide/images/completion.png)

**Hover:** the signature and summary of a library call, taken from its metadata.

![Hover showing util.helper(p: String): String](resources/guide/images/hover.png)

**Diagnostics:** unresolved library calls and other problems in the Problems panel.

![Problems panel reporting a missing util script](resources/guide/images/diagnostics.png)

**Commerce attribute hover:** a header attribute with its process, label, usage and a link to add it to the script's metadata.

![Hover on netPrice_t with an Add to mainDocAttributes link](resources/guide/images/attribute-hover.png)

**Return strings:** warnings (never errors) for a `"1~<attr>~"` or `"<n>~<attr>~"` write that goes to the wrong scope (a line attribute after `1~`, or a header attribute after a line number), names an attribute that is not in `attributes.json` or the script's metadata, or is overwritten by a later write in the same flow. Attribute names inside return strings get the same hover as attributes in code. Keywords (`if`, `else`, `return`, ...) and local variables are colored separately; hovering a keyword shows a one-line description, and a local variable shows as `(local variable)`.

**Pre-Publish Check:** errors and warnings for a script in the Argano BML output channel before you deploy.

![Pre-Publish Check output listing an error and two warnings](resources/guide/images/pre-publish-check.png)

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
