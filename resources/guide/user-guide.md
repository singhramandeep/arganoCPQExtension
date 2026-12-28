# Argano Oracle CPQ BML Extension - User Guide

Editor support for Oracle CPQ BML scripts in VS Code: syntax checking, completion, hover help, quick fixes, formatting, library metadata, AI-assisted script review, and per-customer environments. Local editing runs entirely on your PC; server features talk only to the Oracle CPQ environments you configure (over HTTPS), and AI features send script code to a model only when you choose to (`argano.bml.ai.librarySummaries`, `argano.bml.ai.scriptReview`).

Open this guide any time with **BML: Open User Guide** (`Ctrl+Shift+P`, then type the name).

- [Requirements](#requirements)
- [Install on a new PC](#install-on-a-new-pc)
- [Moving to a new PC](#moving-to-a-new-pc)
- [Upgrade to a new version](#upgrade-to-a-new-version)
- [Set up your workspace](#set-up-your-workspace)
- [Features](#features)
- [Test the features](#test-the-features)
- [Settings](#settings)
- [Troubleshooting](#troubleshooting)

## Requirements

| Needed | Notes |
| --- | --- |
| VS Code **1.91 or newer** | Check with **Help > About**. Download from https://code.visualstudio.com if you need it. |
| The `.vsix` file | `argano-oracle-cpq-bml-<version>.vsix`. Get it from the extension owner. |
| Windows, macOS or Linux | Steps below are for Windows; macOS and Linux differences are noted. |

You do **not** need Node.js, Git, an Oracle CPQ login or an internet connection. VS Code runs the extension's language server with its own built-in Node.

## Install on a new PC

1. **Install VS Code** (user or system installer). Keep the *Add to PATH* option ticked; it makes the `code` command available.
2. **Copy the `.vsix` file** to the PC, for example to `C:\Temp\`.
3. **Install it**, using either way:

   **A. From VS Code (no command line)**

   1. Press `Ctrl+Shift+P`, type `Install from VSIX` and choose **Extensions: Install from VSIX...**.

      ![Command Palette showing Extensions: Install from VSIX](images/install-from-vsix.png)

   2. Pick the `.vsix` file. Wait for "Completed installing extension".

   Or open the Extensions view (`Ctrl+Shift+X`), click the `...` menu at its top right and choose **Install from VSIX...**.

   **B. From a terminal**

   ```powershell
   code --install-extension C:\Temp\argano-oracle-cpq-bml-0.1.0.vsix
   ```

   Use the real file name. macOS and Linux use the same command with a path such as `~/Downloads/argano-oracle-cpq-bml-0.1.0.vsix`. On macOS, if `code` is not found, run **Shell Command: Install 'code' command in PATH** from the Command Palette first.

4. **Reload VS Code**: `Ctrl+Shift+P`, then **Developer: Reload Window** (or close and reopen VS Code).
5. **Check it works**:
   - Extensions view: **Argano Oracle CPQ BML Extension** is listed with the version you installed.
   - Terminal: `code --list-extensions --show-versions` lists `argano.argano-oracle-cpq-bml@<version>`.
   - Open any `.bml` file; the status bar (bottom right) shows the language **BML**.
   - `Ctrl+Shift+P`, type `BML:`: the extension's commands appear.

   ![BML commands in the Command Palette](images/command-palette.png)

   Some commands (Open Metadata Panel, Insert Example) only appear while a `.bml` file is open. Commands that act on one file (Validate, Pre-Publish Check, Save, Deploy, Move to CPQ Library, Generate / Update Metadata and the stringbuilder conversions) are in the **BML** submenu when you right-click a `.bml` file in the Explorer or editor. Commands started from **Manage Customer Environments** buttons, the Explorer tree or a quick fix are not listed in the palette.

6. Continue with [Set up your workspace](#set-up-your-workspace) and run the [smoke tests](#test-the-features).

## Moving to a new PC

Install the extension as described above, then bring your configuration across:

| What | Moves automatically? | What to do |
| --- | --- | --- |
| The extension | **No.** It is installed from a file, not the Marketplace, so Settings Sync does not install it. | Install the `.vsix` again. |
| Customers, environment names, URLs and user names (`argano.bml.customers`) | **Yes**, if you turned on Settings Sync (**Manage > Backup and Sync Settings**) and signed in with the same account. | Check **BML: Manage Customer Environments** after sync. |
| **Passwords** | **No. Passwords do not sync.** They live in the operating system's secure storage on each PC. | Re-enter each password in **BML: Manage Customer Environments** (leave the field empty to keep the current one). |
| Your script folders (`<customer>/<environment>/...`) | **No.** | Copy the folders from the old PC, or re-create them with **Create workspace folder** and download the scripts again. |
| Other settings such as format on save | Yes, with Settings Sync. | None. |

Without Settings Sync, re-add the customers and environments yourself in **BML: Manage Customer Environments**.

## Upgrade to a new version

VS Code does **not** update this extension by itself. To upgrade:

1. Get the new `.vsix` from the extension owner.
2. Close any open `.bml` files if you like (not required).
3. Install it over the old version, using the same steps as a first install. From a terminal:

   ```powershell
   code --install-extension C:\Temp\argano-oracle-cpq-bml-<new-version>.vsix --force
   ```

   `--force` also lets you reinstall the same version or go back to an older one.
4. Run **Developer: Reload Window**. The new version only takes effect after the reload.
5. Confirm with `code --list-extensions --show-versions`, or in the Extensions view.
6. After every upgrade, open BML: Manage Customer Environments and run Step 1: Download Code to Step 8: Analyze Code again for each environment, so the metadata files are created again. Optional steps only when you use them. Step 1 keeps your changes: a script that also changed on CPQ waits for your decision.

Your settings, customers and stored passwords are kept across upgrades.

**Roll back:** install the older `.vsix` the same way with `--force`. If VS Code refuses, remove the extension first and install again:

```powershell
code --uninstall-extension argano.argano-oracle-cpq-bml
```

## Set up your workspace

Open the folder that holds all your customers in VS Code (**File > Open Folder**). Inside it, use one folder per customer and one per environment:

```text
<workspace>
  <customer>/<environment>/
    developerTools/bmlLibrary/<name>/<name>.bml          util scripts (util.<name>)
    developerTools/bmlLibrary/<name>/<name>-meta.json    their metadata
    commerceAndDocuments/processDefinition/<process>/transaction/libraries/<name>/<name>.bml
```

- The file name must match its folder (`helper/helper.bml`). Otherwise the extension treats the file as "outside the library layout" and checks it less strictly.
- Library calls (`util.helper(...)`) are resolved **only within the same customer and environment**, never across them.
- A `.bmlenv.json` file in an environment folder also marks it as a root (**Create workspace folder** writes it for you).

**Add your customers:** run **BML: Manage Customer Environments**, add a customer, then add an environment (name, type `non-prod` or `prod`, URL, user name, password) and select **Save connection**. Tick its commerce processes, select **Apply**, check the document names and select **Save processes**. Then run the setup steps in order.

**Only the ticked commerce processes are used.** CPQ always sends the code of every process, but **Download code** saves only the ticked ones. If folders of other processes are already on disk (code, `metadata/<process>/` or `bml-developer-docs/<process>/`), it names them after the download and asks before it deletes them. They go to the Recycle Bin, with any undeployed changes and **User Descriptions** in them. Until then they are ignored: a script opened from such a folder shows one warning, gets no completion or checks, and cannot be validated, saved or deployed. An environment whose processes were never saved uses all of them.

![Manage Customer Environments page](images/environments.png)

When the open script belongs to a known customer and environment, the status bar shows it. Without an open script it says **Argano CPQ**. Click it to open **BML: Manage Customer Environments**. It is hidden in a project without BML files when no customer is set up. A **prod** environment gets a **red** badge as a warning:

![Status bar showing Acme / PROD (PROD) in red](images/status-bar-prod.png)

## Features

| Feature | How to use it |
| --- | --- |
| **Syntax highlighting and checks** | Automatic for `.bml` files. Problems show as squiggles and in the Problems panel (`Ctrl+Shift+M`). |
| **Problems in Current File** | The **Problems in Current File** view in the Argano CPQ sidebar lists only the problems of the active `.bml` file, in line order, with the count in the title. Click a problem to go to it. The built-in Problems panel still lists every file. |
| **Diagnostics** | Syntax errors, undocumented syntax (`&&`, `||`, `!=`, `else if`, `while`), unknown functions, wrong argument counts, deprecated functions, undefined variables, unresolved or undeclared `util.` libraries, undeclared commerce attributes, return-string scope/overwrite warnings, BMQL schema and unindexed `WHERE` warnings, `bmql()` inside loops, string concatenation in loops or repeated appends (`string-concat-in-loop`, `string-concat-append`), duplicate declarations (`duplicate-declaration`), missing `return`, unreachable code, unused variables, leftover `print`, debug text collected in a string builder (`debug-text-collected`), a direct loop over a JSON array (`json-array-loop`), an attribute marked as wrong in the Attributes panel (`wrong-attribute`). |
| **Completion** | Type to get built-in functions, keywords, local variables, and library scripts after `util.` or `commerce.`. Typing `"` in `get(record, "...")` inside a `for record in rcrd` loop lists the columns of that loop's `bmql("SELECT ...")`, and typing `~` in a return string lists the commerce attributes for its scope. Attributes come in the order of the Attributes panel, after your local variables; Wrong attributes are left out. |
| **Hover** | Hover a function or library call for its signature and description. A built-in function also shows its parameters, main rules, up to three examples, a **Check this** note where Oracle's documentation may be wrong, and an **Open full documentation** link. Hover a problem to see its message and the quick fixes. Hover a local variable, a loop variable or a parameter to see what it is, or a name that is not found to see what to do next (see [Commerce attribute completion and hover](#commerce-attribute-completion-and-hover) and [Variable hover](#variable-hover)). Hover a commerce attribute for a **Header attribute** or **Line attribute** badge with its process, label, type, usage, default, description, whether it is required, when it was last modified, its menu options and the matching `_t` or `_l` attribute, the scripts that use it, a note when a header and a line attribute share the name, and an **Add to mainDocAttributes** / **Add to subDocAttributes** link when the script's `-meta.json` does not declare it yet. Hover a data table name in `bmql("...")` for its columns (the first 25) with type, key and index flags, the indexed columns or a "no index" hint (a key column does not count as an index), the number of records when it was last counted, when the data was fetched (marked **Stale** with a **Fetch Data Tables** link after 7 days), the scripts that query it, and any WHERE columns that are not indexed. Hover a column for its type, flags and order; a column that does not exist in the table is flagged. |
| **Signature help** | Type `(` after a function, or `Ctrl+Shift+Space`, to see its parameters. |
| **Inlay hints** | Parameter names appear in grey before each argument of a util. / commerce. call and of built-in functions, for example util.helper(p: "a"). Hints are hidden when the argument already has the parameter's name. |
| **Go to definition, references, rename** | `F12`, `Shift+F12` and `F2` on local variables and parameters. Renaming a parameter also renames its declaration in the `-meta.json`. `F12` on `util.<name>` opens that script. Clicking a variable highlights every use of it in the file. |
| **Find a library, attribute or data table by name** | `Ctrl+T` (VS Code's **Go to Symbol in Workspace**). Lists libraries, commerce attributes and data tables from every environment, each labelled `Customer / Environment`. The active file's environment comes first; at most 200 results. |
| **Quick fixes** | `Ctrl+.` on a problem (`Cmd+.` on macOS). Offers: generate the metadata file, add a library to `libraryFunctions`, add an attribute to the attribute lists, add a variable as a parameter, remove the first of two duplicate declarations or give the second one its own name when that is certain to be safe, and **Ignore this warning** (adds `//bml-ignore <rule>` to that line only). |
| **Formatting** | `Shift+Alt+F` (`Shift+Option+F` on macOS). To format on every save, set `"[bml]": { "editor.formatOnSave": true }`. |
| **Metadata** | **BML: Generate / Update Metadata** creates the `-meta.json` of a script that has none, and otherwise updates it from the `.bml` code and `attributes.json` while keeping your `name`, `description` and parameter types; `returnType` follows the code when its type is certain. Start it from a right-click on a script in the Argano CPQ Explorer, the right-click **BML** submenu, the Command Palette, or the button in the Metadata panel, which first saves what you are typing. A `-meta.json` that cannot be read is not overwritten. Shortcuts for the earlier commands **BML: Generate Metadata File** and **BML: Regenerate Metadata File** still work and do the same. The **Metadata panel** always opens when you click a library script in the Argano CPQ Explorer. For other activations (File Explorer, tabs, Go to Definition, New Library), it opens when `argano.bml.showMetadataBeside` is on. It follows whichever library script is active and closes when that script's `.bml` tab closes. Closing the panel yourself stops auto-follow until you run **BML: Open Metadata Panel**, click its editor-title button, or open a script from the Argano CPQ Explorer again. Opening any `-meta.json` file shows the same form (use **Reopen Editor With... > Text Editor** for the raw JSON; an invalid file offers **Open as JSON**). Every change in the form is saved at once. Add Header attributes, Line attributes, System attributes and libraries from dropdowns (filled from `attributes.json`, `system-attributes.json` and the library folders), or type a name; the form refuses a name that belongs in another list (Header, Line or System) or that needs the `_transaction` prefix, and never adds `_document_number` or `_parent_doc_number` to the header. Entries the code uses are marked **used in code** and cannot be removed. A util library has only System attributes and libraries. A script without metadata shows a **Generate metadata file** button. On save, the return type is updated when the code makes it certain, library calls and system attributes the script uses are added to the metadata automatically, and an attribute in the wrong list or without its `_transaction` prefix is corrected. Entries the code no longer uses are kept. |
| **BML: New Library** | One page for a new Util or Commerce library: kind, environment, commerce process, library name, description, variable name (suggested from the library name) and author. The script starts with the standard header and a `Log:` line. Tick **Update the description with AI before the first save or deploy** to let an AI model write the description then: you choose the model and accept or refuse its text. Shortcut: `Ctrl+N` (`Cmd+N` on macOS) in a `.bml` editor, in the lists of the Argano CPQ side bar and in every page of the extension. |
| **BML: Select All Occurrences of Variable** | Selects every use of the local variable or parameter under the cursor, as multiple cursors. |
| **BML: Insert Example** | Pick from real BML examples and insert one at the cursor. |
| **BML: Search Docs** | Search the bundled BML function and topic reference. |
| **BML: Manage Customer Environments** | Customers, environments (Standalone or Fusion CPQ), secure passwords/client secrets, PROD badge. The band at the top is blue for a test environment and red for production. Pick an environment from the dropdown there (it shows when each was last updated) or add one. Save the connection, tick the commerce processes loaded from CPQ, select **Apply**, check the main document and sub-document names, and save. The setup steps then appear one at a time, in order, in three groups: **Code**, **Attributes and Data**, and **Analysis**. A step marked **(optional)** can run at any time. Saved settings are shown as text until you select **Edit**. Saving a changed setting starts the steps again from Step 1; downloaded files stay. The commerce processes come from `GET /rest/v19/migrationResources` (category `COMMERCE`) and the document names from `GET /rest/v19/commerceProcesses/<process>/documents`; if the list cannot be loaded, **Add commerce process** lets you type one while you edit. Loading the list also finds the **REST version** of the site: `v19` first, then `v18` to `v14`, then `v20` to `v24`. The page shows it, and says when it is not confirmed yet; **Refresh list** tests it again. Each finished step shows when it last succeeded and how long it took. Server calls log `METHOD <url>` and `← status in duration` to the **Argano BML** Output channel while they run. **Run All Steps** shows a list of the steps, runs the ticked ones in order and asks everything before the first one. One step runs at a time. |
| **BML: Download Environment Code** | Fetches the `adminMeta` zip from Oracle CPQ (`GET <url>/rest/v19/adminMeta`) using Basic Auth, unzips it into `<workspace>/<customer>/<environment>/`, and writes `.bmlenv.json`. It then builds `metadata/library-directory.md`. When some libraries need a new summary, it first asks which AI model may read them (any VS Code language model: Copilot, Claude or another provider), or **Use static summaries** to send nothing (see `argano.bml.ai.librarySummaries`). Scripts you changed are never replaced without your decision: see **BML: Resolve Conflicts with CPQ**. Downloading never starts server validations. Run it from **Step 1: Download Code** in **BML: Manage Customer Environments**. |
| **BML: Fetch System Attributes** | Fetches the environment's system attributes (`GET /rest/v19/commerceProcessSetups/systemAttributes`) and saves them as `<workspace>/<customer>/<environment>/metadata/system-attributes.json`, and as `system-attributes.md` with usage counts and the **User Descriptions** from the Attributes panel. Only these attributes go in `systemAttributes`. This step is mandatory: fetching attributes, attribute details and Analyze Code need it. Run it from **Step 3: Fetch System Attributes** in **BML: Manage Customer Environments**, or from the **System** node in the Argano CPQ Explorer. |
| **BML: Fetch Commerce Attributes** | Fetches all paginated transaction and transactionLine attributes for every commerce process selected for the environment, parses only `label`, `description`, `userDefault`, `variableName`, `type`, `usageType`, `dateModified`, and `required` (when CPQ sends it), and saves one combined JSON file per process at `<workspace>/<customer>/<environment>/metadata/<process>/attributes.json`. This replaces the file and its menu options, so run **Fetch Commerce Attribute Details** again after it. Run it from **Step 4: Fetch Commerce Attributes** in **BML: Manage Customer Environments**. |
| **BML: Fetch Commerce Attribute Details** | Fetches menu items for every `Menu` attribute in each process's `attributes.json` and saves them back into the same metadata file. The options show in the attribute's hover, which links to this command when they were never fetched. Run it from **Step 5: Fetch Commerce Attribute Details** in **BML: Manage Customer Environments**. |
| **BML: Get Configuration Attributes** | Optional, Step 6. Lists your product families with tick boxes, then reads the attributes and array sets of each chosen family, its product lines and its models, and saves them in `metadata/configuration-attributes.json` of the environment. Your choice of families is remembered. Suggestions, hovers and name checks in configuration scripts use this file. |
| **BML: Open Configuration Attributes** | Click a product below **Configuration Attributes** in the Argano CPQ Explorer. One page for each environment shows what a script of that product can use: label, variable name, type, required, status and number of uses, by level and array set. **Show Options** reads the options of one menu from CPQ. |
| **BML: Open Attributes Panel** | Click **Commerce Attributes**, one of its processes or **System** in the Argano CPQ Explorer (the arrow still opens the row), or right-click it. Shows the attributes in a table where you write a **User Description**, put rows in your own order with **To top**, **Up** and **Down**, and mark an attribute as **WRONG**. Each change is saved at once in `metadata/<process>/attribute-notes.json` (`metadata/attribute-notes.json` for the system attributes) and in the Markdown file made from it. **Copy from another environment** fills what is still empty here. |
| **BML: Toggle Commerce Attributes Sort** | Inline button on the **Commerce Attributes** node in the Argano CPQ Explorer that switches attribute sorting between A–Z and **Date Modified** (newest first). |
| **BML: Open Metadata UI** | Editor-title button on a raw `-meta.json` text editor that switches back to the Metadata UI form (the form saves each change at once and has an **Open as JSON** button). |
| **BML: Open BML Topic** | Opens a bundled BML topic guide from the **BML Topics** sidebar view as a read-only Markdown preview. |
| **BML: Fetch Data Tables Metadata** | Fetches all CPQ data tables (`GET /rest/v19/datatables`) and each table's columns including `type`, `key`, and `index` flags (`GET /rest/v19/datatables/{tableName}/fields`), and the number of records of each table (`GET /rest/v19/adminCustom{TableName}?limit=1&totalResults=true`; it never reads the records), and saves them to `<workspace>/<customer>/<environment>/metadata/dataTables.json`. When one count fails, the earlier number stays. Powers `bmql()` autocomplete, hover, and schema validation for scripts in that environment only. `Ctrl+Click` a table name inside `bmql("...")` to open its entry in `dataTables.json`. Run it from **Step 6: Fetch Data Tables** in **BML: Manage Customer Environments** or the **Not fetched** item under **Data Tables** in the Explorer; the Explorer refreshes when it finishes. |
| **BML: Open Data Table** | Opens a webview for one data table from the **Explorer** tree (missing-index warnings first, then schema stats, undeployed changes, columns with keys and indexes, and the scripts that use the table with their queries. **Download CSV** and **Download Excel** export via `/rest/v19/datatables/actions/export`, and **Reanalyze table** reads the columns, indexes and number of records from CPQ again and checks the scripts). When CPQ cannot be reached, it still checks the scripts and names the parts that are old. Opening the page does not call CPQ. Usually started by clicking a table under **Data Tables**. |
| **BML: Generate Data Tables Report** | Generates `metadata/data-tables-report.md` and `metadata/data-tables-report.pdf` for an environment with a summary, a **Fix first** section (large tables with a missing index), the used, unused, not certain and missing indexes of each table with the free index places (5 per table), missing indexes by number of queries with script links and BMQL statements, unused tables, undeployed tables, date generated, and `argano.bml.authorName`. Available from the inline button on the **Data Tables** Explorer node or the Command Palette. |
| **BML: Move to CPQ Library** | Detects whether a loose `.bml` file uses commerce attributes from `metadata/<process>/attributes.json` (Commerce library under `transaction`) or not (Util library), asks for the commerce process when several are selected, moves the `.bml` (and `-meta.json`, generating one if missing), with the standard header when the script has none, into the target CPQ environment's library folder, and opens it ready for validation and baselining. Available in the right-click **BML** submenu and as a CodeLens at the top of loose `.bml` files. |
| **BML: Show Legend** | Information button in the title of the **Explorer** view. Opens a page that explains every script colour and mark (`N`, `M`, `V`, `S`, `!`, `✓`, `?`), the four index colours and the icons of data tables, all in words too. |
| **BML: Refresh Argano BML Explorer** | Refresh button in the title of the **Explorer** view on the **Argano CPQ** activity bar (Customers → Environments → BML / Data Tables / Commerce Attributes / Metadata Files). When no customers are configured, that view offers **Manage Customer Environments**. |
| **BML: Open Inbuilt Function Documentation** | Used when you click **Inbuilt Functions**, one of its folders or a function in the Argano CPQ Explorer, or **Open full documentation** in a hover. All pages open in one read-only tab: the folders with a line on what each contains, the functions of one folder with their syntax, or everything about one function. |
| **BML: Copy Variable Name** | Right-click a script or a commerce attribute in the Argano CPQ Explorer. A script copies its bare name, without `util.` or `commerce.`; an attribute copies the name that works in BML code, with the main document prefix where it needs one. |
| **BML: Copy Name** | Right-click a data table, an index or a missing index in the Argano CPQ Explorer to copy its name as CPQ spells it, for a `bmql()` query. |
| **BML: Reveal in File Explorer** | Right-click a script in the Argano CPQ Explorer to show its files in Windows File Explorer (Finder on macOS). |
| **BML: Open Script from Explorer** | Used when you click a Util or Commerce library script in the Argano CPQ Explorer: opens the `.bml` without replacing other tabs and always shows the **Metadata panel** beside it. |
| **BML: Analyze Code** | Scans the downloaded `.bml` scripts and `-meta.json` files of the selected commerce processes, matches used header and line variables against `attributes.json`, generates one `metadata/<process>/common-variables.md` per process (it counts only that process's own scripts) in the order of the Attributes panel, with its User Descriptions and without Wrong attributes, updates the usage counts in `metadata/system-attributes.md`, updates `metadata/library-directory.md`, and saves BMQL table usage and missing-index data to `metadata/data-table-usage.json`. Run it from **Step 8: Analyze Code** in **BML: Manage Customer Environments**. |
| **BML: Validate on CPQ Server** | Zips the current `.bml` file (including unsaved edits) and its sibling `-meta.json` and posts them to Oracle CPQ (`POST <url>/rest/v19/adminMeta/actions/validate`). Shows pass/fail, opens the **Argano BML** output log on failure, and surfaces line-numbered errors in **Problems**. Available in the right-click **BML** submenu, the editor title bar, and with `Ctrl+Alt+V`. |
| **BML: Save to CPQ Server** | Saves the `.bml` file and its `-meta.json` first if they have unsaved edits (so the server gets exactly what is on disk and in git), then zips them and posts them to Oracle CPQ (`POST <url>/rest/v19/adminMeta/actions/forceSave`, the same as `cpq-toolkit push --no-test`). Saves without deploying. Just before sending, it checks whether somebody changed the script on CPQ since you fetched it. If so, nothing is sent and the script waits for **BML: Resolve Conflicts with CPQ**. A Util library is read alone when possible, else the full download is read, which also updates the scripts you did not change. If the check fails, you are asked before anything is sent. The version that is replaced on CPQ is stored for 90 days. After the save of a Util library, it is read back, and you get a warning when CPQ has other code than you sent. Shows the result the same way as Validate. Requests that get no answer stop after 10 minutes (zip uploads and downloads) or 60 seconds (attribute and data table pages) with a clear message. Blocked on `prod` environments unless `argano.bml.publish.allowProd` is on. If the file is modified, failed validation, or was never validated, you are asked to **Validate First** or **Continue Anyway**. Available in the editor title bar, the right-click **BML** submenu, and with `Ctrl+Alt+S` (`Cmd+Alt+S` on macOS). |
| **BML: Deploy to CPQ Server** | Same as Save, with the same check of CPQ first, but posts to `POST <url>/rest/v19/adminMeta/actions/deploy` (the same as `cpq-toolkit push -d`): the server validates and saves the script, runs the BML unit tests (BMLT), and deploys only if they pass. A failing unit test stops the deploy and shows as a failure. Asks for confirmation on every environment, and on `prod` only when `argano.bml.publish.allowProd` is on. Available in the editor title bar, the right-click **BML** submenu, and with `Ctrl+Alt+D` (`Cmd+Alt+D` on macOS). |
| **BML: Open on CPQ Server** | Opens the library's own page on the CPQ server in your browser, where you may have to log in. Right-click a script in the Argano CPQ Explorer, or use the right-click **BML** submenu of a `.bml` file or editor, or the Command Palette. The same link is at the top of the **Metadata panel**, with a **Copy link** button. It is only a link, built from the environment's URL and platform: the extension does not call CPQ. It works for scripts that were downloaded from CPQ, or saved or deployed to it, from this computer. |
| **BML: Get Latest from CPQ** | Gets the version of one Util library, its script and Meta file, that CPQ has now. Right-click the library in the Argano CPQ Explorer, use the button at the top of its **Metadata panel**, or run it from the Command Palette while the script is open. Your changes, also those not saved in the editor, are kept when CPQ has nothing new. When both changed, it opens a comparison and asks: **Keep Mine** or **Use CPQ's**. When the library is no longer on CPQ, the local files stay until you decide. Other libraries are not touched, and an AI summary is written again only when this library was different. It also works for production, because it only reads. Util libraries only; it downloads the site's code to read this one library, so it takes about as long as **Step 1: Download Code**. |
| **BML: Get All Code (WIP)** | Optional. Gets every script of a site with CPQ's BML Global Search (`GET /rest/v19/bml/scripts`), including scripts of rules and configuration, and scripts of commerce processes that are not ticked. Select **Run step 2** in **BML: Manage Customer Environments**; no other step waits for it. The scripts appear under **BML > Global BML Workspace > All Code [WIP]**: **Commerce** has the libraries of each process and a folder for each group of rules, **Configuration** has the groups of rules at their product family, product line or model, and **BML Utility** has the Util libraries. Each script shows its number of lines and each folder its number of scripts. **All Code** shows how many scripts CPQ found; when some are not shown, its tooltip says why. Scripts of commerce processes that are not ticked are on disk but not shown. A **Script type** that the extension does not know gets its own folder with a warning sign. On disk they are in `<workspace>/<customer>/<environment>/all-code/`, in the folders CPQ gives them. The file `all-code-paths.txt` there lists every different location as CPQ sent it. A second script with the same location gets `(duplicate)` in its name, and scripts that CPQ reports as "Function with id … not found" are left out. When you run it again, it asks first and then replaces the whole folder. **Validate**, **Save** and **Deploy** do not work on these files, **Analyze Code** does not count them, and unknown variables and attributes are not reported in them. Libraries you downloaded appear here a second time. **BML: Compare Libraries** shows whether the download has all of them; the setting `argano.bml.globalWorkspace.hideLibraries` then hides them. A script without any space in its code is not found. It also works for production, because it only reads. |
| **BML: Compare Libraries** | Right-click **All Code [WIP]** in the Explorer. Explains why the number of Util or Commerce libraries differs between the download and **All Code**. It pairs them by the name in CPQ, because the download uses variable names and All Code does not. The page counts each library once and lists by name what is **Only in All Code**, **Only on this computer**, has **Different code**, is **Not certain** (several libraries with one name), or is the same. **Open** opens a library and selects its row; **Compare** shows both versions side by side. It reads only files on your computer. |
| **BML: Open Downloaded Library** | Right-click a script of **All Code [WIP]** that is marked **in Util Libraries** or **in Commerce**. Opens the downloaded library, which you can edit, and selects its row. |
| **BML: Resolve Conflicts with CPQ** | For scripts that changed on this computer and on CPQ, or that CPQ no longer has. Opens CPQ's version beside yours, then asks. **Keep Mine** keeps your file; to combine both, copy what you need into your side first. **Use CPQ's** replaces your file. A script that CPQ deleted offers **Keep Mine** or **Delete**. Without an answer the script keeps waiting, and it cannot be saved or deployed. Right-click the script or the environment in the Explorer, or use the Command Palette. |
| **BML: Compare with Last Fetched** | Right-click a changed script. Shows your changes beside the version last fetched from CPQ. Does not call CPQ. |
| **BML: Revert to Last Fetched** | Right-click a changed script, or use the button in the Metadata panel. Puts back the script and Meta file that were last fetched, after a question. Does not call CPQ. A script that was never fetched does not have it. |
| **BML: Revert All Changes...** | Right-click an environment or a group of libraries, and tick the scripts to revert. Scripts with a conflict are not in the list. |
| **BML: Restore My Version** | Brings back a script as it was before a revert, a delete or **Use CPQ's** replaced it. Versions are stored for 30 days, in VS Code's storage and not in your workspace. The version you have now is stored too. |
| **BML: Restore CPQ's Earlier Version** | Puts back, in your file, the version that CPQ had before a Save or Deploy from this computer replaced it. Versions are stored for 90 days, in VS Code's storage. CPQ does not change until you save the script there. |
| **BML: Delete Modifications** | Right-click a copy in the Open Workspace. Moves your copy to the Recycle Bin, after a question when you edited it. All Code does not change. For a script that you created there, the command is **BML: Delete**. |
| **BML: Compare Selected Scripts** | Hold **Ctrl** or **Shift** and click two to ten scripts in the Argano CPQ Explorer, then right-click one of them. Two scripts open side by side. With more, the one that you right-click is the base and each of the others is compared with it, all in one tab. A message names the scripts with the same code as the base. The scripts can be downloaded libraries, scripts of All Code, copies in the Open Workspace and search results, also of different environments. While several rows are selected, the menu has only this command and **Export as Zip**. |
| **BML: Compare Scripts** | Right-click the folder of a rule with several scripts of one type. Compares the scripts of the folder with **Script 1**. When there are more than ten, you choose which ones. |
| **BML: Edit Rule in Open Workspace** | Right-click the folder of a rule in **All Code [WIP]**. Copies every script of the rule, with its conditions and actions, to the Open Workspace and opens the first. Copies that you have already do not change. |
| **BML: Export as Zip...** | Right-click one script, several selected scripts, or a folder of scripts, for example **All Code [WIP]**, **BML Search** or a commerce process. You choose where the zip is saved. Its folders are those of the Explorer, with long rule names shortened, and the files keep their full names. It has only `.bml` files. The zip holds customer code, and the extension does not keep AI assistants from reading it. |
| **BML: Delete Environment Folder** | Right-click an environment in the Explorer. Moves its folder to the Recycle Bin, after a question that says how many scripts are not deployed and how many copies are in the Open Workspace. The settings, the password and the CPQ server do not change. |
| **BML: Delete Environment** | Right-click an environment in the Explorer. Deletes its settings and its password, and moves its folder to the Recycle Bin. You can keep the files. The settings and the password cannot be restored. Nothing changes on the CPQ server. |
| **BML: Delete Customer** | Right-click a customer in the Explorer. Does the same for all environments of the customer. Also for a customer without environments. |
| **BML: Open Argano Explorer** | Shows the Argano CPQ Explorer. |
| **BML: Show All Files** / **BML: Hide Internal Files** | The File Explorer hides the files that the extension keeps for itself: `-meta.json` files, All Code, `.bmlenv.json`, the CPQ versions beside copies in the Open Workspace, and saved reviews. **BML: Show All Files** shows them in this workspace, and **BML: Hide Internal Files** hides them again. Hidden files are also left out of VS Code's own search and Quick Open; **BML Search** still finds the scripts of All Code. |
| **Script details** (panel) | Opens on the right with a script of **All Code**, a result of **BML Search** or a copy in the **Open Workspace**. It shows the category (Commerce, Configuration or Util), the process or product, the level of a configuration rule (all products, product family, product line or model), the **Script type**, the path in CPQ and the dates the script was added and modified. For Commerce and Util scripts it also lists the header, line and system attributes and the libraries in the code. Buttons: **Copy BML**, **Edit in Open Workspace** (or **Open in Open Workspace** when there is a copy, or **Open Downloaded Library** when the normal download has the library), **Review Code** and **Developer Document**. When the rule of the script has more scripts, **Edit in Open Workspace** asks whether to copy **This script only** or the **Whole rule**, with its conditions and actions. Copies that you have already never change. When you copied only a part of the rule, **Copy Rest of Rule** adds the others. For a search result the other scripts come from All Code, so they can be older; without All Code only the one script is copied. In the Open Workspace, **Change Type** gives the script another type: that changes its checks and its place in the Explorer, never the file. Without dates or a process, run **Get All Code** again. |
| **BML: New Script in Open Workspace** | The **+** button on the **Open Workspace** row. Choose the Script type, the commerce process or product, and a name. The script starts with the return statement that its type needs, where that is certain, and its row says **not in CPQ**. Run **Get All Code** first, because the names of the processes and products come from it. For a library, use **BML: New Library**. |
| **Rule folders** (Explorer) | In **All Code** and the **Open Workspace** every rule has a folder with its name and a scales icon, below its type, for example **Access Rule > Hide Address**. When the rule has scripts of more than one Script type, each type has a folder, the condition first: **Access Rule Condition**, then **Access Rule Action**. Otherwise the type is in grey beside the rule. Several scripts of one type are called by their last return statement, for example `return boardNumberArray`, with **Script 1**, **Script 2** and so on in grey. A script without a return shows only its number. Point at one to see its full file name and its first lines. CPQ sends only the name of a rule, so two rules with the same name, type and process or product share a folder. The files on disk stay where they are. |
| **Open Workspace** (Explorer) | Your copies of scripts, under **BML > Global BML Workspace**, in `<workspace>/<customer>/<environment>/open-workspace/`. **Get All Code** never changes them. A Commerce or Util copy gets a metadata file, which you can change in the panel. **Names from CPQ** lists names that the CPQ version uses and that are in no attribute list: they are not reported. For a name you type later, the quick fix adds it to the metadata. In configuration copies, names are not checked. A warning says when a condition does not return a Boolean, or when a commerce constraint or validation action does not return a Dictionary of String Dictionaries. A script of an unknown type is checked for syntax only. **Show Changes** compares the copy with its CPQ version, **Reset to CPQ Version** puts that version back, and **Write Description with AI** saves a description in the metadata file. The row says **changed** when you changed the copy, and **changed in CPQ** when **Get All Code** brought another version. A copy cannot be validated, saved or deployed: use **Copy BML** and paste the code into CPQ. |
| **BML Search** (Explorer) | Finds scripts on the CPQ server by the text in them. Click **BML Search** under **BML > Global BML Workspace** and fill in **Contains all of** or **Contains any of**, one keyword per line; **Does not contain** leaves scripts out. **Name contains all of**, **Name contains any of** and **Name does not contain** look at the name of the script, without looking at capital letters. For a configuration rule the name starts with its type, so `CONFIG` with **Name does not contain** `recommend` leaves out every Recommendation Rule. When you enter only names, every script is fetched from CPQ first, which takes longer. **Enter** searches and **Shift+Enter** adds a line. **Match case**, **Whole word** and **Ignore comments** make the search stricter. The oldest scripts come first; tick **Newest first** for the opposite. A table shows one row per script with its category, process or product, level, number of lines and number of occurrences. Point at the lines to see code, comment and blank lines, and those of your own version when it differs; point at the occurrences to see them per keyword. Click a column name to sort, and filter by area, process or product, level, Rule group, Script type, date, or scripts that differ on this computer. Filters do not call CPQ. **Preview** shows the lines around the keywords below the row, with a button to open the script; pointing at a result in the Argano CPQ Explorer shows them too. Every script starts ticked: use **Select All**, **Deselect All** and the boxes, then **Show Selected Results**. Up to 200 scripts are shown at once, with the keywords in colour, and **Ctrl+F** finds a text on the page. The level is the document (Transaction or Transaction Line) for library functions and the product level for configuration; for rules and actions the page says **Level not given by CPQ**. Results of commerce processes that are not ticked are hidden, and the page says how many. Each result is a row under **BML Search** and a block of code on the page, with a **Copy BML** button. Click a row to open the script, read-only, with its details on the right. Each result also says whether the script is on this computer: your copy in the Open Workspace, else your downloaded library, else the file of All Code. When the code is the same there is one **Open** button. When it differs, the page and the Explorer show both versions, and **Compare** puts them side by side. Opening the version on this computer also selects its row in the Explorer; from a row, right-click it and choose **BML: Open the Version on This Computer**. Tick **Also search this computer** to find text that only your own files have; those results come last and say **Only on this computer**. The choice is remembered for each environment. **Edit in Open Workspace** makes a copy that you can change. Only the last search of each environment is kept, until you reload VS Code, and nothing is saved to disk. It also works for production, because it only reads. |
| **BML: Search Tasks** | Opens the **CPQ Tasks** page of an environment. Click **Tasks** under an environment, or run it from the Command Palette. Select **Search** for **All categories**, or tick only the ones you want: Data Table Upload, Deploy and Export, Migration Package Import and Export, and Other migrations. CPQ can choose tasks only by category. The table has one row per task. Filter it by ID or name, category, status, date and **Has files**, and click a column to sort. Filters never call CPQ. Select a name to see the message, the parts and the files of a task. **Show** shows a text file below its name on the page (the first 200 KB), **Open in Tab** shows it in a read-only tab, **Copy Content** copies up to 5 MB, and **Download** asks where to save it. When CPQ does not give the list of files, the page says why. A zip with one file is shown as that file; one with several is a list, with **Download Zip**. While the page is visible, the 10 newest running tasks are read again every 15 seconds for 30 minutes; **Stop Updating** ends that. With `argano.bml.tasks.allowCancelAndDelete` on, a running task has **Cancel Task**, and is then watched until it has stopped; tick finished tasks and select **Delete Tasks** to remove them from CPQ. For a migration both work only when CPQ allows it and shows the same task under that number; if not, nothing is sent. You see only the tasks that your own CPQ user can see. The rows under **Tasks** in the Explorer follow the last search and its filters. |
| **Watch** / **Stop Watching** (CPQ task) | On a running task, on the page or with a right-click in the Explorer (**BML: Watch**, **BML: Stop Watching**). The extension looks at the task every 15 seconds, also with the page closed, for up to 4 hours. It stops earlier after 5 failures in a row, after a refused login, or when the address or login of the environment changes, and says so. The status bar shows how many tasks are watched. When a task ends, a notification with **Show Task** and **Open File** appears and the status bar changes colour until you look. After a restart of VS Code it asks whether to go on. |
| **BML: Clear Task Cache...** | The last task list of each environment, finished tasks and the files that you opened are kept on this computer for 30 days after their last use, up to 200 MB, and no file above 50 MB. The page says **From cache** and **Cached** with the date, and marks a task that CPQ no longer has with **No longer on CPQ**. Files of a production environment stay in memory only, and leave the disk when you change an environment to production. AI assistants cannot read the cache. This command clears it for all environments, and **Clear Cache** on the page for one. CPQ may no longer have some of the files. |
| **BML: Deploy Process...** | Deploys a whole commerce process on a test site. Right-click the commerce process in the Argano CPQ Explorer > **Commerce Operations**. Everything that is saved in that process on CPQ goes live, also the changes of other people; changes that are only on this computer do not. A notification follows the task to its end; **Cancel** there only stops watching. Afterwards the process row shows for example `deployed from here 24 Dec 14:32, 6 min`. Deployments made on the CPQ site or by other people are not shown. The status of the scripts does not change, because the extension cannot know which of them went live. Never available for production, and there is no setting to turn that on. |
| **BML: Repopulate Column Data...** | Repopulates the data columns of a whole commerce process on a test site. It is in the same **Commerce Operations** menu, runs on its own, and is never available for production. |
| **BML: Validate All Modified Files** | Batch-validates every changed (`N`, `M`) or previously failed (`N!`, `M!`) `.bml` file that was downloaded or sent to CPQ before and is tracked in the workspace against its CPQ environment and reports a pass/fail summary. |
| **BML: Pre-Publish Check** | Audits modified `.bml` files (or the active `.bml` editor) for server validation status, `//VERIFY_VARIABLE` tags, undeclared library calls, `print` statements that can run, loop string concatenations, `bmql()` inside loops, and high cyclomatic complexity. Left-out files are skipped and counted; when every file is left out, it says that it did not check anything. Available in the right-click **BML** submenu. |
| **BML: Leave Out of Checks** | Leaves the active script, or the right-clicked `.bml` file or folder, out of the checks. Only its syntax errors are still shown, and the Pre-Publish Check skips it. The choice is saved in `.bmlrules.json`, so a team that shares this file has the same left-out files. In the right-click **BML** submenu of the File Explorer and on scripts in the Argano CPQ Explorer. |
| **BML: Include in Checks** | Undoes Leave Out of Checks. When the script is left out with its folder, it offers to include the folder. |
| **BML: Show Skipped Checks** | Opens a page with the ignored warnings (`//bml-ignore`) and unverified variables (`//VERIFY_VARIABLE`) of one environment. Select a row to open the script at that line, or use its button to remove the comment. The last section lists what the `.bmlrules.json` files turn off. It uses the environment of the active script, or asks. You can also right-click an environment in the **Explorer**. |
| **BML: Review Script** | Asks an AI model to review the open `.bml` file for best practices, readability, ambiguity, unnecessary checks and maintainability (it assumes the code already compiles). Start it from the **Review** button in the status bar, the editor title bar, the right-click **BML** submenu, the Command Palette, or `Ctrl+Alt+R`. It runs only when you start it, in two steps so findings appear quickly: Part 1 returns a summary, the **Issues** (High, Medium, Low, each with category, impact, line link and fix) and **What is good**, saves them, and opens the side panel right away; when there is at least one issue, Part 2 runs automatically in the background to generate **Rewritten script**, **Why it is better**, **Readability improvements**, the code size and the compile check, then updates the panel in place (or saves silently if you closed it). You can cancel Part 2 or click **Generate rewrite** / **Retry rewrite** later without re-running Part 1. Before anything is sent, a picker names the script and how much goes to the model (the script, its `-meta.json` and bundled BML guidance, never other scripts) and lets you choose the model or **Do not review** (see `argano.bml.ai.scriptReview`). On a non-production environment with a saved password the rewrite is validated read-only on the CPQ server, and the model fixes server errors up to `argano.bml.ai.maxValidateRetries` times. **Show diff** compares the rewrite with your script. **Apply rewrite** replaces the editor text as one undoable edit and never saves; it is off when the script has changed since the review, when the rewrite has syntax errors or was rejected by the server, and it asks first when the server could not check it. Same behaviour is not proven: run Validate and your tests. All these buttons are at the top of the panel, with **Copy as Markdown** and **Review again**. If no AI model is available, you can copy the combined review prompt for any chat. The last review of each script is saved in `<environment folder>/metadata/script-reviews.json` (it contains your code, so add it to `.gitignore` if you do not want it in git; AI assistants are told never to read it). The Review button's tooltip shows when the script was last reviewed. |
| **BML: Show Last Review** | Opens the saved review of the open script, without calling a model. The panel says whether it is still current, whether the script changed since, or whether the rewrite is already applied. |
| **BML: Clear Saved Script Reviews** | Deletes every saved review of the active script's environment, after asking. |
| **BML: Comment All print Statements** | Finds and comments out all `print` statements that can run (not the ones behind `DEBUG_PRINT = false;`) in the current `.bml` file or across the entire workspace. Also in the right-click **BML** submenu on `.bml` files in both the Explorer and editor (acts directly on that file, opening it unsaved). |
| **BML: Comment Out Unused Variables** | Comments out unused local variable assignments in a `.bml` file (skipping assignments that call a function for side-effect safety). Available in the right-click **BML** submenu on `.bml` files in both the Explorer and editor (opens the file unsaved). |
| **BML: Create Developer Document** | Asks an AI model (gated by `argano.bml.ai.scriptReview`) to explain one script for a developer who takes it over, and opens the result as Markdown: an overview, a table of the attributes, data tables and calls, every part of the code with 3 to 6 short points, links between the parts, and the watch-outs. The extension copies the code in itself, so every line appears once and unchanged. Check the explanations: the model wrote them. Start it from the Command Palette, the right-click **BML** submenu, or a script in the Argano CPQ Explorer. It is saved as `<environment folder>/bml-developer-docs/<process>/<script>.md` (Util libraries: directly in `bml-developer-docs/`), and it asks before replacing a document. A script outside an environment gets an unsaved document. The file contains your code, so add the folder to `.gitignore` if you do not want it in git; AI assistants are told not to read it unless you name the script. |
| **BML: Regenerate Code** | Uses a chosen AI language model (gated by `argano.bml.ai.scriptReview`) to understand the script's logic and rewrite it more cleanly and efficiently. Checks BML syntax (retrying once on errors), opens a side-by-side diff, and applies the change **unsaved** only if you confirm. Available in the right-click **BML** submenu on `.bml` files in both the Explorer and editor. |
| **BML: Convert to stringbuilder** | Rewrites the string `+` concatenation at the cursor/selection (assignment or `return`) into `stringbuilder` / `sbappend` / `sbtostring`. Shown in the right-click **BML** submenu only when applicable. |
| **BML: Convert all string concatenations to stringbuilder** | Same rewrite for every convertible site in the `.bml` file. Shown in the right-click **BML** submenu on `.bml` files in the Explorer (opens the file unsaved) and in the editor when the file has at least one site. |
| **BML: Mark Variable as Verified** | Removes the `//VERIFY_VARIABLE` tag from the current line once you have checked the variable name. Also offered as a quick fix on the "needs verification" note, and in the right-click **BML** submenu when the cursor line has the tag. |
| **BML: Sync AI Rules** | Cursor/Antigravity only: rewrites the user-level `argano-bml` skill/rule so it points at the installed extension version. Run it after upgrading if the assistant seems to use old rules. |
| **BML: Get Started** | Walks you through the next missing setup step: add an environment, download its code, fetch commerce attributes. The same prompt appears once per session when you open a `.bml` file before setup is complete. Choose **Not now** to skip it this time, or **Don't show again** to turn it off. The prompt never blocks editing, and scratch `.bml` files work without any setup. |
| **Tasks** | **Terminal > Run Task > BML** offers **Validate this file on CPQ** and **Pre-publish check**. To bind them to a key or add them to `tasks.json`, use `{ "type": "bml", "action": "validate" }` or `{ "type": "bml", "action": "prePublishCheck" }`. |
| **BML: Open User Guide** | This guide. |
| **Offline AI knowledge** | Automatic on activation: VS Code gets bundled `chatInstructions` and BML lookup tools; Cursor and Antigravity get an auto-synced user-level skill/rule pointing to the extension's bundled docs. Zero workspace files, zero internet use. The only features that send code to an AI model are the optional library summaries (`argano.bml.ai.librarySummaries`) and **BML: Review Script**, **BML: Regenerate Code** and **BML: Create Developer Document** (`argano.bml.ai.scriptReview`). They ask first unless the setting is `always`. |
| **BML Developer agent and AI tools** (VS Code) | Pick **BML Developer** in the chat's agent list and describe the script. It first loads the BML rules with `#bmlRules`, so it never searches your disk for the extension's files. If an existing library already does what you asked, it points you to that library (signature and example call) instead of creating a new one. A new `.bml` file it creates opens in the editor on its own. It locates environment metadata with `#bmlMetadata`, looks up names with `#bmlAttribute` (the exact attribute for a business term), `#bmlLibraries` (existing libraries with their signatures) and `#bmlDataTable` (a table's columns), writes the script and its `-meta.json`, checks it with `#bmlDiagnostics`, and validates it with `#bmlValidate`. You can also type these tools in any chat prompt. `#bmlValidate` asks before it runs, works only on non-production environments with a saved password, and never saves or deploys. |
| **Claude Code** | Run **BML: Set Up Claude Code** (it is also offered once when Claude Code is installed). Claude Code then gets the same BML tools through the `argano-bml` MCP server, the BML rules as the `argano-bml` skill, and the **bml-developer** subagent. Start a new Claude Code conversation after setup. Keep the workspace open in VS Code: the tools run in that window. Files written: `~/.claude.json`, `~/.claude/skills/argano-bml/SKILL.md`, `~/.claude/agents/bml-developer.md`, and a hook in `~/.claude/settings.json` that stops Claude reading existing customer `.bml` files for names or patterns (only scripts you name, open or ask it to change can be read; turn off with `argano.bml.ai.claudeBlockCustomerCode`). |

### Feature screenshots

#### Get started

When setup is incomplete, a prompt offers the next step (add an environment, download code, or fetch attributes). **Not now** skips it this time.

![Prompt offering to download an environment's BML code](images/get-started.png)

#### Explorer

Customers, environments, Util libraries, Commerce libraries, Inbuilt Functions, Data Tables, Commerce Attributes, Metadata Files and Tasks in the **Argano CPQ** activity bar.

- **Counts**: the environment, BML, Util Libraries, Commerce and process rows show for example `42 scripts · 12,480 lines · 3 not deployed`. The tooltip splits the lines into code, comment and blank, also for one script. They change after a save or a download, not while you type.
- **Data tables** are in their CPQ folders, `_default` first. Open a table to see its indexes: green is used, red unused, grey not certain, orange missing. The tooltip has the number of queries. A table with more than 5,000 records has a database icon; when it also misses an index, it comes first in its folder.
- **Metadata Files** opens the library directory, the system attributes and the common variables of each selected process as text. The last two are written from the Attributes panel, so they open for reading only. A missing file says which setup step creates it.
- **Title bar**: the information button opens the legend of all colours and marks, the gear opens **Manage Customer Environments**, and the last button refreshes. You can also right-click an environment to open its settings.

 A script row shows the error/warning count when that file still has markers, so counts stay visible when you select another script. Clicking a script opens it without replacing your other tabs and always opens the **Metadata panel** beside it; closing that `.bml` tab closes the panel.

![Argano CPQ Explorer with the BML folder, Data Tables and Commerce Attributes](images/explorer.png)

#### Completion

`util.` lists the Util libraries of the same environment.

![Completion list of util libraries after typing util.](images/completion.png)

#### Hover

The signature and summary of a library call, taken from its metadata.

![Hover showing util.helper(p: String): String](images/hover.png)

#### Diagnostics

Unresolved library calls and other problems appear as squiggles and in the Problems panel.

![Problems panel reporting a missing util script](images/diagnostics.png)

#### Inlay hints

Parameter names appear in grey before arguments of a library or built-in call.

![Parameter name hint p: shown before the argument of util.helper](images/inlay-hints.png)

#### Commerce attribute completion and hover

Type part of a name from `attributes.json` in a commerce script and the completion list offers it with its type and label. Hovering shows the process, label, usage, default and description (your User Description from the Attributes panel, when there is one), and an **Add to mainDocAttributes**, **Add to subDocAttributes** or **Add to systemAttributes** link when the script's metadata does not declare it yet.

![Completion list offering netPrice_t as a Header (Currency) attribute](images/attribute-completion.png)

The hover also shows, when known:

- **Required**, only when the attribute is required. Attributes fetched before version 0.1.105 do not have this yet: run **Fetch Commerce Attributes** again, and then **Fetch Commerce Attribute Details**.
- **Last Modified**.
- **Menu options**, the value first and then the label. It lists 10 at most; **and N more** opens the saved `attributes.json` at that attribute. When the options were never fetched, a link runs **Fetch Commerce Attribute Details** for the script's environment.
- The matching line attribute (`_l`) of a header attribute (`_t`), or the other way round, when both are in the same process.
- **Marked as wrong in the Attributes panel**, for the attribute itself or for the matching one.

**Show in Attributes panel**, beside the process, opens the panel with that attribute in the search.

![Hover on netPrice_t with an Add to mainDocAttributes link](images/attribute-hover.png)

Hovering a name that is not found, also as `line.<name>`, says so instead of calling it a local variable:

- In a commerce library: check the spelling, or fetch the attributes again with the link, which uses the script's own environment. When the attributes were never fetched, it says that instead.
- In a Util library: the name is not a parameter, and a Util library cannot read quote attributes.
- In a file outside a library folder: assign the name first, or move the file into a library folder.

Hovering never contacts CPQ; only a click on the link does.

#### Variable hover

Hover a local variable to see its type (only when the code makes it certain), its first value with a link to that line, and how many times it is assigned when that is more than once. A loop variable shows the list it goes through. A parameter shows its type and that it is declared in `-meta.json`.

#### Return strings

Warnings (never errors) for a `"1~<attr>~"` or `"<n>~<attr>~"` write that goes to the wrong scope (a line attribute after `1~`, or a header attribute after a line number), or is overwritten by a later write in the same flow. Attribute names inside return strings do not need an entry in the script's metadata. Completion suggests them after `1~` or a line write, as described under Core BML Editing. Attribute names inside return strings get the same hover as attributes in code. Keywords (`if`, `else`, `return`, and the others) and local variables are colored separately. Hovering a keyword shows a one-line description.

#### Undeclared attribute warning and quick fix

When a commerce script has a `-meta.json`, a transaction or line attribute that is not listed in its attribute lists is flagged. The quick fix adds it.

![Problems panel warning for netPrice_t not declared in mainDocAttributes](images/undeclared-attribute.png)

![Quick fix to add netPrice_t to mainDocAttributes](images/attribute-quick-fix.png)

#### Data table hover

Hover a table name inside `bmql("...")` for its state, columns, keys, indexes, and a warning when a WHERE column is not indexed.

![Hover on Pricing_Lookup showing columns, keys, and an unindexed WHERE warning](images/data-table-hover.png)

#### Loop string concatenation quick fix

![Quick fix converting a string concatenation in a loop to stringbuilder()](images/string-concat-fix.png)

#### Comment out print statement quick fix

![Quick fix to comment out a print statement](images/print-quick-fix.png)

#### Suppress one warning

End a line with `//bml-ignore <rule>` to hide that rule on that line. The next line is still checked. You can also press `Ctrl+.` on the warning and choose **Ignore this warning (rule) on this line**: it writes the comment for you, or adds the rule to a `//bml-ignore` comment already on that line. A line with another `//` comment cannot take the ignore, so it is not offered there.

Before a release, run **BML: Show Skipped Checks** to see every `//bml-ignore` and `//VERIFY_VARIABLE` of an environment on one page. To hide the warnings of a whole file or folder, see **Leave Out of Checks** under [Diagnostics & Quick Fixes](#3-diagnostics--quick-fixes-ctrl).

![undefined-variable hidden on the line with //bml-ignore, still reported on the next line](images/bml-ignore.png)

#### Metadata panel

The Metadata panel opens beside a library script: display name, description, return type, and the header attributes, line attributes, system attributes, and libraries the script uses. The band at the top names the script and its environment, and is red for production. Below it, **Open on CPQ Server** opens the library's page on the CPQ server in your browser, and **Copy link** copies its address. For a Util library, **Get Latest from CPQ** gets the version that CPQ has and never replaces your changes without your decision. **Revert to Last Fetched** is there when you changed the script. A script that is not on CPQ yet shows a short note instead.

![Metadata panel beside pricing.bml, with header and line attributes marked used in code](images/metadata-panel.png)

#### Pre-Publish Check

The check writes its findings to the **Argano BML** output before you deploy. It skips left-out files and says how many.

![Argano BML output listing pre-publish errors and warnings](images/pre-publish-check.png)

#### Validate, Save and Deploy in the editor title bar

The title bar of a `.bml` file holds Validate on CPQ Server, Save to CPQ Server and Deploy to CPQ Server.

![Editor title bar of a .bml file with the server buttons](images/editor-title-buttons.png)

#### AI-assisted generation

Describe the library in Chat. The assistant writes the script and its `-meta.json`. Inspect both in the Metadata panel, then validate against CPQ.

![Chat generating a commerce library, with the Metadata panel and CPQ validation output](images/ai-chat-generate.png)

## Test the features

These checks take about 15 minutes. Each one lists what you should see. If something differs, see [Troubleshooting](#troubleshooting).

### 1. Create the sample workspace

Run this in PowerShell. It creates `bml-test` in your home folder with a few small scripts (macOS and Linux: create the same files by hand).

```powershell
$r = "$HOME\bml-test"
function W($path, $text) {
  $file = Join-Path $r $path
  New-Item -ItemType Directory -Force (Split-Path $file) | Out-Null
  [IO.File]::WriteAllText($file, $text)
}
$lib = "Acme\DEV\developerTools\bmlLibrary"
W "$lib\helper\helper.bml" "return p;`n"
W "$lib\helper\helper-meta.json" '{"name":"helper","variableName":"helper","description":"Returns its input.","libraryFunctions":[],"returnType":"String","parameters":[{"name":"p","type":"String"}]}'
W "$lib\caller\caller.bml" "x = util.helper(`"a`");`nreturn x + util.missing(1);`n"
W "$lib\caller\caller-meta.json" '{"name":"caller","variableName":"caller","description":"Calls the helper.","libraryFunctions":[],"returnType":"String","parameters":[]}'
W "$lib\calc\calc.bml" "return price * qty;`n"
W "$lib\messy\messy.bml" "x=1;y=2;`n"
W "scratch.bml" "return foo;`n"
Copy-Item "$r\Acme\DEV" "$r\Acme\PROD" -Recurse
code $r
```

VS Code opens the `bml-test` folder. Open each file below from the Explorer.

### 2. Diagnostics (`caller.bml`)

Open `Acme/DEV/developerTools/bmlLibrary/caller/caller.bml`.

- **Expect:** a red squiggle on `util.missing` (`unresolved-library`: no util script named "missing") and a yellow one on `util.helper` (`undeclared-library`: not listed in `libraryFunctions`).
- Open the Problems panel (`Ctrl+Shift+M`) to see both.

![Problems panel with two findings](images/diagnostics.png)

### 3. Undefined variables

- Open `calc/calc.bml` (no metadata file). **Expect:** errors on `price` and `qty` (`undefined-variable`), plus a hint on the first character saying there is no metadata file.
- Open `scratch.bml` (outside the library layout). **Expect:** only a **warning** on `foo`, and a hint that the file is not in a library folder.
- Settings check: turn off `argano.bml.diagnostics.undefinedVariablesWithoutMetadata`; the errors in `calc.bml` disappear. Turn it back on.

### 4. Completion and hover

- In `calc.bml`, replace the text with `return util.` **Expect:** a list with `caller`, `helper` and `messy`.

  ![Completion list after util.](images/completion.png)

- In `caller.bml`, hover over `helper` in `util.helper`. **Expect:** `util.helper(p: String): String` and "Returns its input.".

  ![Hover on util.helper](images/hover.png)

Undo the edit in `calc.bml` (`Ctrl+Z`) afterwards so it reads `return price * qty;` again.

### 5. Signature help

In `calc.bml`, replace the text with `return replace(`. **Expect:** a popup showing `replace(str, old, new, [n])` with its description.

![Signature help for replace](images/signature-help.png)

Undo again (`Ctrl+Z`) so `calc.bml` reads `return price * qty;`.

### 6. Quick fixes and metadata

1. In `calc.bml`, put the cursor on `price` and press `Ctrl+.`. **Expect:** **Generate metadata file** (the script has no metadata yet).

   ![Quick fix menu](images/quick-fix.png)

2. Choose it. **Expect:** `calc-meta.json` appears next to the script and lists `price` and `qty` as parameters (the extension takes them from the variables the script reads but never assigns). The errors disappear.
   Now change the script to `return price * qty * tax;`. **Expect:** an error on `tax` with the quick fix **Add 'tax' as a parameter**. Choose it; the error goes away and `calc-meta.json` lists `tax`.
3. In `caller.bml`, put the cursor on `util.helper` and use **Add 'util.helper' to libraryFunctions**. **Expect:** the yellow squiggle disappears and `caller-meta.json` lists `util.helper`.
4. Click into `caller.bml`. **Expect:** the **Metadata panel** opens on the right with the display name, description, return type, parameters, libraries and attributes, and the cursor stays in `caller.bml`. `util.helper` is marked **Used in code** and has no **Remove** button. Change the description and click elsewhere; the `-meta.json` file changes at once. If you closed the panel, run **BML: Open Metadata Panel** to bring it back.

   ![Edit metadata form](images/metadata-editor.png)

### 7. Go to definition, references, rename

- In `caller.bml`, click `x` on line 2 and press `Shift+F12`. **Expect:** both occurrences of `x`.
- Press `F2`, type `result`, press `Enter`. **Expect:** both occurrences are renamed.
- Click `x` in `caller.bml` and run **BML: Select All Occurrences of Variable** from the Command Palette or the right-click **BML** menu. **Expect:** every use of `x` is selected with multiple cursors, and typing replaces them all.
- Rename a parameter (a name declared in the script's `-meta.json`) with `F2` or right-click **Rename Symbol**. **Expect:** its uses in the script and its `parameters` entry in the `-meta.json` change together.
- Click `helper` in `util.helper` and press `F12`. **Expect:** `helper.bml` opens.
- Press `Ctrl+T` and type `helper`. **Expect:** `helper` appears with `acme / dev` beside it; choose it to open `helper.bml`. Attributes open their `attributes.json` at the entry, and data tables their `dataTables.json`.

### 8. Formatting

Open `messy/messy.bml` (`x=1;y=2;`) and press `Shift+Alt+F`. **Expect:**

```text
x = 1;
y = 2;
```

### 9. Metadata updates on save

In `helper.bml`, change the text to `return util.caller();` and save (`Ctrl+S`). **Expect:** `helper-meta.json` now lists `util.caller` under `libraryFunctions`. Change it to `return 1.5;` and save again: `returnType` is now `Float`. When the type is not clear from the code, it stays as it is. Turn off `argano.bml.syncMetadataOnSave` to stop this.

### 10. New Library

Run **BML: New Library**, or press `Ctrl+N` in a `.bml` editor or an Argano list. **Expect:** one page. While you type the library name, the variable name follows it. **Create library** makes a folder with `.bml` and `-meta.json` files and opens the script, which starts with the standard header.

Or right-click **Util Libraries**, **Commerce** or a commerce process under **BML** in the Explorer and choose **New Library**. **Expect:** the same page with the kind, the environment and the process already chosen.

![New Library page](images/new-library.png)

### 11. Insert Example and Search Docs

- With a `.bml` file open, run **BML: Insert Example**, search for `json` and pick one. **Expect:** the code is inserted at the cursor.

  ![Insert Example list](images/insert-example.png)

- Run **BML: Search Docs**, type `replace` and pick it. **Expect:** a preview with the function's documentation.

### 12. Customer environments and the PROD badge

1. Run **BML: Manage Customer Environments** and add the customer `Acme`.
2. Add environment `DEV` (type `non-prod`, URL `https://acme-dev.example.com`, any user name; the URL must use https, and plain http is accepted only for localhost test servers) and environment `PROD` (type `prod`, URL `https://acme.example.com`).
3. Open a script under `Acme/DEV`. **Expect:** the status bar shows **Acme / DEV**.
4. Open a script under `Acme/PROD`. **Expect:** a **red** badge **Acme / PROD (PROD)**.
5. Enter a password for DEV and save. **Expect:** the page says "Stored on this computer" next to **Password**. The password is not in `settings.json`.

### 13. Settings

Open **File > Preferences > Settings** and search `argano.bml`. **Expect:** the settings listed in [Settings](#settings).

![Argano BML settings](images/settings.png)

### 14. Offline AI assistant knowledge

No setup is required — the extension configures this automatically when it activates, with zero files written to your workspace and zero internet use.

- **VS Code:** open Copilot Chat while a `.bml` file is open and ask a BML question (or reference `#bmlFunction` / `#bmlDocs`). **Expect:** answers come from the bundled docs and local tools, without fetching external URLs, and standard CPQ header/line attributes (`_system_buyside_id`, `_transaction_customer_id`, `line._part_number`, etc.) are read directly instead of using placeholders.
- **Cursor:** check that `~/.cursor/skills/argano-bml/SKILL.md` was created automatically and points to the extension's `resources/` folder.
- **Antigravity:** check that `~/.gemini/config/rules/argano-bml.md` was created automatically and points to the extension's `resources/` folder.

### Clean up

Delete the `bml-test` folder when you are done. In **BML: Manage Customer Environments**, delete the test customer.

## Settings

All settings are under **Settings > Extensions > Argano BML** (or search `argano.bml`).

| Setting | Default | What it does |
| --- | --- | --- |
| `argano.bml.customers` | empty | Customers and their environments. Edit it with **BML: Manage Customer Environments**. Synced by Settings Sync. Passwords are never stored here. |
| `argano.bml.syncMetadataOnSave` | on | On save, sets the return type in the metadata file when the code makes it certain, and adds the library calls and system attributes a script uses. Never removes library calls or attributes. Validate, Save and Deploy wait for it. |
| `argano.bml.showOutsideLibraryPrompt` | on | Shows a message when you open a BML file outside a Util or Commerce library, with a button that moves it into one. Files of All Code never show it. |
| `argano.bml.globalWorkspace.countInAnalysis` | on | Counts the scripts of **All Code** and the **Open Workspace** when a hover or **Analyze Code** lists where an attribute or a data table is used. Each script counts once. Libraries count only from the normal download, rules only for ticked processes, and configuration only for data tables. After a change, run **Analyze Code** again. |
| `argano.bml.globalWorkspace.hideLibraries` | off | Hides the **Commerce Library Function** and **BML Utility** folders of All Code in the Explorer, because the normal download already has these libraries. No file is deleted. |
| `argano.bml.showMetadataBeside` | on | Shows the Metadata panel beside a library script when it becomes the active editor outside the Argano CPQ Explorer. Closing the panel stops this until you run **BML: Open Metadata Panel**. Opening a script from the Argano CPQ Explorer always shows the panel. |
| `argano.bml.guideToExplorer` | on | Opens the Argano CPQ Explorer when a workspace with a CPQ environment opens, and says once that it exists when you open a script while it is not visible. |
| `argano.bml.diagnostics.undefinedVariablesWithoutMetadata` | on | In util scripts with no `-meta.json`, reports variables that are read but never assigned. |
| `argano.bml.diagnostics.commerceUndefinedAttributes` | on | In commerce scripts with a `-meta.json`, warns about transaction/line attributes (reads, writes, and `line.<attr>`) that are not declared in the metadata attribute lists. |
| `argano.bml.diagnostics.bmqlSchema` | on | Warns when a static `bmql("...")` query references a data table or column not found in `metadata/dataTables.json` (silent if `dataTables.json` has not been fetched). |
| `argano.bml.diagnostics.undocumentedSyntax` | on | Reports syntax Oracle does not document (`&&`, `||`, `!=`, `!`, `else if`, `while`). |
| `argano.bml.diagnostics.undocumentedSyntaxSeverity` | warning | Severity of those findings. |
| `argano.bml.diagnostics.standards.unusedVariable` | on | Hint for variables that are assigned but never used. |
| `argano.bml.diagnostics.standards.unreachableCode` | on | Warning for statements after `return`, `break` or `continue`. |
| `argano.bml.diagnostics.standards.deprecatedFunction` | on | Warning for calls to deprecated built-in functions. |
| `argano.bml.diagnostics.standards.printStatement` | on | Hint for `print` statements left in scripts. A `print` inside `if (DEBUG_PRINT) { }` is not reported while the script sets `DEBUG_PRINT = false;`. |
| `argano.bml.diagnostics.standards.duplicateDeclaration` | on | Warning when a variable is given a new `dict()`, `json()`, `jsonarray()` or `stringbuilder()` before the object it held was used. Keep one of the two, or give the second one its own name. The light bulb offers **Remove the first declaration** when that is certain to be safe. Reassigning plain values is not flagged. |
| `argano.bml.ai.includePromptComment` | on | Instructs AI assistants (VS Code, Cursor, Antigravity) to record the user's verbatim prompt with timestamps in a `Prompt History:` header comment when creating or editing `.bml` files. |
| `argano.bml.ai.inlineCommentEveryLines` | `7` | How many inline comments AI assistants write in `.bml` code: about one comment line for every this many lines of code, each directly above a block (a query, a loop, an `if`, a return string). `0` turns inline comments off; the maximum is `50`. It applies only to code the AI writes or changes, never to your existing comments. The header comment (prompt history and author) is separate, and a request in your prompt ("comment every step", "no comments") wins. In VS Code the AI reads it per workspace with the settings tool, so a workspace can override it in `.vscode/settings.json`. Cursor, Antigravity and Claude Code keep one rules file per user, so they use the value from the window that synced last. |
| `argano.bml.ai.debugPrints` | on | AI assistants write debug `print` lines in every new `.bml` script (entry, exits including `throwerror`, branches, loops, `bmql` records, and the request body and status of `urldata` calls), behind `DEBUG_PRINT = false;` at the top. Set it to `true` to see them in CPQ's Function Editor. For an existing script, ask in chat, for example "add debug print statements to this script": the switch then starts as `true`, so set it to `false` before you deploy. Asking works also when this setting is off. Cursor, Antigravity and Claude Code keep one rules file per user, so they use the value from the window that synced last. |
| `argano.bml.ai.maxValidateRetries` | `3` | Maximum number of validate-and-fix retries AI assistants attempt after creating or editing `.bml` files before stopping and asking the user to intervene. Cursor and Antigravity get the number written into their rule file. In VS Code, agents read it with the `#bmlSettings` tool, which the bundled instructions tell them to call. |
| `argano.bml.publish.allowProd` | off | Allows **Save to CPQ Server** and **Deploy to CPQ Server** on `prod` environments. Off by default. When on, each prod save or deploy asks for confirmation first. |
| `argano.bml.publish.checkCpqFirst` | on | Before **Save to CPQ Server** and **Deploy to CPQ Server**, checks whether somebody changed the script on CPQ since you fetched it. A Util library usually takes a second, a Commerce script as long as **Download Code**. Turning it off works for non-prod environments only; `prod` is always checked. |
| `argano.bml.autoValidateOnChange` | on | Quietly validates a `.bml` file on its non-prod CPQ environment about 1.5 seconds after you save it in the editor (requires a stored password). One request at a time; the result shows in the status bar and **Problems** only. Unchanged files, `prod`, and files outside a known environment are skipped. Downloads, `git` operations and other bulk file changes never trigger it. |
| `argano.bml.authorName` | `""` | Author name captured in **Manage Customer Environments**, copied into header comments of generated BML scripts, and printed on Data Tables reports. |
| `argano.bml.tasks.allowCancelAndDelete` | `false` | Shows **Cancel Task** and **Delete Tasks** on the **CPQ Tasks** page. Both change the CPQ server, cannot be undone, and ask first. Only in your user settings, and never available for a production environment. |
| `argano.bml.ai.librarySummaries` | `ask` | Whether building `library-directory.md` may send library scripts (up to 6,000 characters each) to an AI model: a VS Code language model (Copilot or another provider) or **Claude Code** (its Haiku model, run with no tools, when Claude Code is installed). The steps are the same either way. `ask`: pick a model or send nothing each time something changed. `always`: use the model picked last time. `never`: static summaries only. Read from user settings only, so a workspace cannot turn it on. |
| `argano.bml.ai.scriptReview` | `ask` | Whether **BML: Review Script**, **BML: Regenerate Code** and **BML: Create Developer Document** may send the script, its `-meta.json` and BML guidance to an AI model (a VS Code language model or Claude Code). `ask`: the picker names how much will be sent each time, with a choice that sends nothing. `always`: use the model picked last time. `never`: these commands send nothing. Separate from `argano.bml.ai.librarySummaries`. Read from user settings only, so a workspace cannot turn it on. |
| `argano.bml.ai.claudeBlockCustomerCode` | on | Installs a Claude Code `PreToolUse` hook in `~/.claude/settings.json` that blocks Claude from reading existing workspace `.bml`, `-meta.json`, or `script-reviews.json` files, or developer documents, for names or patterns (scripts you name, open, or ask Claude to edit are still allowed). Turn off to remove the hook. |

For `.bml` files the extension also sets tabs (not spaces) for indentation and leaves format on save off. Override with `"[bml]": { ... }` in your settings.

## Feature Reference & How to Test Every Feature

Use this checklist to explore or verify every feature in the extension after installing or upgrading (run **Developer: Reload Window** first).

### 1. Customer Environments & Metadata Fetching
- **Manage Customer Environments (`BML: Manage Customer Environments`)**:
  - Open from the Command Palette (`Ctrl+Shift+P`). Add a customer and an environment (name, `dev`/`qa`/`prod` type, CPQ URL, username, password). Passwords are stored in your OS keychain, never in `settings.json`.
  - Click **Save connection**. **Expect:** the connection is shown as text, the band names the environment, and **Commerce processes** lists the processes of the site, with `oraclecpqo` ticked. The last ticked process cannot be unticked.
  - Tick a second process and click **Apply**. **Expect:** one row per process, with its main document and sub-document names filled in. Click **Save processes**: they are shown in a table and only **Step 1: Download Code** shows, with a **Run step 1** button.
  - After running steps, click **Edit** beside **Commerce processes**, change a name and click **Save processes**. **Expect:** the steps start again from Step 1. Changing only the password keeps the finished steps.
  - Click **Create workspace folder** to scaffold `<customer>/<environment>/.bmlenv.json`.
- **Download Environment Code (`BML: Download Environment Code`)**:
  - Click **Run step 1** (Download code) in Manage Environments to pull all BML libraries via `GET /rest/v19/adminMeta` and set every downloaded script to **Same as CPQ** (green `✓`). If files exist already, the question before the download says how many scripts have changes that are not saved to CPQ.
- **Fetch System Attributes (`BML: Fetch System Attributes`)**:
  - Click **Run step 3** (Fetch System Attributes) in Manage Environments. **Expect:** `metadata/system-attributes.json` and `metadata/system-attributes.md` appear, Step 4 shows up, and **Commerce Attributes** in the Argano CPQ Explorer shows a **System** node beside **Transaction** and **Transaction Line**.
- **Fetch Commerce Attributes (`BML: Fetch Commerce Attributes`)**:
  - Click **Run step 4** (Fetch Commerce Attributes) in Manage Environments to pull paginated transaction and transactionLine attributes into `<customer>/<environment>/metadata/<process>/attributes.json`.
- **Configuration attributes (`BML: Get Configuration Attributes`)**:
  - Click **Run step 6** (Get Configuration Attributes) in Manage Environments and choose one product family. **Expect:** **Configuration Attributes** in the Argano CPQ Explorer shows the family, its lines and its models, and a message says how many attributes were found.
  - Expand a product. **Expect:** its lines or models, its attributes by type (Boolean, Float, Integer, Text) and array set with the icons of Commerce Attributes, and a row such as **From All Products** for each level above it.
  - Click a model. **Expect:** a page with the attributes of the model, its line and its family, and none of another model. **Show Options** on a menu lists its options.
  - Open a copy of a configuration rule in the Open Workspace and press `Ctrl+Space`. **Expect:** the attributes of its product, the most used first after **Analyze Code**. Hover over one. **Expect:** its label, type and level.
  - Type a name that does not exist. **Expect:** a warning, or a blue hint when the attributes of All Products are not known. The extension recognises them when at least three product families were downloaded and one of them has no attributes of its own.
  - Give an Integer attribute a text, such as `quantity = "5";`. **Expect:** an `attribute-type` warning that names `atoi`. Change it to `quantity = 5;`. **Expect:** no warning.
- **Fetch Data Tables Metadata (`BML: Fetch Data Tables Metadata`)**:
  - Click **Run step 7** (Fetch Data Tables) in Manage Environments to pull all CPQ data tables (`GET /rest/v19/datatables`) and their columns with `key` and `index` flags (`GET /rest/v19/datatables/{tableName}/fields`), and the number of records of each table, into `<customer>/<environment>/metadata/dataTables.json`.
- **Analyze Code (`BML: Analyze Code`)**:
  - Click **Run step 8** (Analyze Code) in Manage Environments to generate `<customer>/<environment>/metadata/<process>/common-variables.md` listing the most-used commerce attributes of that process's scripts. Each process has its own file.
- **Attributes panel (`BML: Open Attributes Panel`)**:
  - Click **Commerce Attributes** in the Argano CPQ Explorer. **Expect:** a table with the key attributes first and then the most used. Type a **User Description** and choose **To top** on a row: both are in `common-variables.md` at once.
  - Tick **WRONG** on an attribute that a script uses. **Expect:** completion no longer offers it and the script gets a `wrong-attribute` warning.

![Attributes panel](images/attributes-panel.png)


### 2. Core BML Editing & Language Intelligence
- **Syntax Highlighting & Snippets**:
  - Open any `.bml` file; verify the bottom-right language indicator says **BML**. Type `for` or `bmql` and accept a snippet.
- **Autocomplete (`Ctrl+Space` or while typing)**:
  - Type `util.` or `commerce.` to see sibling library scripts in the same environment with parameter snippets.
  - In a commerce script, type a `_t` or `_l` attribute name to see completions from `attributes.json` with label, type, and description.
  - Type `"` inside `get(record, "...")` in a `for record in rcrd` loop to see every column from that loop's `bmql("SELECT ...")` clause.
  - In a return string, type `1~` to see Header attributes, or a line write (`~` after `l._document_number`, or `2~` and up) to see Line attributes. Accepting one inserts `<attr>~`, and no second `~` is added when one already follows the cursor.
  - Inside `bmql("SELECT ... FROM ...")`, type a space after `FROM ` to see real data table names, and a space/comma in `SELECT ` / `WHERE ` / `ORDER BY ` to see real columns with `Key` and `Indexed` badges.
- **Hover Tooltips**:
  - Hover over `adddays`. **Expect:** the syntax, parameters, examples and an **Open full documentation** link that opens its page.
  - Hover over any built-in BML function, `util.*`/`commerce.*` call, `-meta.json` parameter, commerce `_t`/`_l` attribute, or `bmql("...")` table/column name.
  - Hover a local variable and click the line number. **Expect:** the cursor goes to the line of its first value.
  - In a commerce library, misspell an attribute and hover it. **Expect:** "not found" and a **Fetch Commerce Attributes** link ("not known" when the attributes were never fetched).
  - Table hover shows State (`Live`/`Standard`, `Deployed`/`Has undeployed changes`), Deployed date, Last Modified date, column count, and keys.
  - Column hover shows data type, **Key: Yes/No**, **Indexed: Yes/No**, and description.
- **Signature Help & Inlay Hints**:
  - Type `util.someLib(` to see parameter signatures; notice inline parameter name hints before arguments in calls.
- **Go to Definition (`F12`), Find References (`Shift+F12`), Rename (`F2`), and Formatting (`Shift+Alt+F`)**:
  - Press `F12` on a `util.foo(...)` call to jump to its `.bml` file; press `Shift+F12` to list all callers in the same environment; press `F2` on a local variable or parameter to rename it safely; press `Shift+Alt+F` to format with tabs.
  - Press `Ctrl+T` and type part of a library, commerce attribute or data table name to jump to it. Results come from every environment in the workspace, each labelled `Customer / Environment`, with the environment of the file you are editing first. A library opens at the top of its `.bml`; an attribute or data table opens at its entry in `attributes.json` or `dataTables.json`. Only files in the workspace are listed, not the read-only view, and at most 200 results are shown.

### 3. Diagnostics & Quick Fixes (`Ctrl+.`)
- **Syntax, Arity & Metadata Checks**:
  - Missing semicolons, wrong argument counts, unresolved `util.`/`commerce.` calls, or calls missing from `libraryFunctions` in `-meta.json` show squiggles with one-click Quick Fixes (`Ctrl+.`).
- **Undeclared Commerce Attributes**:
  - In a commerce script with `-meta.json`, reading/writing a `_t` or `_l` attribute (or `line.<attr>`) not listed in `mainDocAttributes` / `subDocAttributes` shows a warning with a Quick Fix to add it.
- **Attributes in the Wrong List**:
  - In a commerce script's `-meta.json`, put a line attribute in `mainDocAttributes`. **Expect:** a `misplaced-attribute` warning in the script, with a Quick Fix that moves it. Saving the script moves it too.
  - Read a header attribute by its `attributes.json` name, such as `_shipTo_t_company_name`. **Expect:** a `missing-transaction-prefix` warning that gives the BML name, `_transaction_shipTo_t_company_name`.
- **BMQL Schema & Unindexed `WHERE` Warnings**:
  - Inside static `bmql("...")` strings (when `dataTables.json` is fetched), unknown table names, unknown column names, and `WHERE` filters on non-indexed/non-key columns show warnings.
- **Code Quality & Performance**:
  - `print` statements that can run (hint + Quick Fix / bulk **`BML: Comment All print Statements`**).
  - A direct loop over a JSON array, `for item in items` (`json-array-loop`, error), with a Quick Fix that loops by index with `jsonarraysize` and `jsonarrayget`. It is reported only when the code shows that the value is a JSON array.
  - Debug messages collected in a string builder that is only printed (`debug-text-collected`, warning): a `throwerror` before the `print` loses them, so print each one where it happens.
  - Duplicate declarations: a variable given a new `dict()`, `json()`, `jsonarray()` or `stringbuilder()` before the first object is used (warning). The light bulb offers **Remove the first declaration** when that is certain to be safe. It keeps a comment or other code on the line, and one undo brings it back. When there is no fix, the warning stays. If you meant two objects, **Give the second its own name...** asks for a name and changes the second declaration and every later use. It is offered only when every later use is certain to mean the second object: not when the name is also used after the `if` or loop, or in the text of a query. It does not save, and one undo brings the old name back. Suppress one line with `//bml-ignore duplicate-declaration`.
  - String concatenation inside loops (`string-concat-in-loop`) and strings built up outside loops (`string-concat-append`, for example a list built with `x = x + ", ..."` in `if` branches): both are warnings with a Quick Fix to refactor to `stringbuilder()`. Numeric counters like `count = count + 1` are ignored.
  - `bmql()` inside loops (N+1 query risk), unused variables, unreachable code, and deprecated built-in functions.
- **Ignoring a warning on one line**:
  - End the line with `//bml-ignore <rule>` to hide that rule on that line only, for example `r = r + x; //bml-ignore string-concat-in-loop`. List several rules with commas. The rule name is the code shown in **Problems** next to the message; an unknown name is itself reported.
- **Turning a rule off or changing its severity for a folder**:
  - Add a `.bmlrules.json` file, for example `{ "rules": { "print-statement": "off", "unused-variable": "warning" } }`. It applies to every script in that folder and below; put one at the workspace root and another in an environment folder, and the one closer to the script wins. Values are `off`, `error`, `warning`, `information` or `hint`, and the editor completes the rule names. Pre-Publish Check honours `//bml-ignore` and rules set to `off`.
- **Leaving files out of the checks**:
  - To leave out vendor or generated code, right-click the file or folder and choose **BML > Leave Out of Checks**. A left-out file shows only syntax errors, and you can still validate, save and deploy it. **Include in Checks** undoes it. The Metadata panel has a button for the same. In the Argano CPQ Explorer and in the language status (the `{}` beside **BML** at the bottom right), a left-out script says **not checked**.
  - This adds the path to `leftOut` in the `.bmlrules.json` of the environment's folder, or of the workspace folder for a file outside an environment. You can also edit that list by hand, for example `{ "leftOut": ["vendor/", "old/tax.bml"] }`. Paths are relative to the folder of the rules file, with `/` between folders; one that ends in `/` covers everything below that folder. Letter case does not matter and there are no wildcards. The lists of all rules files above a script are added together.
- **Skipped checks page (`BML: Show Skipped Checks`)**:
  - Before a release, run the command, or right-click an environment in the Argano CPQ Explorer. Ignored warnings marked **No longer needed** come first: remove that rule with the button. A rule that is turned off, or a script that is left out or has a syntax error, is never marked. Select **Refresh** after your changes; unsaved text counts.
  - **Remove from comment** takes one rule out of a `//bml-ignore`, and **Mark as verified** removes a `//VERIFY_VARIABLE`. Both change one line in the editor and do not save, so you can undo it there. When the line has changed since the page was drawn, nothing is removed.
  - **Turned off by rules files** lists the rules set to `off` and the left-out scripts and folders, in the environment's own `.bmlrules.json` files and in those of the folders above it. Select a row to open the file.
- **`//VERIFY_VARIABLE` (AI-generated code)**:
  - A line ending in `//VERIFY_VARIABLE` shows a greyed "needs verification" note instead of the undefined-variable error. After checking the name, run the **Mark variable as verified** quick fix to remove the tag. Pre-Publish Check still fails while any tag remains.

### 4. Editor Features (Outline, Folding, Semantic Tokens, Call Hierarchy, CodeLens, Sidebar & Walkthrough)
- **Document Symbols (Outline & Breadcrumbs)**:
  - Open any `.bml` file and check the **Outline** panel in the Explorer sidebar (or press `Ctrl+Shift+O`) to jump to parameters, assigned variables, and `util.`/`commerce.` calls.
- **Folding Ranges**:
  - Hover over the left gutter next to `{ ... }` blocks, multi-line `/* ... */` comments, or `// region Name` ... `// endregion` blocks and click `▾` to collapse/expand.
- **Semantic Tokens**:
  - Parameters, `_system_*` variables, `_t`/`_l` attributes, and deprecated functions are colored distinctly from plain local variables.
- **Call Hierarchy (`Shift+Alt+H`)**:
  - Place the cursor on a library script or `util.*` call and press `Shift+Alt+H` to explore **Incoming Calls** ("who calls this?") and **Outgoing Calls** ("what does this call?").
- **CodeLens**:
  - Line 1 of every library script displays clickable lenses: `CPQ: Same as CPQ ✓ (Click to Validate) | N references | Open Metadata panel`.
  - Loose `.bml` files outside the CPQ library layout show `Move to CPQ Library (start baselining)`.
- **Sidebar Tree View (`Argano BML`)**:
  - Open the **Argano CPQ** icon on the activity bar and expand **Explorer** to browse `Customers → Environments`. **BML** holds **Util Libraries**, **Commerce** (one folder per commerce process, with its libraries) and **Inbuilt Functions** (16 folders by function type; click the top folder, a folder or a function to read its documentation). **Data Tables** (in their CPQ folders), **Commerce Attributes** (System, then one folder per commerce process) and **Metadata Files** sit beside it. Click any script to open it, or a data table for schema stats. With no customers configured, the view shows **Manage Customer Environments**.
  - Click the information button in the title bar. **Expect:** the legend. Click it again. **Expect:** the same tab.
  - Right-click a script and choose **Copy Variable Name**. **Expect:** the bare name on the clipboard.
  - Open a data table and select **Reanalyze table**. **Expect:** new dates at **Columns and indexes read** and **Scripts last analyzed**, and the same colours in the Explorer.
- **Get Started Walkthrough**:
  - Run **`Welcome: Open Walkthrough...`** → **Get Started with Oracle CPQ BML** for the interactive 3-step setup guide.

### 5. Library Management & Metadata Sync
- **New Library (`BML: New Library`)**:
  - Creates the folder, the `.bml` file with its header, and the `-meta.json` in the right Util or Commerce (`transaction`) path.
- **Move Loose `.bml` to CPQ Library (`BML: Move to CPQ Library`)**:
  - Right-click any loose `.bml` file in Explorer or Editor (or click its top CodeLens). The extension detects whether it uses commerce attributes from `attributes.json` (Commerce `transaction` library) or not (Util library), moves the file, generates `-meta.json` if missing, and opens it ready for baselining.
- **Edit / Generate Metadata (`BML: Open Metadata Panel`, `BML: Generate / Update Metadata`)**:
  - Opens the Metadata panel beside the script (it opens by itself when `argano.bml.showMetadataBeside` is on) or generates or updates the `-meta.json` from the script. On save, `argano.bml.syncMetadataOnSave` automatically sets the return type when the code makes it certain and adds newly used libraries and attributes.

- **Open on CPQ Server (`BML: Open on CPQ Server`)**:
  - Right-click a downloaded script and choose **BML** > **Open on CPQ Server**, or click the link at the top of the Metadata panel. **Expect:** the browser opens that library on the right site. The page shows the server's version, not your local changes.
  - Do the same for a script you just created. **Expect:** "Not on CPQ yet. Save or deploy it to get a link."
- **Get Latest from CPQ (`BML: Get Latest from CPQ`)**:
  - Right-click a Util library without local changes and choose **Get Latest from CPQ**. **Expect:** its script and Meta file are replaced without a question, and its status is **Same as CPQ**. No other file changes.
  - Change the script and run it again. **Expect:** a message that your changes are kept, because CPQ has nothing new.
  - Change the same library on CPQ too, and run it again. **Expect:** a comparison and a question. Close the question: your file is the same, the Explorer marks the script, and **Save to CPQ Server** stops. **Use CPQ's** replaces your file, and **Restore My Version** brings yours back.
- **Download Code keeps your changes**:
  - Change one script, then run **Step 1: Download Code**. **Expect:** your change is still there, and the message says how many scripts were updated and kept.
  - Right-click the script and choose **Revert to Last Fetched**. **Expect:** a question, then the version from CPQ.

### 6. CPQ Server Validation, Save, Deploy & Pre-Publish Check
- **Validate on CPQ Server (`BML: Validate on CPQ Server` / `Ctrl+Alt+V`)**:
  - Uploads the current `.bml` + `-meta.json` to CPQ's `validate` endpoint, maps server errors to exact lines in the Problems panel, and updates the script status (see below).
- **Script status**: the Argano CPQ Explorer shows it in words with a coloured icon; the File Explorer and the editor tabs show the mark. The rows above the scripts count the ones that are not deployed.

| New script | Changed after download | Colour | What it means |
|---|---|---|---|
| `N` | `M` | Orange | Not validated |
| `N!` | `M!` | Red | Validation, Save or Deploy failed (hover for the reason) |
| `NV` | `MV` | Blue | Validated, not saved to CPQ |
| `NS` | `MS` | Purple | Saved to CPQ, not deployed |
| `✓` | `✓` | Green | **Same as CPQ** (just downloaded) or **Deployed** (from here) |
| `?` | `?` | Grey | Status not known: this environment was never downloaded on this computer. Run **Step 1: Download Code**. |

A mark without `N` or `M`: `!` is a script that is the same as in CPQ but failed validation. `V`, `S` and `!` also show in an environment that was never downloaded on this computer, because it is not known there whether the script is new.

  - The status never asks CPQ. It comes from your last download and from CPQ's answers to Validate, Save and Deploy, so it does not show changes that somebody else made on the server.
  - Edit a script. **Expect:** **Not validated** (orange). Undo the edit. **Expect:** the earlier status again.
  - In the File Explorer, git may add its own `M` beside these marks. The words in the Argano CPQ Explorer are always the script status.
- **Save to CPQ Server (`BML: Save to CPQ Server`) & Deploy to CPQ Server (`BML: Deploy to CPQ Server`)**:
  - Uploads to `forceSave` or `deploy` (with unit tests) from the editor title bar or the right-click **BML** submenu.
  - Guardrails: `prod` is blocked unless `argano.bml.publish.allowProd` is enabled (and then confirmed); modified, failed or never-validated files prompt **Validate First** or **Continue Anyway**.
  - Change a script here, and change and save the same script in CPQ. Then run **Save to CPQ Server** twice. **Expect:** both times a message that somebody changed it, and CPQ still has the other change.
  - Save a script that nobody else changed, then choose **Restore CPQ's Earlier Version**. **Expect:** your file is the version before your save, and CPQ still has your save.
- **Get All Code (WIP)**:
  - Select **Run step 2** (Get All Code) in Manage Environments. **Expect:** a count that goes up, then **BML > Global BML Workspace > All Code [WIP]** with **Commerce**, **Configuration** and **BML Utility**. Open a script there. **Expect:** no **Validate**, **Save** or **Deploy** button, and no message that the file is outside a library.
- **BML Search**:
  - Click **BML Search** under **Global BML Workspace**, type a text that some scripts have in **Contains all of**, tick **Newest first** and select **Search**. **Expect:** a table with one row per script, one block of code per script with the text in colour, and the same results as rows in the Explorer. **Copy BML** puts the code on the clipboard. Click a row. **Expect:** the script with a lock on its tab, and its details on the right.
  - Look at a result that is a library you downloaded and changed. **Expect:** two rows, **On the CPQ server** and **On this computer**, and **Compare** shows both. Select **Open** beside **On this computer**. **Expect:** the library opens and its row in the Explorer is selected.
  - Add a second keyword in **Contains any of** and one in **Does not contain**, and search again. **Expect:** only scripts that meet all three.
  - Select **Preview** on a row, then point at a result in the Explorer. **Expect:** the lines around the keyword both times, and no file opens.
  - Select **Deselect All**, tick two rows and select **Show Selected Results**. **Expect:** only those two. Press **Ctrl+F**. **Expect:** VS Code's find box on the page.
  - Tick **Also search this computer** and search for a text that only your own file has. **Expect:** the result says **Only on this computer**.
- **Run All Steps**:
  - Select **Run All Steps** in Manage Customer Environments and accept the list. **Expect:** the steps run one after the other, the other buttons are off, and the running step counts the seconds.
- **Downloaded libraries**:
  - Open **BML > Util Libraries**. **Expect:** names as in CPQ, with the variable name behind them. The same libraries in **All Code [WIP]** say **in Util Libraries**.
- **Delete Customer and Delete Environment**:
  - Right-click a customer without environments and choose **Delete Customer**. **Expect:** a question, and then the customer is gone from the Explorer and from Manage Customer Environments.
  - Right-click a test environment and choose **Delete Environment**. **Expect:** a question with what is lost; after **Delete Everything** the environment is gone and its folder is in the Recycle Bin.
- **Delete Environment Folder**:
  - Right-click a test environment and choose **Delete Environment Folder**. **Expect:** a question with what is lost; after **Delete Folder** the folder is in the Recycle Bin and the environment is still in the Explorer.
- **Compare Libraries**:
  - Right-click **All Code [WIP]** and choose **Compare Libraries**. **Expect:** a table with the numbers of Util and each process, and below it the names of the libraries that are missing on one side.
- **Names from CPQ**:
  - Look at **BML > Commerce**, **Commerce Attributes** and **Configuration Attributes**. **Expect:** the name in CPQ with the variable name behind it, such as `Oracle Quote to Order (oraclecpqo)`.
- **Open Workspace**:
  - Open a rule under **All Code [WIP] > Commerce** and type in it. **Expect:** VS Code says that the editor is read-only. Click **Edit in Open Workspace**. **Expect:** the same code in a tab you can change, with its metadata on the right and no warning about names.
  - Change the copy and save it. **Expect:** **changed** on its row, and **Show Changes** shows your change. **Reset to CPQ Version** asks first.
  - Click **Change Type** in the panel and choose another type. **Expect:** the row moves to the folder of that type, and the panel says **In CPQ:** with the old one.
  - Click **+** on the **Open Workspace** row, choose **Validation Rule Condition**, a process and a name. **Expect:** a script with `return false;` that says **not in CPQ**. Change it to `return "";`. **Expect:** a warning about the return value.
  - Hover over an attribute in a library. **Expect:** **Used by** also lists rules.
- **CPQ tasks (`BML: Search Tasks`)**:
  - Click **Tasks** under an environment, tick some categories and select **Search**. **Expect:** a table, newest first. Change a filter. **Expect:** fewer rows at once, also under **Tasks** in the Explorer.
  - Select the name of a finished task and open a file. **Expect:** a text opens in a read-only tab. Close VS Code, open the page again. **Expect:** **From cache**, and the file opens without a call to CPQ.
  - Start an export on CPQ, search, and select **Watch** on its row. Close the page. **Expect:** a notification when it ends.
- **Commerce Operations (`BML: Deploy Process...` and `BML: Repopulate Column Data...`)**:
  - Right-click a commerce process of a test environment > **Commerce Operations** > **Deploy Process...**. **Expect:** one question that names the process and the environment, then a notification with the task number and status, then the date and duration on the process row.
  - Right-click a commerce process of a production environment. **Expect:** no **Commerce Operations** menu.
- **Pre-Publish Check (`BML: Pre-Publish Check`)**:
  - Audits the current script for changes that are not validated, `print` statements that can run (not the ones behind `DEBUG_PRINT = false;`), `//VERIFY_VARIABLE` tags, high complexity, and `bmql()` inside loops before publishing. Left-out files are skipped and counted. When every file is left out, the check says that it did not check anything.

- **Review Script (`BML: Review Script` / `Ctrl+Alt+R`)**:
  - Open a `.bml` file, press **Review** in the status bar, and pick the AI model that may read the script. The side panel shows the review; **Show diff** and **Apply rewrite** work on the proposed rewrite, and nothing is saved until you save. `BML: Show Last Review` reopens the saved review.

- **Developer Document (`BML: Create Developer Document`)**:
  - Right-click a script and choose **BML > Create Developer Document**, then pick a model. The Markdown preview opens; its contents links jump to each part of the code.

### 7. Built-in Learning & AI Assistant Integration
- **Topic Guides & Examples (`BML: Search Docs`, `BML: Insert Example`, `BML: Open User Guide`)**:
  - Browse the bundled BML topic guides and insert working examples directly into your editor.
- **AI Assistant Knowledge (`bml.instructions.md` + `INDEX.md`)**:
  - Automatically supplies BML rules, `attributes.json`, and `dataTables.json` lookup guidance to VS Code Copilot, Cursor, and Antigravity.
- **BML Developer Agent & AI Tools (VS Code)**:
  - Pick **BML Developer** in Copilot Chat to generate and validate scripts using `#bmlRules`, `#bmlMetadata`, `#bmlAttribute`, `#bmlLibraries`, `#bmlDataTable`, `#bmlDiagnostics`, and `#bmlValidate` (non-prod only, asks before running).
- **Claude Code (`BML: Set Up Claude Code`)**:
  - Registers the `argano-bml` MCP server, the `argano-bml` skill, the `bml-developer` subagent, and the customer-code protection hook (`argano.bml.ai.claudeBlockCustomerCode`) in your home folder.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| "Not compatible with VS Code" when installing | Update VS Code to 1.91 or newer. |
| `code` is not recognized in the terminal | Use the **Install from VSIX** route in VS Code, or add VS Code's `bin` folder to your PATH. |
| Installed, but no BML features | Run **Developer: Reload Window**. Check the language shown at the bottom right is **BML**; if it says Plain Text, click it and choose **BML**. |
| Warning: "Your files.associations setting ... opens .bml files as another language" | Your settings map `*.bml` to another language in `files.associations` (a common Cursor setup is `"*.bml": "javascript"`), so the extension does not run on those files. Click **Remove it** to delete the entry from your user or workspace settings, or remove it yourself in `settings.json`. |
| No problems are shown at all | Make sure the file is in the layout from [Set up your workspace](#set-up-your-workspace), and that it is not left out: run **BML: Include in Checks**. Then open **View > Output** and pick **Argano BML** to see errors. |
| A library is reported as unresolved but exists | The script must be in the same customer **and** environment folder, and its file name must match its folder. |
| Status bar shows no environment | The customer and environment names in **BML: Manage Customer Environments** must match the folder names (`<customer>/<environment>`), and you must have opened the parent folder as the workspace. |
| Password prompts or "No password stored" after moving PC | Passwords do not sync. Enter them again in **BML: Manage Customer Environments**. |
| Changes after an upgrade are missing | Run **Developer: Reload Window**. |

**Reporting a problem:** open **View > Output**, choose **Argano BML**, copy the text, and send it to the extension owner together with the extension version, VS Code version (**Help > About**) and the steps you took. Do not include passwords or customer script content you are not allowed to share.
