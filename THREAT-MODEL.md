# Threat model: Oracle CPQ BML Workbench
<!-- threat-model-format: 1 -->

## System
VS Code / Cursor language extension for Oracle CPQ BML (`argano-oracle-cpq-bml`). Runs locally inside the user's IDE: a Node.js extension client (`dist/client.cjs`), an IPC Language Server (`dist/server.cjs`), webviews, and explicit HTTPS/HTTP REST calls to user-configured Oracle CPQ servers. Bundled offline BML knowledge is exposed to the host IDE's AI assistant (`chatInstructions`, local LM tools, and user-level rule files in `~/.cursor` or `~/.gemini`). Tests (`test/**`), build/catalog/redaction tooling (`scripts/**`), and design docs (`docs/**`) do not ship in the `.vsix` (`.vscodeignore`). Single-user local desktop deployment (assumed).

## Principals
- P1 Untrusted workspace author: creates or modifies files in a workspace opened by the developer (`.bml`, `*-meta.json`, `.bmlenv.json`, `.bmlrules.json`, `attributes.json`, `dataTables.json`, `library-directory.md`, `.vscode/settings.json`, `.vscode/tasks.json`). Controls file contents, filenames, and workspace configuration. Trusted for: nothing beyond read-only language analysis (assumed).
- P2 Remote CPQ server / network MITM: controls HTTP responses from configured CPQ endpoints (`/rest/v<version>/adminMeta`, `/attributes`, `/datatables`, `/actions/*`, `/tasks`, `/migrationTasks`, `/deploymentCenter/actions`), including returned ZIP archives, entry names, log payloads, task names and files, and JSON data. Trusted for: serving CPQ metadata for the configured environment (assumed).
- P3 Host AI assistant / language model: invokes registered local LM tools (`argano_bml_lookup_function`, `argano_bml_search_docs`) and generates summary text via `vscode.lm` when building `library-directory.md`. Controls tool inputs and model output text. Trusted for: read-only local doc lookups and untrusted text output (assumed).
- P4 Local developer: configures `argano.bml.customers`, stores CPQ passwords in OS SecretStorage, invokes download/validate/save/deploy commands, and toggles settings. Trusted for: owning their workstation, global settings, and CPQ credentials.

## Assets
- A1 CPQ credentials stored in VS Code `SecretStorage` (`argano.bml.password:<customer>/<env>`) and transmitted in `Authorization: Basic` headers.
- A2 Production Oracle CPQ environments (unauthorized `forceSave`/`forceDeploy` mutations or unexpected server calls).
- A3 Developer local filesystem (arbitrary file writes, overwrites outside intended environment folders, or unintended writes in `~/.cursor` / `~/.gemini`).
- A4 Extension host and webview integrity (script injection in webviews, unintended command execution from hover links or task definitions).
- A5 Customer BML code and metadata confidentiality (preventing unintended transmission to third-party hosts or unauthorized environments).

## Wanted
- W1 Credential disclosure, exfiltration, or sending a customer's CPQ credentials to an attacker-controlled URL or workspace-influenced host. Where: S1, S2. Why: compromises A1 and A2 (assumed).
- W2 Arbitrary file write, path traversal, or zip-slip writing outside the target environment folder or corrupting user files. Where: S1, S2, S4, S5. Why: compromises A3 and can lead to code execution on the developer's machine (assumed).
- W3 Bypass of production publish guardrails (`publishGate` / `allowProd` / auto-validate non-prod restriction) causing unintended writes or calls to PROD CPQ servers. Where: S2. Why: compromises A2 (assumed).
- W4 Webview XSS, CSP bypass, or untrusted workspace content triggering privileged extension commands via hovers, webviews, or tasks. Where: S3, S4. Why: compromises A4 (assumed).
- W5 Prompt injection or malicious workspace/CPQ payloads pivoting through bundled AI rules, `library-directory.md`, or LM tools into unintended file/command actions. Where: S5. Why: compromises A3 and A4 (assumed).
- W6 Denial of service in local parsers, ZIP handling, or the LSP server from crafted workspace files or CPQ archives (for example zip bombs or unbounded recursion). Where: S1, S4. Why: freezes or crashes the developer's IDE (assumed).

## Not wanted
- N1 Self-inflicted damage where P4 (the local developer) intentionally configures a malicious URL in their own global user settings or explicitly enables `argano.bml.publish.allowProd` and confirms a prod deploy.
  Reason: trusted principal / explicit user action. Source: `docs/adr/0003-opt-in-cpq-server-features.md`, `docs/adr/0007-customers-in-settings-passwords-in-secret-storage.md`.
- N2 Defects confined solely to non-shipping dev/test/redaction scripts unless they compromise the packaged `.vsix` or CI/release integrity.
  Reason: does not ship in `.vsix`. Source: `.vscodeignore`.

## Validation
- V1 A finding must identify the untrusted principal (P1, P2, or P3), the controlled input, the exact file and line path to the sink, and the concrete security impact on A1–A5.
- V2 For workspace-setting attacks (`.vscode/settings.json` or `.bmlenv.json`), show how a workspace file overrides or reaches the sink without requiring P4 to manually type credentials into an unknown prompt.
- V3 Existing unit test suite: `npm test` (`node --test "test/**/*.test.ts"`).

## Surfaces

### S1 CPQ REST API & ZIP Archive Handling
- paths: `src/client/cpq-api.ts`, `src/shared/zip.ts`, `src/client/commands/download.ts`, `src/client/commands/fetch-attributes.ts`, `src/client/commands/fetch-data-tables.ts`, `src/client/commands/fetch-system-attributes.ts`, `src/client/commands/environments.ts`, `src/client/commands/get-latest.ts`, `src/client/commands/tasks.ts`, `src/client/commands/commerce-operations.ts`
- reached by: P2, P4 (and P1 via `.bmlenv.json` or workspace-configured environment names/process names)
- input: CPQ server HTTP responses (ZIP archives, JSON payloads), environment URLs, process/document/attribute/table variable names.
- invariants:
  - I1 `cpq-api.ts` is the only module in `src/` that performs network `fetch` calls to CPQ. `update-source.ts` is the only other one and calls only GitHub (ADR 0018). Enforced: `src/client/cpq-api.ts` (comment & module boundary).
  - I2 ZIP extraction normalizes slashes, rejects NUL bytes, leading `/`, Windows drive prefixes, `..` path segments, overlapping/duplicate local offsets, and enforces entry-count, per-entry, and total decompressed byte caps. Enforced: `src/shared/zip.ts` `safeZipEntryPath`, `extractZip`.
  - I3 Dynamic CPQ REST path segments (`processVarName`, `docVarName`, `attributeVarName`, `tableName`) are URL-encoded; paginated fetches enforce page/item caps and ZIP responses enforce byte caps. Enforced: `src/client/cpq-api.ts` `commerceAttributesUrl`, `commerceDocumentsUrl`, `commerceAttributeMenuItemsUrl`, `dataTableFieldsUrl`, `dataTableRowCountUrl`, `taskFileUrl`, `commerceOperationUrl`, `fetchAllPages`, `readBoundedBytes`.
  - I15 Environment commands re-resolve caller-supplied `preselected` arguments strictly against configured environments by customer and environment name, ignoring caller-supplied URLs or usernames. Enforced: `src/shared/environments.ts` `resolvePreselectedEnvironment`, `src/client/commands/download.ts` `resolveSelectedEnvironment`.
  - I16 CPQ tasks are read after a click, by the visible CPQ Tasks page while one is running, or for a task that the user watches. The last lists and the files that the user opened are cached in VS Code's own storage (never the workspace) for 30 days, except files of production, which stay in memory. The Claude hook refuses to read the cache. A file name from CPQ is reduced to a plain name before it is suggested in the save dialog. Cancel and delete need a user setting, a non-production environment and a confirmation, and are sent once. Enforced: `src/client/task-cache.ts`, `src/client/cpq-tasks.ts` `isOnDisk`, `src/client/task-watcher.ts`, `src/client/task-reader.ts` `hasNumberInTasks`, `src/shared/task-table.ts` `mayChangeTasks`, `src/shared/claude-hook-policy.ts`.
- sinks: `fetch()` with Basic auth credentials, `vscode.workspace.fs.writeFile` for extracted ZIP entries, `writeTextFile` for fetched metadata JSON.

### S2 CPQ Publish, Validation & Environment Configuration
- paths: `src/client/commands/publish.ts`, `src/client/commands/validate.ts`, `src/shared/publish-guard.ts`, `src/shared/validate.ts`, `src/client/environment-service.ts`, `src/shared/environments.ts`, `src/client/validation-tracker.ts`, `src/shared/validation-state.ts`
- reached by: P1 (via `.bmlenv.json`, `.bml` file paths/contents), P2 (validation response ZIP/logs), P4
- input: `.bmlenv.json` marker files, `argano.bml.customers` setting, `.bml` and `*-meta.json` files, server validation log ZIPs.
- invariants:
  - I4 Passwords are stored in VS Code `SecretStorage` (`argano.bml.password:<customer>/<env>`) and excluded from the `Customer`/`Environment` settings model. Enforced: `src/client/environment-service.ts` `EnvironmentService.setPassword`, `src/shared/environments.ts` `Environment`.
  - I5 Publishing to a `prod` environment is blocked unless `argano.bml.publish.allowProd` (`scope: "application"`, read via `inspect().globalValue`) is enabled, and every `prod` publish and every `deploy` requires modal confirmation. Enforced: `package.json`, `src/shared/publish-guard.ts` `publishGate`, `src/client/commands/publish.ts` `allowProdPublish`, `publishBmlCommand`.
  - I17 A process deployment or a repopulation of column data never runs for `prod`, whatever the settings say, asks for confirmation every time, and takes only names from the Explorer row. Enforced: `src/shared/commerce-operations.ts` `canRunCommerceOperation`, `src/client/commands/commerce-operations.ts`.
  - I6 Automatic validation on `.bml` create/change skips `prod` environments and environments without a stored password, and only runs the read-only `validate` action. Enforced: `src/client/commands/validate.ts` `autoValidateBmlFile`.
  - I7 Environment URLs must parse with `https:` or `http:` protocol. Enforced: `src/shared/environments.ts` `validateUrl`.
  - I8 Customer and environment folder names strip `[\\/:*?"<>|]`. Enforced: `src/shared/environments.ts` `environmentFolderName`.
- sinks: `postAdminMetaAction` (`validate`, `forceSave`, `forceDeploy`), `startCommerceOperation`, `SecretStorage` reads/writes, `vscode.workspace.getConfiguration().update`.

### S3 Extension Webviews & Markdown Hovers
- paths: `src/client/webviews/**`, `src/client/commands/environments.ts`, `src/client/commands/open-data-table.ts`, `src/client/commands/open-function-doc.ts`, `src/client/metadata-form.ts`, `src/client/metadata-panel.ts`, `src/client/metadata-editor.ts`, `src/client/onboarding.ts`, `src/client/extension.ts`
- reached by: P1 (`.bml`, `*-meta.json`, `dataTables.json`, `library-directory.md`, `attributes.json`), P2 (fetched metadata rendered in webviews/hovers), P3 (AI summary rendered in metadata panel/hover), P4
- input: Webview `postMessage` payloads, metadata JSON fields, data table JSON, AI summaries, environment names/URLs.
- invariants:
  - I9 Webview HTML enforces a nonce-based Content-Security-Policy (`default-src 'none'; script-src 'nonce-...'`) and provides HTML escaping via `escapeHtml`. Enforced: `src/client/webviews/html.ts` `page`, `escapeHtml`.
  - I10 LSP hover markdown command execution is restricted to an explicit command allowlist (`HOVER_COMMANDS`), and untrusted workspace/CPQ text interpolated into hover, completion, signature-help, and AI summary Markdown is escaped via `escapeMarkdown`/`inlineCode`/`codeBlock`. Enforced: `src/client/extension.ts` `startLanguageClient`, `src/shared/features/markdown.ts`.
- sinks: Webview DOM/HTML rendering, webview `onDidReceiveMessage` handlers (saving settings/passwords, writing `*-meta.json`, creating folders, executing VS Code commands), markdown `command:` links.

### S4 Language Server, Workspace Index & File Commands
- paths: `src/server/**`, `src/shared/**`, `src/client/bml-tasks.ts`, `src/client/bml-task-actions.ts`, `src/client/bml-tree-view.ts`, `src/client/commands/**`, `src/client/files.ts`, `src/client/user-file.ts`
- reached by: P1 (workspace files, `.vscode/tasks.json`, `.bmlrules.json`), P4
- input: Arbitrary `.bml`, `*-meta.json`, `attributes.json`, `dataTables.json`, `.bmlrules.json`, task definitions in `.vscode/tasks.json`.
- invariants:
  - I11 Custom `bml` task execution resolves `definition.action` through a closed mapping (`commandForTask`) and executes only allowlisted extension commands, with no shell invocation. Enforced: `src/client/bml-tasks.ts` `taskFor`, `src/client/bml-task-actions.ts` `commandForTask`.
- sinks: Filesystem reads/writes (`writeTextFile`, `writeFileIfChanged`, move/new library commands), LSP parsing/indexing CPU & memory, `vscode.commands.executeCommand`.

### S5 AI Knowledge, LM Tools & Library Directory
- paths: `src/client/ai-setup.ts`, `src/shared/ai-knowledge.ts`, `src/client/library-directory.ts`, `src/shared/library-directory.ts`, `src/client/commands/developer-document.ts`, `src/shared/developer-document.ts`, `resources/ai/**`
- reached by: P1 (workspace `.bml` and `*-meta.json` fed into `library-directory.md` and `vscode.lm` prompts), P3 (LM tool calls and LM summary outputs), P4
- input: LM tool queries, workspace BML/meta contents, `vscode.lm` responses, existing `library-directory.md` user notes.
- invariants:
  - I12 Registered VS Code LM tools (`argano_bml_lookup_function`, `argano_bml_search_docs`) are read-only lookups over bundled local `resources/` files. Enforced: `src/client/ai-setup.ts` `registerVsCodeTools`.
  - I13 User-level IDE rule sync writes only to fixed paths under `homedir()` (`~/.cursor/skills/argano-bml/SKILL.md` or `~/.gemini/config/rules/argano-bml.md`), never to user workspaces. Enforced: `src/client/ai-setup.ts` `syncIdeRules`.
  - I13c Library summaries through Claude Code run the CLI found inside the Claude Code extension or `~/.local/bin` (never a PATH lookup or a shell), with `--tools ""` and an empty strict MCP config, cwd = temp folder, prompt on stdin, a 2-minute timeout, and only after the same consent as VS Code models. Enforced: `src/shared/claude-cli.ts`, `test/shared/claude-cli.test.ts`.
  - I13a The MCP bridge (`src/client/mcp-bridge.ts`) listens on 127.0.0.1 only, needs a random 256-bit bearer token kept in `~/.argano-bml/bridges/<pid>.json` (mode 0600), refuses any request with an `Origin` header (browser pages), caps bodies at 1 MB, and runs only the tools in `package.json` `languageModelTools`. `argano_bml_validate` keeps the limits of `validateForAgent`: non-production, saved password, validate only. Enforced: `test/shared/no-network.test.ts` (loopback only), `test/shared/mcp-claude.test.ts`.
  - I13b Claude Code setup writes only `~/.claude.json` (only the `mcpServers.argano-bml` key, via a temp file and rename; a file that does not parse is left untouched), `~/.claude/skills/argano-bml/SKILL.md`, `~/.claude/agents/bml-developer.md`, the hook wrapper `~/.argano-bml/claude-hook.{cmd,sh}` and only our `PreToolUse` entry in `~/.claude/settings.json` (other settings and hooks kept; a file that does not parse is left untouched), and only after the user says yes. The hook (`dist/claude-hook.cjs`) only reads stdin, the session transcripts and folder names, writes nothing, and allows the call on any error. Enforced: `src/client/claude-code.ts`, `src/shared/claude-setup.ts`.
  - I13d A developer document sends one script and its `-meta.json` to a model only through `chooseModel` (`argano.bml.ai.scriptReview`), never for an unselected process. The prompt forbids writing credential values, but the exact code in the document keeps any that the script holds. The Claude Code hook blocks reads of `bml-developer-docs/` except for a script the user named. Enforced: `test/client/developer-document.test.ts`, `test/shared/claude-hook-policy.test.ts`.
- sinks: Writes to `~/.cursor/...` / `~/.gemini/...` / `~/.claude...`, the loopback MCP bridge, writes to `<envRoot>/metadata/library-directory.md` and `<envRoot>/bml-developer-docs/`, prompts sent to `vscode.lm`, markdown rendered on hover.

### S6 Build, Packaging & Manifest
- paths: `scripts/**`, `package.json`
- reached by: P4 (developer/maintainer running build/package), upstream npm supply chain
- input: `package.json` manifest, `package-lock.json`, build/packaging scripts.
- invariants:
  - I14 `.vsix` packaging excludes dev scripts, tests, and non-shipping directories via `.vscodeignore` and verifies bundle contents via `scripts/check-vsix.ts`. Enforced: `.vscodeignore`, `scripts/check-vsix.ts`.
- sinks: Packaged `.vsix` artifact, `esbuild` bundle output.

## Global invariants
- G1 BML knowledge lookups and static language analysis make no external network calls. Enforced: `docs/adr/0001-no-network-for-bml-knowledge.md`, `src/client/ai-setup.ts`, `src/server/server.ts`.
- G2 Customer passwords never persist in `argano.bml.customers` or workspace files. Enforced: `src/client/environment-service.ts` `EnvironmentService`, `src/shared/environments.ts` `parseCustomers`.
