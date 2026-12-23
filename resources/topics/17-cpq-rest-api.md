# Calling CPQ's own REST API from BML
tags: cpq rest api version v18 v19 v17 latest supported commerceDocuments transaction action buyside id company name bigmachines site url fusion cpq path query internal call

Oracle: `urldata` can call CPQ's own REST and SOAP services, but this is **generally not recommended**; use declarative features (actions, rules, integrations) when possible.

## Version: use v18
- **Team rule: v18 in every new internal call**, one version below the latest. Oracle's documentation always describes the latest version (v19, updated through CPQ 26C, checked 2026-12), but a site gets the latest version only after its upgrade.
- Oracle supports the current version and the two before it; since CPQ 25C: v17, v18, v19. v16 and older (v11, v14 in older scripts) may still work but are no longer fixed. Move old calls to v18 when you touch a script, and test: endpoints and payloads can differ between versions.
- Keep the version in **one** constant (or util or settings table). When Oracle releases v20, the rule moves to v19.
```bml
CPQ_REST_VERSION = "v18";
```

## Build the URL from system attributes
```bml
baseUrl = "https://" + lower(_system_company_name) + ".bigmachines.com/rest/" + CPQ_REST_VERSION + "/";
quoteUrl = baseUrl + "commerceDocumentsOraclecpqoTransaction/" + _system_buyside_id;
```
- `_system_company_name`: the site's host prefix. `_system_buyside_id`: the current transaction id.
- `commerceDocuments<Process><Document>`: process and document variable names with the first letter in upper case (`Oraclecpqo` + `Transaction`).
- CPQ running inside Oracle Fusion: new sites use `/cpq/rest/v18/…` instead of `/rest/v18/…`; Oracle recommends `/cpq/` for new URLs. Existing non-Fusion sites keep `/rest/`.
- The same script then works in every environment.

## Authentication
- A call to the same environment in the user's session may not need credentials.
- Otherwise use an integration user (Basic auth) read from Integration Center or a settings table (`12-special-tables-integration-center-parts.md`).

## Run a commerce action on the current quote
```bml
body = json();
jsonput(body, "documents", json());
response = urldata(quoteUrl + "/actions/" + actionVarName, "POST", headers, jsontostr(body));
```
Removing lines through `_remove_transactionLine`: `08-adding-and-removing-lines.md`.

## Example: copy values from a related quote
```bml
CPQ_REST_VERSION = "v18";
if (relatedQuoteNumber_t == "") {
	return "";
}
baseUrl = "https://" + lower(_system_company_name) + ".bigmachines.com/rest/" + CPQ_REST_VERSION + "/";
headers = dict("string");
put(headers, "Authorization", util.getCpqApiAuthHeader());    // your util returning the integration user's Basic auth header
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
Query operators, `fields`, sorting and paging: `18-cpq-rest-query-pagination.md`.
