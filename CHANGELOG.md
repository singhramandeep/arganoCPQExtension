# Release Notes

All notable changes to the **Argano Oracle CPQ BML Extension** are documented here.
`test/resources/guide.test.ts` enforces that every released version in `package.json` has an entry below.

## 0.1.13 (2026-12-09)

- **Batch Validation (`BML: Validate All Modified Files`)**: validates every modified (`●`) or previously failed (`✗`) `.bml` file tracked in the workspace against its CPQ server in one pass, updating diagnostics, badges, and CodeLens.
- **Pre-Publish Checklist (`BML: Pre-Publish Check`)**: audits modified `.bml` scripts (or the active editor) for validation status, `//VERIFY_VARIABLE` tags, undeclared libraries, `print` statements, loop string concatenations, `bmql()` inside loops, and cyclomatic complexity.
- **Loop String Concatenation → `stringbuilder()` Quick Fix**: warns on `x = x + ...` inside `for`/`while` loops (`string-concat-in-loop`) and offers an automated quick fix converting it to `stringbuilder()`, `sbappend()`, and `sbtostring()`.
- **Bulk `print` Commenter (`BML: Comment All print Statements`) & Quick Fix**: adds a one-click **Comment out print statement** quick fix and a bulk command to comment out all `print` statements in the current file or entire workspace.
- **Cyclomatic Complexity & Size Warnings**: calculates cyclomatic complexity (warns > 15), block nesting depth (> 4), script size (> 300 lines), and `bmql()` calls inside loops (N+1 query warning).

## 0.1.12 (2026-12-09)

- **Commerce attribute intelligence (`attributes.json` wired into the LSP)**:
  - **Commerce attribute autocomplete**: typing inside a commerce `.bml` script now autocompletes header (`_t`) and line (`_l`) attributes from `metadata/<process>/attributes.json` with their scope, type, label, default value, and description.
  - **Attribute hover tooltips**: hovering any known commerce attribute shows its CPQ label, scope (`header` / `line`), data type, usage type, default value, description, and whether it is declared in `-meta.json`.
  - **Smarter undefined-attribute checks & quick fixes**: flags unknown names as possible typos when `attributes.json` is present, and offers a single exact quick fix (`Add '<name>' to mainDocAttributes` or `subDocAttributes`) for valid CPQ attributes missing from `-meta.json`.
  - **Auto-meta sync on save**: saving a commerce `.bml` file automatically adds used CPQ header and line attributes found in `attributes.json` to `mainDocAttributes` / `subDocAttributes` in `-meta.json` (when `argano.bml.syncMetadataOnSave` is enabled).

## 0.1.11 (2026-12-09)

- **Clean/Dirty/Failed file indicators & last-verified timestamp**:
  - Downloading code from CPQ (`BML: Download Environment Code`) marks every fetched `.bml` file as **clean** (`✓` green badge in Explorer & editor tabs).
  - Editing either the `.bml` file or its sibling `-meta.json` hashes both together and marks the file **dirty** (`●` yellow badge) until re-validated—or automatically **clean** again if edits are reverted.
  - Running **BML: Validate on CPQ Server** marks the file **clean** (`✓` green) on pass or **failed** (`✗` red) on failure, with the full timestamp in the hover tooltip.
  - Displays a clickable **CodeLens** banner at line 1 of every CPQ `.bml` file showing the status and last-verified timestamp (e.g. `✓ Verified on DEV · 2026-12-09 01:00`).
  - Persisted in VS Code's `workspaceState` so no extra files are written to the workspace.

## 0.1.10 (2026-12-09)

- **Validate on CPQ Server toolbar icon & shortcut**: changed the editor title bar icon for **BML: Validate on CPQ Server** from `$(cloud-upload)` to `$(verified)` and added the keyboard shortcut `Ctrl+Alt+V` (`Cmd+Alt+V` on macOS) when editing `.bml` files.

## 0.1.9 (2026-12-09)

- **Improved CPQ Server Validation UX (`BML: Validate on CPQ Server`)**:
  - Shows a clickable status bar badge on pass (`$(check) BML Validated (<env>)`, auto-clearing after 10s or on edit) and on failure (`$(error) BML Validation Failed (<env>)`, clearing on edit).
  - Success toast includes a **Show Log** button without hijacking the bottom panel; failure focuses the **Problems** panel when line-numbered errors exist (or **Output** otherwise) and offers **Show Problems** / **Show Output** buttons.
  - Reads the live editor buffer (for both `.bml` and `-meta.json`) so unsaved edits can be validated immediately.
  - Automatically clears stale `CPQ Server Validate` diagnostics when the `.bml` file is edited.
  - Ignores zero-error summary lines (`0 errors`, `no errors`) in `parseValidationLog` to prevent false-positive failures.

## 0.1.8 (2026-12-08)

- **Validate on CPQ Server (`BML: Validate on CPQ Server`)**: zips the selected `.bml` file (using the current editor buffer, including unsaved edits) and its sibling `-meta.json` in their CPQ folder layout, posts to `POST <url>/rest/v19/adminMeta/actions/validate` via `multipart/form-data` with Basic Auth, unzips the server's validation log, displays pass/fail notifications, logs the full output to **Argano BML**, and surfaces line-numbered errors in the **Problems** panel. Available via Explorer right-click, editor right-click, editor title bar icon, and Command Palette.

## 0.1.7 (2026-12-08)

- **Analyze Code (`BML: Analyze Code`)**: scans all downloaded `.bml` scripts and `-meta.json` files in an environment, matches used header and line variables against `metadata/<processVarName>/attributes.json`, and generates `<workspace>/<customer>/<environment>/metadata/<processVarName>/common-variables.md` sorted by usage count with `Variable Name`, `Label`, `Type`, `Description`, `User Description`, and `Used In`. Re-running preserves any custom `User Description` edits. Also available as an **Analyze code** button in **BML: Manage Customer Environments**.
- **AI instructions (`resources/ai/bml.instructions.md`)**: updated to consult `common-variables.md` (and `attributes.json`) when mapping business terms to exact CPQ variable names.

## 0.1.6 (2026-12-08)

- **Parsed commerce attributes (`attributes.json`)**: **BML: Fetch Commerce Attributes** now extracts only `label`, `description`, `userDefault`, `variableName`, `type` (`displayValue`), `usageType` (`displayValue`), and `dateModified` for both transaction and transactionLine, saving them into a single JSON file per commerce process at `<workspace>/<customer>/<environment>/metadata/<processVarName>/attributes.json`.
- **Multiple commerce processes in Environment Setup**: **BML: Manage Customer Environments** now lets you configure one or more commerce processes per environment (auto-defaulting the 1st to `oraclecpqo`, 2nd to `oraclecpqo_bmClone_1`, 3rd to `oraclecpqo_bmClone_2`, with `transaction` and `transactionLine`), and includes a **Fetch attributes** button next to each environment. **BML: Fetch Commerce Attributes** reads the configured processes directly without prompting for variable names.

## 0.1.5 (2026-12-08)

- **Fetch Commerce Attributes (`BML: Fetch Commerce Attributes`)**: prompts for commerce process, transaction, and transaction line variable names (defaulting to `oraclecpqo`, `transaction`, `transactionLine`), fetches all paginated attributes from `GET <url>/rest/v19/commerceProcesses/<process>/documents/<doc>/attributes` using Basic Auth, and saves the raw JSON files under `<workspace>/<customer>/<environment>/metadata/<process>/`.

## 0.1.4 (2026-12-08)

- **Prompt History header comment for AI-generated BML**: added `resources/ai/bml-prompt-comment.instructions.md` (instructions-only, not in `resources/topics/`) instructing AI assistants to record the user's verbatim prompt with timestamps (`YYYY-MM-DD HH:MM`) inside the top header comment block (`Prompt History:`) on new and edited `.bml` files, preserving CPQ's auto-generated header and redacting any pasted secrets.
- **Toggleable setting (`argano.bml.ai.includePromptComment`, default `true`)**: enabled/disabled via `when` clause in VS Code `chatInstructions` and live-synced to Cursor/Antigravity user rules when the setting changes.

## 0.1.3 (2026-12-08)

- **Download Environment Code (`BML: Download Environment Code`)**: fetches the BML `adminMeta` zip from Oracle CPQ (`GET <environment.url>/rest/v19/adminMeta`) using Basic Auth with credentials from `argano.bml.customers` and `SecretStorage`, extracts it safely (pure `node:zlib`, zero new dependencies) into `<workspace>/<customer>/<environment>/`, and writes `.bmlenv.json` so the language server indexes it immediately. Also available as a **Download code** button in **BML: Manage Customer Environments**.

## 0.1.2 (2026-12-08)

- **Inlay hints**: parameter names are shown before each argument of `util.` / `commerce.` library calls (from their metadata) and of built-in functions that have a single signature. Hints are hidden when the argument already has the parameter's name.
## 0.1.1 (2026-12-08)

- **CPQ data guarantees in bundled BML docs** (`resources/topics/03-line-items.md`, `13-system-variables.md`, `16-coding-standards.md`, `resources/ai/bml.instructions.md`): documented that `requestedQuantity_l` is never null/blank/`0`, `_document_number` is non-blank numeric text `>= 1` and unique per line, and quote header/line price fields are never negative — so AI-generated BML skips redundant defensive checks.
- **Release notes tracking**: added `CHANGELOG.md` with an automated test ensuring every version bump is documented.

## 0.1.0 (2026-12-08)

- Initial release of the standalone, fully local Oracle CPQ BML extension.
- Language server (LSP): syntax highlighting, snippets, completion, hover, signature help, diagnostics (including undefined variables, unknown functions, arity, library resolution, standards), go-to-definition, references, rename, quick fixes, and layout formatter.
- Metadata (`-meta.json`): generate, edit in a form, quick fixes, and additive sync on save.
- Customer environments with `SecretStorage` passwords and a red PROD status-bar badge.
- Bundled User Guide (`BML: Open User Guide`) with 13 screenshots and smoke-test checklist.
- Offline AI assistant knowledge (`resources/ai/`, `resources/topics/`, `resources/catalog.json`) auto-configured on activation for VS Code (`chatInstructions` + `#bmlFunction`/`#bmlDocs`), Cursor, and Antigravity — zero workspace files and zero internet use.
