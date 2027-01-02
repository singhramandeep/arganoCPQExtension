# AGENTS.md

## Finishing a change

Run steps 1-6 in order after every code change, without asking first. Commit, push and publish (step 7) only when the user asks.

1. **Guides and README**: when the change is user-visible (commands, menus, keybindings, settings, features, install or upgrade steps), update the guide pages in `resources/guide/` that describe it, the texts in `scripts/guide/commands.ts` and `settings.ts` for a new or changed command or setting (then run `node scripts/guide/build-reference.ts`), and the pictures that show it (`npm run screenshots -- <name>`). A new feature needs a page or a section, and one line in `README.md`. Internal-only changes (refactors, tests, agent docs) skip this step. Done when no guide page, picture or README line contradicts the change.
2. **Version & CHANGELOG**: for every new feature or bug fix, bump the patch version in `package.json` and add a matching `## <version> (<date>)` entry at the top of `CHANGELOG.md`. Every line of the entry ends with a link to its guide page (the full GitHub address, `GUIDE_URL` in `src/shared/guides.ts`), or with `<!-- no guide -->` when no page is needed.
3. **Tests**: `npm test` passes, then `npm run e2e` (starts VS Code with the extension; slow the first time, it downloads VS Code into `.vscode-test/`). `node --use-system-ca scripts/e2e.mjs cpq` runs only the checks against the fake CPQ server, and `cpq --only "<part of a name>"` runs up to that check. While you build, run `npm test` and only the e2e checks the change affects. The full `npm run e2e` runs once, before step 6.
4. **Code review**: run the `/code-review` skill with fixed point `origin/main`. Spec source: the change's `CHANGELOG.md` entry plus the user's request. Ask it also whether the guide pages still say what the code does, because no test can. Done when both the Standards and Spec reports are shown to the user.
5. **Findings**: fix clear bugs in the change itself without asking, and report them. For every other finding, ask the user which ones to fix. For the fixes, repeat step 4, and step 3 with only the affected e2e part. The full `npm run e2e` must pass on the final code before step 6.
6. **Package, install and report**: for every new feature or bug fix, move the previous `.vsix` files from the project root into `releases/` (git-ignored), run `npm run package` to build `argano-oracle-cpq-bml-<version>.vsix` and deploy it to VS Code with `code --install-extension argano-oracle-cpq-bml-<version>.vsix --force`. Then give the user the new version number and the path of the `.vsix` in chat, and remind them to reload VS Code.
7. **Commit to GitHub**: when the user asks to commit to GitHub, commit on `main` (no extra branch) with the new `.vsix` (`git add -f`) in place of the old one, and push `main`. For a new version, also publish it with `gh release create v<version>`, the `.vsix` attached and marked latest. Start the release notes with the sentence from `upgradeInstruction()` in `src/shared/environment-setup.ts`, then the `CHANGELOG.md` entry.

### Batch mode

Use this instead of the order above when building the tickets of a batch spec (`/implement-spec`, or `/implement` on one of its tickets). A batch is one group of items in `TODO.md`, released as one version.

- **Branch**: one integration branch per batch, `batch/<name>`. Commits and merges on it, and on the ticket branches, need no extra request. Merge to `main`, push `main` and publish (step 7) only when the user approves the batch.
- **Each ticket**: code, tests and a passing `npm test` only. Do not touch `README.md`, `CHANGELOG.md` or the version in `package.json`, and do not run e2e, code review or packaging. Report the guide, README and changelog lines the ticket needs. Tickets that change the same source file run one after another.
- **Proof**: every ticket says how each acceptance criterion is proved: unit test, e2e test or by hand. By hand is only for what a test cannot show, such as appearance or a real CPQ call.
- **End of the batch, once**: steps 1-6 on the integration branch, with one patch version and one `CHANGELOG.md` entry that lists every item. For step 4 the spec source is the batch spec and its tickets. Then give the user one checklist of the by-hand checks, and delete the shipped items from `TODO.md`.

## Review status (read before changing validate, AI summaries, environments or packaging)

`REVIEW.md` holds the 0.1.47 review: bugs B1-B13 with use cases, ranked suggestions S1-S15, and the fix order in section 4. Its "Fix status" table says what is done. Update that table when you fix an item.

Fixed in 0.1.48 and 0.1.49 (keep these rules):
- B1: auto-validate runs only from `onDidSaveTextDocument`, through the `SerialQueue` in `src/shared/auto-validate.ts`, and never prompts. Do not bring back a `**/*.bml` file watcher for it.
- B2: no library code goes to a language model without the picker or `argano.bml.ai.librarySummaries = always`. Model choice stays vendor-neutral (`selectChatModels({})`), so Copilot, Claude and other providers all work.
- B3: `.vscodeignore` keeps files by exact pattern only. Never add a broad `!folder/**`.
- B7: CPQ URLs must pass `isSecureCpqUrl` (https, or http to localhost), checked in the form and again in `cpqRequest`.
- B9: `scripts/check-vsix.ts` reads the `.vsix` with `extractZip`, not `tar`.
- B5: Save and Deploy save the file and its meta first (`saveBeforePublish` in `src/client/commands/publish.ts`) inside `whilePublishing`, which keeps auto-validate off that file.
- B8: the server reloads a `.bml` from disk when its editor closes.
- Save/Deploy ask "Validate first?" for every status except `clean`, including never-validated (`unknown`) files. User decision, 2026-12-17.
- Deploy uses `adminMeta/actions/deploy` (runs BMLT unit tests), not `forceDeploy`. User decision, 2026-12-17.
- B4: `resources/examples.json` comes only from `node scripts/redaction/build-examples.ts` (anonymiser and leak check), then `node scripts/catalog/arity.ts`. Never copy anything from `samples/` into shipped files, and never write customer names into scripts; put them in the git-ignored `scan-report/banned-terms.txt`.
- B10: every CPQ request goes through `cpqRequest` in `src/client/cpq-api.ts`, which checks https, applies a time limit and is used with bounded body reads. Never call `fetch` or `response.json()` directly.

- B6: VS Code agents read AI settings through the `argano_bml_get_settings` tool; keep the `#bmlSettings` sentence in `bml.instructions.md` (Cursor/Antigravity strip it in `composeAiRules`).
- AI metadata lookup: agents find `metadata/<process>/common-variables.md` through the `argano_bml_find_metadata` tool (`#bmlMetadata`, `src/shared/metadata-locator.ts`) or the search patterns in `bml.instructions.md`. Keep the `#bmlMetadata` sentence there (other IDEs strip it in `composeAiRules`).
- AI tools and agent (0.1.55): tool logic lives in `src/shared/ai-lookups.ts` (pure) and `src/client/ai-tools.ts`; the agent is `resources/ai/bml-developer.agent.md`. A tool added to `package.json` must also be listed in the agent if the agent should use it (a test checks the names). `#bmlValidate` must stay non-prod only and must never save or deploy.
- B12: check file types with `isBmlPath` / `isMetaPath` (`src/shared/file-kinds.ts`), never a case-sensitive `endsWith(".bml")`.

- Claude Code support (0.1.57): MCP protocol in `src/shared/mcp-protocol.ts` (pure; the tool list comes from `package.json` `languageModelTools`, so a new tool reaches Copilot and Claude at once), the stdio server `src/mcp/stdio.ts` → `dist/mcp.cjs`, the bridge `src/client/mcp-bridge.ts` (127.0.0.1, random token, refuses requests with an Origin header), and the setup `src/client/claude-code.ts` + `src/shared/claude-setup.ts`. Write only to the user's home folder, never the workspace. Never overwrite a `~/.claude.json` that does not parse.

- AI must never read existing workspace `.bml`/`-meta.json` for names or patterns (0.1.59). For Claude Code a `PreToolUse` hook enforces it (0.1.60): policy in `src/shared/claude-hook-policy.ts` (pure, tested), program `src/mcp/claude-hook.ts` → `dist/claude-hook.cjs`. The hook must fail open. A test fails if any shipped AI text allows it again.

- Library header (0.1.104): `src/shared/library-header.ts` alone writes the header and its `Log:` lines. The text in `bml.instructions.md` and `34-oracle-bml-style.md` must stay the same as what it writes. Never add the header to an existing script; **Move to CPQ Library** is the only exception, for a script without a header comment.

- AI description (0.1.104): `src/client/ai-description.ts` runs before the status check in `publish.ts`, uses `chooseModel` with the Script review setting, and must never stop a Save or Deploy.

- Attribute notes (0.1.104, ADR 0013): `src/shared/attribute-notes.ts` alone decides the order of attributes and which are Wrong; `src/client/attribute-notes-store.ts` alone writes `attribute-notes.json` and the Markdown made from it, one change at a time. Never overwrite a notes file that cannot be read. A Wrong attribute stays known to the checks (`wrong` on the index entry) and is left out only where names are offered. The warning and the hover use the same text, `WRONG_MARK`.

- Commands that only mention customer code (0.1.102): `src/shared/command-mentions.ts` removes text that cannot read a file before the hook policy looks at a shell command. Remove only forms that are certainly text; anything unclear stays and is judged as before. `restIsSafe` lists the safe commands around it: extend that list, never turn it into a list of dangers. A Python or Node program that a command writes and then runs is a known gap; the Write tool allows the same. Add every new form to both lists in `test/shared/claude-hook-mentions.test.ts`: the mention, and the read that looks like it.

- Data table indexes (0.1.103): `src/shared/index-rules.ts` holds the limits (5 indexes, more than 5,000 records) and the only rule for "lacks an index": a key never counts. `src/shared/index-states.ts` alone decides used, unused, not certain or missing, with words and colours, for the tree, the report and the legend. The table page shows only Yes, No or Missing, from the same missing-index rule. Record counts come only from `src/client/record-counts.ts`, and nothing counts or reads a table without a click by the user.

- Explorer counts (0.1.103): `src/shared/script-size.ts` counts lines. `treeProvider.refresh({ keepCounts: true })` is for changes while the user types; it must never read the scripts again.

- Legend (0.1.103): `src/client/webviews/legend-html.ts` takes every row from the module that decides it (`statusLegend`, `markLegend`, `INDEX_STATES`, `TABLE_LOOKS`). Add a new state or colour there, never in the page.

- Duplicate declaration fix (0.1.105): `src/shared/rules/duplicate-declaration.ts` alone decides whether the first declaration can be removed, and any doubt means no fix. `src/shared/duplicate-declaration-fix.ts` only works out which characters go, and only for the exact text that was judged. It is an edit from the server, never a command that saves. `canRenameSecond` in the same rule decides whether the second one can get its own name; `src/shared/duplicate-declaration-rename.ts` makes the edits and refuses names. The command only asks for the name (`src/client/commands/rename-second-declaration.ts`) and never saves.

- Left-out files (0.1.105): `src/shared/left-out-files.ts` alone decides whether a script is left out and by which entries (`index.isLeftOut` in the server, `scriptRules` in the client). The lists of all rules files above a script are added together, unlike `rules`. Only the `syntax` code reports in such a file; Validate, Save, Deploy and Script status never look at it. `src/shared/left-out-edit.ts` alone decides how the `leftOut` lists change: never change a rules file that `parseRulesFile` rejects, and never delete one. "not checked" and the buttons in the Script panel come from `scriptRules`, and are drawn again through `onDidChangeRulesFiles` (`src/client/rules-files.ts`).

- Hover links (0.1.105): a command behind a link must be in `HOVER_COMMANDS` (`src/shared/features/hover-commands.ts`), and links are written with `commandLink`. A fetch link passes `{ scriptPath }`; the client looks up the environment. The `_t`/`_l` match is decided only by `matchingAttribute` in `src/shared/workspace-index.ts`.

- Names that are not found (0.1.105): `src/shared/features/not-found-docs.ts` holds the hover texts. They must agree with `undefinedVariableRule` in `src/shared/rules/variables.ts`; a test compares them. `line.<name>` has its own text there (`lineNameNotFoundMarkdown`).

- Skipped checks page (0.1.105): `src/shared/skipped-checks.ts` alone makes the rows and decides "no longer needed"; a new rule that can be turned off or needs metadata must be added to `rulesNotJudged` there, and one that lacks something only on some lines (a library without a Meta file, a column that is not saved) to `src/shared/lines-not-judged.ts`. A test fails until each rule is in exactly one of its two lists, `ALWAYS_JUDGED` (with the reason) or `CANNOT_JUDGE` (with an example), in `test/shared/skipped-checks.test.ts`. Comments are read only by `readDirectives` (`src/shared/suppressions.ts`). The buttons use `src/shared/skipped-checks-edit.ts`, change one comment in the editor, never save, and do nothing when the line is not the one on the page. The rows hold customer code: never write them to a file or log, or give them to an AI tool.

- Environment folder (0.1.105, 0.1.126): ask `EnvironmentService` where the folder of an environment is: `folderOf` (from a path), `anyFolderOf` (also when the environment is not in the settings), `environmentFolder` (from the names, null when there is none), `folderOrNew` (also the place for a new one) or `existingFolders`. Never build the path in a new command, and never use `workspaceFolders[0]` for it. The environment's own open folder wins over a `Customer/Environment` folder inside it; that one is never moved, merged or deleted.

- Fetch from an environment (0.1.126): every step that asks CPQ and saves files goes through `runFetch` (`src/client/environment-fetch.ts`), which alone decides what Cancel and a failure mean and what the message says. Ask for everything in `ask`, then write in `save`. `savePart` (Attribute Details) and `askExtra` (record counts) are the only exceptions (user decision, 2026-12-29). A command starts with `chooseEnvironment` (`src/client/choose-environment.ts`). What the user sees after a fetch follows `onDidFetch`, in one listener in `extension.ts`: never refresh in the command of a step.

- Saved metadata (0.1.126): `src/client/environment-metadata.ts` alone knows where `attributes.json`, `dataTables.json` and `system-attributes.json` are, reads them in the client and writes them. A damaged file counts as not available, also in the server (`WorkspaceIndex`). Change the data tables only with `updateSavedTables`, and change what it gives you, never a copy that was read before a request.

- Parameters named like an attribute (0.1.105): a parameter is never an attribute, also when the script assigns it. `attributeReads` (`src/shared/meta-actions.ts`), `undefinedVariableRule` and `wrongAttributeRule` all leave it out; a new check on attribute names must do the same.

- "Never used" checks (0.1.102): use `usedVariableNames` (`src/shared/analysis.ts`), never `readIdentifiers` alone, because a `bmql` query reads variables as `$name`.

- Script review (0.1.72): pure logic in `src/shared/script-review*.ts`, client in `src/client/script-review*.ts`, the shared model picker in `src/client/lm-models.ts`. Code goes to a model only through `chooseModel` (setting `argano.bml.ai.scriptReview`, user-level, separate from `librarySummaries`). Apply never saves and never runs on its own. The compile check uses `validateScriptText` (read-only, non-prod, saved password, never a prompt). Saved reviews hold customer code (`metadata/script-reviews.json`, ADR 0009): keep the hook, glob and rule-text protections, and never let an AI tool read it.

- REST version (0.1.106): `cpqRestBase` in `src/shared/environments.ts` alone writes `/rest/vNN`, from the environment's `restVersion`. Every URL builder in `cpq-api.ts` takes the environment, never a version. Only `fetchCommerceProcesses` tries other versions; a command never changes the version while it runs. The search stops at 401, 403, 407, 429, 502, 503 and 504, which say nothing about the version (user decision, 2026-12-26).

- Get Latest from CPQ (0.1.106): `src/shared/latest-library.ts` decides whether to replace, to ask or to do nothing. It reads the full download (`adminMeta`), because the answer of Oracle's endpoint for one library is not a Meta file. The status of a script fetched alone has `server.alone`, so its environment does not count as downloaded.

- CPQ tasks: `src/shared/cpq-tasks.ts` reads the answers and decides outcome, order and words; an unknown status is running, never finished. `src/shared/task-table.ts` alone decides criteria, filters, sort, when a task is **No longer on CPQ** (only in a list that was read to the end, or after a 404 for that one task) and who may be cancelled or deleted. CPQ can filter only by category; ask the user before using anything else in `q`. A filter never calls CPQ. The number of a migration can belong to another task: ask `hasNumberInTasks` (`src/client/task-reader.ts`) before a file, a cancel or a delete uses it.

- Task cache (ADR 0015): `src/client/task-cache.ts` alone reads and writes `cpq-task-cache/` in VS Code's global storage. It can hold customer data: keep the hook protection, never put it in the workspace, a log or an AI tool. Files of a type other than `non-prod` stay in memory, and `forgetProductionFiles` removes those of an environment that became one. Only tasks that certainly ended are kept as final.

- Task updates and Watch: only `src/client/task-watcher.ts` and the timer of the page in `src/client/commands/tasks.ts` read tasks without a click, with the saved password and never with a question. The page does it only while it is visible, and stops at the first error. Watching never starts by itself after a restart (user decision, 2026-12-28).

- Cancel and Delete of tasks: only on the CPQ Tasks page, behind `argano.bml.tasks.allowCancelAndDelete` (off, user settings), never on production, and `mayChangeTasks` is asked again after the question. Sent once, never repeated. No AI tool, key, menu or Command Palette entry (user decision, 2026-12-28).

- Commerce operations (0.1.106): never on production, with no setting for it (user decision, 2026-12-26, TODO #48). `canRunCommerceOperation` in `src/shared/commerce-operations.ts` alone decides that, for the menu and for the command, which reads the environment from the settings, never from the row. No AI tool, key or Command Palette entry starts one. Never send the request a second time.

- Global storage (0.1.106): use `steadyState(context.globalState)` (`src/client/steady-state.ts`) where a value is read again soon after it was written. VS Code sends each change back about 0.1 seconds later, over newer ones.

- Attribute lists (0.1.90): `src/shared/attribute-lists.ts` alone decides the `-meta.json` list and the BML name of an attribute. System means "in `metadata/system-attributes.json`" or `_system_*`, never `usageType` (ADR 0010). Header names that start with `_` get the main document prefix. Return strings keep the `attributes.json` spelling. Keep `bml.instructions.md` and `03-meta-json.md` in agreement (a test checks).

- Manage Customer Environments (0.1.91): the panel (`src/client/commands/environments.ts`) owns the page state and draws the page again after a message; the page script posts messages and handles small display changes only. Step order, numbers and which step comes next are decided only in `src/shared/environment-setup.ts` (the page hides the whole section until a password and the processes are saved): use `setupStepTitle()` in code, never a typed "Step N". Rows and process lists from the page are checked in `src/shared/commerce-process-options.ts`; the settings parser in `src/shared/environments.ts` only skips incomplete and repeated rows.

- Selected commerce processes (0.1.92, ADR 0011): `src/shared/selected-processes.ts` alone decides whether a process's code or metadata may be used. Every new directory walk, `findFiles` or tool that reads scripts or `metadata/<process>/` must filter with it (`service.isUnselected(path)` in the client, `index.isUnselected(path)` in the server). Never combine attributes or usage counts of two processes, and never delete a process folder without the warning in `src/client/process-cleanup.ts`.

- All Code (0.1.107): `src/shared/all-code.ts` alone turns a location of CPQ into a place on disk. The files in `all-code/` are copies without a Meta file: every new directory walk, `findFiles` or lookup must leave them and `open-workspace/` out (`ALL_CODE_FOLDER`, `OPEN_WORKSPACE_FOLDER`, `workspaceScriptOf`), except the usage counts, and they are never sent to CPQ. They hold code of every process, also unselected ones (the exception in ADR 0011). Keep the hook protection.

- Global BML Workspace (0.1.108): the files of All Code keep CPQ's own folders on disk; `src/shared/all-code-tree.ts` alone arranges them for the Explorer and decides what a deleted script is. Get All Code (`ALL_CODE_STEP`) is optional: no other step waits for it. Results of BML Search hold customer code: they stay in memory (`src/client/commands/bml-search.ts`), never in a file, a log or an AI tool. Scripts of unselected processes are hidden (ADR 0011). Nothing is reported in All Code (user decision, 2026-12-26).

- Open Workspace (0.1.109): `src/shared/open-workspace.ts` alone decides where a copy lies, its category, its state and which CPQ version it is compared with; `src/client/open-workspace.ts` alone writes there. Get All Code never touches the folder. A copy is never sent to CPQ: ask `workspaceScriptOf` before any server command. No library lookup, reference or rename finds a copy or a file of All Code (`documentPaths`, `entries`, `referencesTo`). The `-cpq.json` beside a copy holds customer code: keep the hook protection.

- Usage counts of server scripts (0.1.109): `src/shared/server-scripts.ts` alone decides which scripts of All Code and the Open Workspace count, for the hover and for Analyze Code: each script once, no libraries, rules only of a known and selected process, configuration only for data tables. The variable name of a process comes from `all-code-index.json`, never from `label` in the settings, which is free text of the user.

- Script types (0.1.110): `src/shared/script-types.ts` holds the only list of Script types and Rule groups, for every customer, and decides what each must return. Add a type or a confirmed return value there and in the topics 37 or 38, never in the Explorer or a check. An unknown type is shown with a warning and gets syntax checks only. The type a user chose is in `open-workspace/script-types.json`; the file and its CPQ path never change.

- Configuration attributes (0.1.111): `src/shared/config-attributes.ts` alone decides which attributes a script of a product can use, their order and whether an unknown name is wrong, a hint or not known (`missing`). Every reader asks `index.configAttributes(path)` in the server or `usableAttributes` in the client. A product with a request that failed is not complete, so nothing is reported there. Menu options are read only after a click and are not saved.

- Types of configuration attributes (0.1.112): `bmlTypeOf` in `src/shared/config-attributes.ts` alone turns a CPQ type into a BML type. Ask for the type of a value with `expressionTypesIn(ctx)` (`src/shared/value-types.ts`), never with `expressionTypes` alone in a rule; only the JSON array loops do, because no attribute is a JSON array. Wrong warnings are worse than none: a type that Oracle does not describe clearly (HTML, Date, a menu with several values) stays unknown. `attribute-type` reports only where both types are certain. All Products comes from `withAllProducts`, also for files that were saved before; in doubt it changes nothing.

- Reviews of search results (0.1.112): stay in memory (user decision, 2026-12-26). Save a review only with `writeSavedReview(uri, ...)`, which checks that.

- Names for the user (0.1.114): `src/shared/cpq-names.ts` alone writes `CPQ name (variable name)` and decides which name wins. In the client ask `service.processTitle(...)` for a process and `productNamesOf(root)` for products; in the server `index.processTitle(path, process)`. A title is never an identifier: paths, settings, row data and AI tools keep the variable name.

- Setup steps, one at a time (0.1.115): the command of every step is registered with `asStep` (`src/client/step-lock.ts`), which holds the only lock. Something that holds the lock and starts a step passes `{ isPart: true }`. `src/client/run-all-steps.ts` asks everything before the first step; it never overwrites changes that are not saved to CPQ, or deletes folders, on an answer of an earlier run (user decision, 2026-12-27). What a step asks is in `STEP_INPUT` in `src/shared/environment-setup.ts`: change it when a step asks something new.

- Progress (0.1.115): use `withElapsed` (`src/client/progress.ts`), never `vscode.window.withProgress`, and `withTook` for the message at the end.

- Library rows (0.1.115): the label is the CPQ name with `.bml`; code, settings and Copy Variable Name use `variableName` of the row (user decision, 2026-12-27). Marks in All Code come from `src/client/downloaded-marks.ts`, which pairs as Compare Libraries does.

- Library pairs (0.1.114): All Code knows a library by its CPQ name, a download by its variable name. `src/shared/library-match.ts` alone pairs them, with the name from the Meta file, and says "not certain" instead of guessing; never compare a file name of All Code with a folder of the download. `hideLibraries` stays off and without a check until the user decided with Compare Libraries (user decision, 2026-12-27).

- Versions of a search result (0.1.114): `src/client/result-versions.ts` alone decides which version on this computer counts (copy, library, All Code), for the page, the Explorer and the search on this computer. After a change of files call `searches.forgetVersions()`.

- Excluded processes (0.1.110): `isExcludedScript` in `src/shared/server-scripts.ts` hides scripts of unselected processes in All Code and BML Search, always with the number hidden. Copies in the Open Workspace are never hidden.

- Setup steps (0.1.110): `ALL_STEPS` in `src/shared/environment-setup.ts` holds group, order, title and purpose, optional steps included. Name a step with `setupStepTitle`, never with a typed number.

- Script panel (0.1.122): `src/shared/script-options.ts` alone holds the options, their tab, and why one is grey (`whyNot`); a new script option of the menus must be added there or to `NOT_IN_PANEL` (a test checks). A button runs the command of the menus and holds no logic. `src/client/script-panel.ts` owns the state and sends only the parts that changed: never set `webview.html` again for the same script, or the user loses what they type. Other code reaches the panel only through `src/client/panel-link.ts`: `openPanelTab` when the user asked for a tab, `panelTabReady` when something is finished, which never moves a user who did not wait for it there. Results of checks (`src/client/script-results.ts`) can quote customer code: in memory only.

- Script details (0.1.109): the Script panel shows them (`src/client/script-details.ts`). All Code is read-only through `files.readonlyInclude` in `configurationDefaults`, so that Get All Code can still replace the files. A search result opens as a document in memory and reaches the disk only when the user chooses Edit in Open Workspace.

- Debug prints (0.1.97): `src/shared/debug-prints.ts` alone decides whether a `print` can run; every check or command about prints uses `activePrints`. The switch is a local variable, `DEBUG_PRINT` (any name with "debug" counts, for older scripts); one read from the site (`globaldictget`) is never taken as off. The one exception is `collectedDebugText` there, which finds debug text that is saved up instead of printed (`debug-text-collected`), also when the switch is off. The AI format is in `31-debug-performance.md`, the setting is applied in `src/shared/debug-print-setting.ts`.

- JSON array loops (0.1.98): `src/shared/json-array-loops.ts` finds `for item in <JsonArray>` and rewrites it. It reports only a type that `expressionTypes` (`src/shared/return-type.ts`) is certain of. The user confirmed that CPQ rejects the direct loop.

- Look of the pages (0.1.100): before adding or changing a webview page, read `docs/UI-GUIDE.md`. CSS and colours live only in `src/client/webviews/theme.ts`, and every page is built with `page()` and the pieces in `html.ts`. `test/client/webview-theme.test.ts` checks it; never loosen that test to make a page pass. The blue band and the red one for production are the only fixed colours (user decision, 2026-12-24).

- Link to the CPQ server (0.1.99): `src/shared/server-link.ts` alone builds the address, from the settings and the script's folder, and never calls CPQ (user decision, 2026-12-24). Whether CPQ has a script comes from `serverPresence` in `src/shared/script-status.ts`.

- Developer document (0.1.101, ADR 0012): `src/shared/developer-document.ts` puts the code and the dependencies table in; the model gives only segment starts and explanations. Never let the model return code. Documents hold customer code and stay in `bml-developer-docs/`, outside `metadata/`: keep the hook, rule-text and process clean-up protections.

- Script status (0.1.96): `src/shared/script-status.ts` alone decides the status, mark, colour and words of a script; `src/client/validation-tracker.ts` stores and shows it. It never calls CPQ. Record a result only for the exact text that was sent (`recordResult`). The `**/{*.bml,*-meta.json}` watcher in `extension.ts` only repaints; it must never validate (B1).

- Built-in functions (0.1.93): `resources/catalog.json` is generated, never edited by hand. `scripts/catalog/build.ts` merges Oracle's help pages with the CPQ function API (`api-syntax.json`, `api-additions.ts`): the API wins on syntax and types, our longer texts stay unless they contradict the API (`wrongTexts`, listed in `docs/catalog-corrections.md`), and examples are written by us, never copied from the API, except a short one that looks wrong (user decision, 2026-12-24): keep that with a `cautions` entry that says why and list it in `docs/catalog-corrections.md`. The Explorer folders are in `src/shared/function-library.ts`; `scripts/catalog/folders.ts` puts each function in one. The 0.1.92 data is in `backups/built-in-functions-0.1.92/`.

- Downloads keep the user's changes (0.1.116, ADR 0014): `updateDecision` in `src/shared/update-decision.ts` alone compares the three versions and decides what happens to a script; `applyCpqVersion` first leaves out an answer that is too old, and `noteCreatedScript` makes a conflict for a reused name. Only `applyCpqVersion` (`src/client/apply-download.ts`) writes a version of CPQ over a file without a question. Never move the fetched version forward to a version that the user did not decide about, or the next comparison finds no conflict. Close a conflict with `clearConflict(path, decided)`, so that a newer one stays open. Back up with `versions.backUp` before any other replacement. An answer counts only for the version of CPQ that was shown. Take `versions.mark()` before CPQ is asked and pass it on: an answer of CPQ older than a Save or a decision is never used. Everything that creates a library calls `noteCreatedScript`.

- Check before Save and Deploy (0.1.117): `mayReplace` in `src/shared/publish-check.ts` alone decides whether sending may replace what CPQ has; `src/client/publish-check.ts` asks CPQ. It runs in `beforeSend` of `runServerAction`, on exactly the text that is sent, and nothing may come between it and the upload except storing. CPQ's answer for one Util library can only prove "the same"; any difference means the full download. Never skip it silently, and never for production. Take `versions.mark()` before the text to send is read: a download during the check can move the fetched version forward, and then the old text must not go. Once a change is found there is no "Anyway"; the one exception is a script outside its environment's folder, where no Conflict can be kept.

- Stored versions (0.1.116): `src/client/script-versions.ts` alone reads and writes `bml-versions/` in VS Code's storage. It holds customer code: keep the hook protection, and never put it in the workspace, a log or an AI tool. `stopForConflict` in `publish.ts` runs again just before sending; keep both calls.

- BML Search (0.1.119): `src/shared/search-request.ts` alone decides what CPQ is asked, which can only be one text without looking at capital letters; `src/shared/search-terms.ts` alone decides which scripts match, the counts and the marks. `src/shared/search-preview.ts` alone picks the lines of a preview, for the page and for the tooltip in the Explorer, which is made only when the mouse is on the row (`resolveTreeItem`). `src/shared/search-table.ts` alone holds the rows, filters, sort, ticks and the limit of 200. A filter never calls CPQ. The level comes only from the location that CPQ sends; never guess it from code. Build marked code from `matcher.ranges` and escape each piece.

- Panels of BML Search (0.1.125): saving and the document are closed panels above the table, shown after a search; the document only for an open saved search (user decision, 2026-12-29). They stay on the page while hidden, because the draft is read from their fields. The boxes for the name open when one has text.

- Saved searches (0.1.123, ADR 0016): `src/shared/saved-searches.ts` alone decides what a saved search holds, how it is read, compared, exported and imported, and which ticks and filters count for other results. It holds no code; `src/client/saved-searches-store.ts` alone stores it, in VS Code's storage, by customer. `src/shared/change-request.ts` alone makes the document: it holds customer code and is written only where the user chooses, the one exception to "results stay in memory". Location in it is worked out from the CPQ path and always called experimental. `src/shared/call-to-action.ts` alone makes the prompt: never add code, script names, the customer or the environment to it.

- Names of configuration rules (0.1.119): show them with `shownNameOf` (`src/shared/all-code-tree.ts`), only where the Rule group is beside the name, with the full name in the tooltip. Never use the shown name for a path, a match with CPQ or a file (user decision, 2026-12-28).

- Name (0.1.120): the extension is **Oracle CPQ BML Workbench**, the side bar **CPQ Workbench** and its first list the **CPQ Explorer**. The ID `argano.argano-oracle-cpq-bml`, the `argano.bml.*` settings, the name of the `.vsix` and the GitHub address never change: with another ID people would have two copies and lose their settings and passwords (user decision, 2026-12-28).

- Guides (0.1.120): four guides in `resources/guide/`, in the order of `contents.json`; each fact is on one page only, and other pages link to it. `src/shared/guides.ts` alone reads links, anchors and search; `src/client/webviews/guide-html.ts` draws the page. The extension and GitHub show the same Markdown, so use no HTML and only relative links. `user-guide/settings.md`, `user-guide/commands.md` and `README.md` there are generated: never edit them. A new page of the extension gets a **Help** link through `HELP`. "Guide" means only these; the pages about the BML language are BML Topics.

- Pictures (0.1.120): only from `npm run screenshots`, in the light theme, with the made-up customer Acme. Never add one by hand, and never show a real customer, site or user name (user decision, 2026-12-28).

- Rule folders (0.1.119): `arrangeAllCode` in `src/shared/all-code-tree.ts` alone puts scripts in the folder of their rule, by name, because CPQ sends no ID. The order of the Script types is that of `SCRIPT_TYPES` (user decision, 2026-12-28). `returnTextOf` in `src/shared/return-text.ts` alone picks the return statement that names such a row; it is customer code, so never write it to a log. "Script 2" is only a label: `copyOf` in `src/shared/script-types.ts` gives the number, which stays the same in the Open Workspace.

- Copies of a rule (0.1.119): `ruleScripts` in `src/shared/all-code-tree.ts` alone says which scripts belong to a rule, and `src/client/rule-copies.ts` copies them from All Code, without a call to CPQ. A copy that is there is never changed (user decision, 2026-12-28).

- Configuration copies (0.1.125): `src/shared/config-meta.ts` alone decides the names of a configuration script and what its `-meta.json` holds. The lists follow the code; only `addedNames` are the user's. The checks never read this file, CPQ never gets it, and a script of All Code never has one. A name gets a warning only when `missing` is `wrong` and the CPQ version does not use it, as in `configurationScope`.

- Insert in Code (0.1.125): `src/shared/insert-name.ts` writes the text. It needs a cursor that the user placed (`clicked` in `script-panel.ts`), because VS Code also puts one at the start of a script it opens. It never saves.

- Library use (0.1.124): `src/shared/library-users.ts` alone decides which scripts call a library and which libraries a script calls, for the Script panel and the developer document. It runs in the server (`LIBRARY_USE_REQUEST`), its answer holds no code, and it is never written to `-meta.json`, because that file goes to CPQ. Its walk over All Code and the Open Workspace counts as usage counts, so the setting `countInAnalysis` turns it off.

- Libraries in a developer document (0.1.124): `src/shared/document-libraries.ts`. The user chooses each time whether the code of the called libraries goes to the model, also with the setting `always`. Real calls are copied after the reply and never sent (user decision, 2026-12-29). Their code blocks are marked `bml example`, or `isDocumentOf` takes them for the script.

- Summaries by AI (0.1.124): `summaryStateOf` in `src/shared/library-directory.ts` alone decides whether a library is changed, missing or current. Only what the model gets counts: code, name and description. The hash says whether a model wrote the summary.

- PDFs (0.1.124): colours, printable characters and code boxes are in `src/shared/pdf-text.ts`. `src/shared/markdown-pdf.ts` makes a PDF of a saved developer document, without a model. `src/client/document-rows.ts` alone lists the documents for the CPQ Explorer, without those of unselected processes, and finds the script of a document.

- Selected rows (0.1.119): the Explorer allows several selected rows, and VS Code gives a command only the clicked row first. Every entry of `view/item/context` that works on one row must end with `&& !listMultiSelection` (a test checks). `src/shared/selected-scripts.ts` decides titles, comparisons and the paths in a zip. A zip goes only where the user chooses.

- Search by name (0.1.119): `isNameMatch` in `src/shared/search-terms.ts` looks at the full name of CPQ, with the Rule group. CPQ is never asked for a name: without a text for the code, every script is fetched (`EVERY_SCRIPT`).

- Ticks in Run All Steps (0.1.119): `stepMarkOf` in `src/shared/pending-steps.ts` alone decides whether a step has a tick. A step loses it when the run starts and gets it back only when it has succeeded.

- Long work in a step (0.1.119): a loop over many files must pause with `breather` or `withPauses` (`src/shared/breathe.ts`), or the seconds in the notification stop. Do all the work inside `withElapsed`.

- Internal files (0.1.119): `src/shared/internal-files.ts` alone lists what the File Explorer hides. Never hide a file that the user edits by hand or that an AI rule tells AI to open.

- Deleting (0.1.119): `src/client/commands/delete-customer.ts` alone deletes a customer or an environment from the settings, for the Explorer and the page. The folder goes first, to the Recycle Bin; when that fails, the settings and the password stay.

- Updates (0.1.127, ADR 0018): `src/shared/update-check.ts` alone decides which message is shown and whether a file may be installed; `src/client/update-source.ts` alone calls GitHub and sends nothing about the user or a customer. The automatic check only reads the redirect of the releases page. Never install or reload without a click (user decision, 2026-12-30). "Installed, needs a reload" counts only a folder that is newer than the window, because profiles share the folder. The addresses are fixed in the code: never add a setting for them.

- Environment tag (0.1.128): `src/shared/environment-tags.ts` alone holds the list, the tag that a name says, the type of a tag and which tags are used. The name stays free text and is the folder, the key of the password and the key everywhere in the code; show `environmentTitle`, `environmentLabel` or `placeLabel`, in the client `service.labelOf` when only the name is known. Make a place with `placeFor`. The tag and the type change only when the user saves the connection, never by themselves (user decision, 2026-12-30). A feature that compares environments asks for a missing tag first.

- Attribute IDs (0.1.128): `id` in `attributes.json` and `configuration-attributes.json` is missing when CPQ did not send it, never 0. `hasIds` says only that the version that saved the file keeps IDs. An ID never takes part in deciding what belongs to All Products.

- Mode of an environment (0.1.129): `isReadOnly` in `src/shared/environments.ts` alone reads the mode; `src/shared/read-only.ts` holds the words. Every call that changes a CPQ site asks `stopForChange` (`src/client/change-check.ts`) first, and `cpqRequest` refuses it again. List each new CPQ call in `src/shared/cpq-calls.ts` as read or write (a test checks). An environment that exists never gets a mode by itself.

- Access (0.1.129, ADR 0019): `src/shared/access.ts` alone decides what the rules of the administrator allow and with which words; the mode comes before it. Ask it through `src/client/access-gate.ts`. A new command, page button or AI tool needs its entry in `src/shared/permissions.ts` (a test checks), and is registered with `registerCommand`, `onPage` or `runTool`. Just before a change on CPQ ask `askAccessNow`. Without a service, or without an answer, the work goes on; only changes on production stop after 24 hours (user decision, 2027-01-01).

- Access service (0.1.129): `src/client/service-api.ts` alone calls it, with the address in `src/shared/service-address.ts`; while that is null nothing is asked, recorded or refused. `src/shared/service-contract.ts` holds every field that may be sent: never add code, prompts, search texts, attribute values, file paths, CPQ user names or error texts. A new field needs a new contract number. What a super admin can save needs a limit in the database that fits the contract, or nobody gets changes any more. Never put a secret key in the repository.

- Activity (0.1.129): `src/client/activity-recorder.ts` makes the entries for actions and `src/client/line-recorder.ts` those for lines. A command that writes a script tells `src/client/script-writes.ts` from which group the lines are. The name question has no disclaimer and gives no false reason (user decision, 2027-01-01); the guide page **Access and activity** says what is recorded, so change it when that changes.

- AI limits (0.1.129): one action takes one generation, through `src/client/generations.ts`, and gives it back without an answer. The write hook (`src/mcp/assistant-write-hook.ts`) must fail open and looks only at writing `.bml` files; it is not the protection against reading, which stays in `claude-hook-policy.ts`. Copilot runs its hook with PowerShell on Windows and stops every tool when a hook fails: keep one command for each shell in `copilotHookFile`, and always exit with 0.

- Messages and My Access (0.1.129): a message of the administrator is only text: show it through `notificationText` and `escapeHtml`. `src/shared/my-access.ts` takes every reason from `access.ts`.

- Access console (0.1.129): `console/` and `service/` are never in the `.vsix`. The console uses `access.ts`, so nothing it imports may need Node. Make HTML only with `html` from `console/src/html.ts`. The migrations in `service/migrations/` can already be in use: add a file, never change one. Test with `npm test` and `npm run test:console` in `service/`. A new migration also gets a row in `STEPS` in `service/setup.ts` (a test checks). The sign-in is kept for 7 days from the code (user decision, 2027-01-01), only through `console/src/session-store.ts`.

- Console dashboard (0.1.129): `console/src/figures.ts` alone calculates shares, changes, periods and the estimate of hours saved; `inboxOf` in `console/src/model.ts` alone decides what is in the Inbox. Never rank people, and never show the estimate without the word estimate and its assumptions (user decisions, 2027-01-01). The PDF (`report` in `dashboard.ts`) has two pages and no names of people, computers or scripts. Customer and type of a site come from `access.sites`. Colours are Argano's brand colours at the top of `style.css`: orange means AI and turquoise typed, in every chart; no inline styles, because the security policy refuses them.

- CPQ users, what CPQ sends (0.1.130): `src/shared/cpq-users.ts` alone knows how users and groups are asked for and read, `src/shared/cpq-user-writes.ts` alone how they are changed. Every assumption is in these two files, and none was tried on a real site yet. `null` means "not known": never show, filter or compare it as "no", "never" or "empty".

- Users, when a change is refused (0.1.130): CPQ removes each access permission that is not sent, so they can be changed only when `readWholePermissions` is certain that the list is whole, and only those with access are sent. A login that exists in two companies has no group changes (`sharedLoginProblem` in `src/shared/cpq-user-writes.ts`), and a new user gets no two groups with one variable name (`newUserProblems`), until the trial on a real site shows how CPQ tells them apart.

- Users, what the lists show (0.1.130): `companyLabels` in `src/shared/user-directory.ts` alone decides when the company is shown. A filter that is set is never hidden behind **More filters**. A path on the page starts at the folder of the environment, with the full path in the tooltip.

- CPQ users are personal data (0.1.130, ADR 0020): `src/client/users-store.ts` alone reads and writes `users-and-groups/`. Its `.gitignore` is written first and deleted last. Production stays in memory unless the user ticked it in this run. Phone and address are never stored. Never put a name, login, email or group in a log, a notification, an activity entry or an AI tool. Keep the hook protection (`src/shared/claude-hook-users.ts`): no file there is allowed by naming it.

- Users and groups, who decides what (0.1.130): `user-changes.ts` what a change is, `user-references.ts` Used or Possible, `user-search.ts` filters, sort and the limit of 200, `users-explorer.ts` the rows and words of the CPQ Explorer, `users-step.ts` the companies and words of Step 9, `group-access.ts` which access is read and shown (all in `src/shared/`). Drawing rows never asks CPQ and never starts a search. Found references stay in memory, and nothing found is "No reference found", never "not used". `src/client/group-access.ts` asks one question at a time, and none after CPQ refused the login.

- Changing a CPQ user (0.1.130): only through `sendUserChange` (`src/client/change-user.ts`), which reads the user again, sends once, never repeats, and fires `onDidChangeUser`; pages follow that event. `src/shared/user-gate.ts` alone decides mode, production and the login of the extension; ask it through `src/client/user-change-gate.ts`. `src/shared/user-edit.ts` holds the fields, differences, copies and warnings, `src/client/user-status.ts` inactivate and activate. One user at a time, always after a question, with no AI tool, key or Command Palette entry.

- Passwords of CPQ users (0.1.130): `src/client/password-part.ts` is the only part that takes one. It is in the fields of the page and in the one request, never in a setting, file, log or message. Generate only with `crypto.randomInt` (`src/shared/memorable-password.ts`).

- CSV (0.1.130): `src/shared/csv.ts` alone writes CSV, for the extension and the console: `toCsv` for a file, `toWorkbookCsv` only for `csvToXlsx`. `src/shared/user-export.ts` holds the columns for users and groups.

- Size of the task cache (0.1.130): wait for `cacheWritten()` before `cacheSize`, or a list that is still being saved is missed.

- India time (0.1.129): every day, week and month of activity and AI limits is in India time (user decision, 2027-01-01): `src/shared/india-time.ts` in code, `access.local_day` and `access.day_start` in the database. Never cut an ISO text to get a day.

All review bugs B1-B13 are fixed. Unused VS Code framework capabilities and where they apply are in `CAPABILITIES.md` (section 3 has the order). Next: features S2 (BMLT tests), S6 (Validate as an AI tool), S3, S4, S5 from `REVIEW.md` section 3.

## Agent skills

### Specs

A spec that comes out of a brainstorming session (`/grill-with-docs`, `/to-spec`, `/to-tickets` and the like) goes in `specs/<name>/SPEC.md`, its tickets in `specs/<name>/issues/`. Always use the `specs/` folder of the main checkout, `C:\Users\RamandeepSingh\workspaces\arganoCPQExtension\specs`, also when you work in another worktree: Git ignores it, so a worktree does not get a copy. Never commit or publish a spec or ticket, also not with `git add -f`, and do not put new ones in `.scratch/` or `TODO/` (user decision, 2026-12-28).

### Issue tracker

GitHub Issues in `singhramandeep/arganoCPQExtension`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
