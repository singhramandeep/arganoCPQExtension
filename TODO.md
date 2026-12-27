# TODO

Sorted on 2026-12-26 against version 0.1.106. The items are grouped in batches, so that each batch is planned, built, tested and released once.

- **Size:** S = small, M = medium, L = large.
- **Codes** such as S4 or C1 point to `REVIEW.md` (S) and `CAPABILITIES.md` (A to E), which have more detail. Batch names (F1 to H1) are not these codes: where a `CAPABILITIES.md` code looks the same, the file name is written with it.
- Item numbers never change. When an item ships, delete it here. `CHANGELOG.md` keeps the history.

## Batches

Chosen on 2026-12-26: 6 items in three batches, built in this order. Batches D1 and E1 shipped in 0.1.106. Everything else is under **Parked**.

| Batch | Items, in build order | Why together | Needs from you |
| --- | --- | --- | --- |
| **F1. What AI knows about a customer** | #30, #46, #17 | All three add customer information for AI, and are set up in Manage Customer Environments | A site with configuration attributes, for #17 only |
| **G1. Selected customer** | #13 | Alone: it changes the Explorer and the search, and nothing else needs it | Nothing |
| **H1. Quality score and Workbench** | #20, #19 | The Workbench can show the scores, so the score goes first. Both are large: build H1 last | Nothing |

**Do first:** `docs/spec-safe-updates.md` (user decision, 2026-12-27): three versions that keep the user's and a colleague's changes safe. Its three tests on a non-production site come before its version 2.

Then batch F1.

**To start a batch**, open a new chat and type `/grill-with-docs batch F1 in TODO.md`.

If there is no site with configuration attributes when batch F1 starts, park #17 and build the other two.

## Checks by hand that are still open

Nothing in 0.1.103 to 0.1.107 has been tested on a real CPQ site yet.

- **0.1.103:** Fetch Data Tables, Reanalyze table and the index colours.
- **0.1.104:** the User Descriptions typed earlier in the `.md` files, an AI description at the first Save, and a `WRONG` mark.
- **0.1.105:** Fetch Commerce Attributes brings `required`, shown in the hover.
- **0.1.106, on a non-production site:**
  - Select **Refresh list** in Manage Customer Environments: the REST version is shown without "not confirmed".
  - **Get Latest from CPQ** on a Util library that has a saved change which is not deployed: does the script get that change?
  - **Fetch Tasks**: the statuses, dates and categories look right, and a log and a zip can be opened.
  - **Deploy Process...** and **Repopulate Column Data...** on a process where that does no harm. Compare the date and the duration with the CPQ site.

- **0.1.108, Global BML Workspace:**
  - Does BML Search ignore upper and lower case, and does it find a text with a quote (`'`) in it?
  - Does **Newest first** really put the newest scripts first?
  - Does CPQ accept the search for a space, and is the number of scripts about right?
  - Is the code the saved or the deployed version?
  - Do the folders of All Code look right?

## Tests that can make 0.1.106 better

Both need a non-production site. Without them the extension works as described in `CHANGELOG.md`.

- **Last deployment by anyone (#44).** Deploy a process in the CPQ admin pages, note its task number, open `<site>/rest/v19/tasks/<number>` and note `category`, `status` and the date fields. Then check whether `/tasks` accepts that category number in `q`. Oracle documents only 13, 17, 26, 51 and 52. If it does, and the task names its process, the Explorer can show the newest deployment by anyone instead of only the ones started from this computer.
- **A faster Get Latest from CPQ (#37).** It downloads the code of the whole site to read one library. Compare `GET /bml/library/functions/{namespace.variableName}` with a full download: the code, the Meta file and the name of a library in a folder. If they can be made the same, use that endpoint.

## Left out of the safe updates

- **Show Only My Changes**: an Explorer filter for Modified scripts.
- **Who changed a script on CPQ, and when**, if CPQ sends it.

## Small points left from the reviews

- A `wrong-attribute` warning can appear on ordinary text such as `print "Cost: $bad_t"`.
- The AI attribute search fails when a notes file cannot be read.
- Duplicated code from 0.1.106: `downloadAdminMeta` and `postAdminMetaAction` in `cpq-api.ts` have their own copy of the token refresh in `requestAuthed`; `messageOf`, the progress with Cancel (`withCancel` in `environments.ts`) and the check for a zip are each written more than once in the new commands.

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

**#53 All Code and BML Search for AI assistants.** Size M. Blocked for now by the user's decision. Decide what an assistant may read or search.

**#54 All Code: group the scripts of one rule.** Size M. The condition, action and comment of one rule are in different folders now. Show them together under the rule.

**#55 All Code: warnings about variables.** Size M. They are off, because attributes of configuration are not known. Needs #17.

**#52 All Code in Analyze Code.** Size S. Count which data tables the scripts of rules and configuration use. Left out for now, because libraries would be counted twice.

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


====
for commerce/bml utility, make sure the metadata has a button for each operation they can perform using right click of the file like generate developer document, review/ code/regenerate, comment print , conver to string builder and others if any

Since the meta tab will have a lot of buttons, we will have to add a tab
1) Default
2) Review
3) Code score ->we will work on this later
4) Documentation->it will have the developer document button. when clicked, let it show the .md embedded. also let users copy it. also show last generated document there if any 

add a right clic koption and also an button on tthe panel that says remove commented code . it shuld remove all the code which is commented in teh code 
 right click on a BML util file and say get latest from server also on metadata as a button. it should call the util

In the metadata panel also show creation date, last modified 

show live table logo. let user mark tables as im,portant by right clicking. option to see flat view of tables and folder view. sort the table based on data, only show important tables.

create a detailed guide on settings and what ech setting implies and why to change it and its impact. 
add a link to the bottom panel where we added customer environmet link an option for the setting of this extension

using playwright, fetch all the log

in the getting started guide, also show top 20 shortcuts to use in vscode

on the data table netadata, the dates are in different format. make sure they use the same format
add a right click option. when a user right clicks on an editor where a bml file is open, it should open the metadata if its not open. if open it should bring that to front

if environment x is selected and you click on button in thelink below that should be selected when settings open

when either writing the code ourselves or AI generating the code, when a local variable is declared say x="Test" automatically add a comment next to it //String suggesting the type of the attribute. it helps in clarity

if extension is installed associate the vscode with the .bml. open the BML file in the code workspace folde in other (opened from explorer)

 tasks need to be sorted based on date descending. Also when we click tasks, we need to see more details like file download etc
 search based on tasks
 filter based on success/failure/running
 data table search operations
 one folder under tree that says free BML workspace, ask config/commerce and other categories
 next to each step in manage cstomer environment, also mention a 1 line description of what it does
 place to see where all a variable is used


In the BML search, enable ctrl F on the result panel. As of now result shows a fixed text. user shuold be able to search on that pae itself which can be local text search.
also color the default keywork string in a specific color when the result of the original search is rfeturnend
Help identify what other filters we can apply to make the search more useful
think of adding complex functionlaity like search for code which contains more than one keyword or contians one but not other or some complex scenario. also maybe type of code. some of thsi search might be directly enabled by API or you might have to work locally on this based on rsults
For each search result, also show more details like- if its a commerce, mention if its at transaction level or line level, what is the category of the code. same for configuration, mention at what level it is defined.
Also above the search results, show a tabular representation of the results that shows one row for each result . like row 1, commerce utility, 3 occurances, row 2 recommedation rule, x poduct family, 10 occurances and so on. make these checkbox enabled all selected by default and user can click deselect all and select some. then a button that shows show selected results.




Auto Update values for multiple attributes after running formulae 

Auto Update values for multiple attributes before running formulae 

Move both these under Auto-Update
   for each example in BML inbuild funcytions, add a button that says copy example


   add a button to run all steps in manage customer environments 
   add an option to right click and delete a folder for environment from explorer
   can the progress bar when an operation is being performed like zip download etc also show a live counter as of how many seconds have elapsed?
   ensure user cannot click on another button in steps while one is in progress