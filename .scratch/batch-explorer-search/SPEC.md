# Batch: Argano Explorer and BML Search (0.1.119)

Agreed with the user on 2026-12-28. Terms: `GLOSSARY.md`. Branch: `batch/explorer-search`. One release.

## Facts found before the decisions
- CPQ's search has one confirmed filter: "contains this text", without case. AND, OR and NOT are not confirmed, so they are done on this computer.
- CPQ gives Transaction or Transaction Line only for a Commerce Library Function. The location of a rule or action has process, type and name only.
- ArganoCPQTest is a Customer without Environments in the user settings. Customer rows have no `contextValue`, so no right-click menu. The dropdown of Manage Customer Environments lists Environments only.
- `withElapsed` takes its time from the clock but draws once a second, rounded down. Suspected, not measured: it stands still while the extension host unpacks and writes files. Each step of Run All Steps starts its own count.
- `stepItem` and `optionalStepItem` (`src/client/webviews/environments-html.ts`) tick a step from earlier runs, also during Run All Steps.
- The AI rules tell Copilot to find files in `metadata/` with a search, and `files.exclude` can hide files from that search.

## Tickets

### 1. Metadata panel from the Explorer and the status bar
- **Open Metadata Panel** in the right-click menu of every `.bml` row of the Argano Explorer.
- A status bar button while a `.bml` file is active, hidden otherwise.
- Scripts of All Code and copies in the Open Workspace show their Script details, as now.
- Proof: unit test of the menu's `when` clause against every script `contextValue`, with suffixes (Changed, Conflict); e2e for the command from a row. By hand: look of the button.

### 2. Guide users to the Argano Explorer
- Show the Argano Explorer when a workspace with an Argano environment opens, once per window.
- When a `.bml` is opened from the File Explorer, one message, once per user, with a button that selects the script in the Argano Explorer. If VS Code cannot tell where a file was opened from, show it for the first `.bml` that was not opened through the Argano Explorer.
- One setting turns off both.
- After every update, What's New and Manage Customer Environments say: "Work in the Argano Explorer. Script status, Save, Deploy, Conflicts and Search are there.", with **Open Argano Explorer**. On the Manage page it stays until the user closes it, and returns after the next update.
- Proof: unit tests of when each message is due; e2e for the button and the setting.

### 3. Hide internal files in the File Explorer
- Hidden: `*-meta.json`, `all-code/` and its index files (`all-code-index.json`, `all-code-paths.txt`), `*-cpq.json`, `.bmlenv.json`, `script-reviews.json`.
- Visible: `.bml`, the rest of `metadata/`, rules files, `bml-developer-docs/`.
- **Show All Files** and **Hide Internal Files** switch it for the workspace, and keep the user's own `files.exclude` entries.
- First check every `findFiles` in `src`: `**/.bmlenv.json` in `src/client/onboarding.ts` must still find the file.
- README says that hidden files also leave VS Code's search and Quick Open.
- Proof: unit test that nothing the AI rules tell AI to open is hidden; e2e that onboarding, the Metadata panel, All Code and the Open Workspace still work.

### 4. Delete Customer and Delete Environment
- Customer row: **Delete Customer**. With no Environments, a simple confirmation. Otherwise it deletes the settings, passwords and folders of all its Environments.
- Environment row: **Delete Environment** deletes settings, password and folder. **Delete Environment Folder** stays and keeps the settings.
- One warning lists scripts not deployed, Open Workspace copies and production Environments, and says that settings and passwords cannot be restored. Folders go to the Recycle Bin. Nothing is deleted on CPQ.
- Folder first: if it cannot be deleted, keep that Environment's settings and password and say so. A folder that is itself open in VS Code is never deleted; the warning says that it stays.
- Runs under the step lock. Reuse the clean-up of the existing `deleteCustomer` and `deleteEnvironment` actions.
- Manage Customer Environments lists Customers without Environments, with Delete Customer.
- Not included: deleting single libraries, processes or All Code.
- Proof: unit tests of the warning and the order; e2e with an empty Customer, a Customer with two Environments, and a folder that cannot be deleted.

### 5. Seconds counter
- Measure first: log the largest gap between two draws during a download with many scripts. Then fix the cause found, for example by giving control back between files.
- Goal: never more than about one second behind a watch while a step works.
- Work after the notification closes (library directory, usage counts) must be inside the count too.
- Proof: a test with many files that fails when the gap is too long. By hand: compare with a watch on a real download.

### 6. Ticks and times during Run All Steps
- At the start every step loses its tick. "Last run" and the time taken stay visible. Steps that were not chosen say "Not in this run".
- A step gets its tick when it finishes. The "n of 8 done" count follows the ticks.
- After a failed or cancelled run, chosen steps that did not finish stay without a tick until they run successfully. This is display only: files from earlier runs stay usable and no step is blocked by it. Steps that were not chosen get their earlier state back when the run ends.
- Shows `Step 3: 12 s · Total: 1 min 40 s`, on the page and in the notification.
- Proof: unit tests of the state for chosen, not chosen, finished, failed and cancelled; e2e of one run that stops halfway.

### 7. Search: combine keywords
- Three boxes: **Contains all of**, **Contains any of**, **Does not contain**. One of the first two is required. One keyword per line, so that a keyword can have spaces.
- **Match case**, **Whole word** and **Ignore comments** are applied on this computer.
- Requests: with "all of", one request with its longest keyword. With only "any of", one request per keyword, joined by script.
- The same rules decide for the files on this computer.
- One pure module decides whether a script matches and counts the occurrences. The text is never written to a log.
- Proof: unit tests of the module; e2e against the fake server for all, any, not and a combination.

### 8. Search: details of each result
- Commerce: category, process, Rule group, Script type, and Transaction or Transaction Line. For rules and actions: "Level not given by CPQ". Never guessed from the code.
- Configuration: category, product, Product level, Rule group, Script type. Util: category only.
- Everything comes from `categoryOf` in `src/shared/all-code-tree.ts`; the document of a library is added there.
- Proof: unit tests with a location of each kind, an unknown type and a renamed document.

### 9. Search: table, filters, highlight and Ctrl+F
- A table above the results, one row per script: checkbox, name, category, process or product, level, occurrences, modified. Sortable. The hover of occurrences gives the number per keyword.
- All rows start selected. **Select All**, **Deselect All**, **Show Selected Results**.
- Filters: area, process or product, level, Rule group, Script type, modified date, different on this computer. They work on the results already loaded and never call CPQ. Select All and Deselect All act on the rows that the filters show.
- Pages of 25 go. Up to 200 selected scripts are shown in one list. Above that the first 200 are shown, with a clear note to select fewer because Ctrl+F finds only what is on the page.
- Keywords are highlighted in the code with one colour from `theme.ts`, in light, dark and high contrast.
- Ctrl+F opens VS Code's find box on the page (`enableFindWidget`).
- The rows in the Argano Explorer show all results of the search, not the filters or the selection.
- Results stay in memory. Read `docs/UI-GUIDE.md` first.
- Proof: unit tests of filters, selection, sort, the limit of 200 and safe escaping of highlighted code; e2e of Show Selected Results. By hand: colours, and Ctrl+F.

## Order
1, 2, 3, 4 and 5 can start at once, but 1, 2, 3 and 4 change `package.json`, so one after another. 6 needs 4 and 5 (same page and same counter). 7, then 8, then 9. Then steps 1-6 of `AGENTS.md`, once, with one `CHANGELOG.md` entry.

## By hand at the end, on a non-production site
- Delete ArganoCPQTest from the Argano Explorer.
- A download next to a watch.
- One search with all three boxes, compared with CPQ's own search for the first keyword.
- Copilot still finds `common-variables.md` with internal files hidden.

## Added on 2026-12-28 (second and third round with the user)

### 10. A folder for each rule
- In All Code and the Open Workspace, below the Rule group: a folder for each rule, also for a rule with one script. Display only.
- Scripts of one rule: the same name, in the same Rule group and the same process or product. CPQ sends no ID, so two rules with one name share a folder. Groups that are not rules (Email, Modify and so on) work the same way.
- Below the rule: a folder for each Script type, only when the rule has scripts of more than one type. Otherwise the type is in grey on the rule's folder. No empty folders.
- Order of the types: that of `SCRIPT_TYPES`, the condition first; unknown types last, by name.
- Several scripts of one type (`(duplicate)` on disk) are `Script 1`, `Script 2` and so on, with lines and the modified date in grey. The tooltip has the full file name and the first lines of code.
- BML Search stays a flat list.
- Proof: unit tests of the arrangement; e2e finds the row of a script below its rule.

### 11. Compare scripts
- Select rows of scripts, right-click, **Compare Selected Scripts**: libraries, All Code, Open Workspace and search results, also of different environments. While several rows are selected, only this and **Export as Zip** are in the menu.
- Two: side by side. Three to ten: the one that was right-clicked is the base, the others are compared with it in one tab. A message names the scripts with the same code as the base.
- A folder with `Script 1`, `Script 2` and so on has **Compare Scripts**, with Script 1 as the base. More than ten: the user picks.
- Proof: unit tests of the plan; e2e of two and of three scripts.

### 12. Export as Zip
- For selected scripts, one script, or a folder of scripts. The user chooses the place each time.
- Folders follow the Explorer, files keep their full names, only `.bml`. A note says that the zip holds customer code and that the protection against AI does not cover it.
- Proof: unit tests of the names in the zip; client test of the export.

### 13. Search by name
- **Name contains all of**, **Name contains any of**, **Name does not contain**: one text per line, without looking at capital letters, on the full name of CPQ with the Rule group.
- Without a code keyword, all scripts come from CPQ as in Get All Code and the names are filtered here. With one, CPQ searches as before and the names are filtered after it.
- Proof: unit tests; e2e of a search by name only.

### 14. Edit a whole rule
- **Edit in Open Workspace** (details panel, search page): when the rule has two or more scripts, a list asks **This script only** or **Whole rule: name (n scripts)** with the types. It asks each time. No question for one script or a library.
- Copies that are there are never touched; a message gives the numbers.
- **Copy Rest of Rule (n)** in the details panel, beside **Open in Open Workspace** and on the copy, until nothing is missing.
- **Edit Rule in Open Workspace** on the folder of a rule in All Code, without a question.
- Search result: the clicked script comes from the search, the others from All Code, with its date in the list. Without the rule in All Code: one script, and a message about Get All Code.
- Afterwards only the clicked script opens; from a folder the first one.
- Proof: client tests of question, copies and messages; e2e of one script and then the rest.

### 15. Name of numbered scripts
- A script that was `Script 2` is called by its last return outside every `if` and loop, else its last return, on one line and at most 60 characters. `Script 2` is in grey before the lines. Without a return it stays `Script 2`. The order stays by number.
- Also in the list and the titles of a comparison. Not in BML Search, file names or a zip.
- Proof: unit tests of the choice; client test of the rows; e2e of the title of a comparison is unchanged for rows without a number.
