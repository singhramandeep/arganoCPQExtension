# Querying data tables with bmql
tags: bmql data table query select where in like recordset row get getfloat getint column lookup bind variable join live data table insert update delete modify haserror getmessage distinct order by

```bml
rows = bmql("SELECT ItemNumber, ItemPrice FROM PriceTable WHERE CustomerNumber = $customerNumber AND ItemNumber IN $itemNumberList");
for row in rows {
	itemNumber = get(row, "ItemNumber");
	price = getfloat(row, "ItemPrice");
}
```
Syntax: `bmql(sqlQuery [, contextOverride [, fieldMap]])` returns a RecordSet to loop over.

## Rules
- **Bind values with `$variable`** in the query string (variables, attributes and system variables can be bound). Never concatenate values into the query: Oracle forbids building queries dynamically for security; only `$` values and the `fieldMap` WHERE clause below are allowed.
- Use exact table and column names from `<customer>/<environment>/metadata/dataTables.json`; never invent them. Prefer filtering on `key` or `index` columns.
- **List the columns you need** instead of `SELECT *` (less data, clearer). `SELECT *` is supported.
- Read values with `get(row, "Col")` (String), or typed `getint`, `getfloat`, `getboolean`, `getdate`.
- Operators: `=`, `<>`, `<`, `>`, `<=`, `>=`, `LIKE`, `NOT LIKE`, `IN`, `NOT IN`, `IS NULL`, `IS NOT NULL`, `AND`, `OR`.
- Wildcards `%` and `_` work only with `LIKE`; put them in the bound value: `pattern = "%" + division + "%";` … `WHERE DivisionCode LIKE $pattern`.
- `IN $list` takes a String[]: collect keys first, then make **one** query.
- `DISTINCT` and `ORDER BY [ASC|DESC]` are supported; such a query returns **at most 1,000 records**. Otherwise results are not capped.
- No match: the loop runs zero times (a record is never null). Initialise result variables before the loop.
- Errors: `haserror(rows)` and `getmessage(rows)`.
- To assign a record set inside branches, start with `rows = recordset();`.
- Never call bmql inside a line loop (`31-debug-performance.md`).

## One query for all lines
```bml
partNumList = string[];
for line in transactionLine {
	if (findinarray(partNumList, line._part_number) == -1) {
		append(partNumList, line._part_number);
	}
}
priceByPartDict = dict("float");                                  // Key: part number, Value: price
partRecords = bmql("SELECT PartNumber, Price FROM PartPrices WHERE PartNumber IN $partNumList");
if (haserror(partRecords)) {
	throwerror("Price lookup failed: " + getmessage(partRecords));
}
for partRecord in partRecords {
	put(priceByPartDict, get(partRecord, "PartNumber"), getfloat(partRecord, "Price"));
}
result = stringbuilder();
for line in transactionLine {
	if (containskey(priceByPartDict, line._part_number)) {
		sbappend(result, line._document_number, "~listPrice_l~", string(get(priceByPartDict, line._part_number)), "|");
	}
}
return sbtostring(result);
```

## JOIN
INNER, LEFT OUTER and RIGHT OUTER JOIN between deployed tables; at least one joined column in each table must be indexed. Use `Table.Column` names when two or more tables are in the query:
```bml
rows = bmql("SELECT Orders.OrderId, Products.Name FROM Products INNER JOIN Orders ON Products.ProductId = Orders.ProductId WHERE Orders.Status = $status");
```

## Dynamic WHERE clause (fieldMap)
```bml
context = dict("string");
fields = dict("string");
put(fields, "$field1", minPrice);                                  // values passed as Strings
whereClause = "Price >= $field1";
rows = bmql("SELECT Name FROM Products WHERE $whereClause", context, fields);
```

## Language (contextOverride)
```bml
lang = dict("string");
put(lang, "language", "de");
rows = bmql("SELECT description FROM _parts WHERE part_number = $partNumber", lang);
```

## Live Data Tables: INSERT, UPDATE, MODIFY, DELETE
bmql can change **Live** data tables (no deploy). Changes happen only when run from a user action; in the debugger they are simulated.
```bml
results = bmql("INSERT INTO QuoteLog (QuoteId, Status) VALUES ($quoteId, 'NEW')");
for r in results {
	insertedCount = get(r, "records_inserted");
}
results = bmql("UPDATE QuoteLog SET Status = 'DONE' WHERE QuoteId = $quoteId");    // "records_updated"
results = bmql("DELETE FROM QuoteLog WHERE QuoteId = $quoteId");                    // "records_deleted"
```
- `MODIFY` updates or inserts. UPDATE and MODIFY process at most 1,000 records.
- **Without a WHERE clause, UPDATE / MODIFY / DELETE change the whole table.**
- A `records_error` entry reports blocked rows.

System tables (Integration Center connections, `_parts`) and per-environment settings tables: `12-special-tables-integration-center-parts.md`.
