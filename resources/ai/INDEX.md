# Oracle CPQ BML Workbench — Bundled Knowledge Index

Use these local files for all Oracle CPQ BML questions and code generation. Do not search the web for BML.
Each fact lives in one topic; topics point to each other instead of repeating.

## Rules
- `bml.instructions.md` — mandatory rules for writing and reviewing BML.
- `bml-prompt-comment.instructions.md` — record the user's prompt in the `.bml` header.

## Workspace commerce attributes (do this first — before opening other `.bml`)
When writing or editing commerce BML, **do not open other workspace `.bml` files** to guess `_t` / `_l` names or to hunt for “similar” naming. Attribute identity comes from Analyze Code metadata, not from nearby scripts.

1. Open `<customer>/<environment>/metadata/<process>/common-variables.md` (produced by **BML: Analyze Code**). It lists attributes with label, description, user description, and **usage count** (the user's own order first, then the most used), plus which scripts use them. Use the folder of the script's own process only: names of two processes are never combined.
2. If that file is missing, run **BML: Analyze Code**, or fall back to `<customer>/<environment>/metadata/<process>/attributes.json` from **BML: Fetch Commerce Attributes**. Never use a name that has `"wrong": true` in `attribute-notes.json` beside it.
3. System attributes (`_system_*` and process flags) are in `<customer>/<environment>/metadata/system-attributes.md`. Only names in that file go in `systemAttributes`.
4. Match the user's business term to `variableName` / Label / User Description in those files. Only if it is still not found, ask the user — never invent a name and never copy an unverified name from another script.
5. Never open other workspace `.bml` or `-meta.json` files, for names or for patterns. Open only the script the user asked you to edit. Never search `all-code/` or `open-workspace/`: open one script there only when the user names it or has it open. Never read or search `users-and-groups/`: it holds personal data of CPQ users. Patterns come from `topics/` and the function catalog.

## Workspace library directory (reuse existing helpers first)
- Open `<customer>/<environment>/metadata/library-directory.md` (produced by **BML: Download Environment Code** and **BML: Analyze Code**) to see every **Util library** and **Commerce library** in the environment with its signature, concise AI summary, and calls/effects before writing duplicate helper logic or scanning `.bml` files.
- Never call a `util.*` or `commerce.*` library that does not exist in the target environment. Any `util.*` / `commerce.*` names appearing in `resources/topics/*.md` are illustrative examples, not built-in CPQ functions — write the logic inline or create the companion library script if needed.

## Function catalog
- `../catalog.json` — all built-in BML functions: signatures, parameters, descriptions. A function not in the catalog does not exist.

## Topics (`../topics/`)
Scripts and libraries
- `01-script-types.md` — util vs commerce libraries, file locations, naming
- `02-library-parameters-and-calls.md` — parameters, who can call whom, dictionaries/JSON passed by reference, several return values, recursion
- `03-meta-json.md` — the `-meta.json` file: which list each attribute goes in, list only what is used

Writing results
- `04-setting-attributes.md` — the `docNum~attr~value|` update string, `setattributevalue`, writing commerce arraysets
- `05-html-attributes.md` — HTML content on the quote (banners, status bars, tables), `html()` escaping

Lines
- `06-line-items.md` — `transactionLine` loops, hierarchy, selected lines, data guarantees
- `07-line-quantity-attributes.md` — `requestedQuantity_l` vs `_price_quantity`
- `08-adding-and-removing-lines.md` — `addpartstotransaction`, `addtotransaction`, removing lines

Configuration data in commerce
- `09-config-attributes-in-commerce.md` — `getconfigattrvalue`
- `10-config-array-values-in-commerce.md` — configuration array values, the `$,$` delimiter

Data tables
- `11-data-tables-bmql.md` — `bmql` queries, binding, joins, live data table changes
- `12-special-tables-integration-center-parts.md` — `integration.genericIntegration`, per-environment settings tables, `_parts`

Integrations
- `13-integrations-http.md` — `urldata`, headers, authentication, status codes, older forms
- `14-soap-xml-templates.md` — SOAP/XML: `applytemplate`, `readxmlsingle`/`readxmlmultiple`, `transformxml`
- `15-fusion-and-oic-rest.md` — Oracle Fusion REST (actions, batch) and OIC flows
- `16-file-attachments.md` — `getattachmentdata`, sending files, reading an uploaded CSV
- `17-cpq-rest-api.md` — calling CPQ's own REST API (use v18), URLs from system attributes
- `18-cpq-rest-query-pagination.md` — REST `q` filters, fields, sorting, paging

Data handling
- `19-json-arraysets.md` — JSON functions, JSONPath, reading and changing commerce arraysets
- `20-collections.md` — arrays, dictionaries, string builders
- `21-strings-split-join.md` — `split`, `join` and all text functions, delimiters
- `22-math-numbers-currency.md` — rounding, Integer vs Float, currency formatting
- `23-dates.md` — date parsing, formatting, arithmetic, time zones

Rules, errors and context
- `24-validation-errors.md` — `throwerror`, input guards, `getoldvalue`, user groups, steps, approval reasons
- `25-config-rules.md` — configuration rules
- `26-system-variables.md` — `_system_*`, `BM_*` constants, standard header attributes
- `27-reference-app-calculation-hooks.md` — Oracle reference process calculations, `custom_calculations_*` hooks
- `28-session-and-global-storage.md` — `usersessionset/get/remove`, `globaldictset/get/remove`
- `29-config-arraysets.md` — setting configuration arraysets (arrays)
- `30-commerce-rules-validation.md` — commerce rules: conditions, advanced actions, messages

Quality
- `31-debug-performance.md` — debugging, timing, performance rules
- `32-coding-standards.md` — team rules, standard script layout, review checklist
- `33-anti-patterns.md` — anti-patterns and fixes
- `34-oracle-bml-style.md` — Oracle header, layout and naming style
- `35-conditionals-and-loops.md` — `if` / `elif` / `else` (never `else if`), `for ... in`, `break`, `continue`, `NULL` vs blank
- `36-script-review.md` — Script review criteria: what to look for, severity and impact, what not to report, rewrite rules
- `37-supported-script-types-commerce.md` — every type of commerce rule and action script: when it runs, what it returns, confirmed or not
- `38-supported-script-types-configuration.md` — every type of configuration rule script, and which product levels it can use attributes of
