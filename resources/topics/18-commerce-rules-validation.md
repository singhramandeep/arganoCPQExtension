# Commerce rules: validation, constraint and access rules (header and lines)
tags: commerce rule validation rule constraint rule access rule hiding rule filter rule advanced condition advanced action bml boolean message main document header sub document line level linked action save submit BM_CM_RULES dictionary error message line item grid _system_current_document_number getoldvalue

Source: Oracle CPQ admin help (Commerce Rules, Commerce Constraint Rules, Commerce Validation Rules), plus the team's validation libraries.

## The four commerce rule types
| Type | When it runs | Use it for |
|---|---|---|
| **Constraint** | Immediately, when an input attribute changes (AJAX) | Block a value while the user edits; the user cannot save until it is fixed |
| **Validation** | Only when a **linked action** is clicked (Save, Submit…) | Check values before an action; the action is stopped with a message |
| **Access** (was "Hiding") | When an input attribute changes (AJAX) | Hide attributes or actions |
| **Filter** | Line item grid only | Hide irrelevant lines from the grid |

Run order on an action: simple validations → simple modifications → advanced modifications and auto updates → commerce rules (access, then constraints, then validations) → advanced validations.
Oracle: "advanced validations" set on actions are deprecated for new work. Write validations as **Validation rules** in the Commerce Rule Editor (Process Definition > Documents > Rules).

## Header (main document) vs line (sub-document) rules
- **Main document rule:** can read header, line and system attributes. If it uses line attributes in its condition, it fires when **any** line matches. An action on a line attribute affects **the whole column** (every line).
- **Sub-document rule:** evaluated **for each line on its own**, and can only act on line attributes. Only the current line's values are used, so only the lines that match are flagged.
- A line rule whose condition is Always True, or uses only header attributes, affects every line.
- To flag specific lines, use a **sub-document** rule. Use a main document rule for quote-wide checks.

## Where BML goes in a rule
1. **Condition type = Advanced:** a BML function that returns a **Boolean**. `true` means the rule fires.
2. **Action type = Advanced** (Constraint and Validation rules): a BML function that returns a **Dictionary of String Dictionaries**. The outer key is the action attribute's variable name. The inner dictionary uses the `BM_CM_RULES_*` keys:

| Key | Meaning |
|---|---|
| `BM_CM_RULES_OPERATOR` | Operator, as in a simple constraint (the team's code uses `"Allow"`) |
| `BM_CM_RULES_VALUES` | The values, `~` separated |
| `BM_CM_RULES_MESSAGE` | Message shown to the user |
| `BM_CM_RULES_LOCATION` | `"attribute"` (next to the field) or `"top"` (top of the page) |

3. **Message:** with a simple action, type static text, or click "Define BML Function" for a dynamic message (a BML function that returns a String).

The team usually keeps the logic in a **commerce library** (in the samples, named `[Validation] …`) and calls it from the rule's advanced condition. One library can then serve several rules and actions.

## Example 1: header validation rule, advanced condition
Rule: Validation, main document, linked actions **Submit**. Message (static): "Enter a customer PO number before submitting."
```bml
// Advanced condition: true = the problem exists, so the rule fires
return isnull(customerPONumber_t) or trim(customerPONumber_t) == "";
```

## Example 2: header condition that checks lines
Rule: Validation, main document, linked actions **Save, Submit**. Fires when **any** root line has quantity 0.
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
The message shows once at the top. To mark each bad line, use example 3.

## Example 3: line (sub-document) validation rule
Rule: Validation, **sub-document**, linked actions **Save**. Message location **Attribute** on `discountPercent_l`. CPQ evaluates it for each line and flags only the lines that match.
Simple condition: `discountPercent_l` greater than `15`.
If the threshold depends on more than one attribute, use an advanced condition. The line's own attributes are selected in the function editor and read by name:
```bml
// Advanced condition on a sub-document rule: evaluated for the current line
maxDiscount = 15.0;
if (productFamily_l == "SERVICES") {
	maxDiscount = 25.0;
}
return discountPercent_l > maxDiscount;
```
Pick the line attributes you need as inputs in the function editor. `_system_current_document_number` identifies the line being evaluated (Oracle's example uses it with `getoldvalue`, see example 6).

## Example 4: one validation library, several rules
Team pattern: a Boolean commerce library per check, named so it reads like the message.
```bml
/*
 * Name:        [Validation] Line number must be unique
 * Variable:    lineNumberMustBeUnique
 * Location:    Commerce > Transaction > Library Functions
 * Description: Returns true when two active lines share the same external line number.
 * Returns:     Boolean (true = problem found)
 */
usedLineNumbers = float[];
for line in transactionLine {
	if (line.lineStatus_l <> "CANCELLED" and line.externalLineNumber_l > 0) {
		if (findinarray(usedLineNumbers, line.externalLineNumber_l) > -1) {
			return true;
		}
		append(usedLineNumbers, line.externalLineNumber_l);
	}
}
return false;
```
The rule's advanced condition is then one line:
```bml
return commerce.lineNumberMustBeUnique();
```

## Example 5: several checks, one library returning messages
For an action with many checks, the team returns a String Dictionary of code → message. The action, or one rule per code, uses it.
```bml
/*
 * Name:        [Validation] Submit checks
 * Returns:     String Dictionary. Key: check code, Value: message. Empty = all checks passed.
 */
errorDict = dict("string");                               // Key: check code, Value: message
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
A rule for one check:
```bml
return containskey(commerce.submitChecks(), "ZERO_QTY");
```
A dynamic message (BML message function) showing all problems:
```bml
messageList = values(commerce.submitChecks());
return join(messageList, " ");
```

## Example 6: block changes to a value after a step
Rule: Validation, sub-document, linked actions **Save**. Fires when the quantity of an already-ordered line is changed.
```bml
oldQty = getoldvalue("requestedQuantity_l", _system_current_document_number);
return isOrdered_l and oldQty <> "" and oldQty <> string(requestedQuantity_l);
```

## Example 7: constraint rule, advanced action (allowed values)
Rule: Constraint, main document. Advanced action returning the allowed values for a header menu, read from a data table:
```bml
result = dict("dict<string>");
optionRecords = bmql("SELECT OptionCode FROM AllowedOptions WHERE Region = $region_t");
optionList = string[];
for optionRecord in optionRecords {
	append(optionList, get(optionRecord, "OptionCode"));
}
if (not(isempty(optionList))) {
	optionRule = dict("string");
	put(optionRule, BM_CM_RULES_OPERATOR, "Allow");
	put(optionRule, BM_CM_RULES_VALUES, join(optionList, "~"));
	put(optionRule, BM_CM_RULES_MESSAGE, "This option is not available in your region.");
	put(optionRule, BM_CM_RULES_LOCATION, "attribute");
	put(result, "shippingOption_t", optionRule);            // key: the constrained attribute
}
return result;
```
Oracle: an advanced constraint does **not** apply exchange rates to currency values; a simple constraint does.

## Example 8: access (hiding) rule, advanced condition
Hide the "Discount" column and the Approve action from users outside the pricing group:
```bml
return not(util.containsExact(_system_user_groups, "pricingTeam", "+"));
```

## Constraint or validation?
- Use a **constraint** when the user must fix the value straight away, before any action. It runs on every change, so keep it fast.
- Use a **validation** when the value may be saved for now but must be right before a specific action, such as Submit.
- "Save Without Validating" and "Modify Without Saving or Validating" actions still run while a constraint is active.

## Rules
- An advanced condition returns a **Boolean**: `true` = fire (show the message or block the action). Do not return a message String from a condition.
- Do not use `throwerror` in rules: Oracle notes the message may not display. Return `true`/`false` and set the message in the rule.
- No `bmql` or `urldata` inside line loops, and avoid them in constraint and access rules. They run (AJAX) on every attribute change and slow the page; Oracle says to test rule performance early.
- Integer NULL is not blank: NULL is treated as `0`, blank as `""`. A constraint on `0` does not constrain blank.
- Currency attributes with default `0.0` are not constrained on a new transaction: add a validation rule for them.
- The time part of date attributes is ignored by commerce rules.
- Rules fire even when the attributes are not on the layout, and also for SOAP/REST calls.
