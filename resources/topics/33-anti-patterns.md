# Anti-patterns to avoid, with fixes
tags: anti-pattern refactor bad practice bmql in loop urldata in loop concatenation print commented code select star copy paste magic string test data not isnull nested loop html delimited records

Existing site code often works but carries habits that make it slow or fragile. Do not copy them into new code. The rules themselves are in `32-coding-standards.md`.

| Anti-pattern | Instead |
|---|---|
| `bmql` inside a loop | collect keys, one `IN $list` query, dictionary (`11-data-tables-bmql.md`) |
| `urldata` / `urldatabypost` inside a loop | one request with all lines, or a batch request (`15-fusion-and-oic-rest.md`) |
| loop over `transactionLine` inside another | parent → children dictionary (`06-line-items.md`) |
| `text = text + "…"` in loops, or built up in `if` branches | `stringbuilder()` |
| bare `print` statements | `if (DEBUG_PRINT) { }` with `DEBUG_PRINT = false;` at the top, or remove |
| large blocks of commented-out code | delete; one history line in the header |
| `select *` | list the columns used |
| `else if`, `&&`, `\|\|`, `!`, `!=`, `while` | `elif`, `and`, `or`, `not(...)`, `<>`, `for ... in` (`35-conditionals-and-loops.md`) |
| `NOT isnull(x)` | `not(isnull(x))` |
| copy-pasted blocks with one wrong variable (e.g. five attachment blocks all reading the second attachment) | array + loop, or a util |
| one variable per item (`c1`…`c7` for status colours) | arrays and an index (`05-html-attributes.md`) |
| rows passed as `"a##b$$c##d"` text | JSON array or dictionary (`02-library-parameters-and-calls.md`) |
| test data left in code (sample response XML, fixed record ids) | remove before saving |
| variable read after a loop that may run zero times, never initialised | initialise before the loop, check after |
| variable first assigned inside `if`/`else` branches (even both), then read after the block (`if (x == 0) { pct = 0.0; } else { pct = a / x; }` then `round(pct)`) | `pct = 0.0;` above the `if`, assign inside the branches |
| copying an Oracle-delivered library to change one line | use the provided hooks (`27-reference-app-calculation-hooks.md`) |
| update-string entry without the closing `|` (often in error branches) | always close with `|` |
| hard-coded endpoints and passwords | Integration Center or settings table (`12-special-tables-integration-center-parts.md`) |
| `find()` to test membership in a delimited list | split + `findinarray` (`21-strings-split-join.md`) |
| `integer(x)` used as rounding, `float()`/`floor()` calls | `integer(round(x, 0))`; see `22-math-numbers-currency.md` |
| `for item in items` over a JSON array | `for i in range(jsonarraysize(items))` with `jsonarrayget` (`19-json-arraysets.md`) |
| debug messages collected in a string builder and printed at the end | a `print` inside `if (DEBUG_PRINT) { }` at each place (`31-debug-performance.md`) |
| meta lists out of step with the code | `03-meta-json.md` |

## Before and after: duplicate declarations
Before: the same variable is given a new `dict()` twice, so the first one is thrown away without being used. The `duplicate-declaration` warning marks the second line.
```bml
httpHeader = dict(dictType: "string");
httpHeader = dict(dictType: "string");
```
After: one declaration. Reassigning a plain value is fine (`x = 1;` then `x = 2;`); the warning is only for `dict()`, `json()`, `jsonarray()` and `stringbuilder()`.
```bml
httpHeader = dict(dictType: "string");
```

## Before and after: BMQL SELECT and `get()` mismatches
Before: `TransactionName` is fetched twice or omitted from `SELECT`, or `ExtraCol` is selected but never read (`bmql-get-unselected-column`, `bmql-duplicate-column`, `bmql-unused-select-column`).
```bml
rcrd = bmql("Select TransactionNumber, TransactionName, ExtraCol from VersionDetails where Bs_Id=$x");
for record in rcrd {
	tNumber = get(record, "TransactionNumber");
	tName = get(record, "TransactionNumber");
	tMissing = get(record, "NotSelected");
	break;
}
```
After: `SELECT` lists only the columns fetched in the loop, each fetched once with the right name.
```bml
rcrd = bmql("Select TransactionNumber, TransactionName from VersionDetails where Bs_Id=$x");
for record in rcrd {
	tNumber = get(record, "TransactionNumber");
	tName = get(record, "TransactionName");
	break;
}
```

## Before and after: HTML warnings
Before: a query per warning type, the same HTML block copied per warning, `+` concatenation, no escaping.
```bml
for line in transactionLine {
	if(line._part_custom_field13 == "Buyout") {
		append(buyoutWarningItems, line._part_number);
	}
}
if(sizeofarray(buyoutWarningItems) > 0) {
	records = bmql("select Message from ErrorMessages where Code='Buyout_Alert'");
	message = "";
	for each in records {
		message = get(each, "Message");
	}
	message = message + ": " + join(buyoutWarningItems, ",");
	itemWarning = "<div class='warning-item'>\n";
	itemWarning = itemWarning + "<span class='warning-text'>" + message + "</span>\n";
	itemWarning = itemWarning + "</div>\n";
	itemWarningMessages = itemWarningMessages + itemWarning;
}
// … the same block again for the next warning type
```
After:
```bml
// Constants
BUYOUT_CODE = "Buyout_Alert";
SALEABLE_CODE = "Saleable_Quantity_Warning";
MESSAGE_CODES = string[]{BUYOUT_CODE, SALEABLE_CODE};

// Variables
result = stringbuilder();
htmlSb = stringbuilder();
buyoutPartList = string[];
saleablePartList = string[];
itemsByCodeDict = dict("string[]");                               // Key: message code, Value: part numbers
messageByCodeDict = dict("string");                               // Key: message code, Value: message text

// Collect the parts for each warning
for line in transactionLine {
	partNumber = line._part_number;
	if (line._part_custom_field13 == "Buyout" and findinarray(buyoutPartList, partNumber) == -1) {
		append(buyoutPartList, partNumber);
	}
	saleableText = line._part_custom_field5;
	if (line._model_name == "" and saleableText <> "" and isnumber(saleableText)) {
		saleableQty = atoi(saleableText);
		if (saleableQty > 0 and line._price_quantity % saleableQty <> 0 and findinarray(saleablePartList, partNumber) == -1) {
			append(saleablePartList, partNumber);
		}
	}
}
if (not(isempty(buyoutPartList))) {
	put(itemsByCodeDict, BUYOUT_CODE, buyoutPartList);
}
if (not(isempty(saleablePartList))) {
	put(itemsByCodeDict, SALEABLE_CODE, saleablePartList);
}
if (isempty(keys(itemsByCodeDict))) {
	sbappend(result, "1~itemWarningsHtml_t~|");
	return sbtostring(result);
}

// One query for all message texts
messageRecords = bmql("SELECT Code, Message FROM ErrorMessages WHERE Code IN $MESSAGE_CODES");
for messageRecord in messageRecords {
	put(messageByCodeDict, get(messageRecord, "Code"), get(messageRecord, "Message"));
}

// One HTML block for every warning type
for code in MESSAGE_CODES {
	if (containskey(itemsByCodeDict, code)) {
		messageText = code;
		if (containskey(messageByCodeDict, code)) {
			messageText = get(messageByCodeDict, code);
		}
		fullText = messageText + ": " + join(get(itemsByCodeDict, code), ", ");
		sbappend(htmlSb, "<div class='warning-item'><span class='warning-text'>", html(fullText), "</span></div>");
	}
}
sbappend(result, "1~itemWarningsHtml_t~", replace(replace(sbtostring(htmlSb), "|", "/"), "~", "-"), "|");
return sbtostring(result);
```
A new warning type now needs one constant, one collect rule and one entry in `MESSAGE_CODES`.
