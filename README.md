# Argano Oracle CPQ BML Extension

Language support for Oracle CPQ BML (BigMachines Language) in VS Code and Cursor: highlighting, completion, hover, diagnostics, quick fixes, library metadata, offline AI knowledge, and per-customer CPQ environments with validate, save, and deploy. The extension talks to the Oracle CPQ sites you configure (over `https://`). AI features can use a VS Code language model (Copilot, Claude or another provider) or Claude Code. Library summaries and Script review send code to a model only after you choose the model, or when you allow it in `argano.bml.ai.librarySummaries` or `argano.bml.ai.scriptReview`; otherwise no code leaves your machine.

## Features

- **Editing**: syntax highlighting, snippets, completion, hover, signature help, inlay hints, go to definition, workspace symbol search (`Ctrl+T` across every environment), rename of local variables and parameters (a parameter's `-meta.json` declaration changes too), highlights of every use of a variable, **Select All Occurrences of Variable** (multiple cursors), formatting, diagnostics, and quick fixes (**Ignore this warning** adds `//bml-ignore` to the line, and `.bmlrules.json` sets rules for a folder), plus right-click **BML** submenu actions on `.bml` files in both the Explorer and editor (**Comment All print Statements**, **Comment Out Unused Variables**, **Convert all string concatenations to stringbuilder**, **Regenerate Code**, and more), and `Ctrl+N` (`Cmd+N` on macOS) in a `.bml` editor or the Argano CPQ Explorer to create a new library (prompting for variable name, library display name, and description).
- **Commerce attributes, BMQL, and return strings**: completion and hover for header, line and system attributes, under the names BML uses. Autosuggest works inside strings: typing `"` in `get(record, "...")` inside a `for record in rcrd` loop lists all columns from the `bmql("SELECT ...")` clause, and typing `~` in a return string suggests Header attributes after `1~` and Line attributes after a line document number (comma or `+` concatenation). Diagnostics catch `get()` calls for unselected BMQL columns, duplicate fetches/SELECT columns, unused SELECT columns, and return strings that write the wrong scope or overwrite an earlier write. Keywords and local variables are colored separately.
- **Customers and Explorer**: `non-prod` and `prod` environments for both **Standalone CPQ** (Basic auth, `/rest/v19/...`) and **Fusion CPQ** (OAuth 2.0 `client_credentials` Bearer auth, `/cpq/rest/v19/...`) with OS-secured passwords and client secrets, Author Name setting, guided setup, and an Activity Bar tree for Util libraries, Commerce libraries (clicking a script always opens the Metadata panel beside it; each open script can show its error/warning count beside the process name so counts stay visible when you select another file), Data Tables (undeployed/missing-index/unused indicators, detail tab with script usage links, BMQL hover popovers, CSV and compact `.xlsx` export, and `.md` / Argano-branded structured `.pdf` Data Tables Report), Commerce Attributes, BML topics, and a **Problems in Current File** view that lists only the active `.bml` file's problems. Right-click the Util libraries or Commerce libraries group to start a **New Library** in that environment. In **BML: Manage Customer Environments**, the setup steps run in order, and **Step 3: Fetch system attributes** is mandatory: run it once in every environment, including ones that are already set up, before fetching attributes or running Analyze Code. Each Step 1–7 button shows when it last succeeded (`Never`, or `Last: <date/time> (<relative>) · took <duration>`); while a server-backed step runs, the **Argano BML** Output channel logs each CPQ call as `METHOD <url>` and `← <status> in <duration>` (never passwords or tokens).
- **Metadata**: a side-by-side Metadata panel and a `-meta.json` form, with attribute and library lists. Attributes in the wrong list, or without the `_transaction` prefix, get a warning and are corrected on save.
- **Validate, save, and deploy**: server validation (including automatic validation after you save a non-prod file, toggleable via `argano.bml.autoValidateOnChange`), save, and deploy that runs the BML unit tests. Shortcuts: `Ctrl+Alt+V`, `Ctrl+Alt+S`, `Ctrl+Alt+D` (`Cmd` on macOS). Production writes stay off unless you allow them.
- **Script review**: **BML: Review Script** (`Ctrl+Alt+R`, the **Review** status-bar button, or right-click) runs in two steps. The findings (summary, positives, negatives with severity and impact) appear first and are saved at once; the rewrite, the size comparison and the CPQ server compile check then run in the background. You can cancel the rewrite or retry it later without losing the findings. Show diff and Apply are manual and never save, and the last review is kept per environment.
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
