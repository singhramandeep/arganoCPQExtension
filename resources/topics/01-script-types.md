# Script types: util libraries vs commerce libraries
tags: util library commerce library function parameter return type attributes used meta script kind

There are two kinds of BML library scripts. Each has a name, a variable name, parameters with types and a return type, all set in CPQ (not in the code).

## Util library (`util.<varName>`)
- Lives in Developer Tools > BML Library. Called from anywhere as `util.<varName>(args)`.
- Can only see its **parameters** and system variables (`_system_*`). It cannot read quote attributes directly: pass them in.
- Typical return types: String, Boolean, String Dictionary, Json, Float, String[].

## Commerce library (`commerce.<varName>`)
- Belongs to a commerce process (usually `oraclecpqo`), at Transaction (header) or Transaction Line level.
- Reads quote attributes **directly by variable name**, without parameters, once they are ticked in the script's "attributes used" list:
  - header (main document) attributes: `quoteStatus_t`, `_transaction_customer_id`
  - line (sub document) attributes: through a loop over `transactionLine`, e.g. `line.listPrice_l`
- A **modify** script (the kind run by an action or modify function) returns a String in the attribute update format (see "Setting attributes"). This is by far the most common commerce return type.
- Commerce libraries can call each other: `commerce.<varName>(args)`.

## Naming conventions seen in the codebase
- Attribute variable names end with a type suffix: `_t` = transaction (header), `_l` = line, `_c` = custom (often added on top: `_t_c`, `_l_c`). Arraysets usually contain `arrayset` or `Arrayset` in the name.
- Libraries are named in lowerCamelCase with a verb: `calculateMarginDetails_c`, `getIntegrationParameters`, `buildLineItemJson_c`.
- Standard Oracle attributes and system variables start with `_` (`_document_number`, `_system_buyside_id`).

## Calling a library whose result you do not need
```bml
null = commerce.logStep("Pricing", "start");
dummy = util.insertDebugMessages("label", "type", value);
```
Assigning to `null` or `dummy` is the house idiom for ignoring a return value.

## Worked example 1: a util library (complete script)
A util only sees its parameters, so the caller passes everything in. Set up in CPQ as: name `formatPartLabel`, parameters `partNumber` (String), `description` (String), `maxLength` (Integer), return type String.
```bml
/*
 * Name:        formatPartLabel
 * Location:    Developer Tools > BML Library (util)
 * Description: Builds "PART - Description", cut to maxLength characters.
 * Parameters:  partNumber (String), description (String), maxLength (Integer)
 * Returns:     String
 */
if (isnull(partNumber) or partNumber == "") {
	return "";
}
label = stringbuilder();
sbappend(label, partNumber);
if (not(isnull(description)) and description <> "") {
	sbappend(label, " - ", description);
}
labelText = sbtostring(label);
if (maxLength > 0 and len(labelText) > maxLength) {
	labelText = substring(labelText, 0, maxLength);
}
return labelText;
```
Called from any script: `label = util.formatPartLabel(line._part_number, line._part_desc, 40);`

## Worked example 2: a commerce library (complete script)
A Transaction-level commerce library that reads header and line attributes directly (tick them in "attributes used") and returns an update string.
```bml
/*
 * Name:        setLineLabels
 * Location:    Commerce > Transaction > Library Functions
 * Description: Sets lineLabel_l on every line and lineCount_t on the header.
 * Parameters:  none
 * Returns:     String (attribute update string)
 */
result = stringbuilder();
lineCount = 0;
for line in transactionLine {
	label = util.formatPartLabel(line._part_number, line._part_desc, 40);   // header/line values passed in
	sbappend(result, line._document_number, "~lineLabel_l~", label, "|");
	lineCount = lineCount + 1;
}
sbappend(result, "1~lineCount_t~", string(lineCount), "|");
return sbtostring(result);
```

## Worked example 3: one commerce library calling others
A main "on save" library often just combines smaller ones:
```bml
result = stringbuilder();
sbappend(result, commerce.setLineLabels());
sbappend(result, commerce.calculateLineDiscounts());
null = commerce.logStep("Save", "done");          // result not needed
return sbtostring(result);
```
