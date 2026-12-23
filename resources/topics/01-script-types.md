# Script types: util libraries and commerce libraries
tags: util library commerce library function parameter return type attributes used meta script kind location folder naming suffix _t _l _c

Every BML library has a name, a variable name, parameters with types and a return type. These are set in CPQ (stored in the companion `-meta.json`, see `03-meta-json.md`), not in the code.

## Util library: `util.<varName>`
- Lives in Developer Tools > BML Library. Callable from anywhere: `util.<varName>(args)`.
- Sees only its **parameters** and the `_system_*` system attributes. It cannot read quote attributes: the caller passes them in.
- Cannot call commerce libraries.
- File: `<customer>/<environment>/developerTools/bmlLibrary/<varName>/<varName>.bml`.
- Return types: String, Boolean, Integer, Float, Date, String[], Integer[], Float[], Boolean[], 2-D arrays, ByteArray, String Dictionary, Boolean Dictionary, Anytype Dictionary, Dictionary of String Dictionaries, Json, JsonArray.

## Commerce library: `commerce.<varName>`
- Belongs to one commerce process (default `oraclecpqo`), at Transaction (header) level. It cannot be defined at Transaction Line level.
- Reads quote attributes **directly by variable name** once they are listed in its "attributes used":
  - header (main document): `quoteStatus_t`, `_transaction_customer_id`
  - line (sub-document): through a loop over `transactionLine`: `line.listPrice_l`
- Can call util libraries and other commerce libraries of the same process.
- A **modify** library (run by an action) returns the attribute update String (`04-setting-attributes.md`). This is the most common return type. Commerce libraries can also take parameters and return other types (`02-library-parameters-and-calls.md`).
- File: `<customer>/<environment>/commerceAndDocuments/processDefinition/<process>/transaction/libraries/<varName_c>/<varName_c>.bml`. New commerce library variable names end with `_c`.

## Naming conventions
- Attribute suffixes: `_t` = transaction (header), `_l` = line, `_c` = custom, often combined (`_t_c`, `_l_c`). Arraysets usually contain `arrayset` in the name.
- Standard Oracle attributes and system attributes start with `_` (`_document_number`, `_system_buyside_id`).
- Libraries: lowerCamelCase, starting with a verb: `calculateMarginDetails_c`, `getIntegrationParameters`, `buildLineItemJson_c`.
- Oracle-delivered libraries start with `oRCL_`, `_s_`, `system_` or `custom_calculations_`: do not edit them (`27-reference-app-calculation-hooks.md`).

## Example: a util library
CPQ setup: parameters `partNumber` (String), `description` (String), `maxLength` (Integer); returns String.
```bml
if (isnull(partNumber) or partNumber == "") {
	return "";
}
labelSb = stringbuilder();
sbappend(labelSb, partNumber);
if (not(isnull(description)) and description <> "") {
	sbappend(labelSb, " - ", description);
}
labelText = sbtostring(labelSb);
if (maxLength > 0 and len(labelText) > maxLength) {
	labelText = substring(labelText, 0, maxLength);
}
return labelText;
```

## Example: a commerce library that uses it
```bml
result = stringbuilder();
lineCount = 0;
for line in transactionLine {
	label = util.formatPartLabel(line._part_number, line._part_desc, 40);
	sbappend(result, line._document_number, "~lineLabel_l~", label, "|");
	lineCount = lineCount + 1;
}
sbappend(result, "1~lineCount_t~", string(lineCount), "|");
return sbtostring(result);
```

## Example: a main library combining others
```bml
result = stringbuilder();
sbappend(result, commerce.setLineLabels_c());
sbappend(result, commerce.calculateLineDiscounts_c());
return sbtostring(result);
```
