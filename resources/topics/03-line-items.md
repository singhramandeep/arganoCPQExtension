# Looping over line items, hierarchy and selected lines
tags: transactionLine line loop document number parent model root child bom hierarchy group sequence selected lines part number quantity

## Loop over all lines
```bml
for line in transactionLine {
    docNum = line._document_number;
    part = line._part_number;
    qty = line.requestedQuantity_l;
}
```
`transactionLine` is the line collection in a Transaction-level commerce library. The loop variable is `line` by convention (`l` is also seen).

## Standard line attributes used most
| Attribute | Meaning |
|---|---|
| `_document_number` | the line's id; used in update strings |
| `_parent_doc_number` | parent line's document number; `""` for root lines |
| `_part_number`, `_part_desc`, `_part_display_number` | part data |
| `_model_name`, `_model_variable_name` | set on model (configured) lines, `""` on parts |
| `requestedQuantity_l` | **the standard line quantity attribute: use this for quantity** |
| `_price_unit_price_each`, `_price_list_price_each` | prices |
| `_price_quantity` | pricing quantity; seen in older scripts, but use `requestedQuantity_l` for line quantity |
| `_group_sequence_number` | display order / line number in the group |
| `_line_bom_id`, `_line_bom_parent_id` | BOM hierarchy ids |
| `_part_custom_field1`…`_part_custom_fieldN` | part custom fields |

Read these directly from the loop variable (`line.<name>`) — never use placeholder strings for standard line attributes. For common commerce line attributes (`*_l`) whose exact name is environment-specific (such as extended list price), confirm the variable name with the user rather than inventing it or using a placeholder. (**TODO:** add verified common `_l` variable names once identified from a real commerce environment.)

## CPQ Data Guarantees (do not add defensive checks)
Do **not** generate defensive `isnull`, `isempty`, `<= 0`, `< 0`, or duplicate-key checks for these CPQ-guaranteed line fields:
- **`requestedQuantity_l` (line quantity)**: never `null`, blank, or `0`.
- **`_document_number`**: text attribute, never blank, always represents a number `>= 1`, and is **unique per line** on a quote (no two lines share a `_document_number`).
- **Line price fields**: never negative (`>= 0`). Only guard against `0` when dividing by a price.

## Line kinds
```bml
for line in transactionLine {
    if (line._model_name <> "" and line._parent_doc_number == "") {
        // model (configured product) line at the root
    } elif (line._parent_doc_number <> "") {
        // child line under a model
    } else {
        // stand-alone part at the root
    }
}
```

## Children of a model: build a parent → children map first
```bml
childrenByParent = dict("string");
for line in transactionLine {
    parent = line._parent_doc_number;
    if (parent <> "") {
        existing = "";
        if (containskey(childrenByParent, parent)) { existing = get(childrenByParent, parent) + "~"; }
        put(childrenByParent, parent, existing + line._document_number);
    }
}
```
Build lookups in one pass, then use them, rather than looping over `transactionLine` inside another loop over it.

## Selected lines (line actions)
`_system_selected_document_number` holds the selected lines' document numbers separated by `~`:
```bml
if (_system_selected_document_number == "") {
    throwerror("Select at least one line.");
}
selected = split(_system_selected_document_number, "~");
for line in transactionLine {
    if (findinarray(selected, line._document_number) > -1) {
        // act on a selected line
    }
}
```

## Worked examples

### 1. Number the lines in display order
```bml
result = stringbuilder();
for line in transactionLine {
	if (line._parent_doc_number == "") {                  // root lines only
		sbappend(result, line._document_number, "~lineNumber_l~", string(line._group_sequence_number), "|");
	}
}
return sbtostring(result);
```

### 2. Roll child prices up to the model line
One pass to total the children, a second pass to write the totals. Never loop over `transactionLine` inside another loop over it.
```bml
childTotalDict = dict("float");                           // Key: parent document number, Value: sum of child amounts
for line in transactionLine {
	parentDocNum = line._parent_doc_number;
	if (parentDocNum <> "") {
		amount = line._price_unit_price_each * line.requestedQuantity_l;
		if (containskey(childTotalDict, parentDocNum)) {
			amount = amount + get(childTotalDict, parentDocNum);
		}
		put(childTotalDict, parentDocNum, amount);
	}
}
result = stringbuilder();
for line in transactionLine {
	if (containskey(childTotalDict, line._document_number)) {
		sbappend(result, line._document_number, "~optionsTotal_l~", string(round(get(childTotalDict, line._document_number), 2)), "|");
	}
}
return sbtostring(result);
```

### 3. Copy a header value to every line
```bml
result = stringbuilder();
for line in transactionLine {
	if (line.requestedDeliveryDate_l == "") {             // only fill blanks, keep user changes
		sbappend(result, line._document_number, "~requestedDeliveryDate_l~", requestedDeliveryDate_t, "|");
	}
}
return sbtostring(result);
```

### 4. Line action: update only the selected lines
```bml
if (_system_selected_document_number == "") {
	throwerror("Select at least one line.");
}
selectedDocNumList = split(_system_selected_document_number, "~");
result = stringbuilder();
updatedCount = 0;
for line in transactionLine {
	if (findinarray(selectedDocNumList, line._document_number) > -1) {
		sbappend(result, line._document_number, "~lineStatus_l~ON_HOLD|");
		updatedCount = updatedCount + 1;
	}
}
sbappend(result, "1~statusMessage_t~", string(updatedCount), " line(s) put on hold|");
return sbtostring(result);
```

### 5. Count line kinds and total quantity
```bml
modelCount = 0;
partCount = 0;
totalQuantity = 0;
for line in transactionLine {
	if (line._parent_doc_number <> "") {
		continue;                                         // skip children
	}
	if (line._model_name <> "") {
		modelCount = modelCount + 1;
	} else {
		partCount = partCount + 1;
	}
	totalQuantity = totalQuantity + line.requestedQuantity_l;
}
result = stringbuilder();
sbappend(result, "1~modelCount_t~", string(modelCount), "|");
sbappend(result, "1~partCount_t~", string(partCount), "|");
sbappend(result, "1~totalQuantity_t~", string(totalQuantity), "|");
return sbtostring(result);
```

### 6. Find the line for a part number
```bml
docNumByPartDict = dict("string");                        // Key: part number, Value: document number (first match)
for line in transactionLine {
	if (line._part_number <> "" and not(containskey(docNumByPartDict, line._part_number))) {
		put(docNumByPartDict, line._part_number, line._document_number);
	}
}
installDocNum = "";
if (containskey(docNumByPartDict, "INSTALL-SVC")) {
	installDocNum = get(docNumByPartDict, "INSTALL-SVC");
}
```
