# Calling external REST services (urldata)
tags: integration rest api http post get put patch delete urldata urldatabypost urldatabyget urldatabypostasync headers authorization basic bearer oauth token status code message body error timeout json payload makeurlparam hmac retry request response

## urldata
`urldata(url, httpMethod [, headers [, body [, timeout [, formData [, enableLoopback]]]]])` returns a Dictionary. Methods: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`.
```bml
response = urldata(url, "POST", headers, jsontostr(payload));
response = urldata(url, "GET", headers);
response = urldata(url, "GET", headers, "", 5000);                 // timeout in ms; pass "" as body
```
| Key in the response | Value |
|---|---|
| `"Status-Code"` | HTTP status as a String (`"200"`); `"-1"` when the call failed (no answer) |
| `"Message-Body"` | response body |
| `"Error-Message"` | error text when the call failed (e.g. read timed out) |
| any response header name | e.g. `get(response, "Content-Type")`, `get(response, "Location")` |

- Build query strings with `makeurlparam({'name': "value", ...})`; it encodes the values. BML has no `urlencode`.
- BML has no try/catch: always check `Status-Code` (success is usually `200`, `201` for creates).
- Endpoints and credentials come from Integration Center or a settings table (`12-special-tables-integration-center-parts.md`).

## Authentication
- Basic: `put(headers, "Authorization", "Basic " + encodebase64(username + ":" + password));`
- Bearer: request a token first, then `"Bearer " + accessToken`:
```bml
tokenHeaders = dict("string");
put(tokenHeaders, "Content-Type", "application/x-www-form-urlencoded");
tokenBody = makeurlparam({'grant_type': "client_credentials", 'client_id': clientId, 'client_secret': clientSecret});
tokenResponse = urldata(tokenUrl, "POST", tokenHeaders, tokenBody);
if (get(tokenResponse, "Status-Code") <> "200") {
	throwerror("Could not get an access token.", true);
}
accessToken = jsonget(json(get(tokenResponse, "Message-Body")), "access_token", "string", "");
```
- HMAC signatures: `generatehmacmessage(message, key [, algorithm])`.

## Example: send the lines, write results back
```bml
payload = json();
jsonput(payload, "quoteNumber", transactionID_t);
lineArray = jsonarray();
for line in transactionLine {
	if (line._parent_doc_number == "") {
		lineJson = json();
		jsonput(lineJson, "lineId", line._document_number);
		jsonput(lineJson, "sku", line._part_number);
		jsonput(lineJson, "quantity", line.requestedQuantity_l);
		jsonarrayappend(lineArray, lineJson);
	}
}
jsonput(payload, "lines", lineArray);
requestText = jsontostr(payload);

headers = dict("string");
put(headers, "Content-Type", "application/json");
put(headers, "Accept", "application/json");
put(headers, "Authorization", authHeader);
response = urldata(baseUrl + "/availability", "POST", headers, requestText, 15000);
statusCode = get(response, "Status-Code");

result = stringbuilder();
sbappend(result, "1~availabilityRequest_t~", replace(replace(requestText, "~", " "), "|", " "), "|");
if (statusCode == "200") {
	resultLines = jsonget(json(get(response, "Message-Body")), "lines", "jsonarray");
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
Good practice: keep request/response payloads in text attributes for support; clean `~` and `|` from anything written back; one call for all lines, never one per line.

## Retry a timed-out call
Rarely needed. Retry only `-1` (no answer), a few times; each try adds to the user's wait.
```bml
MAX_TRIES = 3;
response = dict("string");
for attempt in range(MAX_TRIES) {
	response = urldata(url, "GET", headers, "", 5000);
	if (get(response, "Status-Code") <> "-1") {
		break;
	}
}
```

## Older and special forms
- `formData` (6th argument of `urldata`): uploads a file with `POST`. A `dict("anytype")` with `"filename"` and `"filecontent"` (`bytearray(text)`).
- `enableLoopback` (last argument): only for calls to the same site. `true` (default) stays inside the site; `false` goes out through the internet and back.
- `urldatabypost(url, parameters, defaultValue [, headers [, returnErrorResponse [, timeout [, enableLoopback]]]])` and `urldatabyget(url, parameters, defaultValue [, timeout [, headers [, enableLoopback]]])` return only the body, or `defaultValue` on error. **The 4th argument differs:** headers for `urldatabypost`, timeout for `urldatabyget`. Prefer `urldata`, which gives the status code.
- `urldatabypostasync(url, parameters, defaultValue, callbackActionVarName [, headers [, returnErrorResponse [, timeout [, enableLoopback]]]])` posts asynchronously; the callback action handles the response.

Related: SOAP/XML `14-soap-xml-templates.md`, Fusion and OIC `15-fusion-and-oic-rest.md`, files `16-file-attachments.md`, CPQ's own REST API `17-cpq-rest-api.md`.
