# TODO

- Publish changed scripts back to CPQ (confirm for prod).
- API to fetch the current attribute lists.
- Convert string concatenations (`+`) to `stringbuilder` (diagnostic + quick fix / code action).
- Find all `print` statements across an environment and provide a quick fix / bulk command to comment them out.
- Rename a script's `variableName` across files.
- "Compare with another environment" command.
- Optional LLM-based code generation.

## Documentation

- Add a VS Code "Get Started" walkthrough (Welcome page) with clickable steps for installing, setting up environments and creating a first script. Each step needs its own Markdown file.

## Distribution

- Publish the packaged `.vsix` as a GitHub release and have people pick it up from there. Until the location is decided, the user guide says to get the file from the extension owner; update its install and upgrade sections once the release location exists, and consider a "check for a newer version" command.

## Onboarding

- Add a guided 3-step onboarding flow that runs the first time a workspace with BML files is opened (and can be re-run from the Command Palette):
  1. **Set up customer environment**: require the user to enter customer details (customer name and at least one environment: name, type, URL, user name, password) and create the `<customer>/<environment>/` folder structure with `.bmlenv.json` in the workspace folder.
  2. **Fetch BML code**: run **BML: Download Environment Code** (`adminMeta` zip) into `<customer>/<environment>/`.
  3. **Fetch commerce attributes**: run **BML: Fetch Commerce Attributes** (prompting for process, transaction, and transactionLine variable names with defaults `oraclecpqo`, `transaction`, `transactionLine`) to save the attribute metadata JSON locally.
- Until onboarding is completed, BML files stay read-only or editing is blocked with a prompt to finish setup, so scripts are never written outside a known customer and environment. Decide how to handle existing workspaces that already have the folders, and how a user can skip it on purpose (for example for a scratch file).

## AI & Variable Verification

- Add `//VERIFY_VARIABLE` comment tag support for AI-generated BML: when a line ends with `//VERIFY_VARIABLE`, suppress the `undefined-variable` error on that line, show an Information diagnostic ("Variable needs verification") in the Problems panel, dim the line in the editor (VS Code cannot change font size per line), and provide a **Mark variable as verified** quick fix and editor context-menu action that removes the tag. Also add a view/list of all unverified variables across files.
- One-time attribute discovery: identify which common header (`_t`) and line (`_l`) attributes are standard vs custom from a real commerce environment (via CPQ API or export), update the `TODO` section in `resources/topics/13-system-variables.md` and `resources/topics/03-line-items.md` with the verified names, and feed them into undefined-attribute checks.

## Code Analysis & Stats

- Add serial numbers (`#`) to the Header and Line tables in `common-variables.md`.
- Generate a `stats.md` per environment during **BML: Analyze Code** summarizing: number of commerce processes, total header variables, total line variables, total BML files, most-referenced BML files (library call counts), and total lines of code.
- Allow marking entries in generated docs (e.g. `common-variables.md`) with `WRONG` so they are ignored by the tool and AI assistants.

## Completion & Editor Setup

- AI inline suggestions can invent library calls such as `util.Log(` or `util.logs(` that do not exist in the workspace. Decide whether to disable inline AI suggestions for `.bml` files (for example with a `[bml]` setting or a setting the extension writes) or to warn when an AI-suggested `util.`/`commerce.` name is not in the index.
- Cursor: a `"*.bml": "javascript"` file association in user settings stops this extension from running on `.bml` files. The user guide should tell people to remove it, and the extension should detect it and show a warning.

## Editor Features (VS Code language features not yet used)

- **Document Symbols** (`documentSymbolProvider`): populate the Outline view and breadcrumbs with parameters, assigned variables, and `util.` / `commerce.` calls.
- **CodeLens** (`codeLensProvider`): clickable links above a library script, such as "3 references", "Edit metadata" and the environment name.
- **Sidebar tree view** (`TreeDataProvider`): an "Argano BML" view listing Customers, Environments and Util/Commerce libraries, later also unverified `//VERIFY_VARIABLE` items.
- **Call hierarchy** (`callHierarchyProvider`): "who calls this `util.` script?" and "what does this script call?" as trees.
- **Semantic tokens** (`semanticTokensProvider`): colour parameters, `_system_*` variables, `_t` / `_l` attributes and deprecated functions differently from plain variables.
- **Folding ranges** (`foldingRangeProvider`): fold `{ ... }` blocks, multi-line comments and `// region` sections.
- **Walkthroughs** (`contributes.walkthroughs`): the interactive Get Started page described under Documentation above.