# Debugging and performance
tags: debug print DEBUG_PRINT switch log logtime performance timing millis slow loop optimise optimize bmql in loop urldata in loop debug flag nested loop

## Debugging
- `print(value);` writes to the Function Editor console. Keep every print behind a **DEBUG Print Switch**: a local variable `DEBUG_PRINT` at the top of the script. Set it to `true` to see the prints and back to `false` before deploying. Prints behind a switch that is off do not run, so the editor and the pre-publish check do not report them.
```bml
DEBUG_PRINT = false;
if (DEBUG_PRINT) {
	print(">>sample_c | _system_buyside_id=" + _system_buyside_id);
}
partNumList = string[];
costDict = dict("float");                                         // Key: part number, Value: unit cost
recordCount = 0;
result = stringbuilder();

for line in transactionLine {
	if (DEBUG_PRINT) {
		print("sample_c | collect parts | _document_number=" + line._document_number + " | _part_number=" + line._part_number);
	}
	append(partNumList, line._part_number);
}

costRecords = bmql("SELECT PartNumber, UnitCost FROM PartCosts WHERE PartNumber IN $partNumList");
for costRecord in costRecords {
	partNumber = get(costRecord, "PartNumber");
	unitCost = getfloat(costRecord, "UnitCost");
	if (DEBUG_PRINT) {
		recordCount = recordCount + 1;
		print("sample_c | PartCosts | partNumber=" + partNumber + " | unitCost=" + string(unitCost));
	}
	put(costDict, partNumber, unitCost);
}
if (DEBUG_PRINT) {
	print("sample_c | PartCosts | recordCount=" + string(recordCount));
}

for line in transactionLine {
	if (containskey(costDict, line._part_number)) {
		if (DEBUG_PRINT) {
			print("sample_c | cost found | _document_number=" + line._document_number + " | _part_number=" + line._part_number + " | cost=" + string(get(costDict, line._part_number)));
		}
		sbappend(result, line._document_number, "~unitCost_l~", string(get(costDict, line._part_number)), "|");
	} else {
		if (DEBUG_PRINT) {
			print("sample_c | no cost | _document_number=" + line._document_number + " | _part_number=" + line._part_number);
		}
	}
}

updateString = sbtostring(result);
if (DEBUG_PRINT) {
	print("<<sample_c | updateString=" + updateString);
}
return updateString;
```
- **What to print:**

| Place | Print |
|---|---|
| Entry: first statement after `DEBUG_PRINT` | `>>` + script name. Commerce: `_system_buyside_id` (list it in `systemAttributes`). Util: its own parameters; it cannot read the transaction id. |
| Exit: just before each `return` | `<<` + script name and the main result |
| Start of each `if` / `elif` / `else` branch | which branch runs and the values that decided it |
| Each loop iteration | the current item and the main value. `transactionLine` loops: `line._document_number` and `line._part_number` |
| `bmql` | the key fields of each record in the loop, and the total after it. BML cannot count records before the loop; never add a query or a loop only for a print, and print the variable instead of calling `get()` for the same column again |

- Start every print with the script's variable name, so the output can be filtered, and give each value its variable name.
- `string()` only around values that are not text: on a String it is a compile error. Joining with `+` is fine inside `print`.
- Time a block and write it to the Performance Log (filter Event Type "BML"):
```bml
startMs = getcurrenttimeinmillis();
// … work …
logtime("pricing:lookup", getcurrenttimeinmillis() - startMs);
```
- A site-wide switch can live in the global dictionary (`28-session-and-global-storage.md`). The editor cannot see whether it is on, so it still reports the prints behind it.
- Never print credentials, tokens, whole HTTP responses or whole file contents.
- **Debugger caveats:**
  - Integration passwords retrieved via BMQL are **masked in the BML debugger**, so outbound HTTP calls using them will fail in the debugger.
  - Libraries that take Array or Dictionary parameters cannot be invoked directly from the debugger UI: write a small **Test Script** that builds the inputs, calls the library, and enable the **Use Test Script** checkbox.
  - To debug Commerce BMQL queries, set the debugger's context parameter to `"bsId=xxxxx"` (a valid Commerce Transaction BSID).

## Performance rules
1. **No `bmql`, `urldata` or other remote call inside a loop over lines** when one call before the loop can fetch everything: collect keys into an array, query with `IN $list`, keep results in a dictionary. Oracle: dictionaries are faster than repeated table lookups.
2. **No loop over `transactionLine` inside another loop over `transactionLine`**: build a dictionary in one pass (`06-line-items.md`). Avoid other nested loops when a dictionary lookup can replace the inner loop.
3. **String builders** for large strings and in loops: Oracle notes that concatenation in loops costs performance and memory.
4. **Parse JSON once**, outside the loop; parse dates once.
5. **Read settings once** per script and pass them to helpers.
6. Remember the caps: bmql with DISTINCT or ORDER BY returns at most 1,000 records; REST pages at most 1,000 (`18-cpq-rest-query-pagination.md`).
7. Constraint and access rules run on every attribute change: keep them fast (`30-commerce-rules-validation.md`).

## Before and after
```bml
// SLOW: one query per line
for line in transactionLine {
	partNumber = line._part_number;
	costRecords = bmql("SELECT UnitCost FROM PartCosts WHERE PartNumber = $partNumber");
}
```
```bml
// FAST: one query, then a dictionary (only one debug print shown)
DEBUG_PRINT = false;
startMs = getcurrenttimeinmillis();
partNumList = string[];
for line in transactionLine {
	append(partNumList, line._part_number);
}
costDict = dict("float");                                         // Key: part number, Value: unit cost
costRecords = bmql("SELECT PartNumber, UnitCost FROM PartCosts WHERE PartNumber IN $partNumList");
for costRecord in costRecords {
	put(costDict, get(costRecord, "PartNumber"), getfloat(costRecord, "UnitCost"));
}
logtime("margin:lookup", getcurrenttimeinmillis() - startMs);

result = stringbuilder();
for line in transactionLine {
	if (containskey(costDict, line._part_number) and line._price_unit_price_each > 0) {
		cost = get(costDict, line._part_number);
		marginPct = (line._price_unit_price_each - cost) / line._price_unit_price_each * 100;
		sbappend(result, line._document_number, "~marginPercent_l~", string(round(marginPct, 2)), "|");
	}
}
if (DEBUG_PRINT) {
	print("margin_c | costs found=" + string(sizeofarray(keys(costDict))));
}
return sbtostring(result);
```
