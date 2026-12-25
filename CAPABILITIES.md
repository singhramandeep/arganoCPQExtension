# VS Code capabilities: what we use, what we don't, and where they would help

Written 2026-12-17 against build 0.1.54. **Done in 0.1.55:** A2 (BML Developer agent) and A5 (`#bmlAttribute`, `#bmlLibraries`, `#bmlDataTable`, `#bmlDiagnostics`, `#bmlValidate`). This covers VS Code's own extension framework, not CPQ server features (those are in `REVIEW.md` section 3).

How to read it:
- Section 1 lists what the extension already uses, so you can see the gaps.
- Section 2 lists each unused capability: what it does, what it would do for BML, where it goes in this repo, and a rough effort.
- Section 3 gives a suggested order.

Effort: **S** about half a day, **M** one to three days, **L** a week or more. These are estimates.

---

## 1. What the extension already uses

The extension already covers most of the language features, so the big gaps are on the AI side and in some editor features.

| Area | In use |
| --- | --- |
| Language server (LSP) | Completion, hover, signature help, go-to-definition, references, rename, formatting (whole document), inlay hints, document symbols (Outline), document links, folding, call hierarchy, code lens, semantic tokens, quick-fix code actions, diagnostics with "unnecessary" and "deprecated" tags. |
| Language basics | Grammar, language configuration, snippets, JSON schemas for `-meta.json` and the other metadata files. |
| AI | 2 `chatInstructions` files, 4 `languageModelTools` (`#bmlFunction`, `#bmlDocs`, `#bmlSettings`, `#bmlMetadata`), and `vscode.lm` models for library summaries. |
| UI | An activity bar container with 2 tree views (Explorer, BML Topics), a welcome view, a walkthrough, 30 commands, 7 menu locations, 3 keybindings, status bar items, a language status item, file decorations, 1 custom editor (metadata), webview panels. |
| Workspace | Settings, a task provider (`BML: Validate`), file watchers, SecretStorage for passwords, workspace and global state, a log output channel, a read-only document provider for topics. |

---

## 2. Unused capabilities and where they apply

### A. AI and agents

You said these fixes must work with Claude and other AI tools as well as Copilot. That makes this the most important group. Today the AI side is a set of rules in a Markdown file plus four small tools. Last week Copilot ignored those rules and searched the wrong folder.

#### A1. MCP server, through `mcpServerDefinitionProviders`

**Done in 0.1.57**, for Claude Code: a stdio server (`dist/mcp.cjs`) registered in `~/.claude.json`, forwarding to a local bridge in the extension. `mcpServerDefinitionProviders` was not used, because it only reaches Copilot.
- **What it is:** the extension can register an MCP server with VS Code. Any agent that speaks MCP then sees the extension's tools.
- **Why it matters here:** the four `#bml…` tools only exist inside `vscode.lm`. Copilot Chat sees them. Claude Code and other MCP clients do not, even inside VS Code. An MCP server gives every agent the same tools: function lookup, docs search, metadata paths, settings, and later Validate.
- **Where:**
  - a new `src/mcp/server.ts`, bundled to `dist/mcp.cjs` as a stdio server;
  - the declaration in `package.json` → `contributes.mcpServerDefinitionProviders`;
  - registration in `src/client/ai-setup.ts` with `vscode.lm.registerMcpServerDefinitionProvider`;
  - the existing pure functions (`lookupBmlFunction`, `searchBmlTopics`, `metadataReport`, `aiSettingsReport`) reused unchanged.
- **Watch out:** the server must not ask for a password on its own. Server actions (Validate) need the password that SecretStorage already holds. Start with the read-only tools.
- **Effort:** M.

#### A2. Custom agent, through `chatAgents` (`.agent.md`)
- **What it is:** a named agent that appears in Copilot's agent picker, with its own instructions and a fixed set of tools.
- **For BML:** a "BML Developer" agent that:
  1. always calls `#bmlMetadata` first;
  2. may only use the BML tools plus edit and Validate;
  3. follows the generate, validate, fix loop.

  Rules in an agent definition are followed more reliably than general instructions, and this is the direct fix for what happened last week.
- **Where:** `resources/ai/agents/bml-developer.agent.md`, plus `contributes.chatAgents` in `package.json`. Add the folder to `.vscodeignore` and to `check-vsix.ts`.
- **Effort:** S.

#### A3. Skills, through `chatSkills` (`SKILL.md`)
- **What it is:** a skill is instructions plus reference files that the agent loads only when the task needs them. Skills became generally available in VS Code 1.109.
- **For BML:**
  - Move the long `bml.instructions.md` (11 KB, sent with every request) into a skill. Keep a short always-on rule.
  - The 25 topic guides become reference files the skill opens when needed.
  - This cuts what every request carries.
  - The Copilot agent session we inspected last week already had a `skill` tool, so it would pick this up.
- **Where:** `resources/ai/skills/argano-bml/SKILL.md` (the name must match the folder), plus `contributes.chatSkills`.
- **Effort:** S–M.

#### A4. Prompt files, through `chatPromptFiles`
- **What it is:** ready-made prompts that users run as slash commands in chat.
- **For BML:**
  - `/bml-new-commerce-library`: asks for the process, the attributes and the condition, then builds it.
  - `/bml-review`: checks a script against the rules.
  - `/bml-explain`: explains a library in plain words.
  - `/bml-string-builder`: converts string `+` concatenation to a string builder.

  Consultants get consistent results without having to write a good prompt.
- **Where:** `resources/ai/prompts/*.prompt.md`, plus `contributes.chatPromptFiles`.
- **Effort:** S.

#### A5. More language model tools
Each of these replaces work the AI currently does by guessing file paths or reading large files.

| Tool | What it returns | Built from |
| --- | --- | --- |
| `#bmlAttribute` | Exact variable name, type, menu values and usage for a business term ("net price"), from `common-variables.md` and `attributes.json`. | `src/shared/analyze-code.ts` |
| `#bmlLibraries` | Existing util and commerce libraries with signatures, searched by keyword. | `library-directory.md` parser |
| `#bmlDataTable` | Columns and types of a data table. | `dataTables.json` |
| `#bmlValidate` (this is S6 in `REVIEW.md`) | Runs server Validate on a file and returns errors with line numbers. | `runServerAction` in quiet mode |
| `#bmlDiagnostics` | The language server's own problems for a file, without needing the server. | LSP diagnostics |

- **Where:** `package.json` → `languageModelTools`, plus `src/client/ai-setup.ts`. Expose the same tools in A1.
- **Effort:** S each.

#### A6. Chat participant (`@bml`)
- **What it is:** a named chat handler with its own slash commands. The extension decides what context goes to the model.
- **For BML:** the participant itself fetches the metadata, examples and topics for the request before calling the model. Results then depend on the extension, not on whether the agent remembers to call a tool. The sibling `cpqVSCode` extension already has one.
- **Where:** `src/client/chat/participant.ts`, plus `contributes.chatParticipants`.
- **Limit:** a participant only works in Copilot Chat. For other agents, A1 to A5 matter more.
- **Effort:** M.

### B. Editor features

#### B1. Workspace symbol search (`Ctrl+T`) - done in 0.1.71
- **What it is:** jump to any symbol in the whole workspace, not just the current file.
- **For BML:** type `setModelPrice` or `holdCode_t` to jump to the library or to the attribute's entry. Today you need the Explorer or a text search.
- **Where:** `workspaceSymbolProvider: true` in `src/server/server.ts`. The data is already in `src/shared/workspace-index.ts`.
- **Effort:** S.

#### B2. Refactor and "fix all" code actions
- **What it is:** today the server offers only `QuickFix`. Code actions can also be `refactor.*` (in the light-bulb menu) and `source.fixAll.*`, which can run on save through `editor.codeActionsOnSave`.
- **For BML:**
  - The commands **Convert Selection to String Builder** and **Convert All String Concats** become light-bulb refactors on the selection.
  - **Comment All Prints** becomes a source action.
  - A `source.fixAll.bml` action applies safe fixes on save, such as lower-case built-ins and `string()` around non-string values.
- **Where:** `codeActionKinds` in `src/server/server.ts` and the existing convert code. Then list `source.fixAll.bml` in `configurationDefaults` as opt-in.
- **Effort:** S–M.

#### B3. Smaller LSP features

| Feature | What you get in BML | Effort |
| --- | --- | --- |
| Document highlight | Click a variable, and every use in the file is highlighted. | S |
| Linked editing | Edit a variable name, and the same-scope uses change as you type. | S |
| Selection range | `Shift+Alt+→` grows the selection: word, expression, statement, block. | S |
| Range and on-type formatting | Format only the selection, or re-indent after `}`. Today only the whole file can be formatted. | S |
| Code descriptions on diagnostics | Each problem's code links to the topic guide that explains it. | S |

All of these go in `src/server/server.ts` plus `src/shared/features/`.

#### B4. Paste edit provider
- **What it is:** the extension can change what gets pasted, and offer alternatives in a small menu.
- **For BML:**
  - Paste SQL inside `bmql("…")` with quotes escaped.
  - Paste a JSON sample and choose "Paste as `json()` and `jsonput` code".
  - Paste text containing `"…" + x + "…"` and choose "Paste as string builder".
- **Where:** `vscode.languages.registerDocumentPasteEditProvider` in a new `src/client/paste.ts`.
- **Effort:** M.

### C. Source control and history

#### C1. Quick diff against the last download or deploy
- **What it is:** the gutter bars that show changed lines, with an inline diff on click. An extension only has to say where the "original" file is.
- **For BML:**
  - Store a copy of each script when it is downloaded or deployed.
  - The gutter then shows what changed since the server last had it, separate from git.
  - This answers the common question "what am I about to deploy?"
- **Where:**
  - store the copy in `download.ts` and `publish.ts`, under the extension's storage folder (not the workspace);
  - a `cpq-original:` content provider;
  - `vscode.scm.createSourceControl(...).quickDiffProvider`.
- **Effort:** M.

#### C2. Timeline provider
- **Blocked:** `registerTimelineProvider` is still a proposed API. An extension installed from a `.vsix` cannot use it (`TODO.md` already dropped it). Revisit if it becomes stable; until then the same history could go in a tree view.
- **What it is:** adds entries to the Timeline panel under the Explorer.
- **For BML:** for each file, list every Validate, Save and Deploy: when, which environment, and the result. Clicking an entry opens the copy that was sent. The validation tracker already records most of this.
- **Where:** `vscode.workspace.registerTimelineProvider`, plus `src/client/validation-tracker.ts`.
- **Effort:** S–M.

### D. Testing

#### D1. Testing API (Test Explorer)
- **What it is:** a tree of tests with run buttons, pass and fail icons, and failure messages that can show a diff.
- **For BML, without any new CPQ feature:**
  - Every script that needs a server check becomes a "test". Running a test runs Validate, and the result shows in the tree.
  - **Validate All Modified Files** becomes "Run all".
  - Later, the BMLT unit tests (S2 in `REVIEW.md`) fit into the same tree.
- **Where:** `vscode.tests.createTestController` in a new `src/client/testing.ts`, reusing `runServerAction`.
- **Effort:** M.

### E. Workspace, security and integration

#### E1. Workspace Trust
- **What it is:** declare what the extension does in a folder the user hasn't trusted yet.
- **For BML:** in an untrusted folder, keep the language features but block Download, Save, Deploy and the AI summaries. This protects against a downloaded customer repository with a crafted `.bmlenv.json` that points at another server.
- **Where:** `capabilities.untrustedWorkspaces` in `package.json` (`supported: "limited"`), plus a `vscode.workspace.isTrusted` check in the server commands.
- **Effort:** S.

- **Correction, 2026-12-26:** VS Code already turns the whole extension off in an untrusted folder, because `package.json` declares nothing. This item would only turn the language features on there. Parked as #29 in `TODO.md`.

#### E2. URI handler (deep links)
- **What it is:** a `vscode://argano.argano-oracle-cpq-bml/...` link that opens VS Code and runs an action.
- **For BML:** links in tickets or docs such as `…/open?customer=Acme&env=DEV&path=…/setModelPrice.bml`. They open the right script, or start a download if it isn't there yet.
- **Where:** `vscode.window.registerUriHandler` in `src/client/extension.ts`. Check every parameter, and never start a server action from a link without asking.
- **Effort:** S.

#### E3. Authentication provider
- **What it is:** CPQ environments show up under the Accounts menu, with sign-in and sign-out, and other extensions can ask for a session.
- **For BML:** a standard place to see which environments have a stored password and to sign out. The MCP server (A1) can also get credentials through this instead of reading secrets itself.
- **Where:** `vscode.authentication.registerAuthenticationProvider`, wrapping `EnvironmentService`.
- **Effort:** M.

#### E4. Sidebar webview view
- **What it is:** an HTML panel docked in the sidebar, instead of a tree.
- **For BML:** an "Environments" panel that shows, for each environment:
  - its type (prod or non-prod);
  - when it was last downloaded;
  - the number of unvalidated files;
  - buttons for Download, Analyze and Validate All.

  Today you need the command palette and several pop-ups for this.
- **Where:** `vscode.window.registerWebviewViewProvider`, plus `contributes.views`.
- **Effort:** M.

### F. Considered and not recommended now

| Capability | Why not now |
| --- | --- |
| Notebooks | A "BMQL playground" notebook needs a server endpoint that runs queries or code (S3 in `REVIEW.md`). Revisit after S3. |
| Debug adapter | BML has no local runtime to step through. |
| File system provider (`cpq://`) | Browsing the server live overlaps with Download, and would mean many REST calls. |
| Comments API | Code review happens in git tools. |
| Language model chat provider | This adds a model, which isn't our job. |
| Web extension (vscode.dev) | Needs a browser bundle without Node `fs`, which is a large change for few users. |
| Localisation (l10n) | All users work in English. |

---

## 3. Suggested order

| # | Item | Why at this point | Effort |
| --- | --- | --- | --- |
| 1 | A2 custom agent + A5 `#bmlAttribute` and `#bmlLibraries` | Directly fixes the "AI guesses names and paths" problem we just hit. | S + S |
| 2 | A1 MCP server | Makes all the tools work for Claude and other agents, which you asked for. | M |
| 3 | A3 skill + A4 prompt files | Smaller requests and repeatable results. | S |
| 4 | E1 Workspace Trust | Small, and protects client environments. | S |
| 5 | B1 workspace symbols + B3 small LSP features | Everyday editing speed, mostly with data we already have. | S each |
| 6 | B2 refactor and fix-all code actions | Turns existing commands into light-bulb and on-save actions. | S–M |
| 7 | C1 quick diff (C2 timeline is blocked: proposed API) | Shows "what am I about to deploy". | M |
| 8 | D1 Testing API | Validation as tests now, and BMLT later. | M |
| 9 | A6 `@bml` participant, E2, E3, E4, B4 | Useful, but less important than the items above. | S–M |

## Sources
- [Contribution Points](https://code.visualstudio.com/api/references/contribution-points) (`chatAgents`, `chatSkills`, `chatPromptFiles`, `mcpServerDefinitionProviders`, `capabilities`)
- [VS Code 1.109 release notes](https://code.visualstudio.com/updates/v1_109) (agent skills generally available)
- [Agent Skills reference](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference)
- [Language Model Tool API](https://code.visualstudio.com/api/extension-guides/ai/tools)
- [Integrate MCP servers](https://code.visualstudio.com/api/extension-guides/ai/mcp)
- [Source Control API (quick diff)](https://code.visualstudio.com/api/extension-guides/scm-provider)
- [Testing API](https://code.visualstudio.com/api/extension-guides/testing)
- [Programmatic Language Features](https://code.visualstudio.com/api/language-extensions/programmatic-language-features)
- [VS Code API reference](https://code.visualstudio.com/api/references/vscode-api)
