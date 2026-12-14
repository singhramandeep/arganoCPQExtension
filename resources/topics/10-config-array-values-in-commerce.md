# Reading configuration array (arrayset) values from commerce
tags: config array arrayset column getconfigattrvalue $,$ delimiter getarrayattrstring split rows configuration commerce model

For a configuration **array attribute** (an arrayset column), `getconfigattrvalue` returns **every row's value joined with `$,$`**. Oracle's `getarrayattrstring` uses the same delimiter inside configuration. Split to get the rows:
```bml
partList = split(getconfigattrvalue(line._document_number, "specialItemPart_arr"), "$,$");
```

## Rules
- Rows line up by index across columns: element `i` of every column belongs to row `i`.
- Columns can differ in length: loop to the **smallest** size.
- `split("", "$,$")` returns one empty element, not an empty array: check for `""` first (`21-strings-split-join.md`).
- Values are Strings: `isnumber` before `atof`/`atoi`.
- List `_config_attr_info` in `subDocAttributes`; ask for configuration attribute names if they are not in the workspace.
- From a child line, read the model's values with `line._parent_doc_number`.
- Inside configuration BML, arrays are arrays already (`widths[i]`); `getarrayattrstring(arrayAttr)` gives the joined text. Setting them: `29-config-arraysets.md`.

## Example: copy configured rows into a commerce arrayset
```bml
CONFIG_DELIM = "$,$";
rows = jsonarray();
for line in transactionLine {
	if (line._model_name == "" or line._parent_doc_number <> "") {
		continue;                                                 // root model lines only
	}
	partText = getconfigattrvalue(line._document_number, "specialItemPart_arr");
	if (partText == "") {
		continue;
	}
	partList = split(partText, CONFIG_DELIM);
	nameList = split(getconfigattrvalue(line._document_number, "specialItemName_arr"), CONFIG_DELIM);
	priceList = split(getconfigattrvalue(line._document_number, "specialItemPrice_arr"), CONFIG_DELIM);
	rowCount = sizeofarray(partList);
	if (sizeofarray(nameList) < rowCount) {
		rowCount = sizeofarray(nameList);
	}
	if (sizeofarray(priceList) < rowCount) {
		rowCount = sizeofarray(priceList);
	}
	for i in range(rowCount) {
		if (partList[i] <> "") {
			price = 0.0;
			if (isnumber(priceList[i])) {
				price = atof(priceList[i]);
			}
			row = json();
			jsonput(row, "modelDocNumber_c", line._document_number);
			jsonput(row, "itemPart_c", partList[i]);
			jsonput(row, "itemName_c", nameList[i]);
			jsonput(row, "itemPrice_c", price);
			jsonarrayappend(rows, row);
		}
	}
}
result = stringbuilder();
sbappend(result, "1~specialItems_arrayset_t~", jsonarraytostr(rows), "|");
return sbtostring(result);
```
Metadata `subDocAttributes`: `_document_number`, `_model_name`, `_parent_doc_number`, `_config_attr_info`.
