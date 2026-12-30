# Review: Argano Oracle CPQ BML Extension 0.1.47

Date: 2026-12-17. Scope: `package.json`, the project docs, `src/`, `test/`, `scripts/`, packaging. No code was changed. `samples/` was opened for one hash comparison only. Nothing from it is quoted here.

## 0. What I ran

| Command | Result |
| --- | --- |
| `npm run typecheck` | Clean, no errors. |
| `npm test` | 495 tests, 11 suites, **495 pass, 0 fail** (4.2 s, Node 24.14). |
| `npm run build` | `dist/client.cjs` 1.2 MB, `dist/server.cjs` 578 KB, no warnings. |
| `npx vsce ls --no-dependencies` | 91 files. No `samples/`, `scan-report/`, `docs/`, `.vscode-test/`, `src/`, `test/` or `*.vsix`. **One unwanted file: `resources/topics/others`** (see B3). |
| `node scripts/check-vsix.ts argano-oracle-cpq-bml-0.1.47.vsix` (PowerShell) | `93 files, 0 forbidden, 0 missing, 0 possible leaks`. |
| Same, from Git Bash | **Crashes**: GNU `tar` cannot read a zip (see B9). |
| `npm run e2e` | Not run. It downloads VS Code into `.vscode-test/`. |

The base is in good shape. The code is typed and organised. The tests are broad. There is a threat model. The webviews use a CSP with nonces. ZIP and HTTP input is size-bounded. Hover command links are allow-listed. Prod publishing needs a global opt-in and a modal confirm. The findings below are the gaps that remain.

---

## 1. Feature inventory (as implemented)

### 1.1 Language server (`src/server/server.ts`, `src/shared/*`)

The server advertises completion (trigger `.`, space, `,`), hover, signature help, definition, references, rename with prepare, document formatting, inlay hints, document symbols, document links (bmql tables), folding, call hierarchy, code lens, full semantic tokens and quick fixes (`server.ts:85-105`). At start it scans every workspace folder synchronously (`server.ts:83`; cap 50,000 files, 10 MB each). Diagnostics re-run for **all open documents**, 200 ms after any change (`server.ts:64-67`). The rules are in `src/shared/rules/*`: undefined variables and attributes, BMQL schema, undocumented syntax, uninitialised locals, the four standards checks, and the 0.1.47 return-string checks. `//bml-ignore` and `.bmlrules.json` suppress them. The README and CHANGELOG claims match the code.

### 1.2 Commands (30 contributed, 18 hidden from the palette)

| Command | Palette | What the code does |
| --- | --- | --- |
| New Library | yes | Creates a `.bml` + `-meta.json` pair in an environment folder. |
| Move to CPQ Library | hidden | Moves a loose script into the CPQ layout and writes its meta. |
| Edit Metadata / Open Metadata UI | yes / hidden | Opens the `-meta.json` form (custom editor) or the side panel. |
| Generate / Regenerate Metadata | hidden | Builds `-meta.json` from the code's attribute use. |
| Insert Example | yes | QuickPick over `resources/examples.json` (959 snippets), inserted as a snippet. |
| Search Docs | yes | Searches the 35 bundled topic guides. |
| Manage Customer Environments | yes | Webview form. Customers go to `argano.bml.customers`, passwords to `SecretStorage`. |
| Download Environment Code | hidden (tree) | `GET /rest/v19/adminMeta`, then extracts the zip, writes `.bmlenv.json` and **builds `library-directory.md` with `vscode.lm`** (see B2). |
| Fetch Commerce Attributes / Details | hidden | Pages through `commerceProcesses/{p}/documents/{d}/attributes` and `menuItems`, writes `attributes.json`. |
| Fetch Data Tables / Open Data Table | hidden | `/rest/v19/datatables` + fields + a row count probe, writes `dataTables.json`. Read-only webview. |
| Analyze Code | hidden | Writes `metadata/<process>/common-variables.md`. |
| Validate / Save / Deploy on CPQ Server | hidden (keys, buttons, menu) | Zips the **live editor text** + meta, posts to `adminMeta/actions/validate`, `forceSave` or `forceDeploy`, and maps the log lines to diagnostics. |
| Validate All Modified Files | yes | Validates each tracked dirty or failed file, one at a time. |
| Pre-Publish Check | hidden | Runs the static rules into the output channel. |
| Comment All print / Convert to stringbuilder (selection or all) | yes / hidden / yes | Text transforms in the active editor. |
| Mark Variable as Verified | yes | Removes the `//VERIFY_VARIABLE` tag. |
| Get Started / Open User Guide | yes | Walkthrough and bundled guide. |
| Sync AI Rules | yes | Writes `~/.cursor/skills/argano-bml/SKILL.md` or `~/.gemini/config/rules/argano-bml.md`. Does nothing useful in VS Code (TODO.md says so too). |

Also present: tree view `argano.bml.explorer` and BML Topics view, a file-decoration and code-lens validation tracker, the env status bar and language status, a `bml` task type (`validate`, `prePublishCheck`), JSON schemas for `*-meta.json`, `.bmlenv.json` and `.bmlrules.json`, keybindings Ctrl+Alt+V/S/D, a three-step walkthrough and a welcome/What's New page.

### 1.3 Settings

`customers` (application scope), `syncMetadataOnSave`, `showMetadataBeside`, nine `diagnostics.*` toggles, `ai.includePromptComment`, `ai.maxValidateRetries`, `publish.allowProd` (application scope, read from global only), `autoValidateOnChange` (default **true**).

### 1.4 AI features

- `chatInstructions`: `resources/ai/bml.instructions.md` always, plus the prompt-comment file when the setting is on.
- LM tools `argano_bml_lookup_function` (`#bmlFunction`) and `argano_bml_search_docs` (`#bmlDocs`). Both are offline and read-only (`ai-setup.ts:58-72`).
- Cursor and Antigravity: a user-level rule file, rewritten on activation.
- Library Directory: `vscode.lm` writes a summary of every library, 5 in parallel (`library-directory.ts:115-157`).
- No `@` chat participant and no inline generation command. (The sibling `cpqVSCode` has `@bml` and Ctrl+Alt+G.)

### 1.5 Gaps between docs and code

| Claim | Reality |
| --- | --- |
| README line 3: "Everything runs locally — the extension talks only to the Oracle CPQ sites you configure." | After every download, up to 6,000 characters of **each customer library** go to whichever chat model `selectChatModels({})` returns first (B2). |
| `ai.maxValidateRetries` "configures" the retry cap | Only Cursor and Antigravity use it. In VS Code the static `bml.instructions.md:52` always says **3** (B6). |
| Auto-validate is "silent" (`validate.ts:319` comment) | It runs the full interactive flow: it opens the output, focuses Problems, shows notifications and can open an environment picker (B1). |
| ADR 0008: "customer data is redacted before it enters … the .vsix" | `resources/examples.json` is byte-identical to `samples/topics/examples.json`. No script in this repo produces it (B4). |
| `.vscodeignore` excludes `resources/topics/others` | It ships (B3). |

---

## 2. Bugs

Each bug below has four parts:
- **Use case:** a normal day of work where you would hit it.
- **What happens:** what the extension does then.
- **Impact:** why it matters, and to whom.
- **Where and fix:** the code location and the smallest change that would solve it.

Severity: **High** means it does harm in normal use. **Medium** means wrong behaviour or a broken promise. **Low** means minor.

### Impact at a glance

| # | Bug | Who feels it | Worst outcome |
| --- | --- | --- | --- |
| B1 | Download sets off a validation for every file | Every developer, on the first download | Hundreds of server calls and pop-ups; a file can go to the wrong customer's server |
| B2 | Customer code sent to an AI model | Your company and the customer | Client code leaves the machine with no setting to stop it |
| B3 | A dev-notes file ships in the `.vsix` | Whoever installs the build | Internal notes reach users; the ignore rule gives false confidence |
| B4 | `examples.json` copied from the client folder | Your company and the customer | Client code may be inside the shipped extension |
| B5 | Save and Deploy send unsaved text | Developer deploying to a server | Server code differs from the file and from git |
| B6 | Retry setting has no effect in VS Code | AI users in VS Code | The setting changes nothing; the AI still stops after 3 tries |
| B7 | Password sent over `http://` | Anyone who types `http` by mistake | CPQ password readable on the network |
| B8 | Discarded edits stay in the index | Developer who closes without saving | Wrong errors, wrong hover and wrong go-to-definition |
| B9 | Packaging check breaks in Git Bash | Whoever builds the release | `npm run package` fails at the last step |
| B10 | No request timeout | Developer on a slow or down server | Hanging background requests; Validate All never finishes |
| B11 | Listeners pile up in Validate All | Developer validating many files | Small memory growth |
| B12 | Wrong picker text, case-sensitive `.bml` | Developer | Confusing prompt; `.BML` files get no checks |
| B13 | Repo clutter | Maintainer | Noise, risk of committing a lock file |

### B1. High: downloading an environment starts one server validation per file

**Use case.** A developer adds a new customer's DEV environment and runs **Download Environment Code**. The download writes 400 `.bml` files into the workspace. Later the same day, the developer runs `git pull` or switches branch, and 60 files change on disk.

**What happens.**
1. Each file written to disk wakes a file watcher. About 1.5 seconds later the extension runs **auto-validate** for that file. Each file has its own timer, so nothing groups them. The password was saved during the download, so nothing stops them either.
2. All 400 validations go to the CPQ server at the same time.
3. Each one opens the **Argano BML** output panel and shows a notification. Each failure also jumps to the **Problems** panel. The editor becomes unusable until they finish.
4. If the extension cannot tell which environment a file belongs to, it opens a **"Choose a CPQ environment to download BML code from"** picker. This can happen for a file written before `.bmlenv.json` exists (the marker is written last), or for a file outside a configured folder. The picker opens in the background, with misleading text. A quick Enter sends the file to whichever environment is first in the list. That can be another customer.

**Impact.**
- The developer's first experience of the extension is a flood of pop-ups.
- The shared DEV server gets hundreds of requests at once. Other people on that environment may notice it slow down. Oracle may rate-limit the account.
- A file can be validated on the wrong customer's server. That sends one client's code to another client's system.
- The same flood comes back after every `git pull`, branch switch or bulk find-and-replace. **New Library** also sends an empty stub to the server.

**Where.** `src/client/extension.ts:91-96` (watcher), `src/client/commands/download.ts:88-97` (writes, marker last), `src/client/commands/validate.ts:144-148` (falls back to the picker) and `validate.ts:320-328` (auto-validate).

**Fix.**
- Trigger auto-validate only on `onDidSaveTextDocument`, for a `.bml` the user edited and saved.
- Skip files the tracker already marks as clean.
- Never open a picker from a background action. If the environment is unknown, skip.
- Pause auto-validate while a download or bulk write runs.
- Send the requests through one queue, one or two at a time.

### B2. High (data handling): customer code goes to a language model without opt-in or disclosure

**Use case.** A consultant works for a client whose contract forbids sending source code to third-party AI services. The consultant uses the extension only for highlighting and validate, and believes the README: "Everything runs locally — the extension talks only to the Oracle CPQ sites you configure." They download the client's environment.

**What happens.**
1. After the download, the extension builds `library-directory.md` and asks VS Code for a chat model. It takes the first one VS Code returns, without asking for Copilot. That could be Copilot, or any model another extension added, including a "bring your own key" model run by another company.
2. It sends up to 6,000 characters of **every** library in the environment to that model, five at a time, to get a short summary of each.
3. VS Code shows a one-time consent dialog for model access. The dialog does not say that the whole client code base will be sent. Once allowed, it never asks again.

**Impact.**
- Client code leaves the laptop without the consultant knowing. That can breach the client contract or your own data policy.
- No setting turns it off, so a careful user cannot avoid it.
- With a paid model it also spends premium requests on every download.
- The README promise is wrong, so the user had no reason to look.

**Where.** `download.ts:139`, `src/client/library-directory.ts:115-157`. Only `THREAT-MODEL.md` mentions it. TODO.md line 5 says not to do it.

**Fix.**
- Add a setting, `argano.bml.ai.librarySummaries`, with the values `off`, `ask` and `on`. Make it `off` or `ask` by default.
- Ask for `{ vendor: "copilot" }` explicitly.
- Correct the README sentence.

### B3. Medium: `.vscodeignore` cannot exclude anything under `resources/`

**Use case.** A developer keeps private notes in `resources/topics/others` and a `topics.zip` next to the topics. They add both to `.vscodeignore` and believe they stay out of the package.

**What happens.**
- The packaging tool includes a file if **any** "keep" rule (`!…`) matches it, whatever order the rules are in.
- `!resources/**` matches everything under `resources/`, so the two exclude lines below it do nothing.
- The 0.1.47 `.vsix` contains `extension/resources/topics/others`, 524 bytes of dev notes.
- The safety script `check-vsix.ts` passes it, because it only rejects `.zip` and `.map` files.

**Impact.**
- Today the leak is small: internal to-do notes, no client data.
- The real risk is false confidence. The next file someone "excludes" under `resources/` also ships, and could be a client export.
- `**/*.map` under `dist/` has the same problem if source maps are ever turned on.

**Where.** `.vscodeignore` lines 3 and 10-11, and `scripts/check-vsix.ts`.

**Fix.**
- Keep files by exact pattern, such as `!resources/topics/*.md`, or delete the notes file.
- Make `check-vsix.ts` fail on any file in `resources/topics/` that is not `.md`.

### B4. Medium (verify): provenance of the shipped `examples.json`

**Use case.** A user runs **Insert Example**, or the AI reads the examples, and the extension is shared outside your team. Later someone asks: "where did these 959 examples come from, and were they anonymised?"

**What happens.**
- `resources/examples.json` (3 MB) ships in the `.vsix`.
- It is byte-for-byte the same file as `samples/topics/examples.json`, and `samples/` is the git-ignored client folder.
- No script in the repo produces it or checks it.
- The leak check in `check-vsix.ts` only searches for host names and e-mail addresses from the scan report.

**Impact.**
- If any example still carries a client's script names, attribute names, table names or business rules, every installed copy carries them too.
- You cannot prove it does not, which matters if a client asks.
- My quick check found no client hosts and no e-mail addresses. It is a gap to close, not a confirmed leak.

**Where.** `resources/examples.json`, `scripts/redaction/run-redact.ts` (treats it as already anonymised).

**Fix.**
- Generate the file with a script that anonymises the code and runs a leak check. The sibling `cpqVSCode/tools/build-corpus.js` does this.
- Record where the file comes from in an ADR.

### B5. Medium: Save and Deploy send unsaved editor text

**Use case.** A developer edits a library, does not press Ctrl+S, and presses **Ctrl+Alt+D** to deploy. Or they deploy, then close VS Code and answer "Don't Save".

**What happens.**
1. The extension uploads the text in the editor, not the file on disk. The server now runs code that exists nowhere on disk and nowhere in git.
2. The tracker records the editor text as "validated". Disk differs from it, so the file shows as modified straight after a successful deploy.

**Impact.**
- Production or test code can differ from what the team has in source control. Nobody can reproduce it from git.
- A reviewer looking at git sees different code from what runs on the server.
- The "modified" badge after a deploy is confusing and trains people to ignore it.

**Where.** `src/client/commands/validate.ts:224-231` (`buildScriptUpload`) and `validate.ts:277`.

**Fix.**
- For Save and Deploy, save the file first, or refuse while it has unsaved changes.
- Keep the editor-text behaviour for Validate only.

### B6. Medium: `ai.maxValidateRetries` does nothing in VS Code

**Use case.** A developer using Copilot agent mode sets `argano.bml.ai.maxValidateRetries` to 6, so the AI keeps trying to fix a hard validation error.

**What happens.** The setting is only written into the Cursor and Antigravity rule files. VS Code reads `resources/ai/bml.instructions.md` directly, and that file always says **3**.

**Impact.**
- Copilot still gives up after 3 tries, and the user thinks the setting is broken.
- Setting a lower number, to save time or premium requests, does not work either.

**Where.** `src/shared/ai-knowledge.ts:28-38`, `package.json:31-39`, `resources/ai/bml.instructions.md:52`.

**Fix.**
- Either say the setting is for Cursor and Antigravity only, or
- write a generated instructions file into the extension's storage folder and point VS Code at it.

### B7. Medium: Basic auth is allowed over plain `http://`

**Use case.** A developer adds an environment and types `http://acme-test.bigmachines.com` by mistake, or copies an old URL. They work from a hotel or office Wi-Fi.

**What happens.** The form accepts `http://`. Every download, fetch and validate then sends the username and password in a Basic auth header, which is only base64-encoded, so anyone on the network can read it.

**Impact.**
- Anyone on the same network can capture the CPQ admin password.
- That account can change and deploy BML on the customer's site.
- Oracle CPQ sites use HTTPS, so allowing `http` adds risk and no value.

**Where.** `src/shared/environments.ts:93-94`, `src/client/cpq-api.ts:22-24`.

**Fix.** Accept only `https://`. Allow `http://localhost` for tests.

### B8. Medium: closing an unsaved editor leaves its text in the index

**Use case.** A developer renames a Util function in its file to try something, then changes their mind and closes the tab with "Don't Save".

**What happens.** As the developer types, the language server stores the editor text in its index. When the tab closes, it clears that file's errors but keeps the discarded text. Other files still see the renamed function.

**Impact.**
- Calls to the real name show "unresolved library call" errors that are not real.
- Hover and go-to-definition point at code that does not exist.
- This lasts until the file changes on disk or VS Code reloads, so the developer may waste time on fake errors.

**Where.** `src/server/server.ts:114-122`.

**Fix.** When a document closes, reload that file from disk (`loader.reload(path)`).

### B9. Low: `check-vsix.ts` breaks when `tar` is GNU tar

**Use case.** The maintainer runs `npm run package` from a Git Bash terminal, or from a tool that uses Git Bash, such as some AI agents.

**What happens.** The script unpacks the `.vsix` with `tar`. In Git Bash that is GNU tar, which cannot open a zip, so the script crashes with "This does not look like a tar archive". From PowerShell or cmd, Windows' own `tar.exe` is used and it works.

**Impact.**
- The `.vsix` is already built when the check crashes.
- A hurried release can go out without the customer-data check having run.
- It also confuses the release steps in AGENTS.md.

**Where.** `scripts/check-vsix.ts`.

**Fix.** Unpack the `.vsix` with the project's own `extractZip` (`src/shared/zip.ts`) instead of `tar`.

### B10. Low: no request timeout

**Use case.** The customer's CPQ test site is down for maintenance, or the VPN drops mid-request.

**What happens.**
- Requests wait until the operating system gives up, which can take minutes.
- Manual actions have a Cancel button. Auto-validate (B1) has none.
- **Validate All** waits on each file in turn.
- JSON responses are read whole, with no size limit (zip responses do have one).

**Impact.**
- Hanging background work and a progress bar that never ends.
- During a B1 flood, hundreds of open connections.

**Where.** `src/client/cpq-api.ts` (every `fetch`, and `response.json()` at lines 154, 173, 195 and 244).

**Fix.** Combine the caller's signal with `AbortSignal.timeout(60_000)`, and cap JSON response size.

### B11. Low: cancellation listeners pile up in Validate All

**Use case.** A developer runs **Validate All Modified Files** on 200 files.

**What happens.** Each file adds a new cancel listener and never removes it.

**Impact.** A little memory held until the run ends. If the user cancels, all 200 listeners fire. No visible harm today. Worth fixing while touching B1.

**Where.** `src/client/commands/validate.ts:367-368`.

**Fix.** Create one AbortController for the whole run, or dispose each listener after its file.

### B12. Low: wrong picker text and case-sensitive extension checks

**Use case 1.** A developer validates a file in an unconfigured folder. The picker says "Choose a CPQ environment to **download** BML code from". They think they are about to download and overwrite files, so they cancel.

**Use case 2.** Files exported from another tool are named `Pricing.BML`. VS Code highlights them as BML, but there are no diagnostics, no Validate, and no status-bar buttons.

**Impact.** The first causes confusion and lost time. The second means some files get no checks at all, and nothing says so.

**Where.** `src/client/commands/download.ts:34`; `.endsWith(".bml")` in `validate.ts:139-141`, `server.ts:49-51` and `extension.ts:109`.

**Fix.** Pass the action name into the picker text. Compare extensions in lower case.

### B13. Low: repo hygiene

**Use case.** The maintainer runs `git add .` or zips the folder to share it.

**What happens.**
- `docs/~$gano-CPQ-BML-Feature-Reference.docx` is a Word lock file, and it is not git-ignored.
- Five old `.vsix` files (about 3.5 MB each) sit in the project root.
- `npm run e2e` is a release step in DEVELOPMENT.md but not in AGENTS.md, so agents skip it.

**Impact.** Clutter, a chance of committing a junk file, and end-to-end tests that do not run before a release.

**Fix.**
- Add `~$*` to `.gitignore`.
- Move old builds to GitHub Releases or a `releases/` folder.
- Add `npm run e2e` to the AGENTS.md release steps.

### Not bugs, but worth a decision

- **Deploy without ever validating.** A file that was never validated has the status "unknown", and Save or Deploy goes ahead without the "validate first?" question (`publish-guard.ts:19-21`).
  - Use case: a freshly downloaded file is edited, never validated, and deployed straight away.
  - Consider asking for "unknown" too.
- **Save and Deploy skip unit tests.** They use Oracle's `forceSave` and `forceDeploy`, which do not run BMLT unit tests. The plain `deploy` endpoint runs them.
  - Use case: a team writes BMLT tests to protect pricing logic, and the extension deploys past a failing test.
  - See suggestion S2.

---

## 3. Feature suggestions, ranked by value against effort

| # | Suggestion | Value | Effort | Source |
| --- | --- | --- | --- | --- |
| S1 | **Fix B1 and B2 first**: save-triggered, queued, non-prompting auto-validate, and an opt-in for LM summaries. | High | S | This review |
| S2 | **BMLT support**: download `.bmlt` (adminMeta GET returns "All BML and BMLT files"), list them in a VS Code **Test Controller**, run them with `adminMeta/actions/test`. Offer "Deploy (with tests)" through `actions/deploy` next to the current force variants. | High | M | [Get All BML and BMLT Files](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-adminmeta-get.html), [Developer Toolkit Test](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-adminmeta-actions-test-post.html), [Deploy](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-adminmeta-actions-deploy-post.html), [Force Deploy](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-adminmeta-actions-forcedeploy-post.html), [BMLT help](https://help.bigmachines.com/BMIHelp/Content/DeveloperToolkit/BMLT.htm), [VS Code Testing API](https://code.visualstudio.com/api/extension-guides/testing) |
| S3 | **Run Util function on server**: a CodeLens "Run…" that asks for the parameter values (from `-meta.json`) and calls the Util Library debug endpoint, then shows the return value and prints. This comes closest to a BML debugger without a local runtime. | High | M | [Debug Util Library Function](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-bml-library-functions-actions-debug-post.html), [25D BML Util Library REST APIs](https://docs.oracle.com/en/cloud/saas/readiness/sales/25d/scpq-25d/25D-cpq-wn-f41082.htm), [Function editor test script](https://help.bigmachines.com/cpq/Content/BML/FunctionEditor/BML_Editor.htm) |
| S4 | **Compare with another environment** (already in TODO.md): diff a script against the same path in another env folder, or against the deployed version from the API, with `vscode.diff`. | High | S-M | [Get All Deployed Util Library Functions](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-bml-deployed-library-functions-get.html), [VS Code built-in commands](https://code.visualstudio.com/api/references/commands) |
| S5 | **`@bml` chat participant** with slash commands (`/generate`, `/explain`, `/review`, `/fix-validation`). It would use the existing LM tools plus the validation log, and fill the gap with the sibling `cpqVSCode`. Use `chatPromptFiles` / `chatSkills` for the use-case prompts (TODO.md "Extension framework"). | High | M | [Chat participant API](https://code.visualstudio.com/api/extension-guides/ai/chat), [Language model tools](https://code.visualstudio.com/api/extension-guides/ai/tools), [Contribution points](https://code.visualstudio.com/api/references/contribution-points) |
| S6 | **Expose Validate and Lookup as LM tools** (`argano_bml_validate`, `argano_bml_get_validation_errors`) with `prepareInvocation` confirmation. Agent mode could then close the validate-and-fix loop the instructions describe, instead of asking the model to "run the task". | High | S | [Language model tools](https://code.visualstudio.com/api/extension-guides/ai/tools) |
| S7 | **MCP server definition provider**: offer the same offline tools to any MCP client (Cursor, Claude, Antigravity). That would replace the user-level rule files that `Sync AI Rules` writes. | Medium | M | [Integrate MCP servers](https://code.visualstudio.com/api/extension-guides/ai/mcp) |
| S8 | **Configuration attributes** (TODO.md): fetch product family, line and model attributes for hover, completion and undefined-attribute checks in config scripts. | Medium | M | [All REST Endpoints](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/rest-endpoints.html) |
| S9 | **Util Library REST as a finer API**: validate and deploy a single Util function through `/rest/v19/bml/library/functions/actions/validate` and `/deploy`, with no zip round trip. Faster, and errors arrive as structured JSON. Keep adminMeta for commerce scripts and bulk work. | Medium | M | [Validate Util Library Function](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-bml-library-functions-actions-validate-post.html), [Library Functions endpoints](https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/api-bml-util-library-library-functions.html) |
| S10 | **CPQ running in Fusion**: 26B extends the Developer Toolkit to CPQ in Fusion. Add an environment type with its base path and auth (likely OAuth, not Basic). | Medium | M | [26B Developer Toolkit in Fusion](https://docs.oracle.com/en/cloud/saas/readiness/sales/26b/scpq-26b/26B-cpq-wn-f44071.htm) |
| S11 | **Quick fix "Ignore this warning"**, a view of unverified variables, and a summary of ignored diagnostics (all TODO.md). | Medium | S | TODO.md |
| S12 | **Rename across files** for a script's `variableName`. The server already has references and call hierarchy. | Medium | M | TODO.md, [LSP rename](https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/#textDocument_rename) |
| S13 | **Pull diagnostics and workspace diagnostics** (`textDocument/diagnostic`, `workspace/diagnostic`) instead of re-pushing every open file on each keystroke. This lets the Problems panel cover closed files too. | Medium | M | [LSP 3.17 pull diagnostics](https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/#textDocument_pullDiagnostics) |
| S14 | **Publish to a release channel** (GitHub Releases now, a private Marketplace or Open VSX later) with an "update available" check (done in 0.1.127). | Medium | S | TODO.md "Distribution", [Publishing extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) |
| S15 | **Semantic token colour defaults** (`semanticTokenScopes`) so the 0.1.47 attribute, keyword and local tokens look the same in every theme. | Low | S | TODO.md, [Semantic highlight guide](https://code.visualstudio.com/api/language-extensions/semantic-highlight-guide) |

### Comparable tools
- **CPQ CoPilot** (Object Edge): a VS Code extension that manages CPQ assets and edits BML libraries. It is the closest commercial competitor. [blog](https://objectedge.com/blog/cpq-copilot), [editing libraries](https://objectedge.com/blog/cpq-copilot-editing-bml-libraries)
- **oracle-cpq-bml-snippets**: a Marketplace extension with snippets, a formatter and docs. [Oracle forum post](https://forums.oracle.com/ords/apexds/post/vs-code-extension-for-oracle-cpq-snippets-formatter-docs-ex-2790)
- **vikram-vn/cpq-bml**: an MIT extension and MCP server with scaffolding, a scratchpad and environment switching. [Glama listing](https://glama.ai/mcp/servers/vikram-vn/cpq-bml). I could not confirm a Marketplace entry.
- **Oracle CPQ Developer Toolkit** (`cpq-toolkit` CLI): the adminMeta endpoints match its `push` flags. [overview](https://help.bigmachines.com/BMIHelp/Content/DeveloperToolkit/overview.htm), [REST](https://help.bigmachines.com/cpq/Content/RestAPIs/cpqAPIs/devToolkit.htm)

Against these, this extension is the strongest of the four on static analysis, language-server features and environment safety. It lacks BMLT testing, server-side function runs, and a chat participant. S2, S3 and S5 would close those gaps.

## 4. Recommended fix order

The order puts harm to clients and data first, then wrong results, then annoyances. Inside each release, quick fixes come first. Effort: S = under half a day, M = one to two days.

### Release 0.1.48: stop the harm (about 2 days)

| Order | Bug | Effort | Why it comes here |
| --- | --- | --- | --- |
| 1 | B2: customer code sent to an AI model | S | Can breach a client contract today, on every download. Turning it off is one setting and a default. |
| 2 | B1: validation flood after download, git pull or branch switch | M | Every user hits it. It loads shared servers, and the background picker can send code to another customer. |
| 3 | B7: password over `http://` | S | A one-line check that protects admin passwords. |
| 4 | B3: `.vscodeignore` does not exclude files | S | Close it before a client file gets "excluded" and ships anyway. |
| 5 | B9: packaging check crashes in Git Bash | S | The check that guards against client data must always run before this release goes out. |

### Release 0.1.49: correct results (about 2 days)

| Order | Bug | Effort | Why it comes here |
| --- | --- | --- | --- |
| 6 | B5: Save and Deploy send unsaved text | S | Server code can differ from git. Saving first is a small change. |
| 7 | B4: provenance of `examples.json` | M | Needs a script and a review of the output, not just a code change. Do it before sharing the extension outside the team. |
| 8 | B10: no request timeout | S | Stops hanging requests. Easier once B1's queue exists. |
| 9 | B8: discarded edits stay in the index | S | Causes fake errors, but a reload clears them. |
| 10 | Decision: deploy without validating, and unit tests skipped by force deploy | S | Product decision. Fix it in the same release as B5, because both are deploy safety. |

### Release 0.1.50: polish (about half a day)

| Order | Bug | Effort | Why it comes here |
| --- | --- | --- | --- |
| 11 | B6: retry setting ignored in VS Code | S | The setting misleads, but nothing breaks. |
| 12 | B12: wrong picker text, `.BML` not checked | S | Confusion, and a few files without checks. The picker text matters less once B1 stops background pickers. |
| 13 | B11: listeners pile up in Validate All | S | No visible harm. Fix it while touching Validate All. |
| 14 | B13: repo hygiene | S | Cleanup with no effect on users. |

### After the bugs: features

S2 (BMLT tests), then S6 (Validate as an AI tool), S3 (run a Util function on the server), S4 (compare environments) and S5 (`@bml` chat participant).

## 5. Fix status

Update this table when an item is fixed. `AGENTS.md` points here, so Cursor, Claude Code and other agents see it.

| Item | Status | Version | Notes |
| --- | --- | --- | --- |
| B2 | Fixed | 0.1.48 | Picker before sending code, listing every VS Code model (Copilot, Claude, any provider) plus "Use static summaries". Setting `argano.bml.ai.librarySummaries` (`ask`/`always`/`never`), user settings only. |
| B1 | Fixed | 0.1.48 | Save-only trigger, serial queue, skips clean, prod, unknown env and no password; never prompts; quiet results. |
| B7 | Fixed | 0.1.48 | `isSecureCpqUrl` in the form and in `cpqRequest` before every request. Saved URLs were already https; the gap was only that the form accepted http. |
| B3 | Fixed | 0.1.48 | Exact keep patterns in `.vscodeignore`. |
| B9 | Fixed | 0.1.48 | `check-vsix.ts` uses `extractZip`; also refuses unexpected file types under `resources/`. |
| B5 | Fixed | 0.1.49 | Saves the script and its meta first; a failed save stops the publish; that save does not start an auto-validate. |
| B4 | Fixed | 0.1.52 | `scripts/redaction/build-examples.ts`: names, string words and comments replaced; leak check against replaced words and scan-report terms (0 leaks). Corpus parses; arity data unchanged. |
| B10 | Fixed | 0.1.49 | `cpqRequest`: 10 min for zip and adminMeta actions, 60 s per JSON page, clear timeout message; JSON capped at 50 MB. |
| B8 | Fixed | 0.1.49 | Server reloads the file from disk on close; integration test fails without the fix. |
| Deploy decision (b) | Fixed | 0.1.50 | User chose `deploy` over `forceDeploy`: unit tests run and a failure blocks the deploy. Log parser now treats "2 failed, 0 errors" as a failure. Unit-test log wording is unconfirmed against a real server. |
| Deploy decision (a) | Fixed | 0.1.51 | User chose to ask: never-validated files now get "Validate First / Continue Anyway". |
| B6 | Fixed | 0.1.53 | `#bmlSettings` LM tool returns the limit; the instructions tell VS Code agents to call it. Works for agents that use VS Code LM tools (Copilot agent mode, other `vscode.lm` agents). |
| B12 | Fixed | 0.1.53 | `isBmlPath` / `isMetaPath` in `src/shared/file-kinds.ts` everywhere; picker text names its purpose. |
| B11 | Fixed | 0.1.53 | One controller and one disposed listener per run. |
| B13 | Fixed | 0.1.53 | `~$*` and `releases/` ignored; old builds moved to `releases/`; e2e added to AGENTS.md release steps. |
