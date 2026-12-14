# Line quantity: requestedQuantity_l and _price_quantity
tags: quantity qty requestedQuantity_l _price_quantity line quantity pricing quantity which attribute set quantity

Two different quantity attributes exist. They are **not** the same attribute.

| | `_price_quantity` | `requestedQuantity_l` |
|---|---|---|
| What it is | CPQ's standard line quantity, used by pricing | a commerce line attribute defined by the Oracle reference process (`oraclecpqo`) and many site processes |
| Exists in | every commerce process | only processes that define it |
| Type | Integer | Integer (as defined on the site) |

## Which one to read
1. **`requestedQuantity_l`** when the process defines it (check `common-variables.md` / `attributes.json`). This is the team default.
2. **`_price_quantity`** when the process has no `requestedQuantity_l`.
3. **Match the surrounding code.** If the process's existing libraries read `_price_quantity`, keep to it so the two never disagree.
4. Pricing and Oracle's calculation framework use `_price_quantity` (`27-reference-app-calculation-hooks.md`).
5. If the process has both and the request is ambiguous, ask whether the business means the ordered quantity or the pricing quantity.

Both are never null, blank or 0: no defensive checks.

## Keeping them in step
Some sites copy one to the other. Only do this where the site already uses both and has decided which one leads; copying in both directions in different scripts makes them fight.
```bml
result = stringbuilder();
for line in transactionLine {
	if (line.requestedQuantity_l <> line._price_quantity) {
		sbappend(result, line._document_number, "~requestedQuantity_l~", string(line._price_quantity), "|");
	}
}
return sbtostring(result);
```

## Setting a quantity
```bml
sbappend(result, line._document_number, "~_price_quantity~", string(newQty), "|");
```
Changing `_price_quantity` changes pricing at the next price calculation: make sure the action recalculates prices.

## Example: quantity must be a multiple of the pack size
```bml
result = stringbuilder();
warningList = string[];
for line in transactionLine {
	if (line._model_name <> "") {
		continue;
	}
	qty = line.requestedQuantity_l;                               // or line._price_quantity (see above)
	packSizeText = line._part_custom_field5;                       // part custom fields are usually text
	if (packSizeText <> "" and isnumber(packSizeText)) {
		packSize = atoi(packSizeText);
		if (packSize > 0 and qty % packSize <> 0) {
			append(warningList, line._part_number);
		}
	}
}
if (isempty(warningList)) {
	sbappend(result, "1~packSizeWarning_t~|");
} else {
	sbappend(result, "1~packSizeWarning_t~Not a multiple of the pack size: ", join(warningList, ", "), "|");
}
return sbtostring(result);
```
If the custom field is numeric on the site, read it directly and drop `isnumber`/`atoi`.
