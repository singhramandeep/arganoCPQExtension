# Arrays, dictionaries and string builders
tags: array string[] integer[] float[] date[] boolean[] 2d dict dictionary anytype put get containskey keys values append findinarray sizeofarray range remove reverse sort max min isempty stringbuilder sbappend group dedupe sbtostring iterate index

## Arrays
```bml
nameList = string[];                         // empty, grows with append
fixedList = string[10];                      // fixed size, index from 0
monthList = string[]{"JAN", "FEB", "MAR"};   // literal
grid2D = string[3][2];                       // 2-D (rows, columns)
idList = integer[];                          // also float[], date[], boolean[]
append(nameList, "a");                       // returns the new size
count = sizeofarray(nameList);               // rows for a 2-D array
pos = findinarray(nameList, "a");            // -1 when missing
remove(nameList, 0);                         // by index; later elements shift
sortedList = sort(nameList, "asc");          // sort(array [, order [, sortType]]) returns a sorted array
backwardsList = reverse(nameList);
isEmptyList = isempty(nameList);
for i in range(sizeofarray(monthList)) {
	month = monthList[i];
}
```
- Type names are case-insensitive (`string[]` = `String[]`).
- `max(array)` / `min(array)` take an Integer, Float or Date **array**, not two values; check `isempty` first.
- Check `sizeofarray` before reading `list[i]`.
- Text ↔ array: `split` and `join`, see `21-strings-split-join.md`.
- Sort Integer/Float arrays for numeric order: a String array sorts as text ("10" before "9") unless you use `sort(list, "asc", "numeric")`. The order must be a literal, not a variable. `keys()` has no order: `sort(keys(dict), "asc")` for stable output.
- Removing: remove from the end backwards, or build a new filtered array (simplest).
- 2-D arrays need their size up front; for a growing table use a JSON array or a dictionary.
- Fixed-size arrays (`string[4]`) start with `null` elements until initialized.
- Default BML array size limits: **5,000 rows** and **50 columns** (can be increased via a My Oracle Support SR).
- To leave an individual array element unchanged when returning an array attribute, use `$BM_UNCHANGED_STR$`, `$BM_UNCHANGED_NUM$`, or `$BM_UNCHANGED_DATE$` (e.g. `intArr = Integer[]{$BM_UNCHANGED_NUM$, 21, 23};`).

## Dictionaries
```bml
priceByPartDict = dict("float");             // Key: part number, Value: list price
put(priceByPartDict, "P-1", 10.5);
price = 0.0;
if (containskey(priceByPartDict, "P-1")) {
	price = get(priceByPartDict, "P-1");
}
keyList = keys(priceByPartDict);             // String[], no particular order
valueList = values(priceByPartDict);
```
- Value types for `dict(type)`: `"string"`, `"integer"`, `"float"`, `"date"`, `"boolean"`, `"string[]"`, `"integer[]"`, `"float[]"`, `"date[]"`, 2-D array types, `"anytype"`.
- A typed dictionary cannot hold another dictionary. `dict("anytype")` holds anything (JSON, arrays, byte arrays, nested dictionaries); read it with a typed get: `get(anyDict, "flag", "boolean")`, `get(anyDict, "items", "string[]")`, `get(quoteData, "2", "dict<anytype>")`.
- `values()` is not supported for boolean, 2-D or anytype dictionaries.
- Keys may be String, Integer or Float; `keys()` returns Strings.
- `containskey` before `get`. After changing an array taken from a dictionary, `put` it back.
- Name dictionaries `…Dict` with a `// Key: …, Value: …` comment.

## Patterns
Group values: dictionary of arrays
```bml
partsByFamilyDict = dict("string[]");        // Key: product family, Value: part numbers
for line in transactionLine {
	family = line.productFamily_l;
	if (family <> "") {
		familyPartList = string[];
		if (containskey(partsByFamilyDict, family)) {
			familyPartList = get(partsByFamilyDict, family);
		}
		append(familyPartList, line._part_number);
		put(partsByFamilyDict, family, familyPartList);
	}
}
```
Totals per key
```bml
amountByFamilyDict = dict("float");          // Key: product family, Value: net amount
for line in transactionLine {
	amount = line.netAmount_l;
	if (containskey(amountByFamilyDict, line.productFamily_l)) {
		amount = amount + get(amountByFamilyDict, line.productFamily_l);
	}
	put(amountByFamilyDict, line.productFamily_l, amount);
}
```
Remove duplicates, keep order (`findinarray` is enough for short lists; a dictionary is faster for long ones)
```bml
uniqueList = string[];
seenDict = dict("boolean");                  // Key: value, Value: true when seen
for value in inputList {
	if (not(containskey(seenDict, value))) {
		put(seenDict, value, true);
		append(uniqueList, value);
	}
}
```
Mixed results from one util
```bml
resultDict = dict("anytype");
put(resultDict, "isValid", true);
put(resultDict, "messages", string[]{"Missing ship-to"});
isValid = get(resultDict, "isValid", "boolean");
messageList = get(resultDict, "messages", "string[]");
```
A lookup dictionary built from one bmql query: `11-data-tables-bmql.md`.

## String builder
```bml
sb = stringbuilder();                        // or stringbuilder("start", someArray)
sbappend(sb, "a", "b", string(total));       // any number of Strings, String[] or builders
text = sbtostring(sb);
```
Oracle recommends it over `+` for large strings and in loops (performance and memory).
