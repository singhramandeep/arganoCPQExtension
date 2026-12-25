# TODO

Sorted on 2026-12-25 against version 0.1.102. The items are grouped in batches, so that each batch is planned, built, tested and released once.

- **Size:** S = small, M = medium, L = large.
- **Codes** such as S4 or C1 point to `REVIEW.md` (S) and `CAPABILITIES.md` (A to E), which have more detail.
- Item numbers never change. When an item ships, delete it here. `CHANGELOG.md` keeps the history.

## Batches

| Batch | Items | Needs from you before it starts |
| --- | --- | --- |
| **A. Explorer** | #4, #9, #10, #11, #12, #36, #45, #48 | Nothing |
| **B. Libraries and metadata** | #1, #5, #7, #16, #38 | For #1: where the focus was, and what opened |
| **C. Editor checks** | #15, #22, #23, #24 | Nothing |
| **D. Scripts and the CPQ server** | #29, #6, #25, #37, #26, #27, #47 | Time to test on a non-production site |
| **E. Deployment tasks** | #41, #42, #43, #44 | Time to test on a non-production site |
| **F. Tables and attributes** | #14, #17, #18, #46 | A site with configuration attributes |
| **G. AI and updates** | #30, #32, #33, #34 | Nothing |
| **One at a time** | #8, #13, #19, #20, #28, #35 | Each is large or changes many files |

**Do first:** batch A.

**To start a batch**, open a new chat and type `/grill-with-docs batch A in TODO.md`.

## A. Explorer

**#4 Right-click menu on scripts.** Size S. The menu has **Open on CPQ Server** and **Create Developer Document** since 0.1.101. Still to add:

- Copy variable name (also for attributes)
- Reveal in File Explorer
- Generate metadata

**#9 Show the metadata files in the tree.** Size S. The attribute files (`common-variables.md`, `system-attributes.md`) and the library directory.

**#10 Number of BML files.** Size S. Show it in the tree, and in the message after a download. That message now counts all files, not only BML.

**#11 Link to Manage Customer Environments.** Size S. Always show it in the view, not only when no customer is set up.

**#12 Folders for data tables.** Size M. Group the tables in folders instead of one long list.

**#36 Show what the status colours mean.** Size S. A legend for the script colours and marks (added in 0.1.96), shown when you click the top node of the tree.

**#45 Show which data table indexes are used.** Size M. Colour each index of a data table in the tree: green when a `bmql` query uses it in a `WHERE` clause, red when none does, with the number of queries in the tooltip. Details: [TODO/DataTableIndex.md](TODO/DataTableIndex.md).

**#48 Mark large data tables.** Size M. More than 5,000 records counts as large.

- **Fetch Data Tables** also reads the number of records of each table.
- The tree shows the size and another icon. A large table with a missing index needs attention first, in the tree and in the report.
- One **Reanalyze table** button on the table page: columns and indexes, number of records, and every query in the BML files.
- The AI tool returns the number of records, and the AI rules say to filter a large table on an indexed column.

## B. Libraries and metadata

**#1 `Ctrl+N` is broken again.** Size S, bug. It should open **BML: New Library** when a `.bml` editor or the Argano CPQ Explorer has the focus (added in 0.1.85). To write down first: where the focus was, and what opened instead.

**#5 New Library: better questions and a standard header.** Size M.

- Ask for the library name first, then the description, then suggest the variable name.
- Add a checkbox beside the description: "Update the description with AI before the first save or deploy".
- Put this header on every new script:

```
/************************************************************************************************************
Library:     <library name> (<variable name>)
Author:      <author name setting>
Date:        <DD/MM/YYYY> <time> IST
Description: <description entered, or the AI one when the checkbox is ticked>
Log:         <DD/MM/YYYY>    <author>    Initial creation
             <DD/MM/YYYY>    <author>    <what changed>
 ***********************************************************************************************************/
```

- The first log line is added automatically. Later lines are added by the user, or automatically when AI makes the edit.
- The author in the header should make it possible to find a person's files.

**#7 Attributes panel.** Size M. Today people edit the User Descriptions in the `.md` file by hand.

- A new **Attributes** entry in the Argano CPQ Explorer under each environment (DEV, TEST) opens a panel.
- One list per commerce process (never combined, ADR 0011), plus the system attributes.
- It shows what the `.md` file has today: variable name, label, type, description, user description and number of uses.
- Users edit the User Description there and move attributes up and down. Anything moved up stays there after the next fetch. The rest stay sorted by use.
- `bs_id`, the transaction ID and similar key attributes start at the top.
- Edits and order are kept in a JSON file. The `.md` file is created from it, so the AI tools keep working.
- To confirm: only the User Description and the `WRONG` mark (#16) are editable, because the rest comes from CPQ.

**#16 Row numbers and a `WRONG` mark for attributes.** Size S. Part of the panel in #7: number the rows, and let users mark a row as `WRONG` so the extension and AI ignore it.

**#38 Most used attributes first in the Metadata panel.** Size S. The dropdowns for header, line and system attributes are alphabetical today. Sort them by how often the environment uses them, like `common-variables.md`.

## C. Editor checks

**#15 Richer attribute hover.** Size S–M.

- Required, read-only, hidden, last modified date, and menu options with their labels, when the API returns them.
- The matching `_t` or `_l` attribute when both exist.
- "Not in attributes.json, run Fetch Commerce Attributes" with a link, for attributes that were not found.
- For parameters and local variables: type, default value and where it is declared.
- Keep the tooltip readable: decide how much to show, and put the rest behind a link.

**#22 Lists of ignored warnings and unverified variables (S11).** Size S–M. One list for `//bml-ignore` comments and one for `//VERIFY_VARIABLE`, across all files.

**#23 Leave files out of the checks.** Size S. For generated or vendor code, so the pre-publish check skips it.

**#24 Quick fix for a duplicate declaration.** Size S–M. Remove the unused first one or rename the second. It deletes code, so it needs a design first.

## D. Scripts and the CPQ server

**#29 Trusted folders only (E1).** Size S. Block Download, Save and Deploy in a folder that VS Code does not trust.

**#6 Compare with another environment (S4).** Size S–M. Side-by-side view of a script against the same script in another environment, or against the deployed version.

**#25 Show what changed since the last download or deploy (C1).** Size M. Marks beside the changed lines.

**#37 Get the latest version of one Util library.** Size M. Util libraries only, not Commerce libraries.

- Right-click a Util library in the Explorer, or use the same button in the Metadata panel.
- Fetch only that library, not the whole zip, with [`GET /rest/v19/bml/library/functions/{namespace.variableName}`](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-bml-library-functions-namespace-variablename-get.html). It returns the code, name, description, return type, parameters, libraries and attributes. (`/bml/common/functions/{name}` is for built-in functions and has no code.)
- Update the `.bml` and the `-meta.json`, and warn before local changes are replaced.
- Set the file's status and colour afterwards, as after a normal download.
- To check on a non-production site: whether the API returns the saved or the deployed code, and the name format for a library in a folder.

**#26 Validate and deploy one Util function (S9).** Size M. Uses Oracle's newer endpoints, so nothing else is sent.

**#27 Run a Util function on the server (S3).** Size M. Ask for the parameter values, run it, and show the result and prints.

**#47 Find the REST API version of a site.** Size S–M. Use the version that works instead of a fixed `v19`.

- After the username and password are saved, call `<base>/v<version>/metadata-catalog` from `v24` down to `v14`. The first one that returns 200 with JSON is used for every request to that environment, and is shown to the user.
- Try `/rest` and `/cpq/rest`. First ask for `v99`, which cannot exist: if it returns 200, the test cannot be trusted for that address.
- Stop at the first 401 and say the login failed, so that repeated tries cannot lock the account.
- Fusion environments log in with OAuth, not a username and password.
- To decide: what to use when no version is confirmed (suggested: `v19`, with a message), and whether to prefer the newest version or the newest one the extension was tested with.

## E. Deployment tasks

The endpoints come from your notes and have not been checked against Oracle's documentation yet.

**#41 Task list in the Explorer.** Size M. Read the tasks with `GET /rest/v19/tasks`, and group them in categories and subcategories.

**#42 Download the file of a task.** Size S. Pick a task and download its file. Needs #41.

**#43 Deploy a commerce process.** Size M. Right-click a commerce process and choose Deploy, with the option to repopulate column data. It must follow the same production lock as Deploy.

- [`POST /rest/v19/commerceProcessSetups/{processVarName}/deploymentCenter/actions`](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-commerceprocesssetups-processvarname-deploymentcenter-actions-post.html)

**#44 Last deployment.** Size S–M. Show when a process was last deployed and how long it took. For deployments done by a migration, use `/rest/v19/migrationTasks`. Needs #41.

## F. Tables and attributes

**#14 View the rows of a data table.** Size M. The table page shows columns and exports to Excel or CSV, but does not show the data.

**#17 Attributes for configuration scripts (S8).** Size M. Fetch the product family, product line and model attributes, and use them in hover, completion and checks:

- `GET /rest/v19/productFamilies/{pf}/attributes`, `.../productLines/{pl}/attributes` and `.../models/{m}/attributes`, with `showParentAttrs=true`.

**#18 Standard or custom attributes.** Size M. Find out which common `_t` and `_l` attributes are standard in CPQ, and add them to topics `06-line-items.md` and `26-system-variables.md`.

**#46 AI descriptions for data tables.** Size M–L. AI should find the right table for a `bmql` query without the user naming it.

- A step in Manage Customer Environments writes a short AI description of each table, from its columns, its kind of data and how existing queries use it.
- `argano_bml_find_data_table` also searches these descriptions. When two tables fit equally well, AI asks.
- The table page shows the description, with **Edit** and a button to write it again with AI. The user's own text is never replaced by a fetch or a new analysis.
- Only new or changed tables are analysed again.
- The table page shows when the AI description was last updated, and its button updates the description of that table only.
- Decided on 2026-12-25: only table and column names, types and how the queries use them go to the model. No records.

## G. AI and updates

**#30 Knowledge file.** Size M. Set a file name in Manage Customer Environments. The extension creates the file, and users write down what they know about that customer. Second step: AI suggests entries for it.

**#32 Ready-made chat commands (A4).** Size S. For example `/bml-review` and `/bml-fix-validation`.

**#33 BML rules as a Copilot skill (A3).** Size S. Loaded only when needed, so requests get smaller.

**#34 Update notice (S14).** Size S. "A newer version is available" inside VS Code, read from the latest GitHub release. The user guide still says to get the file from the extension owner: point it to the releases page.

## One at a time

**#8 Rename a library everywhere (S12).** Size M. Rename a script's `variableName` and every `util.` or `commerce.` call to it in the environment.

**#13 Selected customer and global search.** Size M–L. Choose a customer, and optionally a commerce process, in the Explorer. A BML search then looks there first.

**#19 BML Workbench.** Size L. One page per environment with:

- the biggest and smallest files, and total lines of code
- which function is used where, and the most used libraries
- all files that contain JavaScript
- the number of processes, header variables, line variables and BML files (earlier idea: a `stats.md` from Analyze Code)

**#20 BML quality score.** Size L. A score from 0 to 100 per file, with the three best fixes. Could be an AI skill first and part of the Workbench later. Details: [TODO/BMLScorer.md](TODO/BMLScorer.md).

**#28 BMLT unit tests (S2, D1).** Size L. Download the `.bmlt` files, show them in the Testing panel and run them.

**#35 Usage figures.** Size L. How often people validate, save and deploy, and how many lines they or AI wrote. Stored on the PC only. Details: [TODO/extensionUsage.md](TODO/extensionUsage.md).

## Documents in the `TODO/` folder

| File | State |
| --- | --- |
| [BMLScorer.md](TODO/BMLScorer.md) | Open: #20 |
| [extensionUsage.md](TODO/extensionUsage.md) | Open: #35 |
| [printDebug.md](TODO/printDebug.md) | Shipped in 0.1.97 and 0.1.98. Can be deleted |
| [DeveloperDocument.md](TODO/DeveloperDocument.md) | Shipped in 0.1.101. Can be deleted |
| [DataTableIndex.md](TODO/DataTableIndex.md) | Open: #45 |

## Later

Useful, but nothing depends on them.

- **PIN before a deploy:** research first.
- **Metrics API:** research first: which API, and what to show.
- **Warn when a script writes to a system attribute:** needs its own `/grill-with-docs` session. Find out first which ones CPQ lets a script set (0.1.95 made them editable).
- **Clean up commands:** remove or merge commands nobody uses, check that each one shows only for the right files, and decide whether to hide **Sync AI Rules** in VS Code.
- **A1b:** list the MCP server in VS Code itself, so more AI tools can use it.
- **A6 / S5:** an `@bml` chat participant.
- **AI code generation inside the editor.** Do not send customer scripts to a third-party completion service.
- **B2:** existing conversions in the light-bulb menu, and "fix all" on save.
- **B4:** paste JSON and get the BML that builds it.
- **E2:** links that open VS Code at a script.
- **E3:** CPQ environments in VS Code's Accounts menu.
- **E4:** a sidebar panel with the last download, deploy and validation of each environment.
- **S13:** check only the files that are visible, for speed in large environments.
- **S15:** the same BML colours in every theme.

## Not planned

- **Timeline of Validate, Save and Deploy (C2):** the VS Code API is not available to an extension installed from a `.vsix`.
- **BML debugger, notebooks, source-control provider:** BML does not run on the PC.
- **Cloud language-model provider:** customer scripts must stay on the machine.
- **Moving the Timeline tab:** an extension cannot move a VS Code view. You can: right-click the **Timeline** title and choose **Move To**, or drag it to the Argano CPQ sidebar.
