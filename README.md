# Argano Oracle CPQ BML Extension

Language support for Oracle CPQ BML (BigMachines Language) in VS Code and Cursor: highlighting, completion, hover, diagnostics, quick fixes, library metadata, and per-customer CPQ environments with validate, save and deploy. Everything runs locally. There is no hosted service, and the extension talks only to the Oracle CPQ sites you configure.

- [Install](#install)
- [Set up your workspace](#set-up-your-workspace)
- [Write BML](#write-bml)
- [Commerce attributes and data tables](#commerce-attributes-and-data-tables)
- [Libraries and metadata](#libraries-and-metadata)
- [Validate, save and deploy](#validate-save-and-deploy)
- [Reference and AI assistants](#reference-and-ai-assistants)
- [Settings](#settings)
- [More help](#more-help)

## Install

Get `argano-oracle-cpq-bml-<version>.vsix` from the extension owner or the [Releases](https://github.com/singhramandeep/arganoCPQExtension/releases) page. VS Code needs version 1.91 or newer. VS Code and Cursor keep separate extension lists, so install it in each editor you use.

**From the editor:** press `Ctrl+Shift+P`, run **Extensions: Install from VSIX...** and pick the file.

![Command Palette showing Extensions: Install from VSIX](resources/guide/images/install-from-vsix.png)

**From a terminal:**

```text
code --install-extension argano-oracle-cpq-bml-<version>.vsix --force
cursor --install-extension argano-oracle-cpq-bml-<version>.vsix --force
```

Reload the window afterwards (**Developer: Reload Window**). The editor does not update this extension by itself, so repeat the same steps to upgrade. Settings, customers and passwords are kept.

To check it works, open a `.bml` file: the status bar shows the language **BML**, and typing `BML:` in the Command Palette lists the commands.

![BML commands in the Command Palette](resources/guide/images/command-palette.png)

If your settings map `*.bml` to another language in `files.associations` (a common Cursor setup is `"*.bml": "javascript"`), the extension does not run on those files. It shows a warning on startup with a **Remove it** button.

## Set up your workspace

Open the folder that holds all your customers. Inside it, use one folder per customer and one per environment:

```text
<workspace>
  <customer>/<environment>/
    developerTools/bmlLibrary/<name>/<name>.bml                       util libraries
    developerTools/bmlLibrary/<name>/<name>-meta.json                 their metadata
    commerceAndDocuments/processDefinition/<process>/transaction/libraries/<name>/<name>.bml
    metadata/<process>/attributes.json                                commerce attributes
    metadata/dataTables.json                                          data table schemas
```

The file name must match its folder. Library calls such as `util.helper(...)` resolve only inside the same customer and environment.

### Add customers and environments

1. Run **BML: Manage Customer Environments**.
2. Add a customer, then its environments: name, type (`non-prod` or `prod`), CPQ URL, user name and password. Passwords go to the operating system's secure storage, never to `settings.json`.
3. Use **Create workspace folder** to create `<customer>/<environment>/` with a `.bmlenv.json` marker.

![Manage Customer Environments page](resources/guide/images/environments.png)

The buttons on this page fetch what the extension needs from CPQ:

| Button | What it does |
| --- | --- |
| **Download code** | Downloads every BML library of the environment into its folder and marks the files clean. |
| **Fetch attributes** | Saves each commerce process's header and line attributes to `metadata/<process>/attributes.json`. |
| **Fetch data tables** | Saves data table columns, keys and indexes to `metadata/dataTables.json`. |
| **Analyze code** | Writes `metadata/<process>/common-variables.md`, the attributes your scripts use most. |

The status bar shows the customer and environment of the open file. A `prod` environment gets a red badge.

![Status bar showing Acme / PROD in red](resources/guide/images/status-bar-prod.png)

**BML: Get Started** walks you through the next missing step: add an environment, download its code, fetch attributes. The same prompt appears once per session when you open a `.bml` file before setup is done. It never blocks editing, and scratch `.bml` files work without any setup.

![Get Started prompt offering to download an environment's code](resources/guide/images/get-started.png)

The **Argano CPQ** icon in the activity bar opens an Explorer of customers, environments, util libraries, commerce libraries and data tables. Clicking a data table opens **BML: Open Data Table**, with its schema and an on-demand row count.

![Argano CPQ Explorer in the activity bar](resources/guide/images/explorer.png)

## Write BML

Everything here works on any `.bml` file, with or without CPQ setup.

### Completion, hover and signature help

- Type to get built-in functions, keywords, local variables, snippets, and library scripts after `util.` or `commerce.`.

  ![Completion list after util.](resources/guide/images/completion.png)

- Hover a function or library call for its signature and description.

  ![Hover on util.helper](resources/guide/images/hover.png)

- Type `(` after a function, or press `Ctrl+Shift+Space`, to see its parameters.

  ![Signature help for replace](resources/guide/images/signature-help.png)

- Grey parameter names appear before each argument of a library call, for example `util.helper(p: "a")`.

  ![Parameter name hint p: shown before the argument of util.helper](resources/guide/images/inlay-hints.png)

- `F12` on a `util.<name>` call opens that script. `Shift+F12` lists references and `F2` renames a local variable. `Shift+Alt+F` formats the file. To format on save, set `"[bml]": { "editor.formatOnSave": true }`.

### Diagnostics and quick fixes

Problems show as squiggles and in the Problems panel (`Ctrl+Shift+M`). The checks cover syntax, undefined or unassigned variables, unknown functions, wrong argument counts, unresolved library calls, unreachable code, unused variables, leftover `print` statements, undocumented syntax (`&&`, `||`, `!=`, `else if`, `while`), and more.

![Problems panel showing an unresolved library call](resources/guide/images/diagnostics.png)

Press `Ctrl+.` (`Cmd+.` on macOS) on a problem for quick fixes: generate the metadata file, add a library to `libraryFunctions`, add an attribute to the attribute lists, add a variable as a parameter.

![Quick fix menu](resources/guide/images/quick-fix.png)

**Stringbuilder.** A string `+` inside a loop is flagged, and the quick fix rewrites it into `stringbuilder` / `sbappend` / `sbtostring`. **BML: Convert to stringbuilder** does the selected concatenation, and **BML: Convert all string concatenations to stringbuilder** does the whole file. Both are in the **BML** submenu when you right-click.

![Quick fix converting a string concatenation in a loop to stringbuilder()](resources/guide/images/string-concat-fix.png)

**Print statements.** **BML: Comment All print Statements** comments out `print` calls in the file or the whole workspace, and each one also has a quick fix.

![Quick fix to comment out a print statement](resources/guide/images/print-quick-fix.png)

### Silence a warning

End a line with `//bml-ignore <rule>` to hide that rule on that line only. The rule name is the code shown in the Problems panel. List several rules with commas.

![A line ending in //bml-ignore undefined-variable shows no warning, the line above does](resources/guide/images/bml-ignore.png)

To turn a rule off or change its severity for a whole folder, add a `.bmlrules.json` at the workspace or environment root; the nearest file wins:

```json
{ "rules": { "print-statement": "off", "unused-variable": "warning" } }
```

Values are `off`, `error`, `warning`, `information` or `hint`, and the editor completes the rule names. Both mechanisms also apply to **BML: Pre-Publish Check**.

### Code from AI assistants

A line ending in `//VERIFY_VARIABLE` turns an unknown variable into a dimmed "needs verification" note instead of an error. After checking the name, run **BML: Mark Variable as Verified** (quick fix, or the right-click **BML** submenu) to remove the tag. **BML: Pre-Publish Check** fails while any tag remains.

## Commerce attributes and data tables

These features use the files you fetched in [Add customers and environments](#add-customers-and-environments).

### Commerce attributes

In a commerce script, typing part of a name from `attributes.json` offers it with its type and label. A **Header attribute** is read by bare name and a **Line attribute** as `line.<name>`.

![Completion list offering netPrice_t as a Header attribute](resources/guide/images/attribute-completion.png)

Hover an attribute to see whether it is a header or line attribute, its process, label, type, usage, default and description, and the scripts that use it.

![Hover on netPrice_t showing its label, usage, default and description](resources/guide/images/attribute-hover.png)

When the script has a `-meta.json`, an attribute that is not listed in its attribute lists is flagged, and the quick fix (or the **Add to mainDocAttributes** / **Add to subDocAttributes** link in the hover) adds it.

![Problems panel warning for netPrice_t not declared in mainDocAttributes](resources/guide/images/undeclared-attribute.png)

![Quick fix to add netPrice_t to mainDocAttributes](resources/guide/images/attribute-quick-fix.png)

### Data tables in bmql

Inside a static `bmql("...")` query:

- After `FROM `, completion offers real table names. After `SELECT `, `WHERE ` or `ORDER BY `, it offers the table's columns with **Key** and **Indexed** badges.
- Hover a table name to see its state, columns, keys and indexes, the cached row count, when the data was fetched (marked stale after 7 days), the scripts that query it, and a warning for `WHERE` filters on columns that are neither indexed nor keys.
- Unknown tables and columns are reported as warnings.
- `Ctrl+Click` a table name to open its entry in `dataTables.json`.

![Hover on a data table showing columns, indexes, row count and an unindexed WHERE warning](resources/guide/images/data-table-hover.png)

## Libraries and metadata

Each library script is a folder holding `<name>.bml` and `<name>-meta.json`. The metadata file lists the display name, description, return type, parameters, called libraries and attributes.

- **BML: New Library** creates a util or commerce library folder with its script and `-meta.json`.

  ![New Library prompt](resources/guide/images/new-library.png)

- **BML: Move to CPQ Library** moves a loose `.bml` file into the right util or commerce library folder of an environment.
- **BML: Generate Metadata File** (a quick fix on a script that has none) and **BML: Regenerate Metadata File** (right-click **BML** submenu) create and refresh `-meta.json`. Regenerate keeps your name, description, return type and parameter types.
- On save, library calls and system attributes the script uses are added to its metadata. Nothing is ever removed. Turn this off with `argano.bml.syncMetadataOnSave`.

### The Metadata panel

When a library script becomes the active editor, its `-meta.json` opens as a form beside it. One panel follows whichever script is active, and it never takes the cursor.

![Metadata panel beside a commerce script](resources/guide/images/metadata-panel.png)

- **Saved as you go.** There is no Save button. Each change writes only the field you changed.
- **Header attributes, Line attributes and libraries** are lists with **Add** and **Remove**. Click the add box to search the names from `attributes.json` or from the environment's library folders (util libraries, plus the process's commerce libraries for a commerce script), or type any name. If `attributes.json` has not been fetched, the form tells you how to fetch it.
- **Used in code.** Entries the script uses are tagged and cannot be removed, so the file never disagrees with the code. The tag follows your unsaved typing.
- **Checks when adding.** The form refuses a name that `attributes.json` lists only on the other level, such as a line attribute added to the header. `_document_number` is never added to the header.
- **System attributes** (commerce) and **Attributes** (util) are read from the code and are not editable.
- A script with no metadata file shows a **Generate metadata file** button instead.

![Metadata panel for a util script with a used library](resources/guide/images/metadata-editor.png)

Closing the panel stops it opening by itself until you run **BML: Edit Metadata** or click its button in the editor title bar. Turn the automatic opening off with `argano.bml.showMetadataBeside`. Opening any `-meta.json` file shows the same form; **Reopen Editor With...** gives the raw JSON, and an invalid file offers **Open as JSON**.

## Validate, save and deploy

These commands are in the **BML** submenu when you right-click a `.bml` file. Validate, Save and Deploy are also buttons in the editor title bar.

![Editor title bar of a .bml file with the server buttons](resources/guide/images/editor-title-buttons.png)

| Command | What it does |
| --- | --- |
| **BML: Validate on CPQ Server** (`Ctrl+Alt+V`) | Sends the script, including unsaved edits, to the server and shows errors on the right lines in **Problems**. |
| **BML: Save to CPQ Server** | Uploads the script and its metadata without deploying. |
| **BML: Deploy to CPQ Server** | Uploads and deploys. Always asks for confirmation. |
| **BML: Validate All Modified Files** | Validates every modified or failed file in the workspace. |
| **BML: Pre-Publish Check** | Audits modified files for unvalidated changes, `print` statements, `//VERIFY_VARIABLE` tags, `bmql()` inside loops, loop string concatenation, unresolved libraries and high complexity. |

`prod` environments are blocked for Save and Deploy unless `argano.bml.publish.allowProd` is on. If a file is modified or failed validation, Save asks whether to validate first.

![Argano BML output listing pre-publish errors and warnings](resources/guide/images/pre-publish-check.png)

Files and tabs show a badge: green `✓` validated, amber `●` modified, red `✗` failed. **Terminal > Run Task > BML** offers Validate and Pre-publish check as tasks (`{ "type": "bml", "action": "validate" }` in `tasks.json`).

## Reference and AI assistants

**BML: Search Docs** searches the bundled function and topic reference. **BML: Insert Example** lists real BML examples and inserts one at the cursor.

![Insert Example list](resources/guide/images/insert-example.png)

Offline AI assistant knowledge for VS Code, Cursor and Antigravity is built in:

- **VS Code** gets bundled `chatInstructions` and local read-only BML lookup tools (`#bmlFunction`, `#bmlDocs`).
- **Cursor and Antigravity** get one user-level skill or rule, synced on startup, that points to the extension's bundled docs. Run **BML: Sync AI Rules** after an upgrade if the assistant still follows old rules.
- Assistants are told to take commerce attribute names from `common-variables.md` and `attributes.json` instead of copying other scripts.
- Nothing is written to your workspace and nothing is sent to the internet.

## Settings

Open **Settings > Extensions > Argano BML**, or search `argano.bml`.

![Argano BML settings](resources/guide/images/settings.png)

| Setting | Default | What it does |
| --- | --- | --- |
| `argano.bml.customers` | empty | Customers and environments. Edit with **BML: Manage Customer Environments**. Synced by Settings Sync; passwords never are. |
| `argano.bml.syncMetadataOnSave` | on | On save, adds the libraries and system attributes a script uses to its metadata. |
| `argano.bml.showMetadataBeside` | on | Opens the Metadata panel beside a library script when it becomes active. |
| `argano.bml.publish.allowProd` | off | Allows Save and Deploy on `prod` environments, with a confirmation each time. |
| `argano.bml.diagnostics.*` | on | Turn individual checks on or off, such as `commerceUndefinedAttributes`, `bmqlSchema` and the `standards.*` hints. |

## More help

- **User guide:** install steps for a new PC, moving and upgrading, every feature, a copy-paste test workspace and troubleshooting. Open it with **BML: Open User Guide**, or read [resources/guide/user-guide.md](resources/guide/user-guide.md).
- **Release notes:** [CHANGELOG.md](CHANGELOG.md).
- **Source and build notes:** [DEVELOPMENT.md](DEVELOPMENT.md).
