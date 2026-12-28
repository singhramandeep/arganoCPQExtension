# Argano Oracle CPQ BML Extension

> **[See all releases](https://github.com/singhramandeep/arganoCPQExtension/releases)**: every version with its `.vsix` file and what changed. Always use the newest one, marked **Latest**.

Language support for Oracle CPQ BML (BigMachines Language) in VS Code and Cursor: highlighting, completion, hover, diagnostics, quick fixes, library metadata, offline AI knowledge, and per-customer CPQ environments with validate, save, and deploy. The extension talks to the Oracle CPQ sites you configure (over `https://`). AI features can use a VS Code language model (Copilot, Claude or another provider) or Claude Code. Library summaries, the AI description of a new library, Script review, Regenerate Code and the developer document send code to a model only after you choose the model, or when you allow it in `argano.bml.ai.librarySummaries` or `argano.bml.ai.scriptReview`; otherwise no code leaves your machine.

## Features

- **Editing**: syntax highlighting, snippets, completion, hover (with examples for every built-in function, and the type, first value and assignments of a local variable), signature help, inlay hints, go to definition, workspace symbol search (`Ctrl+T` across every environment), rename of local variables and parameters (a parameter's `-meta.json` declaration changes too), highlights of every use of a variable, **Select All Occurrences of Variable** (multiple cursors), formatting, diagnostics, and quick fixes (**Ignore this warning** adds `//bml-ignore` to the line, **Remove the first declaration** drops a duplicate one when that is certain to be safe, another fix gives the second one its own name, and `.bmlrules.json` sets rules for a folder and can leave files out of the checks), plus right-click **BML** submenu actions on `.bml` files in both the Explorer and editor (**Comment All print Statements**, **Comment Out Unused Variables**, **Convert all string concatenations to stringbuilder**, **Regenerate Code**, **Leave Out of Checks** / **Include in Checks** for a file or a folder, and more), and `Ctrl+N` (`Cmd+N` on macOS) in a `.bml` editor and in every Argano list or page to create a new library: one page asks for the name, description, suggested variable name and author, and the script starts with a standard header and change log.
- **Commerce attributes, BMQL, and return strings**: completion and hover for header, line and system attributes, under the names BML uses. The hover also shows whether an attribute is required, when it was last modified, its menu options and the matching `_t` or `_l` attribute. It shows your User Description when there is one, and links to the attribute in the Attributes panel. Hovering a name that is not found says so and, in a commerce library, links to **Fetch Commerce Attributes**. Autosuggest works inside strings: typing `"` in `get(record, "...")` inside a `for record in rcrd` loop lists all columns from the `bmql("SELECT ...")` clause, and typing `~` in a return string suggests Header attributes after `1~` and Line attributes after a line document number (comma or `+` concatenation). Diagnostics catch `get()` calls for unselected BMQL columns, duplicate fetches/SELECT columns, unused SELECT columns, and return strings that write the wrong scope or overwrite an earlier write. Keywords and local variables are colored separately.
- **Configuration attributes**: an optional setup step reads the attributes and array sets of your product families, lines and models. Configuration scripts then get completion, hover and name checks with the attributes of their own product and every level above it, the most used first, and the Explorer shows them on a page for each product.
- **Customers and Explorer**: `non-prod` and `prod` environments for both **Standalone CPQ** (Basic auth, `/rest/v19/...`) and **Fusion CPQ** (OAuth 2.0 `client_credentials` Bearer auth, `/cpq/rest/v19/...`), with the REST version that the site supports, and with OS-secured passwords and client secrets, Author Name setting, guided setup, and an Activity Bar tree with a **BML** folder (Util libraries, Commerce libraries under their commerce process, and **Inbuilt Functions** by type with their documentation; clicking a script always opens the Metadata panel beside it; each open script can show its error/warning count beside its name so counts stay visible when you select another file), Data Tables in their CPQ folders, with their indexes in colour (used, unused, not certain, missing) and a mark on tables with more than 5,000 records (detail tab with one **Reanalyze table** button, with script usage links, the queries behind each script, CSV and compact `.xlsx` export, and `.md` / Argano-branded structured `.pdf` Data Tables Report), Commerce Attributes per commerce process (a click opens the **Attributes panel**, where you write User Descriptions, set the order and mark attributes as `WRONG`), BML topics, and a **Problems in Current File** view that lists only the active `.bml` file's problems. Right-click Util Libraries, Commerce or a commerce process to start a **New Library** in that environment. In **BML: Manage Customer Environments**, pick an environment from the dropdown at the top (it shows when each was last updated) or add one. The band at the top of every page names the environment: blue for a test environment, red for production. Save the connection, tick the commerce processes loaded from CPQ, select **Apply**, check the main document and sub-document names, and save. Only the ticked processes are used: a download leaves out the code of the others and offers to delete their folders, and the Explorer, Analyze Code, **New Library**, the editor checks and the AI tools ignore them. Attributes and usage counts of two processes are never combined. The setup steps then appear one at a time, in order; **Step 2: Fetch system attributes** is mandatory, also for environments set up before 0.1.90. Saving a changed setting starts the steps again from Step 1. Each step shows what it is for, and when it last succeeded (`Last: <date/time> (<relative>) · took <duration>`); while a server-backed step runs, the **Argano BML** Output channel logs each CPQ call as `METHOD <url>` and `← <status> in <duration>` (never passwords or tokens). **Run All Steps** runs the setup steps one after the other. Downloaded libraries show their name in CPQ with the variable name behind it, and **Delete Environment Folder** moves the files of an environment to the Recycle Bin. **Delete Environment** and **Delete Customer** also remove the settings and passwords; nothing changes on CPQ.
- **Explorer at a glance**: script and line counts for each environment and process, a **Metadata Files** group with the library directory, system attributes and common variables, right-click actions to copy names or show a script in File Explorer, and title bar buttons for a **legend** of all colours and marks and for **Manage Customer Environments**, which the bottom bar also opens. It opens by itself in a folder with an Argano environment (setting `argano.bml.guideToExplorer`), and the File Explorer hides the files that the extension keeps for itself until you run **BML: Show All Files**.
- **Script status**: the Explorer shows in words and colours how far each script has got (not validated, validated, saved to CPQ, deployed) and tells new scripts from ones you changed after the download. The File Explorer and editor tabs show it as a mark, such as `N`, `MV` or `✓`. It makes no extra calls to CPQ. A script that is left out of the checks also says **not checked**.
- **Metadata**: **BML: Generate / Update Metadata** creates or updates a script's `-meta.json` and keeps what you wrote. A side-by-side Metadata panel (right-click a script in the Argano CPQ Explorer, or **Metadata** in the bottom bar) and a `-meta.json` form, with header, line and system attribute lists and a library list that you can edit. Attributes in the wrong list, or without the `_transaction` prefix, get a warning and are corrected on save. The panel also has a button to leave the script out of the checks or include it again. **Open on CPQ Server**, in the panel and in the right-click menus, opens the library's page in your browser. The return type follows the code on save, before it is validated.
- **Validate, save, and deploy**: server validation (including automatic validation after you save a non-prod file, toggleable via `argano.bml.autoValidateOnChange`), save, and deploy that runs the BML unit tests. Shortcuts: `Ctrl+Alt+V`, `Ctrl+Alt+S`, `Ctrl+Alt+D` (`Cmd` on macOS). Production writes stay off unless you allow them.
- **Skipped checks**: **BML: Show Skipped Checks** lists the ignored warnings and unverified variables of an environment on one page, and marks the `//bml-ignore` comments that are no longer needed. A button on each row removes the comment, without saving the script. The page also lists what your `.bmlrules.json` files turn off.
- **Latest version of one library**: **BML: Get Latest from CPQ** gets the version of one Util library that CPQ has. Your changes are never replaced without your decision.
- **Your changes are safe**: **Download Code** updates only scripts you did not change. When a script changed here and on CPQ, you compare both versions and choose **Keep Mine** or **Use CPQ's**. Until then, Save and Deploy are blocked for it. Both also check CPQ just before sending, so a colleague's newer change stops them. **Revert to Last Fetched** undoes your changes, and **Restore My Version** brings a replaced version back for 30 days. **Restore CPQ's Earlier Version** does the same for 90 days with what your Save or Deploy replaced on CPQ.
- **Global BML Workspace (WIP)**: read and search the code of a whole site, also the scripts of rules and configuration. The optional step **Get All Code** in **BML: Manage Customer Environments** gets every script that CPQ's global search finds, and **All Code** shows them by commerce process or product and by type of rule, with their number of lines. **BML Search** finds scripts on the server that contain all, any or none of your keywords, and on your computer when you tick **Also search this computer**. A table that you can sort and filter shows the category, level, lines and number of occurrences of each script; **Preview** shows the lines around the keywords without opening the script. Tick the ones to read, with the keywords in colour and **Ctrl+F** on the page. Each result says whether your copy, your downloaded library or All Code has the same code, opens it and selects its row in the Explorer, and compares the two when they differ. **Compare Libraries** (right-click **All Code**) shows which libraries are missing in the download or in All Code. Commerce processes and products show the name from CPQ with the variable name, such as `Oracle Quote to Order (oraclecpqo)`. Commerce processes that are not selected are left out. These files are read-only, and a panel on the right shows where a script belongs and when it was added and modified. **Edit in Open Workspace** makes a copy that you can change, check, review and compare with the CPQ version, and the **+** button there starts a new script of any type of rule. The checks follow the type: a condition must return a Boolean, for example. Nothing here is sent to CPQ: use **Copy BML** and paste the code into CPQ. **All Code** marks the libraries that you also downloaded.
- **CPQ tasks and commerce operations**: **BML: Fetch Tasks** lists the exports, imports and migrations of a site, with their files. On test sites, right-click a commerce process > **Commerce Operations** to deploy the whole process or repopulate its column data, and see when it was last deployed from this computer. Neither runs on production.
- **Script review**: **BML: Review Script** (`Ctrl+Alt+R`, the **Review** status-bar button, or right-click) runs in two steps. The findings (summary, issues with severity, impact and fix, and what is good) appear first and are saved at once; the rewrite, the size comparison and the CPQ server compile check then run in the background. You can cancel the rewrite or retry it later without losing the findings. Show diff and Apply are manual and never save, and the last review is kept per environment.
- **Developer document**: **BML: Create Developer Document** (or right-click a script) asks an AI model to explain a script part by part and saves it as Markdown in `bml-developer-docs/`, with the exact code, the attributes, tables and calls it uses, and the watch-outs.
- **AI assistants**: bundled BML rules, the function catalog, and topic guides. New scripts get debug prints behind a `DEBUG_PRINT` switch that is off, and you can ask for them in chat for an existing script. VS Code has the BML Developer agent and lookup tools. Claude Code gets the same tools after **BML: Set Up Claude Code**. A library script is sent to a model only after you pick one, or when `argano.bml.ai.librarySummaries` is `always`. The same holds for **Review Script**, **Regenerate Code** and **Create Developer Document** with `argano.bml.ai.scriptReview`.
- **Onboarding**: a welcome page on a fresh install and **What's New** on every upgrade, with a reminder to run all setup steps again.

## Screenshots

All customers, sites and data in these pictures are made up.

### Argano CPQ Explorer

Browse Util and Commerce libraries, data tables and attributes for each environment. Counts show the problems in each script.

![Argano CPQ Explorer](resources/guide/images/explorer.png)

### Manage Customer Environments

Connect a CPQ site, choose its commerce processes and run the setup steps in order.

![Manage Customer Environments](resources/guide/images/environments.png)

### Checks while you type

Problems such as a call to a library that does not exist show before you send anything to CPQ.

![Checks while you type](resources/guide/images/diagnostics.png)

### Data table details in BMQL

Hover a table name to see its columns, keys and indexes, with a warning when a filter column is not indexed.

![Data table details in BMQL](resources/guide/images/data-table-hover.png)

### Metadata panel

Edit a library's parameters, attributes and return type beside its code.

![Metadata panel](resources/guide/images/metadata-panel.png)

More screenshots, and how to use each feature, are in the user guide under [Features](resources/guide/user-guide.md#features).

## Quick Install

1. Download `argano-oracle-cpq-bml-<version>.vsix` from the [latest release](https://github.com/singhramandeep/arganoCPQExtension/releases/latest) or your extension owner (requires VS Code 1.91+).
2. Run **Extensions: Install from VSIX...** in VS Code or Cursor, or from a terminal:
   ```text
   code --install-extension argano-oracle-cpq-bml-<version>.vsix --force
   ```
3. Run **Developer: Reload Window**.
4. After every upgrade, open **BML: Manage Customer Environments** and run the setup steps again for each environment, from Step 1 to the last one, optional steps only when you use them. Step 1 keeps your changes: a script that also changed on CPQ waits for your decision.

## Detailed Documentation

For full setup instructions, feature walkthroughs, commands, keyboard shortcuts, settings, and troubleshooting:

- Open the bundled **[User Guide](resources/guide/user-guide.md)** (or run **BML: Open User Guide** from the Command Palette).
- See **[CHANGELOG.md](CHANGELOG.md)** for release notes and **[DEVELOPMENT.md](DEVELOPMENT.md)** for contributor build/test instructions.
