---
name: argano-bml
description: Offline Oracle CPQ BML rules and documentation. Apply whenever reading, writing, reviewing, or answering questions about BML scripts (.bml).
applyTo: "**/*.bml"
---

# Oracle CPQ BML Rules

- **Never search the web or fetch external URLs for BML.** Use only the local BML documentation bundled with the Argano Oracle CPQ BML extension (`resources/ai/INDEX.md`, `resources/topics/*.md`, and the `argano_bml_*` tools when available).
- **Never edit files inside the extension's `resources/` folder.**
- **Read standard attributes directly — no placeholders:**
  - Read standard transaction header attributes directly by variable name (for example `_system_buyside_id`, `_transaction_document_number`, `_transaction_customer_id`, `_transaction_transaction_total`).
  - Read standard line attributes from the loop variable (for example `line._document_number`, `line._part_number`, `line._price_list_price_each`, `line.requestedQuantity_l`).
  - Never write placeholder strings such as `REPLACE_WITH_...` for CPQ attributes.
- **Common (`_t` / `_l`) attributes — Analyze Code metadata first; do not browse other `.bml` for names:**
  - **First action:** open `<customer>/<environment>/metadata/<process>/common-variables.md` (from **BML: Analyze Code**). It is sorted by usage count and includes Label, Description, User Description, and Used In.
  - Fallback: `<customer>/<environment>/metadata/<process>/attributes.json` (from **BML: Fetch Commerce Attributes**). If `common-variables.md` is missing, tell the user to run Analyze Code.
  - Match business terms (such as "net extended price") to the exact `variableName`. **Do not open other workspace `.bml` files to discover names or find “similar” naming.** Do not infer or copy attribute names from those scripts.
  - Open another `.bml` only if the user asked to edit it, or after metadata lookup when you need a control-flow pattern — never as a naming source.
  - Only if the name is still not found, stop and ask the user — never invent a placeholder.
- **Data tables (`bmql()`):** before writing a `bmql()` query, check `<customer>/<environment>/metadata/dataTables.json` for exact table names, column names, types, and `key` / `index` flags. Prefer filtering on `key` or `index` columns when available, and never invent table or column names.
- **Creating new `.bml` files (directory layout, `_c` suffix, and `-meta.json`):**
  - Never create loose `.bml` files in the workspace root. Always place new scripts inside the target `<customer>/<environment>/` folder:
    - **Commerce libraries** (scripts that read/write commerce `_t`/`_l` attributes or `transactionLine`): place at `<customer>/<environment>/commerceAndDocuments/processDefinition/<process>/transaction/libraries/<varName_c>/<varName_c>.bml`.
      - Commerce library variable names and filenames **must end with `_c`** (e.g. `hello_c/hello_c.bml` and `hello_c/hello_c-meta.json`).
      - Use the environment's default commerce process (configured with `isDefault: true` in `argano.bml.customers`, or `oraclecpqo` if none is specified) unless the user specifies another process or process tag.
    - **Util libraries** (reusable helpers with no commerce attributes): place at `<customer>/<environment>/developerTools/bmlLibrary/<varName>/<varName>.bml`.
  - **Always create the companion `<varName>-meta.json`** in the same folder with accurate `name`, `variableName`, `description`, `returnType`, `parameters`, `libraryFunctions`, `mainDocAttributes`, `subDocAttributes`, and `systemAttributes` (or `attributes` for util) covering every attribute, parameter, and `util.`/`commerce.` library call used in the `.bml` file so CPQ server validation passes immediately.
- **Placeholders are allowed only for external values** the user must supply, such as external API URLs, usernames, or credentials.
- **BML has no `try`/`catch`: guard only what can really be missing or malformed.**
  - Commerce attributes (header and line, whatever their suffix or type) are never null: never `isnull` them; test text attributes with `== ""`, and do not `trim` them unless the user types the value.
  - Never `isnull` on a util's dictionary result: a lookup that finds nothing returns an empty dictionary. Check the key with `containskey`, then compare the value with `""`.
  - `and` / `or` short-circuit, so combine related checks in one condition (`if (qtyText == "" or not(isnumber(qtyText)))`) instead of one `if` per check.
  - Check required inputs once at the top and stop with one error that names everything missing: `throwerror(message)` for inputs the user can fix (empty quote fields), `throwerror(message, true)` only for technical faults the user cannot fix (missing integration settings), because `true` hides the message behind a generic error.
  - Validate text from outside CPQ (HTTP bodies, user-typed text) with `isnumber` before `atoi` / `atof`.
- **HTTP (`urldata`):** send **one request for all lines** (a JSON array of lines), never one call per line, even when the user says "for every line". `urldata` never returns null; `Status-Code` is a String: success is `"200"` or `"201"` (compare directly, never parse it with `isnumber` / `atoi` or range-check it), and `"-1"` means no answer, with the reason in `"Error-Message"`. Read response fields typed with a default, for example `jsonget(obj, "unitCost", "float", 0.0)`; only for a field the API may send as JSON `null`, check `not(isjsonnull(obj, "unitCost"))` first (`19-json-arraysets.md`). Details: `13-integrations-http.md`.
- **A commerce library's return value is the update string** (`docNum~attr~value|`). Never return error text such as `"ERROR: ..."`; CPQ would try to apply it as an update. Stop with `throwerror(message [, true])`, or write the error into a status attribute in the update string (`24-validation-errors.md`).
- **Margin percent** is `(net price - unit cost) / net price * 100`; guard only against a net price of `0`.
- **Assign locals above their first use:** initialize every local variable before the `if` / `for` / `while` that reads it. Do not rely on a first assignment inside a nested branch — **even when both branches of the `if`/`else` assign it**, a variable first assigned inside a `{ }` block is not declared for code after that block. Example: write `calculatedMarginPercent = 0.0;` above the `if (...) { ... } else { ... }`, then assign inside the branches; never read it after the `if`/`else` when it was only set inside the branches. Same for `for`/`while` bodies.
- **Trust CPQ data guarantees — avoid over-engineering:** do **not** add defensive checks for `requestedQuantity_l` (never null, blank, or `0`), `_document_number` (text, never blank, numeric `>= 1`, unique per line), or quote header/line price fields (never negative; only guard against `0` when dividing).
