# Configuration rules from BML (constraints, recommendations)
tags: config rule constraint recommendation BM_CM_RULES message location operator values allow configurator

Rule BML that returns constraint actions returns a dictionary of dictionaries keyed by attribute variable name, where each inner dictionary uses the `BM_CM_RULES_*` constants. In the team's code these dictionaries constrain **commerce** attributes, from the advanced action of a commerce constraint or validation rule (see "Commerce rules: validation, constraint and access rules"). Check in the function editor that your configuration rule type offers a BML action before using this format there. An **advanced condition** in a configuration rule returns a Boolean (`true` = the rule fires).

```bml
result = dict("dict<string>");
rule = dict("string");
put(rule, BM_CM_RULES_OPERATOR, "Allow");             // which values are allowed
put(rule, BM_CM_RULES_VALUES, "RED~BLUE");            // values separated by ~
put(rule, BM_CM_RULES_MESSAGE, "Choose an allowed color.");
put(rule, BM_CM_RULES_LOCATION, "attribute");         // or "top"
put(result, "color_c", rule);
return result;
```
In configuration BML, configuration attributes are read directly by variable name.

Constants (Oracle reference): `BM_CM_RULES_OPERATOR` (the operator used to evaluate the constraint, as in Simple Constraints), `BM_CM_RULES_VALUES` (the rule's values), `BM_CM_RULES_MESSAGE` (message shown for the violated constraint), `BM_CM_RULES_LOCATION` (where the message shows).
Do not use `throwerror` in configuration rules: Oracle notes the message may not display.

## Worked examples

### 1. Allow only some colors for an outdoor model
```bml
result = dict("dict<string>");
if (installLocation_c == "OUTDOOR") {
	colorRule = dict("string");
	put(colorRule, BM_CM_RULES_OPERATOR, "Allow");
	put(colorRule, BM_CM_RULES_VALUES, "WHITE~GRAY");                 // menu variable names, ~ separated
	put(colorRule, BM_CM_RULES_MESSAGE, "Outdoor units come in white or gray only.");
	put(colorRule, BM_CM_RULES_LOCATION, "attribute");                // shows next to the attribute
	put(result, "color_c", colorRule);                                // key: the constrained attribute
}
return result;                                                        // empty dictionary = no constraint
```

### 2. Allowed values from a data table
```bml
result = dict("dict<string>");
voltageRecords = bmql("SELECT Voltage FROM ModelVoltages WHERE ModelCode = $modelCode_c");
voltageList = string[];
for voltageRecord in voltageRecords {
	append(voltageList, get(voltageRecord, "Voltage"));
}
if (not(isempty(voltageList))) {
	voltageRule = dict("string");
	put(voltageRule, BM_CM_RULES_OPERATOR, "Allow");
	put(voltageRule, BM_CM_RULES_VALUES, join(voltageList, "~"));
	put(voltageRule, BM_CM_RULES_MESSAGE, "This model supports " + join(voltageList, ", ") + " only.");
	put(voltageRule, BM_CM_RULES_LOCATION, "top");                    // shows at the top of the page
	put(result, "voltage_c", voltageRule);
}
return result;
```

### 3. Several attributes in one rule
Each constrained attribute gets its own inner dictionary under its own key:
```bml
result = dict("dict<string>");
if (unitSize_c == "SMALL") {
	mountRule = dict("string");
	put(mountRule, BM_CM_RULES_OPERATOR, "Allow");
	put(mountRule, BM_CM_RULES_VALUES, "WALL");
	put(mountRule, BM_CM_RULES_MESSAGE, "Small units are wall-mounted.");
	put(mountRule, BM_CM_RULES_LOCATION, "attribute");
	put(result, "mounting_c", mountRule);

	fanRule = dict("string");
	put(fanRule, BM_CM_RULES_OPERATOR, "Allow");
	put(fanRule, BM_CM_RULES_VALUES, "1~2");
	put(fanRule, BM_CM_RULES_MESSAGE, "Small units take 1 or 2 fans.");
	put(fanRule, BM_CM_RULES_LOCATION, "attribute");
	put(result, "fanCount_c", fanRule);
}
return result;
```
Check other operator names against your site's Simple Constraint options before using anything other than "Allow".
