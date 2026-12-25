# TODO

Sorted on 2026-12-25 against version 0.1.101. The items are grouped in batches, so that each batch is planned, built, tested and released once.

- **Size:** S = small, M = medium, L = large.
- **Codes** such as S4 or C1 point to `REVIEW.md` (S) and `CAPABILITIES.md` (A to E), which have more detail.
- Item numbers never change. When an item ships, delete it here. `CHANGELOG.md` keeps the history.

## Batches

| Batch | Items | Needs from you before it starts |
| --- | --- | --- |
| **A. Explorer** | #4, #9, #10, #11, #12, #36, #45 | Nothing |
| **B. Libraries and metadata** | #1, #5, #7, #16, #38 | For #1: where the focus was, and what opened |
| **C. Editor checks** | #39, #40, #15, #22, #23, #24 | Nothing |
| **D. Scripts and the CPQ server** | #29, #6, #25, #37, #26, #27 | Time to test on a non-production site |
| **E. Deployment tasks** | #41, #42, #43, #44 | Time to test on a non-production site |
| **F. Tables and attributes** | #14, #17, #18 | A site with configuration attributes |
| **G. AI and updates** | #30, #32, #33, #34 | Nothing |
| **One at a time** | #8, #13, #19, #20, #28, #35 | Each is large or changes many files |

**Do first:** #39 and #40 as one bug-fix release, because #39 can break a working script. Then batch A.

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

**#7 Panel to edit variable descriptions.** Size M. An easier way to edit the User Descriptions in `common-variables.md`:

- Keep the data in a JSON file and edit it in a panel like the Metadata panel, linked from Manage Customer Environments.
- Let users move key attributes to the top. They stay there after a refresh.
- `bs_id`, the transaction ID and similar key attributes always stay at the top.

**#16 Small changes to `common-variables.md`.** Size S. Number the rows, and let users mark a row as `WRONG` so the extension and AI ignore it.

**#38 Most used attributes first in the Metadata panel.** Size S. The dropdowns for header, line and system attributes are alphabetical today. Sort them by how often the environment uses them, like `common-variables.md`.

## C. Editor checks

**#39 Comment Out Unused Variables can break a query.** Size S, bug. A variable used only inside a `bmql` query, such as `$region`, counts as unused and is commented out.

**#40 The Claude Code hook blocks harmless commands.** Size S, bug. It stops a command that only mentions a protected file or folder. Customer scripts must stay protected.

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

**#37 Get the latest version of one script.** Size M. Right-click a script to download only that one from CPQ. Warn before it replaces local changes.

**#26 Validate and deploy one Util function (S9).** Size M. Uses Oracle's newer endpoints, so nothing else is sent.

**#27 Run a Util function on the server (S3).** Size M. Ask for the parameter values, run it, and show the result and prints.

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

## Needs your explanation

These notes are too short to build. Add a line to each, or delete it.

| Note | Question |
| --- | --- |
| "only get the code for the specified commerce action" | Download one action or one process? Since 0.1.92, only the selected processes are kept after a download. |
| "add a pin based deploy" | Should people type a PIN before a deploy? For production only, or always? |
| "table description also change" | Which description, and where does it change? |
| "common variable lists" | Something other than #7 and #16? |
| "address set issue" | What goes wrong, and in which script? |
| "also read attributes from setting" | Which setting? |
| "system attributes are never set, they need to be only read" | Should the editor warn when a script writes to one? |
| "Add support for metrics API" | Which API, and what should it show? |
| "version check button, optional on managed services, get claude code" | The extension's version (then it is #34), the CPQ version, or Claude Code's? |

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
