# Arrays, dictionaries and string builders
tags: array string[] integer[] float[] date[] boolean[] 2d dict dictionary anytype put get containskey keys values append split join findinarray sizeofarray range remove reverse sort max min stringbuilder sbappend

## Arrays
```bml
names = string[];                          // empty, grows with append
fixed = String[10];                        // fixed size n, index from 0
months = string[]{"JAN", "FEB", "MAR"};    // literal
grid = string[3][2];                       // 2-D array (rows, columns)
ids = integer[];                           // also float[], date[], boolean[]
append(names, "a");                        // returns the new size
n = sizeofarray(names);                    // rows for a 2-D array
pos = findinarray(names, "a");             // -1 when missing
parts = split("a~b~c", "~");               // also trims blanks from the parts
text = join(parts, ",");
remove(names, 0);                          // by index
sorted = sort(names, "asc");               // sort(array [, sortOrder [, sortType]])
backwards = reverse(names);
empty = isempty(names);
for i in range(sizeofarray(parts)) { p = parts[i]; }
```
- `max(array)` / `min(array)` take a numeric **array**, not two numbers. To compare two numbers use `if`.
- Type names are case-insensitive (`string[]` = `String[]`).

## Dictionaries
```bml
priceByPartDict = dict("float");      // Key: part number, Value: list price
put(priceByPartDict, "P-1", 10.5);
if (containskey(priceByPartDict, "P-1")) { price = get(priceByPartDict, "P-1"); }
allKeys = keys(priceByPartDict);      // String[], no particular order
allValues = values(priceByPartDict);
```
- Value types for `dict(type)`: `"string"`, `"integer"`, `"float"`, `"date"`, `"boolean"`, `"string[]"`, `"integer[]"`, `"float[]"`, `"date[]"` and 2-D array types.
- A typed dictionary cannot hold another dictionary. Use `dict("anytype")` for mixed values: it also holds JSON, JSON arrays, byte arrays and nested `dict<string>` / `dict<anytype>`:
```bml
anyDict = dict("anytype");
put(anyDict, "flag", true);
put(anyDict, "payload", json());
flag = get(anyDict, "flag", "boolean");   // typed get for anytype dictionaries
```
- `values()` is not supported for boolean, 2-D or anytype dictionaries.
- Keys may be String, Integer or Float; `keys()` returns them all as Strings.

## String builder
Oracle recommends the string builder over `+` concatenation for large strings, especially in loops (concatenation costs performance and memory):
```bml
sb = stringbuilder();               // or stringbuilder("start", someArray)
sbappend(sb, "a", "b", "c");        // several values; Strings, String[] or other builders
sbappend(sb, string(total));        // convert numbers and Booleans with string()
text = sbtostring(sb);
```

## Worked examples
These are the collection patterns the team uses most (`split`, `findinarray`, `dict("string")`, `dict("anytype")`, `keys`, `join`, string builders).

### 1. Lookup dictionary: one bmql call instead of one per line
```bml
// Collect the part numbers on the quote
partNumList = string[];
for line in transactionLine {
	if (line._part_number <> "" and findinarray(partNumList, line._part_number) == -1) {
		append(partNumList, line._part_number);
	}
}

// One query, results kept in a dictionary
listPriceDict = dict("float");                       // Key: part number, Value: list price
priceRecords = bmql("SELECT PartNumber, ListPrice FROM PartPrices WHERE PartNumber IN $partNumList");
for priceRecord in priceRecords {
	put(listPriceDict, get(priceRecord, "PartNumber"), getfloat(priceRecord, "ListPrice"));
}

// Use it in the line loop
result = stringbuilder();
for line in transactionLine {
	if (containskey(listPriceDict, line._part_number)) {
		sbappend(result, line._document_number, "~listPrice_l~", string(get(listPriceDict, line._part_number)), "|");
	}
}
return sbtostring(result);
```

### 2. Group values: a dictionary of arrays
```bml
partsByFamilyDict = dict("string[]");                // Key: product family, Value: part numbers
for line in transactionLine {
	family = line.productFamily_l;
	if (family == "") {
		continue;
	}
	familyPartList = string[];
	if (containskey(partsByFamilyDict, family)) {
		familyPartList = get(partsByFamilyDict, family);
	}
	append(familyPartList, line._part_number);
	put(partsByFamilyDict, family, familyPartList);   // always put the array back after changing it
}
for family in sort(keys(partsByFamilyDict), "asc") {
	print(family + ": " + join(get(partsByFamilyDict, family), ", "));
}
```

### 3. Totals per key
```bml
qtyByFamilyDict = dict("integer");                   // Key: product family, Value: total quantity
amountByFamilyDict = dict("float");                  // Key: product family, Value: net amount
for line in transactionLine {
	family = line.productFamily_l;
	qty = line.requestedQuantity_l;
	amount = line.netAmount_l;
	if (containskey(qtyByFamilyDict, family)) {
		qty = qty + get(qtyByFamilyDict, family);
		amount = amount + get(amountByFamilyDict, family);
	}
	put(qtyByFamilyDict, family, qty);
	put(amountByFamilyDict, family, amount);
}
```

### 4. Parse a delimited attribute into a dictionary
Strings like `"key1=value1~key2=value2"` are common (the team splits on `~`, `,`, `;`, `$,$` most often).
```bml
settingsDict = dict("string");                       // Key: setting name, Value: setting value
if (settingsText_t <> "") {
	for pair in split(settingsText_t, "~") {
		pairParts = split(pair, "=");
		if (sizeofarray(pairParts) == 2) {
			put(settingsDict, pairParts[0], pairParts[1]);
		}
	}
}
region = "";
if (containskey(settingsDict, "region")) {
	region = get(settingsDict, "region");
}
```
And back to a string:
```bml
sb = stringbuilder();
for settingKey in keys(settingsDict) {
	sbappend(sb, settingKey, "=", get(settingsDict, settingKey), "~");
}
settingsText = sbtostring(sb);
```
Pick a delimiter that cannot occur in the values, and keep it in a constant (`ITEM_DELIM = "~";`).

### 5. Remove duplicates, keep order
```bml
uniqueList = string[];
seenDict = dict("boolean");                          // Key: value, Value: true when seen
for value in inputList {
	if (not(containskey(seenDict, value))) {
		put(seenDict, value, true);
		append(uniqueList, value);
	}
}
```
For short arrays `findinarray(uniqueList, value) == -1` is enough; for long ones the dictionary is faster.

### 6. Remove items from an array
`remove` shifts the later elements, so remove from the end backwards, or build a new array.
```bml
// Remove one known value
pos = findinarray(columnList, "CurrencyCode");
if (pos <> -1) {
	remove(columnList, pos);
}

// Filter: keep only non-blank values (new array, simplest and safest)
keptList = string[];
for value in columnList {
	if (value <> "") {
		append(keptList, value);
	}
}
```

### 7. Numbers: max, min, sum, average
```bml
lineDiscountArr = float[];
for line in transactionLine {
	append(lineDiscountArr, line.discountPercent_l);
}
if (not(isempty(lineDiscountArr))) {
	maxDiscount = max(lineDiscountArr);
	minDiscount = min(lineDiscountArr);
	totalDiscount = 0.0;
	for discount in lineDiscountArr {
		totalDiscount = totalDiscount + discount;
	}
	avgDiscount = totalDiscount / sizeofarray(lineDiscountArr);
}
```
Check `isempty` before `max`/`min`: an empty array has no maximum.

### 8. 2-D arrays (fixed-size tables)
```bml
rowCount = sizeofarray(partNumList);
partData2DArray = string[rowCount][3];               // columns: part, quantity, price
for i in range(rowCount) {
	partData2DArray[i][0] = partNumList[i];
	partData2DArray[i][1] = string(quantityList[i]);
	partData2DArray[i][2] = string(priceList[i]);
}
for i in range(sizeofarray(partData2DArray)) {        // number of rows
	print(partData2DArray[i][0] + " x " + partData2DArray[i][1]);
}
```
The size must be known up front; for a growing list of rows use a JSON array or a dictionary instead.

### 9. Mixed values: `dict("anytype")`
Use it to return several typed results from one util, or to pass a structured payload.
```bml
resultDict = dict("anytype");
put(resultDict, "isValid", true);
put(resultDict, "errorCount", 2);
put(resultDict, "messages", string[]{"Missing ship-to", "Quantity is 0"});
put(resultDict, "payload", json());

isValid = get(resultDict, "isValid", "boolean");
errorCount = get(resultDict, "errorCount", "integer");
messageList = get(resultDict, "messages", "string[]");
```

### 10. Sorting
```bml
sortedNames = sort(nameList, "asc");                 // returns a sorted array
newestFirst = sort(versionList, "desc");
orderedKeys = sort(keys(groupDict), "asc");          // keys() has no order: sort for stable output
```
Sort Integer or Float arrays for numeric order: a String array sorts as text ("10" before "9").

## Rules
- Name collections by kind: `…List` / `…Arr` / `…2D` for arrays, `…Dict` with a `// Key: …, Value: …` comment, `…Records` for record sets.
- Match the dictionary type to the values; use `anytype` only for mixed values.
- After changing an array taken from a dictionary, `put` it back.
- Check `containskey` before `get`, `isempty` before `max`/`min`, and `sizeofarray` before reading `parts[i]`.
- Build lookups once, before line loops.
