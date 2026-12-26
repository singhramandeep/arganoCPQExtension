# Supported Script types: Commerce
tags: script type rule group access rule hiding rule constraint rule validation rule filter rule transition rule forwarded groups default value modify auto update destination email notification integration condition action return type commerce process location

A **Script type** is what CPQ calls a script in its location: `Commerce Process : <process> : <Script type> : <name>`. It decides when the script runs, what it can read and what it must return. This list is the same for every site. Configuration has its own list: `38-supported-script-types-configuration.md`.

**Confirmed** means that Oracle's help or a working site shows it. **Not confirmed** means: do not guess. Read the text above the editor on the CPQ page of that script, which names the expected return value, or ask the user.

## Return values
| Rule group | Script type | Returns | State |
|---|---|---|---|
| Access Rule (called Hiding Rule before 24B) | Access Rule Condition | Boolean, `true` = the rule applies | Confirmed |
| | Access Rule Action | unknown | Not confirmed |
| Constraint Rule | Constraint Rule Condition | Boolean | Confirmed |
| | Constraint Rule Action | Dictionary of String Dictionaries with `BM_CM_RULES_*` keys | Confirmed |
| Validation Rule | Validation Rule Condition | Boolean, `true` = show the message | Confirmed |
| | Validation Rule Action | Dictionary of String Dictionaries with `BM_CM_RULES_*` keys | Confirmed |
| | Validations | unknown: the older validations on an action | Not confirmed |
| Filter Rule | Filter Rule Condition | Boolean | Confirmed |
| Transition Rule | Transition Rule Condition | Boolean | Confirmed |
| Forwarding Rule | Forwarded Group(s) | unknown | Not confirmed |
| Default Value | Default Value of Attribute | likely one value of the attribute's own type | Not confirmed |
| | Default Values For Multiple Attributes | likely an update string, see `04-setting-attributes.md` | Not confirmed |
| Modify | Modify Attribute Value | likely one value of the attribute's own type | Not confirmed |
| | Modify Multiple Attributes Before Formulas | likely an update string | Not confirmed |
| | Modify Multiple Attributes After Formulas | likely an update string | Not confirmed |
| Auto Update | Auto update values for multiple attributes before running formulas | likely an update string | Not confirmed |
| | Auto update values for multiple attributes after running formulas | likely an update string | Not confirmed |
| Action | Destination of Action | unknown | Not confirmed |
| Email | Sender of Email, Recipient(s) of Email, Bcc Recipient(s) of Email | likely text | Not confirmed |
| | Subject of Email, Body of Email | likely text | Not confirmed |
| | Sender of Notification Email, Recipient(s) of Notification Email | likely text | Not confirmed |
| Integration | Integration | unknown | Not confirmed |

The extension checks only the confirmed return values, as a warning, in the Open Workspace.

## What they can read
- The header, line and system attributes of their own commerce process, by variable name. Never those of another process.
- Commerce libraries of that process (`commerce.<name>`), Util libraries (`util.<name>`) and data tables (`bmql`).
- Rules in detail, with header against line rules: `30-commerce-rules-validation.md`.

## When they run
- **Access** and **Constraint** rules run each time an input changes: no `bmql` or `urldata` there when it can be avoided.
- **Validation** rules run when a linked action is clicked.
- **Filter** rules decide which lines the line item grid shows.
- **Transition** rules, **Forwarded Group(s)** and **Notification Email** belong to the steps of the workflow.
- **Before Formulas** and **After Formulas**: a value that a formula needs is set before; a value that needs the result of a formula is set after.

## Example: a condition
```bml
return customerTier_t == "GOLD" and totalDiscount_t > 20.0;
```

## Example: a Constraint Rule Action or Validation Rule Action
```bml
result = dict("dict<string>");
if (shipMethod_t == "AIR" and totalWeight_t > 100.0) {
	weightRule = dict("string");
	put(weightRule, BM_CM_RULES_OPERATOR, "Allow");
	put(weightRule, BM_CM_RULES_VALUES, "GROUND~SEA");
	put(weightRule, BM_CM_RULES_MESSAGE, "Orders above 100 kg go by ground or sea.");
	put(weightRule, BM_CM_RULES_LOCATION, "attribute");
	put(result, "shipMethod_t", weightRule);
}
return result;
```
