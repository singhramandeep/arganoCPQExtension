# Oracle reference process calculations: the custom_calculations_* hooks
tags: system_calculations_process custom_calculations_convertQuoteToObj custom_calculations_processMainDocAttributes custom_calculations_endSubDoc custom_calculations_endMainDoc quoteData mainDocDict lineDict extraParams mainDocOutputAttrs subDocOutputAttrs lineNumbersArray rollup subscription fusion oraclecpqo hook

Processes built on Oracle's reference commerce process (`oraclecpqo`, common with Fusion and subscription ordering) calculate totals in the Oracle-delivered library **`system_calculations_process`**. At fixed points it calls empty **hook** libraries named `custom_calculations_*`; site logic goes there.

**Never edit** `system_calculations_*`, `system_rollup_*`, `system_delta_*`, `tax_calculations_*`, or copy them into a custom library to change them: Oracle replaces them on upgrade and copies must then be merged by hand.

## Shared data (passed by reference: what a hook `put`s, the process sees)
| Name | Type | Holds |
|---|---|---|
| `quoteData` | Anytype Dictionary | Key: document number (`_transaction_document_number` for the header, `_document_number` per line), Value: that document's `dict<anytype>` of attribute values |
| `mainDocDict` | Anytype Dictionary | header values |
| `lineDict` | Anytype Dictionary | one line's values |
| `mainDocOutputAttrs`, `subDocOutputAttrs` | String Dictionary | Key: attribute variable name, Value: `"string"`, `"integer"`, `"float"` or `"jsonarray"`. **Only registered attributes are written back.** |
| `lineNumbersArray` | String[] | line document numbers in processing order |
| `extraParams` | Anytype Dictionary | flags such as `calculateRollupRevenue`, `system_subscription_order_enabled`, `fOM_enabled` |

At the end the process writes `docNum~attr~value|` for every registered attribute present in a document's dictionary, converted by its registered type.
- Read with typed gets: `get(lineDict, "_price_quantity", "integer")`, `get(mainDocDict, "totalContractValue_t", "float")`; check `containskey` first.
- Quantity inside this framework is `_price_quantity`.
- `put` values of the registered type only.

## Hooks, in run order (all return String)
| Hook | Parameters | Runs | Use |
|---|---|---|---|
| `custom_calculations_convertQuoteToObj` | `mainDocOutputAttrs`, `subDocOutputAttrs`, `quoteData`, `lineNumbersArray` | once, after loading | add values, register extra output attributes, remove system ones; build lookups here |
| `custom_calculations_processMainDocAttributes` | `mainDocDict` | once, before lines | header values the line calculation needs |
| `custom_calculations_endSubDoc` | `mainDocDict`, `lineDict`, `lineCount`, `extraParams` | after **each** line | adjust the line's calculated values |
| `custom_calculations_endMainDoc` | `quoteData`, `mainDocDict`, `extraParams` | once, at the end | final header values; its **returned String** is appended to the update string |
Return `""` except where `endMainDoc` adds update-string entries.

## Example: add a unit cost per line (convertQuoteToObj)
One query for all lines, then register the attribute:
```bml
partNumList = string[];
for line in transactionLine {
	if (findinarray(partNumList, line._part_number) == -1) {
		append(partNumList, line._part_number);
	}
}
costByKeyDict = dict("float");                                    // Key: part number + "|" + warehouse, Value: item cost
costRecords = bmql("SELECT PartNumber, Warehouse, ItemCost FROM ItemCosts WHERE PartNumber IN $partNumList");
for costRecord in costRecords {
	put(costByKeyDict, get(costRecord, "PartNumber") + "|" + get(costRecord, "Warehouse"), getfloat(costRecord, "ItemCost"));
}
for line in transactionLine {
	costKey = line._part_number + "|" + line.warehouse_l;
	if (containskey(costByKeyDict, costKey) and containskey(quoteData, line._document_number)) {
		lineDict = get(quoteData, line._document_number, "dict<anytype>");
		put(lineDict, "unitCost_l", get(costByKeyDict, costKey));
	}
}
put(subDocOutputAttrs, "unitCost_l", "float");
put(subDocOutputAttrs, "marginPercent_l", "float");               // calculated in endSubDoc below
return "";
```
(A `|` inside a dictionary key is fine: it never reaches the update string.)

## Example: per-line margin (endSubDoc)
```bml
netAmount = 0.0;
if (containskey(lineDict, "netAmount_l")) {
	netAmount = get(lineDict, "netAmount_l", "float");
}
unitCost = 0.0;
if (containskey(lineDict, "unitCost_l")) {
	unitCost = get(lineDict, "unitCost_l", "float");
}
marginPct = 0.0;
if (netAmount > 0) {
	marginPct = (netAmount - unitCost * get(lineDict, "_price_quantity", "integer")) / netAmount * 100;
}
put(lineDict, "marginPercent_l", round(marginPct, 2));
return "";
```

## Example: header value at the end (endMainDoc)
```bml
lineCount = 0;
for docNum in keys(quoteData) {
	if (docNum <> _transaction_document_number) {
		lineCount = lineCount + 1;
	}
}
return "1~calculatedLineCount_t~" + string(lineCount) + "|";
```
Set each header value one way only: `put(mainDocDict, …)` for a registered attribute, **or** an update-string entry returned here.

## Rules
- Hooks run on every calculation (often every save): no `bmql`/`urldata` per line; build lookups once in `convertQuoteToObj`.
- Keep hooks short; call your own `*_c` libraries for larger logic.
- List what the hook reads directly (`line.x`, header attributes) in its metadata.
- Table, column and attribute names above are illustrations: use the site's metadata, and ask when they are missing.
