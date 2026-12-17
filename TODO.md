# TODO

## Pending now (updated 2026-12-17, build 0.1.56)

Review bugs B1-B13 are fixed (`REVIEW.md` section 5). The AI agent and lookup tools ship (0.1.55-0.1.56).

### Release housekeeping
- Commit 0.1.48-0.1.56. Nothing is committed yet; `git status` shows all of it as local changes.
- Run the `/code-review` step from `AGENTS.md` on those changes.

### Check on a live system
- **Deploy** now uses `deploy` (runs BML unit tests). After the first real deploy, check the **Argano BML** output: a failed unit test must show as a failure. Oracle does not document the log wording.
- **BML Developer agent** in a new chat: it should find metadata with `#bmlMetadata` (fixed in 0.1.56 for folder paths) and look up names with `#bmlAttribute`.
- **Agent tool names**: the agent lists tools as `argano.argano-oracle-cpq-bml/bmlAttribute` etc. If the chat shows them as unknown, switch to the tool `name` form (`argano_bml_find_attribute`).
- **`#bmlValidate`** and **`#bmlDiagnostics`**: not run outside tests yet.
- **Auto-validate on save** and the **AI summary model picker**: unit-tested only.

### Next framework work (`CAPABILITIES.md`, in order)
1. A1: MCP server, so Claude Code and other agents get the same BML tools.
2. A3 and A4: a skill (`chatSkills`) for the long rules, and prompt files (`chatPromptFiles`) as slash commands.
3. E1: Workspace Trust (block Download, Save and Deploy in untrusted folders).
4. B1 and B3: workspace symbols (Ctrl+T), document highlight, linked editing, selection range, range formatting.
5. B2: refactor and `source.fixAll.bml` code actions.
6. C1: quick diff against the last downloaded or deployed copy.
7. D1: Testing API (validation as tests, BMLT later).
8. A6 `@bml` participant, E2 deep links, E3 authentication provider, E4 sidebar environments panel, B4 paste edits.

### Next CPQ features (`REVIEW.md` section 3)
- S2 BMLT unit tests in the Testing panel, S3 run a Util function on the server, S4 compare environments, S5 `@bml` participant.

## Backlog

- Rename a script's `variableName` across files.
- "Compare with another environment" command.
- Optional LLM-based code generation inside the editor. Offline AI instructions and language-model tools already ship. Do not send customer scripts to a third-party completion service.

## Distribution

- Publish the packaged `.vsix` as a GitHub release and have people pick it up from there. Until the location is decided, the user guide says to get the file from the extension owner; update its install and upgrade sections once the release location exists, and consider a "check for a newer version" command.

## AI & Variable Verification

`//VERIFY_VARIABLE` support ships (0.1.37): an information note instead of the undefined-variable error, a dimmed line, and **Mark Variable as Verified**. Still to do:

- A view or list of all unverified variables across files.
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

The richer data table hover ships (0.1.37): columns, indexes, cached row count, fetch date and staleness, using scripts, unindexed WHERE columns and unknown columns.

### Commerce attribute hover (richer)

The scope badge, process, using scripts, the header-and-line note and the add-to-meta link ship (0.1.37). Still to do (needs a sample `attributes.json` from the API with these fields):

- Show more fields from `attributes.json`: required, read-only, hidden, valid values or menu options, and last modified date when the API provides them.
- For menu or enum attributes, list the allowed values with their display labels.
- Show the attribute's `_t` / `_l` sibling forms when both exist.

### Configuration attributes

- Fetch configuration attributes per product family, product line and model: `GET /rest/v19/productFamilies/{pf}/attributes`, `.../productLines/{pl}/attributes` and `.../models/{m}/attributes` with `showParentAttrs=true`. Save them next to the commerce attributes and use them in hover, completion and undefined-attribute checks for configuration scripts.

## Commands, Command Palette & Context Menus

- Remove commands that are not used or duplicate another command, or merge them into one command with a picker. None has been removed yet. The palette was trimmed by hiding 14 commands, so they still exist for buttons, menus and shortcuts.
- Check that each command's `when` clause matches the file or folder it acts on, so none of them show up for the wrong file types.
- Decide whether `Sync AI Rules` should be hidden in VS Code, where it does nothing useful.

## Diagnostics Suppression & False Positives

Same-line `//bml-ignore <rule>` comments and `.bmlrules.json` (workspace or environment, the nearest wins) ship (0.1.37), in diagnostics and the pre-publish check. Still to do:

- A quick fix "Ignore this warning" that adds the comment.
- A summary of ignored diagnostics so they are not forgotten.
- Per-file exclusion for generated or vendor code, so pre-publish checks skip it.

## Completion & Editor Setup

- AI inline suggestions can invent library calls such as `util.Log(` or `util.logs(` that do not exist in the workspace. Decide whether to disable inline AI suggestions for `.bml` files (for example with a `[bml]` setting or a setting the extension writes) or to warn when an AI-suggested `util.`/`commerce.` name is not in the index.
## Extension framework

From the [VS Code contribution points](https://code.visualstudio.com/api/references/contribution-points) and [extension guides](https://code.visualstudio.com/api/extension-guides/overview). Commands, menus, keybindings, settings, snippets, grammar, the Argano CPQ activity bar, the empty-customer welcome, JSON schema for meta and environment markers, language status, tree view, walkthrough, chat instructions, language-model tools, file decorations, and the language server already ship.

Document links for `bmql` tables, the `-meta.json` custom editor and the `bml` tasks ship (0.1.37). `util.` and `commerce.` calls already open with Ctrl+Click through Go to Definition.

- **Test Controller** (`tests.createTestController`): list `.bmlt` fixtures in the Testing sidebar once the admin download keeps those files.
- **Semantic token colors** (`colors` and `semanticTokenScopes`): keep parameter, commerce-attribute, and deprecated-function colors in every theme.
- **Chat skills and prompt files** (`chatSkills`, `chatPromptFiles`): turn the BML use-case prompts into slash commands in VS Code Chat.

Dropped: **Timeline** (`TimelineProvider`) for validate, save and deploy history. It is still a proposed API, which an extension installed from a `.vsix` cannot use.

Not planned unless the product changes: a BML debugger, notebooks, or a source-control provider (no local BML runtime), and a cloud language-model provider (customer scripts must stay on the machine).
