# Adding parts and models to a quote, and removing lines
tags: add part add line addpartstotransaction addtotransaction add model new line free item remove line delete line _remove_transactionLine price book _default_price_book resultAttributeArray parentDocNumber config attribute values

The update string cannot create or delete lines.
| Need | Use |
|---|---|
| Add parts | `addpartstotransaction(jsonArray [, priceBookVarName [, resultAttributeArray [, pricingTriggerPoint]]])` |
| Add models with starting configuration | `addtotransaction(items [, priceBookVarName [, resultAttributeArray [, pricingTriggerPoint]]])`, returns JsonArray |
| Remove lines | CPQ REST action `_remove_transactionLine` |

## addpartstotransaction
Each array element is one part:
```json
{ "partNumber": "P-100", "quantity": 2, "price": 3.50, "parentDocNumber": 2, "myLineAttr_l": "value" }
```
- `partNumber`, `quantity`: required. `price`: optional (default: price book/catalog price). `parentDocNumber`: optional (default: root).
- Any other key is a line attribute variable name set on the new line.
- `priceBookVarName`: pass `"_default_price_book"` (or the site's price book). Needed on sites with price books so an empty quote does not fail; ignored when the quote already has one.
- `resultAttributeArray`: String[] of line attributes to return per new line, e.g. `string[]{"_document_number", "_part_number"}`. Blank values are not returned.
- Oracle restrictions: from an action that **does not save**, custom prices and attributes are **not** set; a part **cannot** be added as a child of a model line.
- `pricingTriggerPoint` (4th argument, also in `addtotransaction`): when the new lines are priced, `"beforeInsert"`, `"afterInsert"` or `"none"`. Left out: before and after.

### Example: add the selected rows of an arrayset, then clear the selection
```bml
partsToAdd = jsonarray();
updatedRows = jsonarray();
for i in range(jsonarraysize(partSelection_t_c)) {
	row = jsonarrayget(partSelection_t_c, i, "json");
	if (jsonget(row, "select_c", "boolean", false)) {
		partJson = json();
		jsonput(partJson, "partNumber", jsonget(row, "itemNumber_c", "string", ""));
		jsonput(partJson, "quantity", jsonget(row, "quantity_c", "integer", 1));
		jsonput(partJson, "customerPartNumber_l_c", jsonget(row, "customerPartNumber_c", "string", ""));
		jsonarrayappend(partsToAdd, partJson);
	}
	jsonput(row, "select_c", false);
	jsonarrayappend(updatedRows, row);
}
if (jsonarraysize(partsToAdd) > 0) {
	addedLines = addpartstotransaction(partsToAdd, "_default_price_book", string[]{"_document_number", "_part_number"});
}
result = stringbuilder();
sbappend(result, "1~partSelection_t_c~", jsonarraytostr(updatedRows), "|");
return sbtostring(result);
```
When adding automatically (free items, bundles), guard against adding the same item again on every save: flag the source line or check whether the part is already on the quote.

## addtotransaction (models)
```bml
configValues = json();
jsonput(configValues, "connectivity_c", "WIFI");              // configuration attribute variable names
jsonput(configValues, "storage_c", "128GB");

modelJson = json();
jsonput(modelJson, "_model_variable_name", "vario5000");
jsonput(modelJson, "_model_product_line_var_name", "tablets");
jsonput(modelJson, "_model_segment_var_name", "varioTablets");
jsonput(modelJson, "_price_quantity", 5);
jsonput(modelJson, "_config_attr_values", configValues);

items = jsonarray();
jsonarrayappend(items, modelJson);
addedLines = addtotransaction(items, "_default_price_book", string[]{"_document_number", "_model_name"});
return "";
```
- Only in **Advanced Modify Before/After Formulas** of commerce actions, and libraries called from them.
- Configuration values: decimals, integers, currencies, dates, Booleans, strings. **Array attributes are not supported.**
- The model is added pending configuration; the user finishes it.
- Default result attributes: `_document_number`, `_part_number`, `_price_quantity`, `_price_item_price_each`, `_parent_doc_number`.
- The model, product line and segment variable names must come from the workspace metadata or the user; never guess them.

## Removing lines
No BML function deletes lines; call the CPQ REST action. Version, URL and authentication rules: `17-cpq-rest-api.md`. Oracle discourages calling CPQ's own REST API from BML when a declarative option exists.
```bml
CPQ_REST_VERSION = "v18";
removeDocNumList = string[]{"3", "5"};
selections = jsonarray();
for docNum in removeDocNumList {
	jsonarrayappend(selections, "transactionLine/" + docNum);
}
body = json();
jsonput(body, "selections", selections);
url = "https://" + lower(_system_company_name) + ".bigmachines.com/rest/" + CPQ_REST_VERSION + "/commerceDocumentsOraclecpqoTransaction/" + _system_buyside_id + "/actions/_remove_transactionLine";
headers = dict("string");
put(headers, "Content-Type", "application/json");
response = urldata(url, "POST", headers, jsontostr(body));
if (get(response, "Status-Code") <> "200") {
	throwerror("Could not remove lines: " + get(response, "Message-Body"));
}
return "";
```
Replace `Oraclecpqo` / `Transaction` with the process and document names.
