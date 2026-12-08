# Reading configuration attributes from commerce
tags: config configuration attribute getconfigattrvalue model line commerce read configurator value document number menu _config_attr_info

A line's configuration attributes (set in the configurator) are not commerce attributes. Read them with `getconfigattrvalue` (Oracle reference):

```bml
value = getconfigattrvalue(configAttrVarName);                   // current document
value = getconfigattrvalue(documentNumber, configAttrVarName);   // a specific line
```
- In libraries looping over lines, pass the line's document number: `getconfigattrvalue(line._document_number, "width_c")`. For a child line, pass `line._parent_doc_number` to read the model's configuration.
- The result is always a **String**; `""` when not set. For a **menu** attribute it is the menu item's **variable name**, not its display label.
- In a **Commerce rule**, the system attribute `_config_attr_info` must be selected as a rule input, or the script does not compile.
- Convert with `atof`/`atoi` only after checking the value (`atoi("")` and `atof("abc")` throw errors).

```bml
result = stringbuilder();
for line in transactionLine {
    if (line._model_name <> "") {
        widthStr = getconfigattrvalue(line._document_number, "width_c");
        width = 0.0;
        if (widthStr <> "" and isnumber(widthStr)) {
            width = atof(widthStr);
        }
        sbappend(result, line._document_number, "~configuredWidth_l~", string(width), "|");
    }
}
return sbtostring(result);
```

Standard values that can be read the same way include `_configuration_id`.

## Worked examples

### 1. Read a menu attribute and show its label
`getconfigattrvalue` returns the menu item's variable name (e.g. `STEEL`). Look the label up once, before the loop.
```bml
finishLabelDict = dict("string");                         // Key: menu variable name, Value: display label
finishRecords = bmql("SELECT FinishCode, FinishLabel FROM FinishOptions");
for finishRecord in finishRecords {
	put(finishLabelDict, get(finishRecord, "FinishCode"), get(finishRecord, "FinishLabel"));
}
result = stringbuilder();
for line in transactionLine {
	if (line._model_name == "") {
		continue;
	}
	finishCode = getconfigattrvalue(line._document_number, "finish_c");
	finishLabel = finishCode;                             // fall back to the code
	if (containskey(finishLabelDict, finishCode)) {
		finishLabel = get(finishLabelDict, finishCode);
	}
	sbappend(result, line._document_number, "~finishDescription_l~", finishLabel, "|");
}
return sbtostring(result);
```

### 2. Child lines: read the parent model's configuration
```bml
result = stringbuilder();
for line in transactionLine {
	if (line._parent_doc_number <> "") {
		voltage = getconfigattrvalue(line._parent_doc_number, "voltage_c");   // model's value
		sbappend(result, line._document_number, "~voltage_l~", voltage, "|");
	}
}
return sbtostring(result);
```

### 3. Build a summary of several configuration attributes
```bml
CONFIG_ATTRS = string[]{"width_c", "height_c", "finish_c", "voltage_c"};
result = stringbuilder();
for line in transactionLine {
	if (line._model_name == "") {
		continue;
	}
	summary = stringbuilder();
	for attrName in CONFIG_ATTRS {
		attrValue = getconfigattrvalue(line._document_number, attrName);
		if (attrValue <> "") {
			sbappend(summary, attrName, "=", attrValue, "; ");
		}
	}
	sbappend(result, line._document_number, "~configSummary_l~", sbtostring(summary), "|");
}
return sbtostring(result);
```

### 4. Numbers and yes/no values
Every value comes back as a String: check before converting, and compare yes/no attributes as text.
```bml
qtyText = getconfigattrvalue(line._document_number, "panelCount_c");
panelCount = 0;
if (qtyText <> "" and isnumber(qtyText)) {
	panelCount = atoi(qtyText);
}
needsInstall = lower(getconfigattrvalue(line._document_number, "includeInstall_c")) == "true";
```
