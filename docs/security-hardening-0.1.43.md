# Security hardening in 0.1.43

Released in commit `245693b` (`argano-oracle-cpq-bml` **0.1.43**, 2026-12-15).

This release closes 16 findings from a unit-review security audit of the extension: 4 High and 12 Low. A second pass confirmed all 16. A public-package advisory scan of 226 dependencies found no production advisories at medium severity or above.

The invariants these fixes enforce are also recorded in `THREAT-MODEL.md`. Behaviour is covered by `test/shared/security-hardening.test.ts` and `test/client/environment-actions.test.ts`.

## Credential exfiltration (High)

Environment commands accepted a caller-supplied `preselected` object and used its `url` and `username`. A workspace file, hover command, or other extension could point those commands at an attacker-controlled host while the extension attached the stored CPQ password.

`resolvePreselectedEnvironment` in `src/shared/environments.ts` now keeps only the customer name and environment name from that argument. It looks those names up in the configured customer list and returns that stored environment. A supplied URL, username, environment type, or commerce-process list is ignored. An unknown customer or environment returns `null`, and the command stops.

Commands that go through this lookup:

- `downloadEnvironment` (`src/client/commands/download.ts`)
- `fetchDataTables` (`src/client/commands/fetch-data-tables.ts`)
- `fetchCommerceAttributes` and `fetchAttributeDetails` (`src/client/commands/fetch-attributes.ts`)
- `analyzeCode` (`src/client/commands/analyze-code.ts`)

Registrations live in `src/client/extension.ts`. The picker still opens when the caller passes no preselected environment.

## Command links in trusted Markdown (High)

Hover, completion, signature help, and the library-summary hover render Markdown that VS Code treats as trusted. Unescaped names, descriptions, folder paths, and AI summary text from the workspace or from CPQ could close a code span and inject a `command:` link that runs an extension command.

`src/shared/features/markdown.ts` now provides:

- `escapeMarkdown` escapes `\`, backticks, `*`, `_`, `[`, `]`, `(`, `)`, `<`, `>`, and `|`.
- `inlineCode` collapses newlines to spaces and uses a backtick fence longer than any run inside the text, so the span cannot be closed early.
- `codeBlock` uses the same longer fence around fenced blocks.

Those helpers are used in attribute docs, data-table docs, library docs, hover text, script links, signature help, and the AI summary hover. Data-table column names and types also escape `|` and collapse newlines so a column cannot break the Markdown table. Extension-owned links such as `command:argano.bml.addAttributeToMeta` and `command:argano.bml.fetchDataTables` are still written by the extension itself. Script links percent-encode `(` and `)` in file URIs.

## Production publish override (Low)

`argano.bml.publish.allowProd` could be turned on from a workspace `.vscode/settings.json`, so opening a folder could allow Save and Deploy to a production CPQ environment.

The setting is now `"scope": "application"` in `package.json`. `isGlobalAllowProd` in `src/shared/publish-guard.ts` returns true only when `inspect().globalValue === true`. `allowProdPublish` in `src/client/commands/publish.ts` uses that result. A workspace value is ignored. Production Save and Deploy still require a confirmation dialog after the global opt-in.

## Metadata edits outside the workspace (Low)

`addAttributeToMeta` and the other metadata editors could be given a path and would write a `-meta.json` next to it, including paths that were not a library script in the open workspace.

`isWorkspaceLibraryCodePath` in `src/shared/pathing.ts` requires a string path ending in `.bml`, classified as library code (not metadata), and present in a workspace folder. `editMeta` in `src/client/commands/meta-commands.ts` refuses the edit otherwise. That guard covers adding attributes, libraries, and parameters, and the save-time metadata sync.

## ZIP extraction limits (Low)

`extractZip` decompressed CPQ admin-meta archives without a cap on entry count, decompressed size, or overlapping local-file offsets. A hostile archive could exhaust memory or decompress the same bytes more than once.

`src/shared/zip.ts` now enforces, by default:

| Limit | Value |
| --- | --- |
| Entries | 20,000 |
| Decompressed bytes per entry | 50 MiB |
| Decompressed bytes per archive | 250 MiB |

Local headers are bounds-checked. Duplicate or overlapping local offsets are rejected before inflate. Deflate uses `maxOutputLength`, and the decompressed length must match the size stored in the archive. A zero-byte deflated entry that lands exactly on the total-byte cap still extracts: `maxOutputLength` is at least 1, and the size check still requires an empty result.

Path checks that already rejected `..`, absolute paths, drive prefixes, and NUL bytes are unchanged.

## CPQ response size (Low)

Paginated attribute and data-table fetches followed `hasMore` with no page or item cap. ZIP downloads read the whole body.

`src/client/cpq-api.ts` now stops at 1,000 pages or 500,000 items in `fetchAllPages`. `readBoundedBytes` refuses a `Content-Length` above 200 MiB and stops a streamed body at the same cap. `downloadAdminMeta` and `postAdminMetaAction` use that reader.

## Workspace file reads (Low)

`WorkspaceLoader` followed directory entries into symlinks, FIFOs, and other non-regular files, and it read files of any size into the language-server index.

`src/server/workspace-loader.ts` uses `lstatSync`. It indexes regular files only. Defaults are 10 MiB per file and 50,000 files per scan. Oversized files and non-regular files are reported through `onError` and are removed from the index, including a file that was indexed earlier and later replaced by a directory or grown past the cap.

## Parser and analysis depth (Low)

Deeply nested BML, or a very long `+` chain, could overflow the JavaScript stack inside the parser or an AST walk. Validation ran that work on a timer without a catch, so a crash took down the language server.

`src/shared/parser.ts` caps nesting at 256 (`MAX_PARSE_DEPTH`) for blocks, `if` / `for` / `while`, unary `not`, calls, parentheses, typed arrays, brace lists, and indexing. Past that depth the parser reports a syntax diagnostic and stops descending.

These walks are iterative:

- `walk` in `src/shared/analysis.ts`
- `calculateComplexity` in `src/shared/complexity.ts`
- `extractAppendedSpan`, `collectPlusOperands`, `isNumericExpr`, and `findLoopStringConcats` in `src/shared/code-transforms.ts`

`validate` in `src/server/server.ts` catches failures and logs them with `connection.console.error`.

## Undefined-variable lookup cost (Low)

`isAssignedBefore` rebuilt block ranges and walked bindings for every read. A large script made validation CPU-heavy.

`indexNameBindings` in `src/shared/analysis.ts` builds the binding list once per `Program` and caches it in a `WeakMap`. Later reads use that index.

## `dataTables.json` shape (Low)

A malformed table or column object in `dataTables.json` reached hover and completion code that assumed string fields, and threw inside the language server.

`parseStoredDataTable` in `src/shared/data-tables.ts` checks every table and every column before the table is kept. Valid extra fields such as `folder`, `rowCount`, and `rowCountAt` are still preserved. A bad entry is dropped instead of throwing later.

## Catalog cache paths (Low)

The catalog build script joined a page name from fetched HTML into the cache directory. A page name containing `..` could write outside that directory. This script does not ship in the `.vsix`.

`safeCachePath` in `scripts/catalog/build.ts` accepts only a single `*.htm` name made of letters, digits, `_`, `.`, and `-`, rejects `..`, and requires the resolved path to stay inside the cache directory.

## Tests

`npm test` (`node --test "test/**/*.test.ts"`) covers the behaviour above, including:

- forged preselected URL and username ignored
- Markdown command-link and backtick breakout blocked in hovers, signature help, and data-table tables
- `allowProd` true only from the global value
- library code path rejected outside the workspace, for `-meta.json`, and for loose `.bml` files
- zip entry, total-byte, entry-count, and overlap limits, plus a zero-byte entry at the total cap
- pagination and response byte caps
- loader skip and eviction for oversized files and for a file replaced by a directory
- deep parse and long `+` chains
- linear undefined-variable checks
- malformed `dataTables.json`
- catalog cache path traversal

## Audit passes still open

The same audit run stopped before two later passes: cross-unit review (round 1) and variant search. Those passes were not completed, so this document covers the 16 confirmed unit findings only.
