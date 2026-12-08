# Calling external REST services (urldata)
tags: integration rest api http post get patch delete urldata urldatabypost headers authorization basic bearer token status code message body error response timeout json payload

## urldata
Syntax (Oracle reference): `urldata(url, httpMethod [, headers [, body [, timeout]]])`, returns a Dictionary.
```bml
response = urldata(url, "POST", headers, body);            // body is a String (usually jsontostr(...))
response = urldata(url, "GET", headers);
response = urldata(url, "GET", headers, "", 5000);         // timeout in ms (pass "" as body)
```
Methods: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`.

The returned dictionary:
| key | value |
|---|---|
| `"Status-Code"` | HTTP status as a String, e.g. `"200"`; `"-1"` when the call failed |
| `"Message-Body"` | response body String |
| `"Error-Message"` | error text when the call failed, e.g. `{Status-Code=-1, Error-Message=Read timed out}` |
| response header names | e.g. `get(response, "Content-Type")` |

Build query strings with `makeurlparam({'name': "value", ...})` instead of concatenating them by hand.

## Typical call
```bml
headers = dict("string");
put(headers, "Content-Type", "application/json");
put(headers, "Accept", "application/json");
put(headers, "Authorization", "Basic " + encodebase64(username + ":" + password));

payload = json();
jsonput(payload, "quoteNumber", quoteNumber_t);
response = urldata(url, "POST", headers, jsontostr(payload));

result = stringbuilder();
statusCode = get(response, "Status-Code");
if (statusCode == "200" or statusCode == "201") {
    body = json(get(response, "Message-Body"));
    orderNumber = jsonget(body, "orderNumber", "string", "");
    lineCount = jsonget(body, "lineCount", "integer", 0);
    sbappend(result, "1~orderNumber_t~", orderNumber, "|");
    sbappend(result, "1~orderLineCount_t~", string(lineCount), "|");   // Integer -> string()
    sbappend(result, "1~integrationStatus_t~SUCCESS|");
} else {
    errorText = get(response, "Message-Body");
    if (statusCode == "-1") { errorText = get(response, "Error-Message"); }
    sbappend(result, "1~integrationStatus_t~FAILED|");
    sbappend(result, "1~integrationError_t~", replace(replace(errorText, "~", " "), "|", " "), "|");
}
return sbtostring(result);
```

## Authentication
- Basic: `"Basic " + encodebase64(user + ":" + password)`.
- Bearer: get a token first (a POST to the token endpoint), then `"Bearer " + accessToken`.
- Never hard-code credentials or URLs: read them from the integration settings data table (see "Querying data tables") or from a util such as `util.getIntegrationParameters(...)`.

## Good practice seen in the codebase
- Store request and response payloads in text attributes for support (`...RequestPayload_t`, `...ResponsePayload_t`).
- Strip `~` and `|` from text you write back into attributes.
- `urldatabypost(url, parameters, defaultValue [, timeout])` and `urldatabyget(url, parameters, defaultValue [, timeout])` are older forms that return only the body (or `defaultValue` on error); prefer `urldata`, which gives the status code. (Team scripts also call `urldatabypost` with headers and a Boolean after `defaultValue`.)
- `urldatabypostasync(url, parameters, defaultValue, callbackActionVarName [, headers [, returnErrorResponse [, timeout]]])` posts asynchronously; a callback action handles the response.
- Sign requests with `generatehmacmessage(message, key [, algorithm])` when the service requires an HMAC.

## Worked examples

### 1. Read the endpoint and credentials from a settings table
```bml
settingsDict = dict("string");                            // Key: setting name, Value: setting value
settingRecords = bmql("SELECT SettingName, SettingValue FROM IntegrationSettings WHERE SystemName = $systemName");
for settingRecord in settingRecords {
	put(settingsDict, get(settingRecord, "SettingName"), get(settingRecord, "SettingValue"));
}
if (not(containskey(settingsDict, "baseUrl")) or not(containskey(settingsDict, "clientId"))) {
	throwerror("Integration settings missing for " + systemName + ".", true);
}
baseUrl = get(settingsDict, "baseUrl");
```

### 2. OAuth: get a bearer token, then call the API
```bml
// 1. Token request (form-encoded body)
tokenHeaders = dict("string");
put(tokenHeaders, "Content-Type", "application/x-www-form-urlencoded");
tokenBody = makeurlparam({'grant_type': "client_credentials", 'client_id': get(settingsDict, "clientId"), 'client_secret': get(settingsDict, "clientSecret")});
tokenResponse = urldata(get(settingsDict, "tokenUrl"), "POST", tokenHeaders, tokenBody);
if (get(tokenResponse, "Status-Code") <> "200") {
	throwerror("Could not get an access token: " + get(tokenResponse, "Message-Body"), true);
}
accessToken = jsonget(json(get(tokenResponse, "Message-Body")), "access_token", "string", "");

// 2. API call with the token
apiHeaders = dict("string");
put(apiHeaders, "Authorization", "Bearer " + accessToken);
put(apiHeaders, "Accept", "application/json");
response = urldata(baseUrl + "/customers/" + _transaction_customer_id, "GET", apiHeaders, "", 10000);
```

### 3. Send the quote lines, then write results back to lines
```bml
payload = json();
jsonput(payload, "quoteNumber", transactionID_t);
lineArray = jsonarray();
for line in transactionLine {
	if (line._parent_doc_number <> "") {
		continue;
	}
	lineJson = json();
	jsonput(lineJson, "lineId", line._document_number);
	jsonput(lineJson, "sku", line._part_number);
	jsonput(lineJson, "quantity", line.requestedQuantity_l);
	jsonarrayappend(lineArray, lineJson);
}
jsonput(payload, "lines", lineArray);
requestText = jsontostr(payload);

response = urldata(baseUrl + "/availability", "POST", apiHeaders, requestText, 15000);
statusCode = get(response, "Status-Code");

result = stringbuilder();
sbappend(result, "1~availabilityRequestPayload_t~", replace(replace(requestText, "~", " "), "|", " "), "|");
if (statusCode == "200") {
	body = json(get(response, "Message-Body"));
	resultLines = jsonget(body, "lines", "jsonarray");
	for i in range(jsonarraysize(resultLines)) {
		resultLine = jsonarrayget(resultLines, i, "json");
		docNum = jsonget(resultLine, "lineId", "string", "");
		availableQty = jsonget(resultLine, "available", "integer", 0);
		if (docNum <> "") {
			sbappend(result, docNum, "~availableQuantity_l~", string(availableQty), "|");
		}
	}
	sbappend(result, "1~integrationStatus_t~SUCCESS|");
} else {
	errorText = get(response, "Message-Body");
	if (statusCode == "-1") {
		errorText = get(response, "Error-Message");
	}
	sbappend(result, "1~integrationStatus_t~FAILED|");
	sbappend(result, "1~integrationError_t~", replace(replace(errorText, "~", " "), "|", " "), "|");
}
return sbtostring(result);
```

### 4. Retry a timed-out call (no while loop)
```bml
MAX_TRIES = 3;
response = dict("string");
for attempt in range(MAX_TRIES) {
	response = urldata(url, "GET", apiHeaders, "", 5000);
	if (get(response, "Status-Code") <> "-1") {
		break;                                            // got an HTTP answer (success or error)
	}
}
```
Retry only timeouts (`-1`) and only a few times: every try adds to the user's wait.
