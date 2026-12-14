# CPQ REST collections: filter, trim, sort and paginate
tags: rest api collection query q filter $eq $ne $gt $gte $lt $lte $exists $and $or $in fields excludeFieldTypes onlyData finder orderby limit offset pagination hasMore totalResults count items expand

From Oracle's "Manage Collections" (query, sort, paginate, expand). Version and URL: `17-cpq-rest-api.md` (v18).

## Parameters
`{resourceURI}?{param}={spec}&{param}={spec}`. Build them with `makeurlparam` (it encodes; BML has no `urlencode`).
| Parameter | Does | Example |
|---|---|---|
| `q` | filter (MongoDB-style) | `{status_t:{$ne:'CANCELED'}}` |
| `fields` | only these fields (force-active fields always included) | `_id,transactionID_t,status_t` |
| `excludeFieldTypes` | drop field types | `fileAttachment,readOnlyTextOrHtml,history` |
| `onlyData` | `true` = no `links` | `true` |
| `finder` | predefined finder | `findByKeyword;keyword=Customer` |
| `orderby` | sort, `asc` default, comma-separated priority | `lastUpdatedDate_t:desc,_id` |
| `limit` | page size, **max 1000** (missing or higher = 1000) | `200` |
| `offset` | index of first record (0-based) | `200` |
| `totalResults` | `true` adds the total count (with `limit`/`offset`) | `true` |
| `expand` | child objects, dotted paths | `attributes,attributes.menuItems` |
`excludeFieldTypes` values: boolean, currency, date, fileAttachment, float, history, integer, language, menu, readOnlyTextOrHtml, richText, secureText, text, textArea, composite, customerId, sequenceNumber, system.

## Filtering with q
- Comparison: `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$exists` (`true` = not null). Logical: **only `$and`, `$or`** (no `$not`, `$nor`, `$regex`). `$in` works on some resources: test before relying on it.
```text
{transactionID_t:'Q-1001'}                                  equals
{quantity:{$gt:100}}                                        greater than
{$and:[{_customer_id:'C1'},{status_t:{$ne:'CANCELED'}}]}    all clauses
{$or:[{status_t:{$exists:false}},{status_t:{$eq:''}}]}      null OR blank
```
- Text values in single quotes inside the JSON; the BML string around it uses double quotes.
- Blank is not always null: to catch "empty", check `$exists:false` OR `$eq:''`.
- `$exists` on a dynamic (single-select pick list) menu: quote the Boolean, `{status_t:{$exists:'true'}}`.
- Escape `'` in user values: `replace(value, "'", "\\'")`.

## Trim, sort, page
- Ask for the least data: `fields`, `onlyData=true`, exclude heavy types. Smaller payloads parse faster and stay within limits.
- Sorting is case-sensitive. When paging, add `orderby` on a stable key (`_id`): paged results are otherwise not guaranteed to be ordered.
- Response: `items`, `count` (this page), `hasMore` (Boolean: `jsonget(body, "hasMore", "boolean")`), `limit`, `offset`, `totalResults` (if requested). `limit=1` ignores `offset`.
- Count only: `limit=1&totalResults=true&fields=_id`. "Any match?": `limit=1`, test `count`.
- No `while` loop: page with `for page in range(MAX_PAGES)` and `break`.

## Example: all matching quotes, page by page
```bml
// util.getOpenQuotesForCustomer(customerId String, authHeader String) returns String[] of _id
CPQ_REST_VERSION = "v18";
PAGE_SIZE = 200;
MAX_PAGES = 50;                                                    // safety cap
quoteIdList = string[];
if (isnull(customerId) or customerId == "") {
	return quoteIdList;
}
baseUrl = "https://" + lower(_system_company_name) + ".bigmachines.com/rest/" + CPQ_REST_VERSION + "/";
headers = dict("string");
put(headers, "Authorization", authHeader);
put(headers, "Accept", "application/json");
queryText = "{$and:[{_customer_id:'" + replace(customerId, "'", "\\'") + "'},{status_t:{$ne:'CANCELED'}}]}";
offset = 0;
for page in range(MAX_PAGES) {
	params = makeurlparam({'q': queryText, 'fields': "_id,transactionID_t", 'onlyData': "true", 'orderby': "_id", 'limit': string(PAGE_SIZE), 'offset': string(offset)});
	response = urldata(baseUrl + "commerceDocumentsOraclecpqoTransaction?" + params, "GET", headers);
	if (get(response, "Status-Code") <> "200") {
		throwerror("Quote search failed: " + get(response, "Message-Body"), true);
	}
	body = json(get(response, "Message-Body"));
	items = jsonget(body, "items", "jsonarray");
	itemCount = jsonarraysize(items);
	for i in range(itemCount) {
		append(quoteIdList, jsonget(jsonarrayget(items, i, "json"), "_id", "string", ""));
	}
	if (not(jsonget(body, "hasMore", "boolean", false)) or itemCount == 0) {
		break;
	}
	offset = offset + itemCount;
}
return quoteIdList;
```
One request per page, never per record. For data needed repeatedly, cache it in a data table.

## Expand
- `expand=actionDefs`; nested with dots: `attributes,attributes.menuItems,attributes.menuItems.translations`.
- `expand=all` (everything), `expand=childAssets*.all` (recursive).
- Combine with `fields` to keep children small: `expand=childAssets*.all&fields=childAssets.partNumber`.
- A non-existent child path returns an error naming it.
