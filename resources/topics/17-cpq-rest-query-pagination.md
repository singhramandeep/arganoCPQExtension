# CPQ REST collections: filter, trim, sort and paginate
tags: rest api collection query q filter mongodb $eq $ne $gt $gte $lt $lte $exists $and $or fields excludeFieldTypes onlyData finder orderby sort limit offset pagination page hasMore totalResults count items expand response trim search transactions commerceDocuments

Source: Oracle CPQ REST docs, "Manage Collections" (Query, Sort, Paginate, Expand), plus patterns from the team's code. Use v19 (see the CPQ REST API guide).

## Parameter syntax
`{resourceURI}?{param}={spec}&{param}={spec}` — `?` before the first parameter, `&` between them, any order.

| Parameter | What it does | Example |
|---|---|---|
| `q` | Filter, MongoDB-style expression | `q={status_t:{$ne:'CANCELED'}}` |
| `fields` | Return only these fields (force-active fields are always included) | `fields=_id,transactionID_t,status_t` |
| `excludeFieldTypes` | Drop whole field types | `excludeFieldTypes=fileAttachment,readOnlyTextOrHtml,history` |
| `onlyData` | `true` = no `links` sections in the payload | `onlyData=true` |
| `finder` | Run a predefined finder | `finder=findByKeyword;keyword=Customer` |
| `orderby` | Sort; `asc` (default) or `desc`; several fields comma-separated | `orderby=lastUpdatedDate_t:desc,_id` |
| `limit` | Page size, **max 1000** (higher or missing = 1000) | `limit=200` |
| `offset` | Index of the first record to return (0-based) | `offset=200` |
| `totalResults` | `true` adds the total match count (only with `limit`/`offset`) | `totalResults=true` |
| `expand` | Expand child objects (dotted paths, `child*.all` recursive) | `expand=attributes,attributes.menuItems` |

Valid `excludeFieldTypes` values: boolean, currency, date, fileAttachment, float, history, integer, language, menu, readOnlyTextOrHtml, richText, secureText, text, textArea, composite, customerId, sequenceNumber, system.

## Filtering with `q`
Comparison operators: `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$exists` (`true` = not null, `false` = null).
Logical operators: **only `$and` and `$or`** are interpreted by CPQ (no `$not`, `$nor`, `$regex`). The team's code also uses `$in` on some resources; test it on yours before relying on it.

```text
q={transactionID_t:'Q-1001'}                                  equals (short form)
q={createdBy:{$eq:'jdoe'}}                                    equals
q={quantity:{$gt:100}}                                        greater than
q={discount:{$exists:true}}                                   not null
q={$and:[{_customer_id:'C1'},{status_t:{$ne:'CANCELED'}}]}    all clauses
q={$or:[{status_t:{$exists:false}},{status_t:{$eq:''}}]}      null OR blank
q={$and:[{_customer_id:'C1'},{$or:[{a:'x'},{b:'y'}]}]}        nested
```
- String values use single quotes inside the JSON; the BML string around it uses double quotes.
- With `$exists` on a dynamic menu (single-select pick list), quote the Boolean: `{status_t:{$exists:'true'}}`.
- A blank attribute is not always null: to catch "empty", check both (`$exists:false` OR `$eq:''`).
- Escape single quotes in user values before putting them in the query (`replace(value, "'", "\\'")`), or reject them.

## Trimming the response
Always ask for the least data you need: list `fields`, add `onlyData=true`, and exclude heavy types (`fileAttachment`, `history`, `richText`, `readOnlyTextOrHtml`). Smaller payloads parse faster and keep the script under governor limits.

## Encode the query string
There is no `urlencode` in BML. Build the parameters with `makeurlparam`, which encodes the values:
```bml
params = makeurlparam({'q': queryText, 'fields': "_id,transactionID_t,status_t", 'onlyData': "true", 'limit': string(pageSize), 'offset': string(offset)});
url = baseUrl + "commerceDocumentsOraclecpqoTransaction?" + params;
```
Older team scripts use a util that replaces characters one by one (`%` first, then space, `#`, `'`, `{`, `}`, `:` …). Prefer `makeurlparam`; if you keep a util, `%` must be replaced first.

## Sorting
- `orderby=field:desc`; default is `asc`; the order of fields sets the sort priority.
- Sorting is **case-sensitive**.
- Oracle: when you page with `limit`/`offset`, the paginated result is not guaranteed to be ordered, and records can shift if the collection changes between pages. Add `orderby` on a stable key (e.g. `_id`) when you page.

## Pagination
Response fields: `items` (the records), `count` (records in this page), `hasMore` (more pages?), `limit`, `offset`, and `totalResults` (only if requested).
```json
{ "items": [ ... ], "totalResults": 100, "count": 25, "hasMore": true, "limit": 25, "offset": 0 }
```
- `limit=1` ignores `offset`.
- BML has no `while` loop: page with `for page in range(MAX_PAGES)` and `break` when `hasMore` is false.
- `hasMore` comes back as a Boolean: read it with `jsonget(body, "hasMore", "boolean")`.

### Example: fetch all matching transactions page by page
```bml
/*
 * Name:        getOpenQuotesForCustomer
 * Description: Returns the ids of the customer's non-cancelled quotes, reading every page.
 * Parameters:  customerId (String), authHeader (String)
 * Returns:     String[] of transaction _id values
 */
CPQ_REST_VERSION = "v19";
PAGE_SIZE = 200;          // up to 1000
MAX_PAGES = 50;           // safety cap: BML has no while loop
quoteIdList = string[];

if (isnull(customerId) or customerId == "") {
	return quoteIdList;
}

baseUrl = "https://" + lower(_system_company_name) + ".bigmachines.com/rest/" + CPQ_REST_VERSION + "/";
headers = dict("string");
put(headers, "Authorization", authHeader);
put(headers, "Accept", "application/json");

// Filter: this customer, not cancelled
querySb = stringbuilder();
sbappend(querySb, "{$and:[{_customer_id:'", replace(customerId, "'", "\\'"), "'},{status_t:{$ne:'CANCELED'}}]}");
queryText = sbtostring(querySb);

offset = 0;
for page in range(MAX_PAGES) {
	params = makeurlparam({'q': queryText, 'fields': "_id,transactionID_t", 'onlyData': "true", 'orderby': "_id", 'limit': string(PAGE_SIZE), 'offset': string(offset)});
	response = urldata(baseUrl + "commerceDocumentsOraclecpqoTransaction?" + params, "GET", headers);
	if (get(response, "Status-Code") <> "200") {
		throwerror("Quote search failed: " + get(response, "Error-Message"));
	}
	body = json(get(response, "Message-Body"));
	items = jsonget(body, "items", "jsonarray");
	itemCount = jsonarraysize(items);
	for i in range(itemCount) {
		item = jsonarrayget(items, i, "json");
		append(quoteIdList, jsonget(item, "_id", "string"));
	}
	hasMore = jsonget(body, "hasMore", "boolean");
	if (not(hasMore) or itemCount == 0) {
		break;
	}
	offset = offset + itemCount;
}
return quoteIdList;
```
Notes:
- One request per page, never one per record. If you need many records repeatedly, cache them in a data table instead.
- To get only the count, request `limit=1&totalResults=true&fields=_id` and read `totalResults`.
- To check "does any record match?", use `limit=1` and test `count` (or `hasMore`).

## Expand child objects
- `expand=actionDefs` — the transaction with its action definitions only.
- `expand=attributes,attributes.menuItems,attributes.menuItems.translations` — nested levels with dots.
- `expand=all` — the object and all its children; `expand=childAssets*.all` — recursive.
- Combine with `fields` to keep expanded children small: `expand=childAssets*.all&fields=childAssets.partNumber`.
- Expanding a child that does not exist returns an error naming the bad path.

## Common mistakes
- Using `$not`, `$nor`, `$regex` (not supported) — rewrite with `$ne`, `$and`, `$or`.
- Building the URL with unencoded `{`, `'`, spaces or `#` — use `makeurlparam`.
- Asking for the full payload when two fields are needed — add `fields` and `onlyData=true`.
- Assuming one call returns everything — the default and maximum page is 1000; loop on `hasMore`.
- Paging without `orderby` and expecting a stable order.
- Copying old versions (`/rest/v9/`, `/rest/v14/`, `/rest/v18/`) from older scripts — use v19.
