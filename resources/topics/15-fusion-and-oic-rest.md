# Calling Oracle Fusion Cloud and OIC REST services
tags: fusion crmRestApi fscmRestApi resources latest 11.13.18.05 accounts opportunities ChildRevenue salesOrdersForOrderHub action application/vnd.oracle.adf.action+json batch application/vnd.oracle.adf.batch+json q onlyData fields limit offset hasMore PATCH child resource OIC ic/api/integration flows oauth bearer

HTTP mechanics are as in `13-integrations-http.md`. This covers what is specific to Fusion and OIC.

## Connection
Read the host and integration user from Integration Center (`12-special-tables-integration-center-parts.md`) via `bmql` (or an existing helper listed in `library-directory.md`); the host differs per environment.
```bml
integrationName = "Fusion Account Integration";
fusionUrl = "";
fusionUsername = "";
fusionPassword = "";
connectionRecords = bmql("SELECT username, password, requestUrl FROM integration.genericIntegration WHERE name = $integrationName");
if (not(haserror(connectionRecords))) {
	for connectionRecord in connectionRecords {
		fusionUrl = get(connectionRecord, "requestUrl");          // https://<pod>.fa.<region>.oraclecloud.com
		fusionUsername = get(connectionRecord, "username");
		fusionPassword = get(connectionRecord, "password");
	}
}
if (fusionUrl == "" or fusionUsername == "" or fusionPassword == "") {
	throwerror("Integration '" + integrationName + "' is not set up.", true);
}
authHeader = "Basic " + encodebase64(fusionUsername + ":" + fusionPassword);
```

## URL shape
```
<fusionUrl>/<app>RestApi/resources/<version>/<resource>[/<id>][/child/<childResource>[/<childId>]][/action/<actionName>]
```
- `<app>RestApi`: `crmRestApi` (Sales: accounts, opportunities, resourceUsers), `fscmRestApi` (Order Management: `salesOrdersForOrderHub`).
- `<version>`: `latest` or fixed, e.g. `11.13.18.05`. Prefer a **fixed** version in one constant, so a Fusion upgrade does not change payloads; do not mix versions in one integration.
- Child: `opportunities/{OptyNumber}/child/ChildRevenue`. Action: `accounts/action/getFinancialCustomerInfo`.

## Read: GET with q, fields, onlyData
Fusion's `q` syntax differs from CPQ's (`18-cpq-rest-query-pagination.md`): `Field=value`, conditions joined with `;` (AND), text in single quotes.
```bml
FUSION_VERSION = "11.13.18.05";
headers = dict("string");
put(headers, "Authorization", authHeader);
put(headers, "Accept", "application/json");
params = makeurlparam({'q': "ResourceEmail='" + ownerEmail_t + "'", 'fields': "ResourcePartyId", 'onlyData': "true", 'limit': "1"});
response = urldata(fusionUrl + "/crmRestApi/resources/" + FUSION_VERSION + "/resourceUsers?" + params, "GET", headers, "", 30000);
partyId = "";
if (get(response, "Status-Code") == "200") {
	items = jsonget(json(get(response, "Message-Body")), "items", "jsonarray");
	if (jsonarraysize(items) > 0) {
		partyId = jsonget(jsonarrayget(items, 0, "json"), "ResourcePartyId", "string", "");
	}
}
```
- Always add `fields` and `onlyData=true`: Fusion payloads are large.
- Paging: `limit`, `offset`, `hasMore`, as in CPQ.
- Values containing `'` need escaping per Fusion's `q` rules.

## Actions
POST with `Content-Type: application/vnd.oracle.adf.action+json`. The answer is wrapped in `{"result": …}`.
```bml
actionHeaders = dict("string");
put(actionHeaders, "Authorization", authHeader);
put(actionHeaders, "Accept", "application/json");
put(actionHeaders, "Content-Type", "application/vnd.oracle.adf.action+json");
payload = json();
jsonput(payload, "BusinessUnitId", businessUnitId_t);
jsonput(payload, "PartyId", _transaction_customer_id);
response = urldata(fusionUrl + "/crmRestApi/resources/latest/accounts/action/getFinancialCustomerInfo", "POST", actionHeaders, jsontostr(payload), 100000);
resultJson = json();
if (get(response, "Status-Code") == "200") {
	resultJson = jsonget(json(get(response, "Message-Body")), "result", "json");
}
```

## Create and update
| Operation | Method | URL | Success |
|---|---|---|---|
| create | POST | collection (`…/opportunities`) | 201 |
| update | PATCH | item (`…/opportunities/{OptyNumber}`), body = changed fields only | 200 |
| create child | POST | `…/opportunities/{OptyNumber}/child/ChildRevenue` | 201 |
| update child | PATCH | `…/child/ChildRevenue/{RevnId}` | 200 |

### Batch: several operations in one call
POST to `resources/<version>` with `Content-Type: application/vnd.oracle.adf.batch+json`. Prefer this to one call per line.
```bml
parts = jsonarray();
partIndex = 0;
for line in transactionLine {
	if (line._parent_doc_number == "") {
		partIndex = partIndex + 1;
		revenueJson = json();
		jsonput(revenueJson, "InventoryItemId", line.inventoryItemId_l);
		jsonput(revenueJson, "Quantity", line.requestedQuantity_l);
		jsonput(revenueJson, "UnitPrice", line.netPrice_l);
		part = json();
		jsonput(part, "id", "part" + string(partIndex));
		jsonput(part, "path", "/opportunities/" + opportunityNumber_t + "/child/ChildRevenue");
		jsonput(part, "operation", "create");
		jsonput(part, "payload", revenueJson);
		jsonarrayappend(parts, part);
	}
}
batchBody = json();
jsonput(batchBody, "parts", parts);
batchHeaders = dict("string");
put(batchHeaders, "Authorization", authHeader);
put(batchHeaders, "Content-Type", "application/vnd.oracle.adf.batch+json");
response = urldata(fusionUrl + "/crmRestApi/resources/11.13.18.05", "POST", batchHeaders, jsontostr(batchBody), 60000);
```

## Errors
Fusion returns 400/404/500 with text or JSON in the body. Write the status and the cleaned error to attributes, and close every entry with `|`:
```bml
statusCode = get(response, "Status-Code");
result = stringbuilder();
if (statusCode <> "200" and statusCode <> "201") {
	errorText = get(response, "Message-Body");
	if (statusCode == "-1" or isnull(errorText) or errorText == "") {
		errorText = get(response, "Error-Message");
	}
	sbappend(result, "1~fusionIntegrationStatus_t~FAILED|");
	sbappend(result, "1~fusionIntegrationResponse_t~", replace(replace(errorText, "~", " "), "|", " "), "|");
	return sbtostring(result);
}
```

## OIC flows
```
https://<oic-host>/ic/api/integration/v1/flows/rest/<INTEGRATION_CODE>/<VERSION>/<path>
```
```bml
oicIntegrationName = "OIC Pricing";
oicUrl = "";
oicUsername = "";
oicPassword = "";
oicRecords = bmql("SELECT username, password, requestUrl FROM integration.genericIntegration WHERE name = $oicIntegrationName");
if (not(haserror(oicRecords))) {
	for oicRecord in oicRecords {
		oicUrl = get(oicRecord, "requestUrl");
		oicUsername = get(oicRecord, "username");
		oicPassword = get(oicRecord, "password");
	}
}
if (oicUrl == "" or oicUsername == "" or oicPassword == "") {
	throwerror("Integration '" + oicIntegrationName + "' is not set up.", true);
}
oicHeaders = dict("string");
put(oicHeaders, "Content-Type", "application/json");
put(oicHeaders, "Accept", "application/json");
put(oicHeaders, "Authorization", "Basic " + encodebase64(oicUsername + ":" + oicPassword));
response = urldata(oicUrl + "/ic/api/integration/v1/flows/rest/PRICING/1.0/getPrice", "POST", oicHeaders, jsontostr(pricingRequest), 30000);
```
- Confirm with the OIC developer whether the flow is synchronous (returns the result) or returns only an id.
- OAuth through Integration Center: a header value `"Bearer $_access_token_<providerName>$"` is replaced by CPQ with a token from an OAuth provider configured in Integration Center. Use it only when the user confirms the provider exists and its name.
