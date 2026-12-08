# Querying data tables with bmql
tags: bmql data table query select where in like recordset row get getfloat getint column lookup bind variable join live data table insert update delete haserror getmessage

```bml
rows = bmql("SELECT ItemNumber, ItemPrice FROM PriceTable WHERE CustomerNumber = $customerNumber AND ItemNumber IN $itemNumbers");
for row in rows {
    item = get(row, "ItemNumber");
    price = getfloat(row, "ItemPrice");
}
```
Syntax (Oracle reference): `bmql(sqlQuery [, contextOverride [, fieldMap]])` returns a RecordSet, a collection of records you loop over.

## Rules
- **Bind values with `$variable`** inside the query string. Oracle does not allow building the query dynamically for security reasons; only `$` values (and dynamic WHERE clauses through `fieldMap`, see below) are allowed. Never concatenate values into the query.
- **Columns:** list the columns you need (team preference: clearer and returns less data). Oracle supports `SELECT *` for data tables, including JOINs between deployed tables when at least one joined column is indexed.
- **Reading values:** `get(row, "Col")` returns a String; `getint(row, "Col")`, `getfloat(row, "Col")`, `getboolean(row, "Col")`, `getdate(row, "Col")` return typed values.
- **Operators:** `=`, `<>`, `<`, `>`, `<=`, `>=`, `LIKE`, `NOT LIKE`, `IN`, `NOT IN`, `IS NULL`, `IS NOT NULL`; `AND`, `OR`.
- **Wildcards** `%` and `_` work only with `LIKE`: `pattern = "%" + division + "%";` then `... WHERE DivisionCode LIKE $pattern`.
- **`IN $array`** takes a String[] variable: collect the keys first, then make **one** query.
- **`DISTINCT` and `ORDER BY [ASC|DESC]`** are supported. A query using DISTINCT or ORDER BY returns **at most 1,000 records**; otherwise results are not capped.
- A parts (`_parts`) query cannot return more than 500 parts from a non-default Price Book.
- An empty result runs the loop zero times; a record is never null.
- **Errors:** check `haserror(rows)` and read `getmessage(rows)`.
- To assign results in branches, start with `rows = recordset();`.

## One query for all lines (preferred)
```bml
parts = string[];
for line in transactionLine {
    append(parts, line._part_number);
}
priceByPartDict = dict("float");   // Key: part number, Value: price
partRecords = bmql("SELECT PartNumber, Price FROM PartPrices WHERE PartNumber IN $parts");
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
INNER JOIN, LEFT OUTER JOIN and RIGHT OUTER JOIN are supported. At least one joined column in each table must be indexed. Use dotted names (`Table.Column`) whenever two or more tables are in the query:
```bml
rows = bmql("SELECT Orders.OrderId, Products.Name FROM Products INNER JOIN Orders ON Products.ProductId = Orders.ProductId WHERE Orders.Status = $status");
```

## Dynamic WHERE clause (fieldMap)
```bml
context = dict("string");
fields = dict("string");
put(fields, "$field1", minPrice);      // all values passed as strings
whereClause = "Price >= $field1";
rows = bmql("SELECT Name FROM Products WHERE $whereClause", context, fields);
```

## Live Data Tables: insert, update, modify, delete
bmql can change **Live** Data Tables (no deploy needed). Changes only happen when run from a user action; in the debugger they are simulated.
```bml
results = bmql("INSERT INTO Log (QuoteId, Status) VALUES ('Q1', 'NEW')");
for r in results { inserted = get(r, "records_inserted"); }
results = bmql("UPDATE Log SET Status = 'DONE' WHERE QuoteId = $quoteId");    // "records_updated"
results = bmql("DELETE FROM Log WHERE QuoteId = $quoteId");                    // "records_deleted"
```
`MODIFY` updates or inserts. UPDATE and MODIFY process at most 1,000 records. **Without a WHERE clause, UPDATE / MODIFY / DELETE change the whole table.** A `records_error` entry reports blocked rows.

## Language
`contextOverride` sets the language for `_parts` queries:
```bml
lang = dict("string");
put(lang, "language", "de");
rows = bmql("SELECT description FROM _parts WHERE part_number = $partNumber", lang);
```

## Integration settings table (team pattern)
Integration endpoints and credentials are kept in a data table and read by environment and integration name:
```bml
settings = dict("string");   // Key: setting name, Value: setting value
settingRecords = bmql("SELECT Url, Username, Password FROM IntegrationSettings WHERE Integration = 'ERP' AND Environment = $environment");
for settingRecord in settingRecords {
    put(settings, "url", get(settingRecord, "Url"));
    put(settings, "username", get(settingRecord, "Username"));
    put(settings, "password", get(settingRecord, "Password"));
}
```
