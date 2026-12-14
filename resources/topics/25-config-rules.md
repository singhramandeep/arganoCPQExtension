# Configuration rules in BML
tags: config rule configuration constraint recommendation advanced condition advanced action BM_CM_RULES allow values message location configurator attribute

- In configuration BML, configuration attributes are read **directly by variable name** (`installLocation_c`, `modelCode_c`).
- An **advanced condition** returns a Boolean: `true` = the rule fires.
- A BML action that constrains values returns a **Dictionary of String Dictionaries** keyed by attribute variable name, using the `BM_CM_RULES_*` keys. The format is the same as for commerce rules and is described in `30-commerce-rules-validation.md` ("Advanced action"). Check in the function editor that your configuration rule type offers a BML action before using it there.
- Return an **empty** dictionary for "no constraint".
- Do not use `throwerror` in configuration rules: the message may not display.
- Only use the operator `"Allow"` unless the site's Simple Constraint options confirm another operator name.
- Configuration arraysets are set by returning arrays: `29-config-arraysets.md`.

## Example: allowed colors for outdoor units
```bml
result = dict("dict<string>");
if (installLocation_c == "OUTDOOR") {
	colorRule = dict("string");
	put(colorRule, BM_CM_RULES_OPERATOR, "Allow");
	put(colorRule, BM_CM_RULES_VALUES, "WHITE~GRAY");                 // menu variable names, ~ separated
	put(colorRule, BM_CM_RULES_MESSAGE, "Outdoor units come in white or gray only.");
	put(colorRule, BM_CM_RULES_LOCATION, "attribute");                // or "top"
	put(result, "color_c", colorRule);                                // key: the constrained attribute
}
return result;
```

## Example: allowed values from a data table, several attributes
```bml
result = dict("dict<string>");
voltageList = string[];
voltageRecords = bmql("SELECT Voltage FROM ModelVoltages WHERE ModelCode = $modelCode_c");
for voltageRecord in voltageRecords {
	append(voltageList, get(voltageRecord, "Voltage"));
}
if (not(isempty(voltageList))) {
	voltageRule = dict("string");
	put(voltageRule, BM_CM_RULES_OPERATOR, "Allow");
	put(voltageRule, BM_CM_RULES_VALUES, join(voltageList, "~"));
	put(voltageRule, BM_CM_RULES_MESSAGE, "This model supports " + join(voltageList, ", ") + " only.");
	put(voltageRule, BM_CM_RULES_LOCATION, "top");
	put(result, "voltage_c", voltageRule);
}
if (unitSize_c == "SMALL") {
	mountRule = dict("string");                                       // a second attribute: its own inner dictionary
	put(mountRule, BM_CM_RULES_OPERATOR, "Allow");
	put(mountRule, BM_CM_RULES_VALUES, "WALL");
	put(mountRule, BM_CM_RULES_MESSAGE, "Small units are wall-mounted.");
	put(mountRule, BM_CM_RULES_LOCATION, "attribute");
	put(result, "mounting_c", mountRule);
}
return result;
```

## Example: advanced condition
```bml
return installLocation_c == "OUTDOOR" and panelCount_c > 4;      // true = the rule fires
```
