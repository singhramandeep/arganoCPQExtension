# Debugging and performance
tags: debug print log logtime performance timing millis slow loop optimise optimize bmql in loop urldata in loop debug flag nested loop

## Debugging
- `print(value);` writes to the Function Editor console. Oracle best practice: keep prints inside a debug-flag block and remove them before deploying.
```bml
DEBUG = false;
if (DEBUG) {
	print("total: " + string(total));
}
```
- Time a block and write it to the Performance Log (filter Event Type "BML"):
```bml
startMs = getcurrenttimeinmillis();
// … work …
logtime("pricing:lookup", getcurrenttimeinmillis() - startMs);
```
- A site-wide debug switch can live in the global dictionary (`28-session-and-global-storage.md`).
- Never print credentials, tokens or whole file contents.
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
// FAST: one query, then a dictionary
DEBUG = false;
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
if (DEBUG) {
	print("costs found: " + string(sizeofarray(keys(costDict))));
}
return sbtostring(result);
```
