# Debugging and performance
tags: debug print log logtime performance timing millis slow loop optimise optimize bmql in loop debug flag

- `print(value);` writes to the Function Editor console. Oracle's best practice: keep prints in a block controlled by a debug flag, and remove them before deploying.
```bml
DEBUG = false;
if (DEBUG) {
    print("total: " + string(total));
}
```
- Time a section and write it to the Performance Log (filter Event Type "BML"):
```bml
startMs = getcurrenttimeinmillis();
// … work …
logtime("pricing:lookup", getcurrenttimeinmillis() - startMs);
```
- The team also logs timings through a commerce library called before and after a block:
  `null = commerce.performanceLogsCommerce("<Area>", "<libraryName>", "before", "", "", total);`

## Performance rules
- Never run `bmql` or `urldata` inside a loop over `transactionLine` when one call before the loop can fetch everything (collect keys into an array, query with `IN $array`, keep results in a dictionary). Oracle: dictionaries are faster than repeated table lookups.
- Do not loop over `transactionLine` inside another loop over `transactionLine`: build a dictionary in one pass.
- Build large strings with `stringbuilder()`: Oracle notes concatenation in loops causes performance and memory problems.
- Parse a JSON attribute once, outside the loop.
- bmql with DISTINCT or ORDER BY returns at most 1,000 records.

## Worked example: a library with a debug flag and timing
```bml
DEBUG = false;                                             // turn on only while testing
startMs = getcurrenttimeinmillis();

// Section 1: lookup (one query, before the loop)
partNumList = string[];
for line in transactionLine {
	append(partNumList, line._part_number);
}
costDict = dict("float");                                  // Key: part number, Value: unit cost
costRecords = bmql("SELECT PartNumber, UnitCost FROM PartCosts WHERE PartNumber IN $partNumList");
for costRecord in costRecords {
	put(costDict, get(costRecord, "PartNumber"), getfloat(costRecord, "UnitCost"));
}
logtime("margin:lookup", getcurrenttimeinmillis() - startMs);
if (DEBUG) {
	print("costs found: " + string(sizeofarray(keys(costDict))));
}

// Section 2: calculation
calcStartMs = getcurrenttimeinmillis();
result = stringbuilder();
for line in transactionLine {
	if (containskey(costDict, line._part_number) and line._price_unit_price_each > 0) {
		cost = get(costDict, line._part_number);
		marginPct = (line._price_unit_price_each - cost) / line._price_unit_price_each * 100;
		sbappend(result, line._document_number, "~marginPercent_l~", string(round(marginPct, 2)), "|");
	}
}
logtime("margin:calculate", getcurrenttimeinmillis() - calcStartMs);
return sbtostring(result);
```
Read the timings in the Performance Log (Event Type "BML").

## Before and after: the most common slowdown
```bml
// SLOW: one query per line (100 lines = 100 queries)
for line in transactionLine {
	partNumber = line._part_number;
	costRecords = bmql("SELECT UnitCost FROM PartCosts WHERE PartNumber = $partNumber");
}

// FAST: one query for all lines, then a dictionary (see the worked example above)
```
