# Commerce rules: validation, constraint, access and filter rules
tags: commerce rule validation rule constraint rule access rule hiding rule filter rule advanced condition advanced action bml boolean message function main document header sub document line linked action save submit BM_CM_RULES dictionary _system_current_document_number getoldvalue

## Rule types
| Type | Runs | Use for |
|---|---|---|
| **Constraint** | immediately when an input changes (AJAX) | block a value while editing; the user cannot save until fixed |
| **Validation** | only when a **linked action** is clicked (Save, Submit…) | check values before an action; the action stops with a message |
| **Access** (formerly Hiding) | when an input changes (AJAX) | hide attributes or actions |
| **Filter** | line item grid only | hide lines from the grid |
Order on an action: simple validations → simple modifications → advanced modifications and auto updates → commerce rules (access, constraints, validations) → advanced validations. "Advanced validations" on actions are deprecated: write **Validation rules** (Process Definition > Documents > Rules).

Constraint or validation? Constraint when the value must be fixed straight away (it runs on every change: keep it fast). Validation when the value may be saved for now but must be right before an action. "Save Without Validating" and "Modify Without Saving or Validating" still run while a constraint is active.

## Header vs line rules
- **Main document** rule: reads header, line and system attributes. With line attributes in the condition it fires when **any** line matches; an action on a line attribute affects the whole column.
- **Sub-document** rule: evaluated **per line**, acts only on line attributes, flags only matching lines. Its line attributes are inputs read by name (`discountPercent_l`); `_system_current_document_number` is the line being evaluated.
- A line rule with an Always True condition, or only header attributes, affects every line.

## Where BML goes
1. **Advanced condition:** returns a **Boolean**; `true` = fire. Never return a message String from a condition.
2. **Advanced action** (constraint and validation rules): returns a **Dictionary of String Dictionaries**; outer key = constrained attribute's variable name; inner keys:
   | Key | Value |
   |---|---|
   | `BM_CM_RULES_OPERATOR` | operator, as in a simple constraint (use `"Allow"` unless the site confirms another) |
   | `BM_CM_RULES_VALUES` | values, `~` separated |
   | `BM_CM_RULES_MESSAGE` | message |
   | `BM_CM_RULES_LOCATION` | `"attribute"` (next to the field) or `"top"` |
   Empty dictionary = no constraint. Configuration rules use the same format (`25-config-rules.md`).
3. **Message:** static text, or "Define BML Function": a function returning the message String.

Keep the logic in a commerce library and call it from the condition, so one check serves several rules and actions. Do not use `throwerror` in rules (`24-validation-errors.md`).

## Examples
Header validation, linked to Submit (static message "Enter a customer PO number before submitting."):
```bml
return isnull(customerPONumber_t) or trim(customerPONumber_t) == "";
```
Header condition that checks lines (fires once, message at the top):
```bml
hasZeroQuantity = false;
for line in transactionLine {
	if (line._parent_doc_number == "" and line.requestedQuantity_l <= 0) {
		hasZeroQuantity = true;
		break;
	}
}
return hasZeroQuantity;
```
Sub-document validation, message location Attribute on `discountPercent_l` (flags only matching lines):
```bml
maxDiscount = 15.0;
if (productFamily_l == "SERVICES") {
	maxDiscount = 25.0;
}
return discountPercent_l > maxDiscount;
```
Block a quantity change on ordered lines (sub-document, linked to Save):
```bml
oldQty = getoldvalue("requestedQuantity_l", _system_current_document_number);
return isOrdered_l and oldQty <> "" and oldQty <> string(requestedQuantity_l);
```
Block Submit outside the editable steps unless the discount is approved (message: "Discount approval is still pending."):
```bml
isEditableStep = findinarray(string[]{"start_step", "pending_process"}, _system_current_step_var) > -1;
isDiscountApproved = getreasonstatus("discountApproval") == BM_REASON_STATUS_APPROVED;
return not(isEditableStep) and not(isDiscountApproved);
```
Access rule: hide pricing for users outside a group:
```bml
return findinarray(split(_system_user_groups, "+"), "pricingTeam") == -1;
```

## One check library, several rules
```bml
// commerce.lineNumberMustBeUnique_c() returns Boolean (true = problem found)
usedLineNumberList = float[];
for line in transactionLine {
	if (line.lineStatus_l <> "CANCELLED" and line.externalLineNumber_l > 0) {
		if (findinarray(usedLineNumberList, line.externalLineNumber_l) > -1) {
			return true;
		}
		append(usedLineNumberList, line.externalLineNumber_l);
	}
}
return false;
```
Condition: `return commerce.lineNumberMustBeUnique_c();`

## Many checks, all messages at once
```bml
// commerce.submitChecks_c() returns String Dictionary. Key: check code, Value: message. Empty = all passed.
errorDict = dict("string");
if (_transaction_customer_id == "") {
	put(errorDict, "NO_CUSTOMER", "Select a customer.");
}
if (requestedDeliveryDate_t == "") {
	put(errorDict, "NO_DELIVERY_DATE", "Enter a requested delivery date.");
}
badLineList = string[];
for line in transactionLine {
	if (line._parent_doc_number == "" and line.requestedQuantity_l <= 0) {
		append(badLineList, string(line._group_sequence_number));
	}
}
if (not(isempty(badLineList))) {
	put(errorDict, "ZERO_QTY", "Quantity must be more than 0 on line(s) " + join(badLineList, ", ") + ".");
}
return errorDict;
```
Rule condition for one check: `return containskey(commerce.submitChecks_c(), "ZERO_QTY");`
Rule condition for all: `return not(isempty(keys(commerce.submitChecks_c())));`
Message function: `return join(values(commerce.submitChecks_c()), " ");`

## Constraint with an advanced action
Allowed values for a header menu, from a data table:
```bml
result = dict("dict<string>");
optionList = string[];
optionRecords = bmql("SELECT OptionCode FROM AllowedOptions WHERE Region = $region_t");
for optionRecord in optionRecords {
	append(optionList, get(optionRecord, "OptionCode"));
}
if (not(isempty(optionList))) {
	optionRule = dict("string");
	put(optionRule, BM_CM_RULES_OPERATOR, "Allow");
	put(optionRule, BM_CM_RULES_VALUES, join(optionList, "~"));
	put(optionRule, BM_CM_RULES_MESSAGE, "This option is not available in your region.");
	put(optionRule, BM_CM_RULES_LOCATION, "attribute");
	put(result, "shippingOption_t", optionRule);
}
return result;
```

## Notes
- Avoid `bmql`/`urldata` in constraint and access rules: they run on every change. Never inside line loops.
- Integer NULL is not blank (NULL = 0, blank = `""`): a constraint on 0 does not constrain blank.
- Currency attributes defaulting to 0.0 are not constrained on a new transaction: add a validation rule.
- Advanced constraints do not apply exchange rates to currency values; simple constraints do.
- Commerce rules ignore the time part of dates.
- Rules fire even when the attributes are not on the layout, and for SOAP/REST calls.
- A commerce rule that calls `getconfigattrvalue` needs `_config_attr_info` selected as an input.
