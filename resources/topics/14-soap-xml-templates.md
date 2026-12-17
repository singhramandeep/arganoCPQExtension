# SOAP and XML: templates, calls and parsing
tags: soap xml envelope applytemplate template file manager $BASE_PATH$ token {{}} readxmlsingle readxmlmultiple xpath namespace local-name BM_NS transformxml xsl text/xml soapaction fault

Recipe: build the XML with `applytemplate` (or a string builder), send it with `urldata`, read the answer with `readxmlsingle` / `readxmlmultiple` or convert it with `transformxml`.

## 1. Build the request: applytemplate
`applytemplate(templateFileLocation [, payload [, defaultErrorMessage [, jsonData]]])` fills a template stored in the **File Manager** and returns a String.

Template `$BASE_PATH$/Integrations/getAvailability.xml`:
```xml
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:inv="http://example.com/inventory">
  <soapenv:Body>
    <inv:getAvailability>
      <inv:customer>{{CUSTOMER_ID}}</inv:customer>
      {{{ITEMS_XML}}}
    </inv:getAvailability>
  </soapenv:Body>
</soapenv:Envelope>
```
```bml
tokens = dict("string");                                          // Key: token name, Value: text
put(tokens, "CUSTOMER_ID", _transaction_customer_id);
put(tokens, "ITEMS_XML", itemsXml);                                 // XML built in BML, inserted unescaped
requestXml = applytemplate("$BASE_PATH$/Integrations/getAvailability.xml", tokens, "TEMPLATE_ERROR");
if (startswith(requestXml, "TEMPLATE_ERROR")) {
	throwerror("Could not build the availability request.", true);
}
```
Template rules:
- `{{TOKEN}}` is replaced by the payload value of that key. Token names are not case-sensitive. Values must be Strings.
- `{{TOKEN}}` **escapes** special characters (`=` becomes an entity). **`{{{TOKEN}}}`** inserts the value unchanged: use it for XML.
- A token without a value renders as nothing. Tokens must not contain `~`.
- Blocks: `{{#each lineItem}} … {{/each}}` (loops over the sub-document; attributes imported as inputs are available inside), `{{#if token}} … {{/if}}`, `{{#equal token "VALUE"}} … {{else}} … {{/equal}}`, `{{formatDateString token "fromFormat" "toFormat"}}`.
- The 4th argument (JSON) adds values; for the same key, JSON wins over the dictionary.
- `$BASE_PATH$` is the File Manager root. Keep template locations in a data table (`INT_SYSTEM_TEMPLATES`: System, Operation → Template), not in code.

Small requests can use a string builder; escape every value with `html()` so `&` and `<` do not break the XML:
```bml
itemsSb = stringbuilder();
for line in transactionLine {
	if (line._parent_doc_number == "") {
		sbappend(itemsSb, "<inv:item><inv:sku>", html(line._part_number), "</inv:sku><inv:qty>", string(line.requestedQuantity_l), "</inv:qty></inv:item>");
	}
}
itemsXml = sbtostring(itemsSb);
```

## 2. Send it
```bml
headers = dict("string");
put(headers, "Content-Type", "text/xml; charset=utf-8");
put(headers, "SOAPAction", "getAvailability");                     // only if the service needs it
put(headers, "Authorization", authHeader);
response = urldata(endpointUrl, "POST", headers, requestXml, 30000);
```
SOAP faults usually return HTTP **500** with a `<Fault>` body: read `Message-Body` even when the status is not 200.

## 3. Read the response
Both functions take the XML and a **String[] of XPaths** and return a dictionary keyed by **the XPaths you passed**.
| Function | Value per XPath | Error key |
|---|---|---|
| `readxmlsingle(xml, xpaths [, defaultErrorMessage])` | String (first match) | `BM_READXMLSINGLE_ERROR` |
| `readxmlmultiple(xml, xpaths [, defaultErrorMessage])` | String[] (all matches) | `BM_READXMLMULTIPLE_ERROR` |

- **Namespaces:** use `local-name()` so prefixes do not matter: `//*[local-name()='orderNumber']`. (Oracle's alternative: when the root has a default namespace, prefix elements with `BM_NS:`.)
- An attribute node returns its value; an element with text returns the text; an element with child elements returns an XML fragment.
- Ask for all XPaths in **one** call; check `containskey` before `get`.
- Values are Strings: `trim` them (fixed-width fields are padded) and `isnumber` before converting.
- Do not name a variable `values` or `keys`: those are BML functions.

```bml
xpaths = string[]{"//*[local-name()='orderNumber']", "//*[local-name()='faultstring']"};
xmlValueDict = readxmlsingle(get(response, "Message-Body"), xpaths);   // Key: XPath, Value: text
if (containskey(xmlValueDict, "BM_READXMLSINGLE_ERROR")) {
	throwerror("Unreadable response: " + get(xmlValueDict, "BM_READXMLSINGLE_ERROR"), true);
}
orderNumber = "";
if (containskey(xmlValueDict, xpaths[0])) {
	orderNumber = trim(get(xmlValueDict, xpaths[0]));
}
```

### Repeating elements, lined up by index
```bml
xpaths = string[]{
	"//*[local-name()='item']/*[local-name()='sku']",
	"//*[local-name()='item']/*[local-name()='available']"
};
xmlListDict = readxmlmultiple(get(response, "Message-Body"), xpaths); // Key: XPath, Value: String[]
availableBySkuDict = dict("string");                               // Key: part number, Value: available quantity
if (containskey(xmlListDict, xpaths[0]) and containskey(xmlListDict, xpaths[1])) {
	skuList = get(xmlListDict, xpaths[0]);
	availableList = get(xmlListDict, xpaths[1]);
	for i in range(sizeofarray(skuList)) {
		if (i < sizeofarray(availableList)) {
			put(availableBySkuDict, trim(skuList[i]), trim(availableList[i]));
		}
	}
}
result = stringbuilder();
for line in transactionLine {
	if (containskey(availableBySkuDict, line._part_number)) {
		sbappend(result, line._document_number, "~availableQty_l~", get(availableBySkuDict, line._part_number), "|");
	}
}
return sbtostring(result);
```

## 4. Convert the whole response: transformxml
`transformxml(xml, xslFileLocation [, defaultErrorMessage])` applies an XSLT from the File Manager. On failure it returns the default message, or a system message starting with `ERROR: `.
```bml
jsonText = transformxml(responseXml, "$BASE_PATH$/Integrations/accountToJson.xsl", "TRANSFORM_ERROR");
if (startswith(jsonText, "TRANSFORM_ERROR") or startswith(jsonText, "ERROR: ")) {
	throwerror("Could not read the account response.", true);
}
accountJson = json(jsonText);
```

## Avoid
- XPaths with hard-coded prefixes (`/S:Envelope/S:Body/ns0:…`).
- `{{TOKEN}}` for XML content (it gets escaped). Wrap raw values containing `&` or `<` in `<![CDATA[...]]>` when building SOAP payloads directly.
- Test response XML left in the script.
- For stateless SOAP calls with `urldatabypost`, use the built-in `BM_PARTNER_SECURITY_TOKEN` constant inside `<soapenv:Header>` to inject the WSSE `UsernameToken` block instead of hardcoding credentials.
