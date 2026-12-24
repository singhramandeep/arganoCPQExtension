# JSON and commerce arraysets
tags: json jsonarray jsonget jsonput jsonarrayget jsonarraysize jsonpath jsonpathgetsingle jsonpathgetmultiple jsonpathcheck jsonkeys jsonremove jsoncopy isjsonnull jsonnull arrayset rows payload parse build

## Parse and read
```bml
obj = json(text);                                         // parse text
name = jsonget(obj, "name", "string", "");                // key, type, default
items = jsonget(obj, "items", "jsonarray");
for i in range(jsonarraysize(items)) {
	item = jsonarrayget(items, i, "json");
	sku = jsonget(item, "sku", "string", "");
}
arr = jsonarray(arrayText);                               // parse array text
```
- **Loop by index only.** `for item in items` does not work on a JSON array (error `json-array-loop`). An empty array is safe: `range(0)` runs the loop zero times.
- Array of plain values: the same loop, with the type of the values: `tag = jsonarrayget(tags, i, "string");`.
- Do not call `jsonarrayremove` on the array you are looping over: later items move up, so the loop skips one and then fails at the end. Append the items to keep to a new `jsonarray()`.
- Signatures: `jsonget(obj, key [, valueType [, default]])`, `jsonarrayget(arr, index [, valueType])`, `jsonpathgetsingle(obj, path [, valueType [, default]])`, `jsonpathgetmultiple(obj, path [, asPath])`, `jsonpathcheck(obj, path)` (true when the path exists).
- Value types: `"string"`, `"integer"`, `"float"`, `"boolean"`, `"json"`, `"jsonarray"`. Pass a default when the key may be missing.
- Parse a JSON attribute **once**, outside loops; check it is not blank first.

## Nulls
- `isjsonnull(obj, key)` / `isjsonnull(arr, index)`: true for JSON null.
- `jsonnull()`: writes an explicit null.
- `jsonkeys(obj)` lists first-level keys; `jsonkeys(obj, true)` skips keys whose value is null.

## Build
```bml
payload = json();
jsonput(payload, "quoteNumber", transactionID_t);
customerJson = json();
jsonput(customerJson, "id", _transaction_customer_id);
jsonput(payload, "customer", customerJson);               // object inside object
tagArray = jsonarray();
jsonarrayappend(tagArray, "web");
jsonput(payload, "tags", tagArray);                       // array of strings
if (notes_t == "") {
	jsonput(payload, "notes", jsonnull());
} else {
	jsonput(payload, "notes", notes_t);
}
requestText = jsontostr(payload);
```
Other functions: `jsonremove(obj, key)`, `jsonarrayremove(arr, index)`, `jsoncopy(obj)`, `jsonarraycopy(arr)`, `jsonpathset(obj, path, value)` and `jsonpathremove(obj, path)` (change every matching node), `jsonarraytostr(arr)`, `jsonarrayrefid(arr)` (for `setattributevalue` on arraysets).

## Nested data with JSONPath
```bml
body = json(responseText);
orderId = jsonpathgetsingle(body, "$.order.id", "string", "");
orderLines = jsonpathgetsingle(body, "$.order.lines", "jsonarray");
total = 0.0;
for i in range(jsonarraysize(orderLines)) {
	orderLine = jsonarrayget(orderLines, i, "json");
	price = 0.0;
	if (not(isjsonnull(orderLine, "price"))) {
		price = jsonget(orderLine, "price", "float", 0.0);
	}
	total = total + jsonget(orderLine, "qty", "integer", 0) * price;
}
```

## Commerce arraysets
In commerce, an arrayset attribute behaves like a JSON array of row objects keyed by column variable names.
Read, change, add rows and write back (writing rules: `04-setting-attributes.md`; configuration arraysets: `29-config-arraysets.md`):
```bml
rows = jsonarray();
for i in range(jsonarraysize(milestones_arrayset_t)) {
	row = jsonarrayget(milestones_arrayset_t, i, "json");
	status = jsonget(row, "milestoneStatus_c", "string", "");
	if (status == "") {
		jsonput(row, "milestoneStatus_c", "PLANNED");
	}
	if (status <> "CANCELLED") {                              // drop cancelled rows
		jsonarrayappend(rows, row);
	}
}
newRow = json();
jsonput(newRow, "milestoneName_c", "Final payment");
jsonput(newRow, "milestonePercent_c", 10.0);
jsonarrayappend(rows, newRow);
result = stringbuilder();
sbappend(result, "1~milestones_arrayset_t~", jsonarraytostr(rows), "|");
return sbtostring(result);
```

## JSON in a text attribute
Store with `jsontostr(obj)`; reload with `json(attr)` after checking for blank. JSON written through the update string must not contain `|` or `~`: clean the values, or use `setattributevalue` where it is allowed.
