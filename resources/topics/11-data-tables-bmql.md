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
- **Bind values with `$variable`** in the query string (variables and attributes, including system attributes, can be bound). Never concatenate values into the query: Oracle forbids building queries dynamically for security; only `$` values and the `fieldMap` WHERE clause below are allowed.
- Use exact table and column names from `<customer>/<environment>/metadata/dataTables.json`; never invent them.
- **Filter on an indexed column** (`index: true` in `dataTables.json`), and always on a large table. A key column is not an index. If no indexed column fits the query, tell the user which column needs an index instead of leaving the slow query unmentioned. See **Indexes and large tables** below.
- **List the columns you need** instead of `SELECT *` (less data, clearer). `SELECT *` is supported.
- Read values with `get(row, "Col")` (String), or typed `getint`, `getfloat`, `getboolean`, `getdate`.
- Operators: `=`, `<>`, `<`, `>`, `<=`, `>=`, `LIKE`, `NOT LIKE`, `IN`, `NOT IN`, `IS NULL`, `IS NOT NULL`, `AND`, `OR`. Use parentheses to control `AND`/`OR` precedence.
- **Line item variables cannot be bound directly** (e.g. `$line.part_l` is invalid): assign to a local variable first, then bind `$var`.
- Wildcards `%` and `_` work only with `LIKE`; put them in the bound value: `pattern = "%" + division + "%";` … `WHERE DivisionCode LIKE $pattern`.
- `IN $list` and `NOT IN $list` take a `string[]`, `integer[]`, or `float[]`: collect keys first, then make **one** query.
- **Conditional WHERE predicate:** `$eval AND col = $val` (Boolean variable `$eval` must come **before** the predicate). When `true`, the predicate is applied; when `false`, it is ignored.
- `DISTINCT` and `ORDER BY [ASC|DESC]` (including multi-column `ORDER BY Col1, Col2 DESC`) are supported; such a query returns **at most 1,000 records**. Otherwise results are not capped.
- **Case sensitivity & NULLs:** table and column names are case-sensitive. `NULL` and blank Integer values are distinct (`NULL` = `0`, blank = `""`); avoid storing `NULL` as an attribute value.
- **Non-default Price Book limit:** `_parts` queries cannot retrieve more than 500 parts from a non-default Price Book.
- No match: the loop runs zero times (a record is never null). Initialise result variables before the loop.
- Errors: `haserror(rows)` and `getmessage(rows)`.
- To assign a record set inside branches, start with `rows = recordset();`.
- Never call bmql inside a line loop (`31-debug-performance.md`).

## Indexes and large tables
- A `WHERE` on a column without an index scans the whole table.
- A table can have at most **5 indexes** (Oracle's 18B release note), so only the columns that most queries filter on should have one.
- A table with more than **5,000 records** is a large table: every query on it needs a `WHERE` on an indexed column.
- An index is added in CPQ by an administrator, not from BML.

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

## JOIN and Aliases
INNER, LEFT OUTER and RIGHT OUTER JOIN between two or more customer-defined deployed tables (not system tables like `_parts`); at least one joined column in each table must be indexed. `SELECT *`, `ORDER BY`, and `AS` table/column aliases are supported. Use `Table.Column` dotted notation whenever two or more tables are in the query (required in `ORDER BY` when a column name exists in more than one table):
```bml
rows = bmql("SELECT Orders.OrderId, Products.Name FROM Products INNER JOIN Orders ON Products.ProductId = Orders.ProductId WHERE Orders.Status = $status ORDER BY Orders.OrderId DESC");
// Table & column aliases:
rows = bmql("SELECT T1.lastName AS empLastName, T2.lastName AS mgrLastName FROM Employee T1 INNER JOIN Employee T2 ON T1.mgrId = T2.employeeId");
```

## Dynamic BMQL variables ($columns, $table, $where, fieldMap)
BMQL supports direct `$variable` substitution for column lists, table names, `SET` clauses, and entire `WHERE` clauses (in `SELECT`, `INSERT`, `UPDATE`, `MODIFY`, and `DELETE`). Never concatenate strings (`"SELECT ... FROM " + tableName`) or pass a single string variable (`bmql(queryVar)`): both are rejected.
```bml
table = "Products";
columns = "Name, Price";
context = dict("string");
fields = dict("string");
put(fields, "$field1", minPrice);                                  // values passed as Strings; SQL chars are escaped
whereClause = "Price >= $field1";
rows = bmql("SELECT $columns FROM $table WHERE $whereClause", context, fields);
```
- When `$whereClause` references variables, pass them in `fieldMap` (3rd argument; `contextOverride` must be passed as the 2nd argument). `fieldMap` escapes SQL characters to prevent SQL injection — never interpolate user input directly into `$whereClause`.
- Dynamic BMQL queries are validated at **runtime** (only syntax is checked on save), so always check `haserror(rows)` and `getmessage(rows)`.

## Language (contextOverride)
Overrides the user's preferred language when querying `_parts` (blank falls back to site base language; an unknown/disabled code is ignored):
```bml
lang = dict("string");
put(lang, "language", "de");
rows = bmql("SELECT description FROM _parts WHERE part_number = $partNumber", lang);
```

## Live Data Tables: INSERT, UPDATE, MODIFY, DELETE
bmql can insert, update, modify, and delete rows in **Live** data tables (no deploy needed; recommended over Web Services for storing Transaction-related data). Changes happen only when run from a user action; in the BML debugger the returned record set is simulated.

### INSERT
Use `INSERT INTO <Table> (Col1, Col2) VALUES (...)` — column names are unquoted, values match the column order, string literals use single quotes, and multiple rows can be inserted in one statement:
```bml
results = bmql("INSERT INTO QuoteLog (QuoteId, Status) VALUES ($quoteId, 'NEW'), ($quoteId2, 'PENDING')");
for r in results {
	insertedCount = getint(r, "records_inserted");
	errorJson = get(r, "records_error");                           // JSON of first blocked row (e.g. duplicate natural key)
}
```

### MODIFY (upsert) and UPDATE
`MODIFY` updates matching rows or inserts a new row; `UPDATE` updates existing rows only. Both use `SET Col = val, ...`:
```bml
results = bmql("MODIFY QuoteLog SET Status = 'ACTIVE', Note = $note WHERE QuoteId = $quoteId");
for r in results {
	insertedCount = getint(r, "records_inserted");
	updatedCount = getint(r, "records_updated");
	errorJson = get(r, "records_error");
}
results = bmql("UPDATE QuoteLog SET Status = 'DONE' WHERE QuoteId = $quoteId");
for r in results {
	updatedCount = getint(r, "records_updated");
	errorJson = get(r, "records_error");
}
```

### DELETE
```bml
results = bmql("DELETE FROM QuoteLog WHERE QuoteId = $quoteId");
for r in results {
	deletedCount = getint(r, "records_deleted");
}
```

- **1,000-record cap:** `UPDATE` and `MODIFY` process at most **1,000 records** (with or without a `WHERE` clause).
- **Without a `WHERE` clause, `UPDATE`, `MODIFY`, and `DELETE` affect the entire Live Data Table.**
- **`records_error`:** populated when the query is valid but the Live Data Table state blocks a row (for example, a duplicate natural key on `INSERT`); contains the first blocking record as a JSON string.

## BMQL Transaction (Configuration only)
Inside Configuration advanced functions and recommendation rules, `bmql("SELECT ... FROM commerce.<docVarName>")` reads current Commerce main-document or sub-document attributes (Date, Integer, Float, String, Currency, Summation, Boolean):
- Not supported outside Configuration; `WHERE` clauses are not supported.
- Automatically scoped to the current Transaction (cannot query another Transaction); returns `NULL` if not arriving from Commerce (or via SOAP). On reconfigure, returns all line items.
- Menu values return translations for the user's language; currency values apply the session exchange rate.
- Approval Comments, History, RTE, HTML, and File Attachment attributes are not available.

## BMQL SELECT vs `get()` rules
When iterating a static `bmql("SELECT col1, col2 FROM ...")` recordset with `for record in results`, every `get()`, `getfloat()`, `getint()`, `getdate()`, and `getcurrency()` call must match the `SELECT` list (case-insensitive):
- **Never fetch an unselected column (`bmql-get-unselected-column`, error):** only read columns that appear in the `SELECT` clause.
- **No duplicate fetches or duplicate `SELECT` columns (`bmql-duplicate-column`, warning):** do not list the same column twice in `SELECT` or call `get(record, "Col")` twice on the same flow in the loop (catches copy-paste mistakes such as assigning `"TransactionNumber"` to both `tNumber` and `tName`). Separate `if`/`else` branches are allowed.
- **No unused `SELECT` columns (`bmql-unused-select-column`, warning):** every column listed in `SELECT` should be fetched in the loop; remove unused columns from `SELECT`.

System tables (Integration Center connections, `_parts`) and per-environment settings tables: `12-special-tables-integration-center-parts.md`.
