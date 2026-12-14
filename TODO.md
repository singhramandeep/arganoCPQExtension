# TODO

- Rename a script's `variableName` across files.
- "Compare with another environment" command.
- Optional LLM-based code generation inside the editor. Offline AI instructions and language-model tools already ship. Do not send customer scripts to a third-party completion service.

## Distribution

- Publish the packaged `.vsix` as a GitHub release and have people pick it up from there. Until the location is decided, the user guide says to get the file from the extension owner; update its install and upgrade sections once the release location exists, and consider a "check for a newer version" command.

## Onboarding

The Welcome page **Get Started with Oracle CPQ BML** walkthrough already ships (0.1.22). Still to do:

- Add a guided 3-step flow that runs the first time a workspace with BML files is opened (and can be re-run from the Command Palette):
  1. **Set up customer environment**: require the user to enter customer details (customer name and at least one environment: name, type, URL, user name, password) and create the `<customer>/<environment>/` folder structure with `.bmlenv.json` in the workspace folder.
  2. **Fetch BML code**: run **BML: Download Environment Code** (`adminMeta` zip) into `<customer>/<environment>/`.
  3. **Fetch commerce attributes**: run **BML: Fetch Commerce Attributes** (prompting for process, transaction, and transactionLine variable names with defaults `oraclecpqo`, `transaction`, `transactionLine`) to save the attribute metadata JSON locally.
- Until onboarding is completed, BML files stay read-only or editing is blocked with a prompt to finish setup, so scripts are never written outside a known customer and environment. Decide how to handle existing workspaces that already have the folders, and how a user can skip it on purpose (for example for a scratch file).

## AI & Variable Verification

- Add `//VERIFY_VARIABLE` comment tag support for AI-generated BML: when a line ends with `//VERIFY_VARIABLE`, suppress the `undefined-variable` error on that line, show an Information diagnostic ("Variable needs verification") in the Problems panel, dim the line in the editor (VS Code cannot change font size per line), and provide a **Mark variable as verified** quick fix and editor context-menu action that removes the tag. Also add a view/list of all unverified variables across files. Pre-publish already counts leftover tags. It does not suppress the error or offer the quick fix.
- One-time attribute discovery: identify which common header (`_t`) and line (`_l`) attributes are standard vs custom from a real commerce environment (via CPQ API or export), update the `TODO` section in `resources/topics/26-system-variables.md` and `resources/topics/06-line-items.md` with the verified names, and feed them into undefined-attribute checks.

## Code Analysis & Stats

- Add serial numbers (`#`) to the Header and Line tables in `common-variables.md`.
- Generate a `stats.md` per environment during **BML: Analyze Code** summarizing: number of commerce processes, total header variables, total line variables, total BML files, most-referenced BML files (library call counts), and total lines of code.
- Allow marking entries in generated docs (e.g. `common-variables.md`) with `WRONG` so they are ignored by the tool and AI assistants.

## Hover & Variable Details

Commerce `_t` / `_l` attribute hover (label, type, usage, default, description) already ships. Still to do:

- Util parameters and assigned variables: show type, default value, and where the value is declared (meta file, header, or assignment). Parameter hover currently shows the type only.
- Attributes that are used in code but are missing from `attributes.json` (for example after a fetch that has not run yet): show a clear "not in attributes.json, run Fetch Commerce Attributes" message with a link to the command.
- An optional expandable table in the tooltip for long descriptions, with a link to open the full `attributes.json` entry.
- Decide how much of the JSON to show in the tooltip so it stays readable, and whether to keep the raw JSON view as a separate command.

### Data table hover (richer)

Today the data table hover shows state, column count, dates, folder, key columns and description. Still to do:

- List every column in the tooltip as a compact table: name, type, and flags for **Key** and **Indexed**. Cap long tables (for example the first 25 columns plus "and N more") with a link to the full `dataTables.json` entry.
- Show the indexes explicitly: a separate **Indexes** line listing indexed columns, and mark tables that have no index at all (a performance hint for `bmql` lookups).
- Show the **row count**. The current `dataTables.json` has no row count, so this needs a new REST fetch per table (candidate: `GET /rest/v19/adminCustom<TableName>?limit=1`, reading `totalResults`) and a new field in the data table schema. Make it opt-in or refresh-on-demand because it adds one call per table, and show "as of <fetched time>".
- Show when the data was last fetched, with a "stale, run Fetch Data Tables" hint when it is old.
- List the scripts that read the table (reverse references from `bmql` / data table calls) with a count and links.
- Warn in the hover when a `bmql` query filters on a column that is not indexed.
- Show the column's position (`order`) and flag columns that are referenced in code but do not exist in the table.

### Commerce attribute hover (richer)

Today the attribute hover shows header/line scope, type, label, usage, default and description. Still to do:

- Make the header vs line scope more prominent (for example a badge in the first line) and show the document or process the attribute belongs to.
- Show more fields from `attributes.json`: required, read-only, hidden, valid values or menu options, and last modified date when the API provides them.
- For menu or enum attributes, list the allowed values with their display labels.
- Show where the attribute is used: count of scripts that read or write it, with links (reuses the analysis data behind `common-variables.md`).
- Show whether the same variable name exists as both a header and a line attribute, and which one a given script context resolves to.
- Show the attribute's `_t` / `_l` sibling forms (for example `_t` vs `_l`) when both exist.
- Show whether it is declared in the script's `-meta.json`, with a quick fix to add it (extends the existing "Not yet declared" note).

## Commands, Command Palette & Context Menus

- Review every `argano.bml.*` command and decide, for each one, whether it belongs in the Command Palette, the right-click menu, or both. Several environment commands (`downloadEnvironment`, `fetchCommerceAttributes`, `fetchDataTables`, `analyzeCode`, `manageEnvironments`) show in the palette in every workspace. `commentAllPrints` and `prePublishCheck` act on the open `.bml` file and are palette-only.
- Remove commands that are not used or duplicate another command, or merge them into one command with a picker.
- Group the menu entries into named sections (for example "BML: Validate", "BML: Environment", "BML: Edit") with `group` values and `submenus` so the right-click menu stays short.
- Check that each command's `when` clause matches the file or folder it acts on, so none of them show up for the wrong file types.
- Update the user guide command table after the changes, and make sure `guide.test.ts` still passes.

## Diagnostics Suppression & False Positives

- **Ignore a specific warning:** let the user suppress a diagnostic on one line, for example with a `//bml-ignore string-concat-in-loop` comment, and offer a quick fix "Ignore this warning" that adds the comment. Ignored diagnostics must still be listed in the Problems panel as hidden, or in a summary, so they are not forgotten.
- **Ignore a rule for the whole project:** a `.bmlrules.json` (or a section in `.bmlenv.json`) that turns individual rules off or changes their severity, for example `string-concat-in-loop: off`. Apply it to the pre-publish check too, so a suppressed warning does not block publishing unless the user chooses that.
- Per-file exclusion for generated or vendor code, so pre-publish checks skip it.

## Completion & Editor Setup

- AI inline suggestions can invent library calls such as `util.Log(` or `util.logs(` that do not exist in the workspace. Decide whether to disable inline AI suggestions for `.bml` files (for example with a `[bml]` setting or a setting the extension writes) or to warn when an AI-suggested `util.`/`commerce.` name is not in the index.
- Cursor: a `"*.bml": "javascript"` file association in user settings stops this extension from running on `.bml` files. The user guide should tell people to remove it, and the extension should detect it and show a warning.

## Extension framework

From the [VS Code contribution points](https://code.visualstudio.com/api/references/contribution-points) and [extension guides](https://code.visualstudio.com/api/extension-guides/overview). Commands, menus, keybindings, settings, snippets, grammar, the Argano CPQ activity bar, the empty-customer welcome, JSON schema for meta and environment markers, language status, tree view, walkthrough, chat instructions, language-model tools, file decorations, and the language server already ship.

- **Document links** (`DocumentLinkProvider`): underline `util.` and `commerce.` calls and table names inside `bmql("...")` so Ctrl+Click opens the script or the table definition.
- **Custom editor for metadata** (`customEditors`): open `-meta.json` as the existing metadata form, with **Reopen With** for raw JSON.
- **Test Controller** (`tests.createTestController`): list `.bmlt` fixtures in the Testing sidebar once the admin download keeps those files.
- **Tasks** (`tasks.registerTaskProvider`): **Validate this file** and **Pre-publish check** under Terminal → Run Task, so they can be bound in `tasks.json`.
- **Timeline** (`TimelineProvider`): per-file history of validate, save, and deploy next to Git history.
- **Semantic token colors** (`colors` and `semanticTokenScopes`): keep parameter, commerce-attribute, and deprecated-function colors in every theme.
- **Chat skills and prompt files** (`chatSkills`, `chatPromptFiles`): turn the BML use-case prompts into slash commands in VS Code Chat.

Not planned unless the product changes: a BML debugger, notebooks, or a source-control provider (no local BML runtime), and a cloud language-model provider (customer scripts must stay on the machine).
