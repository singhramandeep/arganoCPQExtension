# The companion -meta.json file
tags: meta metadata -meta.json attributes used mainDocAttributes subDocAttributes systemAttributes libraryFunctions parameters returnType util attributes _config_attr_info _document_number compile validation required fields schema

Every `.bml` file has `<varName>-meta.json` next to it, holding what CPQ keeps outside the code: name, description, parameters, return type and the "attributes used" lists. Anything the code **reads or calls** that is missing from the lists fails compilation on the server. Anything listed but unused misleads the next developer. **List everything the code reads or calls, and nothing else.**

## Commerce library
```json
{
  "name" : "Set Line Labels",
  "variableName" : "setLineLabels_c",
  "description" : "Sets lineLabel_l on every line and lineCount_t on the header.",
  "libraryFunctions" : [ "util.formatPartLabel" ],
  "returnType" : "String",
  "parameters" : [ ],
  "subDocAttributes" : [ "_document_number", "_part_number", "_part_desc" ],
  "mainDocAttributes" : [ ],
  "systemAttributes" : [ ]
}
```
This matches the commerce example in `01-script-types.md`. `lineLabel_l` and `lineCount_t` are **only written** through the return string, so they are not listed. An attribute that is both read and written is listed.

## Util library
One `attributes` list (normally empty) replaces the three commerce lists:
```json
{
  "name" : "Format Part Label",
  "variableName" : "formatPartLabel",
  "description" : "Builds 'PART - Description', cut to maxLength characters.",
  "libraryFunctions" : [ ],
  "returnType" : "String",
  "parameters" : [
    { "name" : "partNumber", "type" : "String" },
    { "name" : "description", "type" : "String" },
    { "name" : "maxLength", "type" : "Integer" }
  ],
  "attributes" : [ ]
}
```

## Which list
| The code uses | List | Examples |
|---|---|---|
| a header attribute, read by its BML name | `mainDocAttributes` | `quoteStatus_t`, `_transaction_customer_id`, `_transaction_document_number`, `_transaction_shipTo_t_city` |
| a line attribute, read as `line.<name>` | `subDocAttributes` | `_document_number`, `_parent_doc_number`, `_part_number`, `_price_quantity` |
| `getconfigattrvalue(...)` | `subDocAttributes`: add `_config_attr_info` | |
| a `_system_*` attribute | `systemAttributes` | `_system_selected_document_number`, `_system_company_name`, `_system_current_step_var`, `_system_user_name` |
| process flags | `systemAttributes`, when `metadata/system-attributes.md` lists the flag | `_system_subscription_order_enabled` |
| `util.x()` / `commerce.x()` | `libraryFunctions` | `"util.getIntegrationDetail"`, `"commerce.calculateContractPeriods"` |

- `_document_number` is **line-only**: read it only as `line._document_number`, list it in `subDocAttributes`, and **never** in `mainDocAttributes` or `systemAttributes` (even though `attributes.json` lists it on the header with `usageType: "System"`).
- `_parent_doc_number` is line-only too: always `line._parent_doc_number`, always `subDocAttributes`.
- **`usageType` does not decide the list.** CPQ marks many header and line attributes as `System`. Only the names in `<customer>/<environment>/metadata/system-attributes.md` (from **Step 2: Fetch system attributes**) and `_system_*` attributes go in `systemAttributes`.
- **Header names that start with `_` need the main document prefix.** `attributes.json` has `_shipTo_t_company_name`; the code and `mainDocAttributes` need `_transaction_shipTo_t_company_name`. Same for `_soldTo_t_*`, `_customer_t_*` and `_customer_id`. Without it the server answers "does not belong in 'mainDocAttributes'". Line attributes never get a prefix.
- The editor warns about both mistakes (`misplaced-attribute`, `missing-transaction-prefix`), and saving the script corrects the lists.
- `_transaction_document_number` is a header attribute, not a system attribute.
- An arrayset is listed by its arrayset variable name, not its column names.
- Each name is listed once, however often it is used.

## Parameters and return type
- `parameters` is ordered: the order is the call order. Each entry: `{ "name": ..., "type": ... }`.
- Type names are CPQ display names: `String`, `Integer`, `Float`, `Boolean`, `Date`, `String[]`, `Integer[]`, `Float[]`, `Boolean[]`, `String Dictionary`, `Anytype Dictionary`, `Dictionary of String Dictionaries`, `Json`, `JsonArray`, `StringBuilder`.
- `returnType` uses the same names and must match every `return`.

## Checklist
1. Every `line.<name>` read → `subDocAttributes` (including `_document_number` and `_parent_doc_number`).
2. Every header attribute read → `mainDocAttributes`, with the `_transaction` prefix when its name starts with `_`.
3. Every `_system_*` and every name in `system-attributes.md` → `systemAttributes`.
4. `getconfigattrvalue` → `_config_attr_info` in `subDocAttributes`.
5. Every `util.`/`commerce.` call → `libraryFunctions`, spelled as called.
6. Nothing listed that the code does not use (commented-out code does not count as use).
7. Parameters and return type match the header comment and the callers.
