# Argano Oracle CPQ BML — Bundled Knowledge Index

Use these local files for all Oracle CPQ BML questions and code generation. Do not search the web for BML.

## Rules
- `bml.instructions.md` — mandatory rules for writing and reviewing BML.

## Function catalog
- `../catalog.json` — all built-in BML functions, signatures, parameter counts, and descriptions.

## Topics (`../topics/`)
- `01-script-types.md` — util vs commerce vs config scripts and return formats
- `02-setting-attributes.md` — `docNum~attr~val|` return strings and `setattributevalue`
- `03-line-items.md` — `transactionLine` loops, hierarchy, standard line attributes
- `04-config-attributes-in-commerce.md` — `getconfigattrvalue`
- `05-data-tables-bmql.md` — `bmql` queries and variable binding
- `06-integrations-http.md` — `urldata`, headers, status codes, error handling
- `07-cpq-rest-api.md` — calling CPQ REST APIs from BML
- `08-json-arraysets.md` — `json()`, `jsonarray()`, `jsonget`, `jsonput`, `jsonpathgetsingle`
- `09-collections.md` — arrays and dictionaries
- `10-dates.md` — date parsing, formatting, and arithmetic
- `11-validation-errors.md` — validation messages and `getoldvalue`
- `12-config-rules.md` — configuration rules
- `13-system-variables.md` — `_system_*`, `_transaction_*`, CPQ constants, common attributes
- `14-debug-performance.md` — performance anti-patterns and debugging
- `15-config-arraysets.md` — configuration array sets
- `16-coding-standards.md` — BML coding standards, attribute reading, placeholders
- `17-cpq-rest-query-pagination.md` — REST query pagination
- `18-commerce-rules-validation.md` — commerce rules and validation
- `19-oracle-bml-style.md` — Oracle structural/inline BML style (headers, sections, naming, braces)
