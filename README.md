# Argano Oracle CPQ BML Extension

Language support for Oracle CPQ BML (BigMachines Language) in VS Code and Cursor. Everything runs locally; there is no hosted service. The extension talks only to the Oracle CPQ sites you configure.

## User guide

Install steps for a new PC, moving and upgrading, every feature, a copy-paste test workspace and troubleshooting are in the bundled user guide.

Open it from the Command Palette (`Ctrl+Shift+P`): **BML: Open User Guide**.

## What it does

### Editing

- Syntax highlighting, snippets, completion, hover and signature help, including `util.` / `commerce.` library scripts, commerce attributes and data tables.
- Data table hover shows the columns, indexes, cached row count, when the data was fetched (stale after 7 days) and which scripts use the table. `Ctrl+Click` a table name in `bmql("...")` to open it in `dataTables.json`.
- Attribute hover shows header or line scope, the process, which scripts use it, and an **Add to mainDocAttributes** / **Add to subDocAttributes** link when the script's `-meta.json` does not declare it yet.
- Diagnostics: syntax, undefined or unassigned variables, unknown functions, wrong argument counts, unresolved library calls, unknown data table columns, unindexed `bmql` filters and more.
- Silence a diagnostic on one line with `//bml-ignore <rule>`, or turn rules off or change their severity in a `.bmlrules.json` at the workspace or environment root (the nearest file wins). Both apply to the Pre-Publish Check too.
- A line ending in `//VERIFY_VARIABLE` turns an unknown variable into a dimmed "needs verification" note. **BML: Mark Variable as Verified** removes the tag.
- Go to definition, references, rename, quick fixes and a formatter.
- **BML: Convert to stringbuilder** and **BML: Convert all string concatenations to stringbuilder** rewrite string `+` concatenation into `stringbuilder` / `sbappend` / `sbtostring`.
- **BML: Comment All print Statements** comments out `print` calls in the file or the whole workspace.

### Libraries and metadata

- **BML: New Library** creates a util or commerce library folder with its script and `-meta.json`.
- **BML: Move to CPQ Library** moves a loose `.bml` file into the right util or commerce library folder of an environment.
- **BML: Generate Metadata File** (quick fix) and **BML: Regenerate Metadata File** create and refresh `-meta.json`. New library calls and attributes are added on save.
- The **Metadata panel** shows a library script's `-meta.json` as a form beside the script and follows whichever script is active. Turn this off with `argano.bml.showMetadataBeside`. After you close the panel, **BML: Edit Metadata** (or its editor-title button) opens it again.
  - Changes are saved as you make them.
  - Add Header attributes, Line attributes and libraries from dropdowns filled from `attributes.json` and the library folders, or type a name. `_document_number` is never added to the header.
  - Entries the code uses are marked **used in code** and can't be removed.
  - Opening a `-meta.json` file shows the same form; **Reopen Editor With...** gives the raw JSON.

### Oracle CPQ environments

- **BML: Get Started** walks through the next missing setup step: add an environment, download its code, fetch attributes. The same prompt appears once per session when a `.bml` file is opened before setup is done; it never blocks editing.

- **BML: Manage Customer Environments** stores customers and environments (`dev` / `qa` / `prod`), with passwords in the OS keychain and a red PROD badge. Its buttons run:
  - **Download code**: downloads every BML library from CPQ and marks the files clean.
  - **Fetch attributes**: saves the commerce attributes of each process to `metadata/<process>/attributes.json`.
  - **Fetch data tables**: saves data table columns, keys and indexes to `metadata/dataTables.json`.
  - **Analyze code**: writes `metadata/<process>/common-variables.md`, the attributes your scripts use most.
- The **Argano CPQ** Explorer in the activity bar lists customers, environments, util and commerce libraries and data tables. Clicking a data table opens **BML: Open Data Table**, with its schema and an on-demand row count.

### Validate, save and deploy

These commands are in the **BML** submenu when you right-click a `.bml` file, and Validate, Save and Deploy are also in the editor title bar.

- **BML: Validate on CPQ Server** (`Ctrl+Alt+V`) checks the script on the server and shows errors on the right lines in **Problems**.
- **BML: Save to CPQ Server** and **BML: Deploy to CPQ Server** upload the script. `prod` is blocked unless `argano.bml.publish.allowProd` is on.
- **BML: Pre-Publish Check** looks for unvalidated changes, `print` statements, `//VERIFY_VARIABLE` tags, `bmql()` inside loops and high complexity.
- **BML: Validate All Modified Files** validates every modified or failed file in the workspace.
- **Terminal > Run Task > BML** offers Validate and Pre-publish check as tasks (`{ "type": "bml", "action": "validate" }` in `tasks.json`).
- Files and tabs show a badge: green `✓` validated, amber `●` modified, red `✗` failed.

### Reference and AI assistants

- **BML: Search Docs** and **BML: Insert Example** browse the bundled function reference and topic guides.
- Offline AI assistant knowledge for VS Code, Cursor and Antigravity:
  - **VS Code**: bundles `chatInstructions` and local read-only BML lookup tools (`#bmlFunction`, `#bmlDocs`).
  - **Cursor / Antigravity**: syncs a single user-level skill/rule on startup that points to the extension's bundled docs. Run **BML: Sync AI Rules** after an upgrade if the assistant still follows old rules.
  - Assistants are told to take commerce attribute names from `common-variables.md` and `attributes.json` rather than copying other scripts.
  - Nothing is written to your workspace and nothing is sent to the internet.

## Quick install

Get `argano-oracle-cpq-bml-<version>.vsix` from the extension owner, then install it in each editor you use. VS Code and Cursor keep separate extension lists.

```text
code --install-extension argano-oracle-cpq-bml-<version>.vsix --force
cursor --install-extension argano-oracle-cpq-bml-<version>.vsix --force
```

Reload the window afterwards. Requires VS Code 1.91 or newer.

If your settings map `*.bml` to another language in `files.associations` (a common Cursor setup is `"*.bml": "javascript"`), the extension does not run on those files. It shows a warning on startup with a **Remove it** button.

Source and build notes are in `DEVELOPMENT.md` in the source repository.
