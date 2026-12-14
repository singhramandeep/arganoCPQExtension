# Setting arraysets in configuration (arrays, not JSON)
tags: configuration config arrayset array set column controller size rows rule return array string[] integer[] float[] index

| | Configuration | Commerce |
|---|---|---|
| Value | one BML **array per column attribute** | one **JSON array** of row objects for the whole arrayset |
| Set by | the column's BML **returning the array** | a modify script: `"1~<arraysetVar>~" + jsonarraytostr(rows) + "|"` (`04-setting-attributes.md`) |
| Row count | the **controller** attribute (Integer configuration attribute) | number of objects in the JSON array |

Never use `json()` / `jsonarray()` / the update string for a configuration arrayset.

## Pattern
1. Create an array sized by the controller: `rowValues = String[rowCount_c];` (`Integer[…]`, `Float[…]`, `Boolean[…]` to match the column type).
2. Fill it by index: element `i` is row `i` (from 0). Keep every index below the controller value: writing past the end fails.
3. Return the array. Rows not filled keep the empty value (`""` for String).
4. One script sets **one** column; another column needs its own script.
Configuration attributes, including the controller, are read directly by name.

## Example: fill a column from a data table
Arrayset with controller `panelCount_c`; this sets the Float column `panelWidth`:
```bml
widths = Float[panelCount_c];
widthRecords = bmql("SELECT PanelIndex, Width FROM StandardPanelWidths WHERE ModelCode = $modelCode_c");
for widthRecord in widthRecords {
	idx = getint(widthRecord, "PanelIndex");                           // 0-based row
	if (idx >= 0 and idx < panelCount_c) {
		widths[idx] = getfloat(widthRecord, "Width");
	}
}
return widths;
```

## Example: labels and a default value per row
```bml
rowLabels = String[panelCount_c];
for i in range(panelCount_c) {
	rowLabels[i] = "Panel " + string(i + 1);                           // or: defaultFinish_c for the same value in every row
}
return rowLabels;
```

## Example: values from a delimited layout
```bml
rowValues = String[rowCount_c];
labels = split("A;B;C;D", ";");
i = 0;
j = 0;
for segment in split(layout_c, "|") {
	for part in split(segment, "+") {
		if (i < rowCount_c and j < sizeofarray(labels)) {
			rowValues[i] = labels[j];
		}
		i = i + 1;
	}
	j = j + 1;
}
return rowValues;
```
Reading configuration arrays from commerce: `10-config-array-values-in-commerce.md`.
