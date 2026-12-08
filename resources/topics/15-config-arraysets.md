# Setting arraysets in configuration (arrays, not JSON)
tags: configuration config arrayset array set column controller size rows recommendation rule return array string[] integer[] configurator index

Arraysets work differently in configuration and in commerce:

| | Configuration | Commerce |
|---|---|---|
| Value is | a BML **array**, one per arrayset column attribute | a **JSON array** of row objects for the whole arrayset |
| Set by | the rule's BML **returning the array** | a modify script returning `"1~<arraysetVar>~" + jsonarraytostr(rows) + "|"` |
| Row count | the arrayset's **controller** attribute (an Integer configuration attribute) | the number of objects in the JSON array |

Never use `json()` / `jsonarray()` / the `~|` update string to set a configuration arrayset.

## Pattern
The BML that sets a configuration arrayset column attribute:
1. Creates an array sized by the arrayset's controller attribute: `values = String[rowCount_c];`
   (use `Integer[...]`, `Float[...]`, `Boolean[...]` to match the column attribute's type).
2. Fills it by index: element `i` is the value for row `i` (indexes start at 0).
3. Returns the array.

Configuration attributes, including the controller, are read directly by variable name.

```bml
values = String[rowCount_c];            // one element per arrayset row
segments = split(layout_c, "|");
labels = split("A;B;C;D", ";");
i = 0;
j = 0;
for segment in segments {
    parts = split(segment, "+");
    for part in parts {
        if (i < rowCount_c and j < sizeofarray(labels)) {
            values[i] = labels[j];
        }
        i = i + 1;
    }
    j = j + 1;
}
return values;
```

## Rules
- Size the array with the controller attribute, so it has exactly as many elements as the arrayset has rows.
- Check the index stays below the controller value before writing `values[i]`: writing past the end fails.
- Rows you do not fill keep the array's empty value (`""` for String).
- Each array sets **one** column attribute; another column needs its own array.

## More examples

### 1. Fill a column from a data table
The arrayset `panels` has controller `panelCount_c`; this BML sets its `panelWidth` column (Float).
```bml
widths = Float[panelCount_c];
widthRecords = bmql("SELECT PanelIndex, Width FROM StandardPanelWidths WHERE ModelCode = $modelCode_c");
for widthRecord in widthRecords {
	idx = getint(widthRecord, "PanelIndex");               // 0-based row in the arrayset
	if (idx >= 0 and idx < panelCount_c) {
		widths[idx] = getfloat(widthRecord, "Width");
	}
}
return widths;
```

### 2. Number the rows
```bml
rowLabels = String[panelCount_c];
for i in range(panelCount_c) {
	rowLabels[i] = "Panel " + string(i + 1);
}
return rowLabels;
```

### 3. Same value in every row
```bml
finishes = String[panelCount_c];
for i in range(panelCount_c) {
	finishes[i] = defaultFinish_c;
}
return finishes;
```

### 4. Two columns: two separate scripts
To set `panelWidth` and `panelLabel`, write one BML for each column attribute (examples 1 and 2). One script cannot return both.
