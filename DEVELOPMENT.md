# Development

Notes for people changing the extension. The documentation for users is in `resources/guide/`: four guides, listed in `contents.json`.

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
| `npm run package` | Builds, creates the `.vsix` with `vsce`, then runs `scripts/check-vsix.ts` (no source, no sourcemaps, no customer terms, at most 6 MB). |
| `npm run screenshots` | Takes the pictures of the guides, `resources/guide/images/*.webp`, from a real VS Code window with the made-up customer Acme (`scripts/guide/acme.ts`, `test/e2e/acme-site.ts`). `npm run screenshots -- <part of a name>` takes some of them. |
| `node scripts/guide/build-reference.ts` | Writes the settings page, the commands page and the contents page of the guides from `package.json`, `scripts/guide/settings.ts` and `scripts/guide/commands.ts`. |
| `node scripts/redaction/build-examples.ts` | Rebuilds `resources/examples.json` from `samples/topics/examples.json`: anonymises it and leak-checks it (against `scan-report/` terms and, if present, `scan-report/banned-terms.txt`). Writes nothing when the check fails. `--check` only checks. Never edit `resources/examples.json` by hand. |
| `node scripts/catalog/arity.ts` | Regenerates `resources/arity-observed.json` after the sample data changes (run it after `build-examples.ts`). |
| `node --use-system-ca scripts/cpq-facts.ts` | Trial on a real non-production site: can one script be read without the full download? Sends only GET requests and prints only counts. |
| `node --use-system-ca scripts/users-facts.ts [report]` | Trial on a real non-production site: how do the calls that read users and groups work? Sends only GET requests. The report has no names, logins or emails. |
| `node --use-system-ca scripts/users-write-facts.ts [report]` | Trial on a real non-production site: how do the calls that change a user work? It **changes** one test user that you choose, each time only after you type `SEND`. |

On a corporate network, `--use-system-ca` lets Node trust the company certificates (already part of `npm run e2e`).

To try changes quickly, press `F5` in VS Code (the **Run BML extension (F5)** launch configuration opens `test/fixtures/zip`).

## Layout

- `src/shared` - parser, diagnostics, features, metadata logic and offline AI knowledge helpers (`ai-knowledge.ts`). No VS Code imports, fully unit-tested.
- `src/server` - the language server (LSP).
- `src/client` - the VS Code side: commands, status bar, webviews, and automatic AI setup (`ai-setup.ts`). The look of the webviews is described in `docs/UI-GUIDE.md`.
- `resources` - bundled catalog, examples, grammar, snippets, the master copy of the BML Topics (`topics/`), offline AI rules/index (`ai/`), and the four guides (`guide/`, in the order of `guide/contents.json`, with `images/`).
- `service` - the database of the access service, with its tests (`npm test` and `npm run test:console` there). Not in the `.vsix`.
- `console` - the access console of a super admin; `npm run console` starts it. Not in the `.vsix`.
- `scripts` - build, packaging checks, catalog extraction, e2e and screenshots.
- `samples/` and `scan-report/` - customer data. Git-ignored, never committed, never packaged.

## Guardrails

- `test/shared/no-network.test.ts` fails if any network API (`fetch`, `node:http(s)`, `XMLHttpRequest`, `WebSocket`) appears in `src/`.
- `test/resources/guide.test.ts` fails if a command, setting or rule is on no guide page, if a link or picture is broken or unused, if a page is missing from the contents, or if a new release note has no link to a guide page.
- `resources/topics/` is the master copy of the BML topic `.md` files (not `samples/topics/`).
- `resources/password-words.json` holds the words of generated passwords. They were written for this extension, not taken from a published list, so no other licence applies. `test/shared/memorable-password.test.ts` checks the number of words and that no two are easily confused; read a new word yourself for a rude or unkind meaning.

## Release a new version

1. Update `version` in `package.json` and add a matching `## <version>` section to `CHANGELOG.md` (`test/resources/guide.test.ts` fails if it is missing).
2. If the user-visible behavior changed, update its guide pages, and run `npm run screenshots -- <name>` for the pictures that changed.
3. `npm test`, then `npm run e2e`.
4. `npm run package` and check that it prints no forbidden files, missing files or possible leaks.
5. Give people the `.vsix`. People with 0.1.127 or newer hear of the release by themselves, others update as described in the guide page **Update to a new version**. The version number, the tag `v<version>` and the name of the `.vsix` must agree, or nobody can install it with one click.

## Reinstall your own copy

```powershell
code --install-extension .\argano-oracle-cpq-bml-<version>.vsix --force
```

Then run **Developer: Reload Window** in VS Code.
