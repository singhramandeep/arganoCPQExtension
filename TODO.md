# TODO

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
----------------
user should be able to right click on commerce libraries and bml utilities parent folder and he should see a new library in right click dropdown. 

## Feature backlog

From `CAPABILITIES.md` (VS Code features, A–E) and `REVIEW.md` section 3 (CPQ features, S). Status as of 0.1.67.

Already done: A1 MCP server for Claude Code (0.1.57), A2 BML Developer agent (0.1.55), A5 metadata tools such as `#bmlAttribute` and `#bmlLibraries` (0.1.55), S1 fixes for B1 and B2 (0.1.48), S6 Validate as an AI tool (`#bmlValidate`, 0.1.55), S7 MCP server for other AI tools (Claude Code only; Cursor and Antigravity still use rule files), B1 workspace symbol search (Ctrl+T, 0.1.71).

### VS Code framework features

- **A1b. MCP server in VS Code's own registry** (`mcpServerDefinitionProviders`). Registers the same `argano-bml` server with VS Code, so Copilot, and any other agent that reads VS Code's MCP list, gets the tools that way. Today only Claude Code uses the MCP server.
- **A3. Copilot skill** (`chatSkills`). Ships the BML rules as a skill that Copilot loads only when a task needs it, instead of attaching about 11 KB of rules to every `.bml` request. Requests get smaller, and replies come back faster.
- **A4. Prompt files** (`chatPromptFiles`). Adds ready-made slash commands to the chat, such as `/bml-new-commerce-library`, `/bml-review` and `/bml-fix-validation`. Each one runs a fixed, tested prompt, so results are the same every time and nobody has to retype long instructions.
- **A6 / S5. `@bml` chat participant.** A chat participant you call with `@bml`, with commands such as `/generate`, `/explain`, `/review` and `/fix-validation`. The extension controls the prompt and picks the right metadata itself, which works even when the user doesn't choose the BML Developer agent.
- **B2. Refactor and "fix all" code actions.** Moves the existing commands (convert to string builder, add `print` statements and so on) into the light-bulb menu as refactors. Adds a "fix all" action that can run on save, such as replacing every `+` string concatenation in a loop.
- **B3. Smaller editor features.** Highlights every use of the variable under the cursor, adds smart selection (expand selection to the enclosing block), and folds `if`/`for` blocks. Each one makes everyday editing faster.
- **B4. Smart paste.** When you paste a JSON sample into a `.bml` file, it offers to turn it into BML (`jsonput` or `json()` code that builds the same structure). It could also paste a list of attribute names as a ready-made `bmql` select.
- **C1. Quick diff against the last download or deploy.** Gutter marks show the lines changed since the file was last downloaded or deployed. You can see exactly what you're about to send to the server before you deploy.
- **C2. Timeline view.** A per-file history of Validate, Save and Deploy. *Blocked:* the API is still a VS Code proposal, so an extension installed from a `.vsix` can't use it.
- **D1. Testing panel (Test Explorer).** Each script shows as a test whose pass or fail comes from server Validate, so you can run one, a folder or all and see the results in one tree. BMLT unit tests (S2) plug into the same tree later.
- **E1. Workspace Trust.** Blocks Download, Save and Deploy in a folder you haven't marked as trusted, so a cloned or unknown folder can't send code to a customer's environment. Editing and diagnostics still work in restricted mode.
- **E2. Deep links** (URI handler). A link such as `vscode://argano.argano-oracle-cpq-bml/open?env=DEV&script=…` opens VS Code at that script. Useful in tickets, chat messages and documentation.
- **E3. Accounts entry for CPQ environments** (authentication provider). Shows your CPQ environments under VS Code's Accounts menu, where you can sign in, sign out and see which ones have a saved password. Later it could support OAuth for CPQ in Fusion (S10).
- **E4. Sidebar panel for environments.** A richer view in the Argano CPQ sidebar listing each environment with its last download, last deploy and validation status, plus one-click actions. It replaces several command-palette steps.

### CPQ features

- **S2. BMLT unit tests.** Downloads the `.bmlt` test files with the scripts, lists them in the Testing panel, and runs them through Oracle's Developer Toolkit test endpoint. Results appear as pass or fail per test, with the server's message on failure.
- **S3. Run a Util function on the server.** A "Run…" link above a Util library asks for each parameter's value (the names come from its `-meta.json`) and calls Oracle's debug endpoint. Shows the return value and the log, so you can test a function without building a quote.
- **S4. Compare with another environment.** Opens a side-by-side diff of a script against the same script in another environment folder (for example DEV against TEST), or against the version currently deployed on the server. It shows drift before you deploy.
- **S8. Configuration attributes.** Fetches the product family, product line and model attributes (see "Configuration attributes" above). Configuration scripts then get the same hover, completion and undefined-attribute checks that commerce scripts have.
- **S9. Validate and deploy a single Util function.** Uses Oracle's newer Util Library REST endpoints to validate or deploy one function, without sending the whole Developer Toolkit bundle. It's faster, and there's less risk of deploying something you didn't mean to.
- **S10. CPQ running inside Oracle Fusion.** Oracle's 26B release brings the Developer Toolkit to CPQ in Fusion. This adds an environment type with Fusion's base path and sign-in, which is likely OAuth instead of a password.
- **S11. "Ignore this warning" quick fix.** A light-bulb action that adds the `//bml-ignore <rule>` comment for you, plus a list of every ignored warning so they don't get forgotten. (Also listed under Diagnostics Suppression above.)
- **S12. Rename across files.** Renames a script's `variableName` and updates every `util.` or `commerce.` call to it in the environment, using the references the language server already finds.
- **S13. Faster diagnostics.** Switches to pull diagnostics, so VS Code asks for problems only in the files it shows, instead of the server rechecking every open file on each keystroke. Large environments stay responsive.
- **S14. Release channel with update check.** Publishes each `.vsix` to one place (GitHub Releases first) and adds a "newer version available" notice inside VS Code. No more passing files around by hand. (See Distribution above.)
- **S15. Same BML colours in every theme.** Adds default colours for the extension's semantic tokens (attributes, parameters, deprecated functions), so BML looks the same in every VS Code theme. (Also listed under Extension framework above.)

## Diagnostics

- Quick fix for the duplicate declaration warning (a variable created twice with `dict()`, `json()`, `jsonarray()` or `stringbuilder()` without being used in between): remove the unused first declaration or rename the second one. Deferred because it deletes code, so it needs its own design.
------------------
add a knowledge base
variable name copy from explorer
data table data view
show all files which have javascript
loop inside loop
bmql inside loop
count print statments across the code 
string concatenations

add code evaluation criteria


add some mechanism to capture usage. how many times validate is called,save,deploy
how many lines of code has been edited/created

when new BML is created force the user to enter description and aso add date, 

show problems of the current BML file , right now it shows all
show the indexes as green if they are used in BMQL , red if they are missing in any BMQL