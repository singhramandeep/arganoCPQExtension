# Calling CPQ's own REST API from BML
tags: cpq rest api version v19 v18 v17 latest supported commerceDocuments transaction action buyside id company name bigmachines site url fusion cpq path revise update quote query internal call

Oracle note: `urldata` can call CPQ's own REST and SOAP services, but this is **generally not recommended**; use declarative features (actions, rules, integrations) when possible.

## REST API version: use v19
- **v19 is the current Oracle CPQ REST version** (Oracle CPQ REST docs, checked 2026-12: v19 has received updates through CPQ 26C).
- Oracle supports the current version and the two before it. **Since CPQ 25C the supported versions are v17, v18 and v19.** Older versions (v16 and earlier, e.g. the v11 and v14 URLs in older scripts) may still work, but Oracle no longer fixes their issues.
- **Use v19 in every new internal call.** Move older calls to v19 when you touch the script, and test them: endpoints and payloads can differ between versions (see Oracle's "REST API Version Updates").
- Keep the version in **one place** (a constant at the top of the script, a util, or a settings data table) so the next upgrade is a one-line change:
```bml
CPQ_REST_VERSION = "v19";   // current Oracle CPQ REST version
```

## Build the URL
Build the URL from system variables, so the script works in every environment:
```bml
CPQ_REST_VERSION = "v19";
baseUrl = "https://" + lower(_system_company_name) + ".bigmachines.com/rest/" + CPQ_REST_VERSION + "/";
quoteUrl = baseUrl + "commerceDocumentsOraclecpqoTransaction/" + _system_buyside_id;
```
- `_system_company_name`: the site's company name (host prefix).
- `_system_buyside_id`: the current transaction's id.
- `commerceDocuments<Process><Document>`: process and document variable names with the first letter in upper case, e.g. `Oraclecpqo` + `Transaction`.
- **CPQ running in Oracle Fusion:** new sites use the path `/cpq/rest/v19/...` instead of `/rest/v19/...`. Oracle recommends the `/cpq/` path for all new URLs; existing non-Fusion sites keep working with `/rest/`.

## Run a commerce action on the current quote
```bml
actionUrl = quoteUrl + "/actions/" + actionVarName;
body = json();
jsonput(body, "documents", json());
response = urldata(actionUrl, "POST", headers, jsontostr(body));
```

## Query transactions
```bml
query = "{transactionID_t:'" + quoteId + "'}";
url = baseUrl + "commerceDocumentsOraclecpqoTransaction?" + makeurlparam({'q': query});
response = urldata(url, "GET", headers);
```
There is no `urlencode` function in BML: use `makeurlparam` for query strings.
For `q` operators, `fields` / `onlyData` / `excludeFieldTypes`, `orderby`, and `limit` / `offset` / `hasMore` paging, see the guide "CPQ REST collections: filter, trim, sort and paginate".

Authentication for the CPQ API uses an integration user (Basic auth) kept in the integration settings data table.

## Worked example: copy values from another quote
Reads two header fields from a related quote (found by its quote number) and copies them to the current quote.
```bml
CPQ_REST_VERSION = "v19";
if (relatedQuoteNumber_t == "") {
	return "";
}
baseUrl = "https://" + lower(_system_company_name) + ".bigmachines.com/rest/" + CPQ_REST_VERSION + "/";
headers = dict("string");
put(headers, "Authorization", util.getCpqApiAuthHeader());   // placeholder: your util that returns the Basic auth header for the integration user
put(headers, "Accept", "application/json");

queryText = "{transactionID_t:'" + replace(relatedQuoteNumber_t, "'", "\\'") + "'}";
params = makeurlparam({'q': queryText, 'fields': "paymentTerms_t,incoterms_t", 'onlyData': "true", 'limit': "1"});
response = urldata(baseUrl + "commerceDocumentsOraclecpqoTransaction?" + params, "GET", headers);

result = stringbuilder();
if (get(response, "Status-Code") == "200") {
	items = jsonget(json(get(response, "Message-Body")), "items", "jsonarray");
	if (jsonarraysize(items) > 0) {
		relatedQuote = jsonarrayget(items, 0, "json");
		sbappend(result, "1~paymentTerms_t~", jsonget(relatedQuote, "paymentTerms_t", "string", ""), "|");
		sbappend(result, "1~incoterms_t~", jsonget(relatedQuote, "incoterms_t", "string", ""), "|");
	} else {
		sbappend(result, "1~statusMessage_t~Related quote not found|");
	}
}
return sbtostring(result);
```
For filters, paging and sorting see "CPQ REST collections: filter, trim, sort and paginate".
