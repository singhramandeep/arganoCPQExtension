# Looping over line items, hierarchy and selected lines
tags: transactionLine line loop document number parent model root child bom hierarchy group sequence selected lines part number quantity data guarantees

```bml
for line in transactionLine {
	docNum = line._document_number;
	partNumber = line._part_number;
}
```
`transactionLine` is the line collection in a Transaction-level commerce library; the loop variable is `line` by convention.

## Standard line attributes
| Attribute | Meaning |
|---|---|
| `_document_number` | the line's id; used in update strings |
| `_parent_doc_number` | parent line's document number; `""` on root lines. Line-only: always `line._parent_doc_number`, listed in `subDocAttributes` |
| `_part_number`, `_part_desc`, `_part_display_number` | part data |
| `_model_name`, `_model_variable_name` | set on model (configured) lines, `""` on parts |
| `requestedQuantity_l` / `_price_quantity` | quantity: see `07-line-quantity-attributes.md` |
| `_price_unit_price_each`, `_price_list_price_each` | prices |
| `_group_sequence_number` | display order / line number |
| `_line_bom_id`, `_line_bom_parent_id` | BOM hierarchy ids |
| `_part_custom_field1` … `_part_custom_fieldN` | part custom fields (usually text) |

Read them as `line.<name>`; never use placeholder strings. For site-specific `_l` attributes, check the workspace metadata (`common-variables.md`, `attributes.json`); if the name is not there, ask the user.

## CPQ data guarantees: no defensive checks
- Line quantity (`requestedQuantity_l`, `_price_quantity`): never null, blank or 0.
- `_document_number`: text, never blank, a number `>= 1`, unique per line.
- Line price fields: never negative; guard against 0 only when dividing.
- `_part_number` on part lines: never null.

## Line kinds
```bml
for line in transactionLine {
	if (line._model_name <> "" and line._parent_doc_number == "") {
		// model line at the root
	} elif (line._parent_doc_number <> "") {
		// child line under a model
	} else {
		// stand-alone part at the root
	}
}
```

## Never loop over transactionLine inside another loop over it
Build a dictionary in one pass, then use it. Children totals rolled up to the model:
```bml
childTotalDict = dict("float");                                   // Key: parent document number, Value: sum of child amounts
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
A parent → children list works the same way with `dict("string[]")` (`20-collections.md`).

## Selected lines (line actions)
`_system_selected_document_number` holds the selected document numbers separated by `~`:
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

## More patterns
```bml
// Number root lines in display order
if (line._parent_doc_number == "") {
	sbappend(result, line._document_number, "~lineNumber_l~", string(line._group_sequence_number), "|");
}

// Copy a header value to lines, keeping values the user already entered
if (line.requestedDeliveryDate_l == "") {
	sbappend(result, line._document_number, "~requestedDeliveryDate_l~", requestedDeliveryDate_t, "|");
}

// Skip children inside a loop
if (line._parent_doc_number <> "") {
	continue;
}
```
Find the line of a part number: build `docNumByPartDict` (Key: part number, Value: document number) in one pass, then look up.

Adding and removing lines: `08-adding-and-removing-lines.md`.
