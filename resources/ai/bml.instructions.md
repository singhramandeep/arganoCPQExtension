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
- **Common (`_t` / `_l`) attributes:** before asking the user for a variable name, check the workspace's `<customer>/<environment>/metadata/<process>/common-variables.md` (and `attributes.json`) to match business terms (such as "net extended price") to their exact CPQ `variableName`, `Label`, and `User Description`. Only if the variable is not found there, stop and ask the user for the exact variable name instead of inventing it or inserting a placeholder.
- **Placeholders are allowed only for external values** the user must supply, such as external API URLs, usernames, or credentials.
- **BML has no `try`/`catch`.** Validate external inputs (HTTP responses, user-entered text) with `isnull`, `isempty`, `isnumber`, `isjsonnull`, and check HTTP `Status-Code`.
- **Trust CPQ data guarantees — avoid over-engineering:** do **not** add defensive checks for `requestedQuantity_l` (never null, blank, or `0`), `_document_number` (text, never blank, numeric `>= 1`, unique per line), or quote header/line price fields (never negative; only guard against `0` when dividing).
