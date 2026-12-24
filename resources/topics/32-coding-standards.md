# Team coding standards: script layout and review checklist
tags: coding standards team rules layout template initialize variables top checklist review simple clean code placeholders guarantees

Oracle's style rules (header, indentation, naming): `34-oracle-bml-style.md`. Anti-patterns to avoid: `33-anti-patterns.md`.

## Team rules
- Write the **simplest clear code** that does the job. No generic frameworks for a one-off task.
- **Initialise every variable in one block near the top**, before any `if`/`for` that reads it. BML has no declarations: a variable first set inside a branch is undefined on the other paths, and the script fails only for some quotes.
- **Avoid nested loops**; never loop over `transactionLine` inside another loop over it. Use a dictionary built in one pass.
- **No `bmql` or `urldata` inside loops** (`31-debug-performance.md`).
- Convert non-Strings with `string()` before appending; build results with `stringbuilder()` (`04-setting-attributes.md`).
- Guard inputs (`isnull`, `""`, `isnumber`) before converting, **except** CPQ-guaranteed fields: line quantity, `_document_number`, price fields (never negative; guard only against 0 when dividing) (`06-line-items.md`).
- Read standard attributes directly (`_system_buyside_id`, `_transaction_customer_id`, `line._part_number`). Never write placeholder strings for CPQ attributes. If a site attribute name is unknown, check the workspace metadata, then ask the user.
- Placeholders only for external values the user must supply (external URLs, credentials).
- No hard-coded credentials, environment URLs, user names or test ids.
- Keep the metadata exact (`03-meta-json.md`).
- Every path ends with `return` of the declared type (`""` when there is nothing to return).

## Standard script layout
```bml
/* header: see 34-oracle-bml-style.md */

// Constants
DISCOUNT_THRESHOLD = 10.0;

// Variables
result = stringbuilder();
partNumList = string[];
priceByPartDict = dict("float");                                  // Key: part number, Value: list price
flaggedCount = 0;

// Guards
if (_transaction_customer_id == "") {
	return "";
}

// Collect keys (one pass)
for line in transactionLine {
	append(partNumList, line._part_number);
}

// Lookups (one call each, outside line loops)
priceRecords = bmql("SELECT PartNumber, ListPrice FROM PartPrices WHERE PartNumber IN $partNumList");
for priceRecord in priceRecords {
	put(priceByPartDict, get(priceRecord, "PartNumber"), getfloat(priceRecord, "ListPrice"));
}

// Main logic (one pass)
for line in transactionLine {
	if (containskey(priceByPartDict, line._part_number)) {
		sbappend(result, line._document_number, "~listPrice_l~", string(get(priceByPartDict, line._part_number)), "|");
	}
	if (line.discountPercent_l > DISCOUNT_THRESHOLD) {
		flaggedCount = flaggedCount + 1;
		sbappend(result, line._document_number, "~highDiscount_l~true|");
	}
}

// Result
sbappend(result, "1~highDiscountLineCount_t~", string(flaggedCount), "|");
return sbtostring(result);
```

## Review checklist
1. Header comment present and accurate.
2. All variables initialised before first use, ideally in one block. A variable first assigned inside an `if`/`else`/`for` block (even in every branch) is not declared after the block: initialise it above the `if`/loop.
3. No remote calls (`bmql`, `urldata`, `getattachmentdata`) in line loops; no nested `transactionLine` loops.
4. String builders for every string of two or more parts (`+` is fine inside `print`); `string()` on every non-String appended.
5. Every update-string entry ends with `|`; no `|` or `~` in values.
6. No hard-coded URLs, credentials, ids from testing.
7. No bare `print` (one behind `DEBUG_PRINT = false;` is fine, do not report it); no commented-out old code (history goes in the header).
8. No copy-pasted blocks differing only by a name or number: use an array and a loop, or a util.
9. Named constants for magic values.
10. Metadata lists exactly what is read or called.
11. Every path returns the declared type.
12. Generated or edited files record the user's prompt in the header (`bml-prompt-comment.instructions.md`).
13. No duplicate declaration: a variable is not given a new `dict()`, `json()`, `jsonarray()` or `stringbuilder()` before the first object is used; keep one of them.
14. BMQL SELECT matches `get()`: every `get()`/`getfloat()`/`getint()`/`getdate()`/`getcurrency()` in a `for record in rcrd` loop reads a column present in the `SELECT` clause, no column is fetched twice on the same flow or duplicated in `SELECT`, and every selected column is fetched.
15. No loop directly over a JSON array: `for i in range(jsonarraysize(items))` with `jsonarrayget`.
16. Debug messages are printed where they happen, not collected in a string builder and printed at the end.

## Before and after
```bml
x=0; s="";
for l in transactionLine { if(l.discountPercent_l>10) { x=x+1; s=s+l._document_number+"~flag_l~true|"; } }
return s;
```
The layout example above does the same flagging (plus a price lookup), written to standard: header, named constant, descriptive names, one statement per line, tab indents, braces placed correctly, string builder, `string()` on the Integer.
