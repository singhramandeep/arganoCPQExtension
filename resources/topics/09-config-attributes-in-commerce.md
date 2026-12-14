# Reading configuration attributes from commerce
tags: config configuration attribute getconfigattrvalue model line commerce read configurator value document number menu _config_attr_info

Configuration attributes are not commerce attributes. Read them with `getconfigattrvalue`:
```bml
value = getconfigattrvalue(configAttrVarName);                   // current document
value = getconfigattrvalue(documentNumber, configAttrVarName);   // a specific line
```
- In a line loop, pass the line: `getconfigattrvalue(line._document_number, "width_c")`. For a **child** line, pass `line._parent_doc_number` to read the model's configuration.
- The result is always a **String**, `""` when not set. A **menu** returns the menu item's **variable name**, not its label.
- Array (arrayset column) attributes return all rows joined with `$,$`: `10-config-array-values-in-commerce.md`.
- Metadata: any script calling `getconfigattrvalue` lists `_config_attr_info` in `subDocAttributes`. In a commerce **rule**, `_config_attr_info` must be selected as an input or the script does not compile.
- Convert with `atof`/`atoi` only after `isnumber` (both throw on `""` or text).
- `_configuration_id` can be read the same way.
- Configuration attribute names come from the **configuration** metadata. If they are not in the workspace or the prompt, ask the user; never guess them.

## Example: numbers, yes/no values and child lines
```bml
result = stringbuilder();
for line in transactionLine {
	if (line._model_name <> "" and line._parent_doc_number == "") {
		widthText = getconfigattrvalue(line._document_number, "width_c");
		width = 0.0;
		if (widthText <> "" and isnumber(widthText)) {
			width = atof(widthText);
		}
		needsInstall = lower(getconfigattrvalue(line._document_number, "includeInstall_c")) == "true";
		sbappend(result, line._document_number, "~configuredWidth_l~", string(width), "|");
		sbappend(result, line._document_number, "~needsInstall_l~", string(needsInstall), "|");
	} elif (line._parent_doc_number <> "") {
		voltage = getconfigattrvalue(line._parent_doc_number, "voltage_c");   // the model's value
		sbappend(result, line._document_number, "~voltage_l~", voltage, "|");
	}
}
return sbtostring(result);
```

## Example: show a menu's label
Look labels up once, before the loop:
```bml
finishLabelDict = dict("string");                                 // Key: menu variable name, Value: label
finishRecords = bmql("SELECT FinishCode, FinishLabel FROM FinishOptions");
for finishRecord in finishRecords {
	put(finishLabelDict, get(finishRecord, "FinishCode"), get(finishRecord, "FinishLabel"));
}
result = stringbuilder();
for line in transactionLine {
	if (line._model_name <> "") {
		finishCode = getconfigattrvalue(line._document_number, "finish_c");
		finishLabel = finishCode;                                     // fall back to the code
		if (containskey(finishLabelDict, finishCode)) {
			finishLabel = get(finishLabelDict, finishCode);
		}
		sbappend(result, line._document_number, "~finishDescription_l~", finishLabel, "|");
	}
}
return sbtostring(result);
```

## Example: summary of several attributes
```bml
CONFIG_ATTRS = string[]{"width_c", "height_c", "finish_c"};
summarySb = stringbuilder();
for attrName in CONFIG_ATTRS {
	attrValue = getconfigattrvalue(line._document_number, attrName);
	if (attrValue <> "") {
		sbappend(summarySb, attrName, "=", attrValue, "; ");
	}
}
```
