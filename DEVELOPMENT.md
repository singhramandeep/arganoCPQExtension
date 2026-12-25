# Development

Notes for people changing the extension. The end-user documentation is `resources/guide/user-guide.md`.

## Prerequisites

- Node.js 24 or newer (the sources are TypeScript run directly by Node, with no transpile step for tests).
- VS Code 1.91 or newer.
- `npm install` once in the project root.

## Everyday commands

| Command | What it does |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm test` | Unit and integration tests (`node --test`), including a language-server test over LSP. |
| `npm run build` | Bundles the client and server into `dist/client.cjs` and `dist/server.cjs` with esbuild. |
| `npm run e2e` | Downloads VS Code once into `.vscode-test/`, starts it with the extension and runs `test/e2e/suite.ts` inside it: first the editor checks, then the checks against a fake CPQ server (`test/e2e/cpq-server.ts`). Do not use other windows during the editor checks: they need the keyboard focus. |
| `npm run package` | Builds, creates the `.vsix` with `vsce`, then runs `scripts/check-vsix.ts` (no source, no sourcemaps, no customer terms). |
| `node --use-system-ca scripts/screenshots.mjs` | Regenerates `resources/guide/images/*.png` from a real VS Code window. |
| `node scripts/redaction/build-examples.ts` | Rebuilds `resources/examples.json` from `samples/topics/examples.json`: anonymises it and leak-checks it (against `scan-report/` terms and, if present, `scan-report/banned-terms.txt`). Writes nothing when the check fails. `--check` only checks. Never edit `resources/examples.json` by hand. |
| `node scripts/catalog/arity.ts` | Regenerates `resources/arity-observed.json` after the sample data changes (run it after `build-examples.ts`). |

On a corporate network, `--use-system-ca` lets Node trust the company certificates (already part of `npm run e2e`).

To try changes quickly, press `F5` in VS Code (the **Run BML extension (F5)** launch configuration opens `test/fixtures/zip`).

## Layout

- `src/shared` - parser, diagnostics, features, metadata logic and offline AI knowledge helpers (`ai-knowledge.ts`). No VS Code imports, fully unit-tested.
- `src/server` - the language server (LSP).
- `src/client` - the VS Code side: commands, status bar, webviews, and automatic AI setup (`ai-setup.ts`). The look of the webviews is described in `docs/UI-GUIDE.md`.
- `resources` - bundled catalog, examples, grammar, snippets, master topic guides (`topics/`), offline AI rules/index (`ai/`), and the user guide (`guide/`, with `images/`).
- `scripts` - build, packaging checks, catalog extraction, e2e and screenshots.
- `samples/` and `scan-report/` - customer data. Git-ignored, never committed, never packaged.

## Guardrails

- `test/shared/no-network.test.ts` fails if any network API (`fetch`, `node:http(s)`, `XMLHttpRequest`, `WebSocket`) appears in `src/`.
- `test/resources/guide.test.ts` fails if a command or setting is missing from `resources/guide/user-guide.md` or if an image link is broken.
- `resources/topics/` is the master copy of the BML topic `.md` files (not `samples/topics/`).

## Release a new version

1. Update `version` in `package.json` and add a matching `## <version>` section to `CHANGELOG.md` (`test/resources/guide.test.ts` fails if it is missing).
2. If the user-visible behavior changed, update `resources/guide/user-guide.md`. `test/resources/guide.test.ts` fails when a command or setting is missing from the guide. Re-run the screenshots script if the UI changed.
3. `npm test`, then `npm run e2e`.
4. `npm run package` and check that it prints no forbidden files, missing files or possible leaks.
5. Give people the `.vsix`. They upgrade as described in the user guide (**Upgrade to a new version**).

## Reinstall your own copy

```powershell
code --install-extension .\argano-oracle-cpq-bml-<version>.vsix --force
```

Then run **Developer: Reload Window** in VS Code.
