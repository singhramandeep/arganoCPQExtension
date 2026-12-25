# TODO

Sorted on 2026-12-26 against version 0.1.105. The items are grouped in batches, so that each batch is planned, built, tested and released once.

- **Size:** S = small, M = medium, L = large.
- **Codes** such as S4 or C1 point to `REVIEW.md` (S) and `CAPABILITIES.md` (A to E), which have more detail. Batch names (D1 to H1) are not these codes: where a `CAPABILITIES.md` code looks the same, the file name is written with it.
- Item numbers never change. When an item ships, delete it here. `CHANGELOG.md` keeps the history.

## Batches

Chosen on 2026-12-26: 12 items in five batches, built in this order. Everything else is under **Parked**.

| Batch | Items, in build order | Why together | Needs from you |
| --- | --- | --- | --- |
| **D1. Util libraries and the REST version** | #47, #37 | #47 changes the address of every CPQ request, so it goes first | Time to test on a non-production site |
| **E1. Deployment tasks** | #41, #42, #43, #44 | #42 and #44 need the task list of #41 | Time to test on a non-production site |
| **F1. What AI knows about a customer** | #30, #46, #17 | All three add customer information for AI, and are set up in Manage Customer Environments | A site with configuration attributes, for #17 only |
| **G1. Selected customer** | #13 | Alone: it changes the Explorer and the search, and nothing else needs it | Nothing |
| **H1. Quality score and Workbench** | #20, #19 | The Workbench can show the scores, so the score goes first. Both are large: build H1 last | Nothing |

**Do first:** batch D1.

**To start a batch**, open a new chat and type `/grill-with-docs batch D1 in TODO.md`.

If there is no site with configuration attributes when batch F1 starts, park #17 and build the other two.

## Checks by hand that are still open

Nothing in 0.1.103 to 0.1.105 has been tested on a real CPQ site yet.

- **0.1.103:** Fetch Data Tables, Reanalyze table and the index colours.
- **0.1.104:** the User Descriptions typed earlier in the `.md` files, an AI description at the first Save, and a `WRONG` mark.
- **0.1.105:** Fetch Commerce Attributes brings `required`, shown in the hover.

## Small points left from the reviews

- A `wrong-attribute` warning can appear on ordinary text such as `print "Cost: $bad_t"`.
- The AI attribute search fails when a notes file cannot be read.

## D1. Util libraries and the REST version

Planned on 2026-12-26. #26 and #29 were moved to **Parked**.

**#47 Find the REST API version of a site.** Size S–M. Use the version that works instead of a fixed `v19`.

- Order: `v19`, then `v18` down to `v14`, then `v20` to `v24`. The first one that works is used, so a site with `v19` gets no extra requests.
- The test is the request that loads the commerce processes after a save. A version counts only when it returns a readable process list. `/metadata-catalog` is not used: Oracle's endpoint list does not have it.
- Only the address of the chosen platform is tested (`/rest` or `/cpq/rest`). If nothing works, the message suggests checking the platform and URL.
- Stop at the first 401 and say the login failed, so that repeated tries cannot lock the account.
- When no version is confirmed: keep the one found earlier, or `v19`, and say on the page that it is not confirmed. The environment is still saved.
- Kept as an optional `restVersion` on the environment in the settings, and shown in Manage Customer Environments. Tested again when the URL, platform or login changes, and on **Refresh list**. Until then, existing environments stay on `v19`.
- The version never changes in the middle of a command. The message of a 404 adds: "If this happens for every request, use **Refresh list** in Manage Customer Environments".

**#37 Get the latest version of one Util library.** Size M. The command is **Get Latest from CPQ**, in the right-click menu of a Util library in the Explorer and as a button in the Metadata panel. Util libraries only, not Commerce libraries.

- **Test first, on a non-production site:** take a library with a saved change that is not deployed, and compare [`GET /bml/library/functions/{namespace.variableName}`](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-bml-library-functions-namespace-variablename-get.html) with a full download: the code, the Meta file and the name of a library in a folder.
- When they can be made the same, use that endpoint. When they cannot, fetch the full download and write only that library.
- Only libraries that are already in the Explorer, one at a time. Also allowed on production, because it only reads.
- Local changes not saved to CPQ, also those not saved in the editor: ask **Show Differences**, **Replace** or **Cancel**. Without local changes, replace straight away.
- **Show Differences** opens a read-only comparison, of the Meta file when only that differs, and offers **Replace** or **Keep Mine**.
- When the library is no longer on CPQ, say so and leave the local files alone.
- Afterwards, set the status and colour as after a normal download, and update the library directory and the data table usage from the local files.
- The AI summary is written again only when the version from CPQ differs from the local one, and only for that library. It follows `argano.bml.ai.librarySummaries`, as after a full download. Other libraries keep their summary, also when they have local changes.

## E1. Deployment tasks

Planned on 2026-12-26. Build it after D1. The endpoints were checked against Oracle's v19 documentation, not on a site.

**Test first, on a non-production site:** deploy a process in the CPQ admin pages, note its task number, and open `<site>/rest/v19/tasks/<number>`. Note the category number, then check that `/tasks` accepts it in `q`. Oracle documents only 13, 17 and 26 (data table import, deploy, export) and 51 and 52 (migration import, export).

**#41 Task list in the Explorer.** Size M. A **Tasks** row per environment, with the tasks of `GET /rest/v19/tasks` and `GET /rest/v19/migrationTasks` grouped by category, newest first. A migration task opens to show its parts.

- Loaded only by **Fetch Tasks** or Refresh, with the time it was read. Kept in memory only.
- The newest 10 per category, with a **Show more** row.
- Read-only: no cancel and no delete. Also allowed on production, like #42 and #44.
- No AI tool lists tasks, reads task files or starts an operation (#41 to #44).

**#42 Download the file of a task.** Size S. The files are listed under their task. A text log opens in a read-only tab; a zip asks where to save it. Needs #41.

**#43 Commerce operations.** Size M. A **Commerce Operations** submenu on a commerce process, with **Deploy Process...** and **Repopulate Column Data...**. Each runs alone.

- Never on production: the submenu is not shown, the command refuses, and there is no setting for it (see #48).
- One confirmation, which says that the whole process is affected and that local changes not saved to CPQ are not included. No schedule and no email.
- A second operation on the same process is allowed: CPQ puts it in its queue, and the notification shows that it waits.
- The status of the scripts does not change, because the extension cannot know which ones went live.
- A progress notification follows the task to its end. To stop watching does not cancel it on CPQ.
- [`POST /rest/v19/commerceProcessSetups/{processVarName}/deploymentCenter/actions`](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-commerceprocesssetups-processvarname-deploymentcenter-actions-post.html), with `category` `DEPLOY_PROCESS` or `REPOPULATE_COLUMN_DATA`. It returns a task number.

**#44 Last deployment.** Size S–M. Show when a process was last deployed and how long it took. Needs #41 and the test above.

- When the task list returns commerce deployments: the newest completed one.
- When it does not: only the deployments started from the extension on this computer, with a label that says so. The last one per process and environment is kept in VS Code's own storage, not in the workspace.
- Shown as grey text on the commerce process row ("deployed 24 Dec 14:32, 6 min"), with details in the tooltip, after **Fetch Tasks** or a deployment from the extension. Without clear start and end times, only the date.

## F1. What AI knows about a customer

**#30 Knowledge file.** Size M. Set a file name in Manage Customer Environments. The extension creates the file, and users write down what they know about that customer. Second step: AI suggests entries for it.

**#46 AI descriptions for data tables.** Size M–L. AI should find the right table for a `bmql` query without the user naming it.

- A step in Manage Customer Environments writes a short AI description of each table, from its columns, its kind of data and how existing queries use it.
- `argano_bml_find_data_table` also searches these descriptions. When two tables fit equally well, AI asks.
- The table page shows the description, with **Edit** and a button to write it again with AI. The user's own text is never replaced by a fetch or a new analysis.
- Only new or changed tables are analysed again.
- The table page shows when the AI description was last updated, and its button updates the description of that table only.
- Decided on 2026-12-25: only table and column names, types and how the queries use them go to the model. No records.

**#17 Attributes for configuration scripts (S8).** Size M. Fetch the product family, product line and model attributes, and use them in hover, completion and checks:

- `GET /rest/v19/productFamilies/{pf}/attributes`, `.../productLines/{pl}/attributes` and `.../models/{m}/attributes`, with `showParentAttrs=true`.

## G1. Selected customer

**#13 Selected customer and global search.** Size M–L. Choose a customer, and optionally a commerce process, in the Explorer. A BML search then looks there first.

## H1. Quality score and Workbench

**#20 BML quality score.** Size L. A score from 0 to 100 per file, with the three best fixes. Could be an AI skill first and part of the Workbench later. Details: [TODO/BMLScorer.md](TODO/BMLScorer.md).

**#19 BML Workbench.** Size L. One page per environment with:

- the biggest and smallest files, and total lines of code
- which function is used where, and the most used libraries
- all files that contain JavaScript
- the number of processes, header variables, line variables and BML files (earlier idea: a `stats.md` from Analyze Code)

## Parked

Not in a batch for now. The numbers stay, so an item can be picked up again at any time.

**#6 Compare with another environment (S4).** Size S–M. Side-by-side view of a script against the same script in another environment, or against the deployed version.

**#25 Show what changed since the last download or deploy (C1).** Size M. Marks beside the changed lines.

**#27 Run a Util function on the server (S3).** Size M. Ask for the parameter values, run it, and show the result and prints.

**#14 View the rows of a data table.** Size M. The table page shows columns and exports to Excel or CSV, but does not show the data.

**#18 Standard or custom attributes.** Size M. Find out which common `_t` and `_l` attributes are standard in CPQ, and add them to topics `06-line-items.md` and `26-system-variables.md`.

**#32 Ready-made chat commands (A4).** Size S. For example `/bml-review` and `/bml-fix-validation`.

**#33 BML rules as a Copilot skill (A3).** Size S. Loaded only when needed, so requests get smaller.

**#34 Update notice (S14).** Size S. "A newer version is available" inside VS Code, read from the latest GitHub release. The user guide still says to get the file from the extension owner: point it to the releases page.

**#8 Rename a library everywhere (S12).** Size M. Rename a script's `variableName` and every `util.` or `commerce.` call to it in the environment.

**#28 BMLT unit tests (S2, `CAPABILITIES.md` D1).** Size L. Download the `.bmlt` files, show them in the Testing panel and run them.

**#35 Usage figures.** Size L. How often people validate, save and deploy, and how many lines they or AI wrote. Stored on the PC only. Details: [TODO/extensionUsage.md](TODO/extensionUsage.md).

**#48 Commerce operations on production.** Size S. Allow **Deploy Process** and **Repopulate Column Data** (#43) on a production site. Only when the extension is stable. Decided on 2026-12-26: until then they are blocked there, with no setting.

**#26 Validate and deploy one Util function (S9).** Size M. Uses Oracle's newer endpoints. Parked on 2026-12-26: Validate, Save and Deploy already send only the one script. Oracle does not say that the newer deploy runs the BMLT unit tests, and does not document the validation errors.

**#29 Language features in folders that are not trusted (`CAPABILITIES.md` E1).** Size S. Parked on 2026-12-26: VS Code already turns the whole extension off in such a folder, so this adds no protection. It would only turn on completion, hover and checks there, and everything that contacts CPQ or sends code to a model would then need its own block.

## Documents in the `TODO/` folder

| File | State |
| --- | --- |
| [BMLScorer.md](TODO/BMLScorer.md) | Open: #20 |
| [extensionUsage.md](TODO/extensionUsage.md) | Open: #35 |
| [printDebug.md](TODO/printDebug.md) | Shipped in 0.1.97 and 0.1.98. Can be deleted |
| [DeveloperDocument.md](TODO/DeveloperDocument.md) | Shipped in 0.1.101. Can be deleted |
| [BatchB-Libraries-spec.md](TODO/BatchB-Libraries-spec.md) | Built in 0.1.104: #1, #5, #7, #16, #38 |
| [DataTableIndex.md](TODO/DataTableIndex.md) | Done in 0.1.103 |
| [BatchC-EditorChecks-spec.md](TODO/BatchC-EditorChecks-spec.md) | Built in 0.1.105: #15, #22, #23, #24 |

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
