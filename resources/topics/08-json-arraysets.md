# JSON and arraysets
tags: json jsonarray jsonget jsonput jsonarrayget jsonarraysize jsonpath jsonkeys jsonremove arrayset rows payload parse build

## Parse and read
```bml
obj = json(text);                                   // parse
name = jsonget(obj, "name", "string", "");          // key, type, default
items = jsonget(obj, "items", "jsonarray");
count = jsonarraysize(items);
for i in range(count) {
    item = jsonarrayget(items, i, "json");
    sku = jsonget(item, "sku", "string", "");
}
href = jsonpathgetsingle(obj, "$.links[0].href");
if (jsonpathcheck(obj, "$.errors")) { /* key exists */ }
```
Signatures (Oracle reference): `jsonget(obj, key [, valueType [, defaultValue]])`, `jsonarrayget(arr, index [, valueType])`, `jsonpathgetsingle(obj, path [, valueType [, defaultValue]])`, `jsonpathgetmultiple(obj, path [, asPath])`.
Value types: `"string"`, `"integer"`, `"float"`, `"boolean"`, `"json"`, `"jsonarray"`. Pass a default to avoid nulls when a key may be missing.

## Nulls
- `isjsonnull(obj, key)` / `isjsonnull(arr, index)`: true when the value is JSON null.
- `jsonnull()`: the JSON null value, to write an explicit null.
- `jsonkeys(obj, true)`: keys, ignoring keys whose value is null.

## Build
```bml
payload = json();
jsonput(payload, "id", quoteId);
lines = jsonarray();
for line in transactionLine {
    l = json();
    jsonput(l, "part", line._part_number);
    jsonput(l, "qty", line.requestedQuantity_l);
    jsonarrayappend(lines, l);
}
jsonput(payload, "lines", lines);
text = jsontostr(payload);
```
Other functions: `jsonremove(obj, key)` deletes a key; `jsonkeys(obj)` lists first-level keys; `jsoncopy(obj)` / `jsonarraycopy(arr)` copy; `jsonarrayremove(arr, index)`; `jsonpathset(obj, path, value)` and `jsonpathremove(obj, path)` change every matching node; `jsonarraytostr(arr)` serialises an array; `jsonarrayrefid(arr)` gives the reference id used by `setattributevalue` for arraysets.

## Read an arrayset attribute (commerce)
In commerce, an arrayset attribute behaves like a JSON array of row objects:
```bml
size = jsonarraysize(orderDetails_arrayset_t);
for i in range(size) {
    row = jsonarrayget(orderDetails_arrayset_t, i, "json");
    status = jsonget(row, "status_c", "string", "");
}
```
To write it back, build a `jsonarray()` and return `"1~<arraysetVar>~" + jsonarraytostr(rows) + "|"`, or, in Advanced Modify/Default contexts, call `setattributevalue(1, "<arraysetVar>", jsonarrayrefid(rows))` (see "Setting attributes"). Configuration arraysets do not use JSON: they are set with arrays (see "Setting arraysets in configuration").

## Worked examples

### 1. Read a nested response
```json
{ "order": { "id": "SO-1", "customer": { "name": "Acme" },
  "lines": [ { "sku": "A1", "qty": 2, "price": 10.5 }, { "sku": "B2", "qty": 1, "price": null } ] } }
```
```bml
body = json(responseText);
orderId = jsonpathgetsingle(body, "$.order.id", "string", "");
customerName = jsonpathgetsingle(body, "$.order.customer.name", "string", "");
orderLines = jsonpathgetsingle(body, "$.order.lines", "jsonarray");
total = 0.0;
for i in range(jsonarraysize(orderLines)) {
	orderLine = jsonarrayget(orderLines, i, "json");
	qty = jsonget(orderLine, "qty", "integer", 0);
	price = 0.0;
	if (not(isjsonnull(orderLine, "price"))) {
		price = jsonget(orderLine, "price", "float", 0.0);
	}
	total = total + (qty * price);
}
```

### 2. Build a nested payload
```bml
payload = json();
jsonput(payload, "quoteNumber", transactionID_t);
customerJson = json();
jsonput(customerJson, "id", _transaction_customer_id);
jsonput(customerJson, "name", _transaction_customer_t_company_name);
jsonput(payload, "customer", customerJson);                // object inside object
tagArray = jsonarray();
jsonarrayappend(tagArray, "web");
jsonarrayappend(tagArray, "priority");
jsonput(payload, "tags", tagArray);                        // array of strings
if (notes_t == "") {
	jsonput(payload, "notes", jsonnull());                 // explicit null
} else {
	jsonput(payload, "notes", notes_t);
}
requestText = jsontostr(payload);
```
Result: `{"quoteNumber":"Q-1","customer":{"id":"C1","name":"Acme"},"tags":["web","priority"],"notes":null}`

### 3. Update a commerce arrayset: change rows, add a row, return it
```bml
rows = jsonarray();
for i in range(jsonarraysize(milestones_arrayset_t)) {
	row = jsonarrayget(milestones_arrayset_t, i, "json");
	status = jsonget(row, "milestoneStatus_c", "string", "");
	if (status == "") {
		jsonput(row, "milestoneStatus_c", "PLANNED");      // fill a blank column
	}
	if (status <> "CANCELLED") {                           // drop cancelled rows
		jsonarrayappend(rows, row);
	}
}
newRow = json();
jsonput(newRow, "milestoneName_c", "Final payment");
jsonput(newRow, "milestonePercent_c", 10.0);
jsonput(newRow, "milestoneStatus_c", "PLANNED");
jsonarrayappend(rows, newRow);

result = stringbuilder();
sbappend(result, "1~milestones_arrayset_t~", jsonarraytostr(rows), "|");
return sbtostring(result);
```

### 4. Store and reload JSON in a text attribute
```bml
// Save
cacheJson = json();
jsonput(cacheJson, "lastSync", datetostr(getdate(), "yyyy-MM-dd HH:mm:ss"));
jsonput(cacheJson, "count", 12);
result = stringbuilder();
sbappend(result, "1~syncCache_t~", jsontostr(cacheJson), "|");

// Load later (parse once, guard blank)
syncCount = 0;
if (syncCache_t <> "") {
	cacheJson = json(syncCache_t);
	syncCount = jsonget(cacheJson, "count", "integer", 0);
}
```
JSON text must not contain `|` or `~` when returned in an update string; prefer `setattributevalue` or strip them when values may contain them.
