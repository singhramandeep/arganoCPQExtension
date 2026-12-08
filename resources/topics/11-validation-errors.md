# Validation, errors, user groups and steps
tags: validation error throwerror system error message user group permission step status approval reason check guard null empty getoldvalue

## Stop with an error
```bml
if (_system_selected_document_number == "") {
    throwerror("Select at least one line.");
}
throwerror("Integration settings missing.", true);   // system error: user sees a generic message, text goes to the error log
```
- `throwerror(errorMessage [, isSystemError])` stops the script.
- **Oracle does not recommend `throwerror` in Configuration or Commerce rules**: when the rule runs from the quote screens, the message does not always display. Use it in actions and libraries. In a commerce **validation rule**, the advanced condition returns a Boolean (`true` = the problem exists) and the message is set in the rule, as static text or a BML message function that returns a String. See "Commerce rules: validation, constraint and access rules".

## Guard inputs
```bml
if (isnull(customerId) or customerId == "") {
    return "";
}
if (amountStr <> "" and isnumber(amountStr)) {
    amount = atof(amountStr);
}
```
- `atoi`/`atof` throw on `""` or non-numeric text, and `atoi` also throws on a decimal point: check with `isnumber()` first.
- NULL and blank are different: for Integer attributes NULL is treated as `0` and blank as `""`. Oracle strongly discourages using NULL as an attribute value.

## Previous values
`getoldvalue(variableName [, documentNumber])` returns an attribute's value before the change (default document 1); `""` in the debugger or when not found:
```bml
oldAddress = getoldvalue("_quote_bill_to_address");
oldNet = getoldvalue("_price_net_price", line._document_number);
```

## Current user and step
```bml
groups = _system_user_groups;            // user's groups, separated by "+"
isAdmin = util.containsExact(groups, "admin", "+");
step = _system_current_step_var;         // workflow step variable name
if (step == "pending_process") {
    // …
}
login = _system_user_login;
lang = _system_current_user_language;
```
`util.containsExact(list, value, delimiter)` is a team util that checks a delimited list for an exact match. Do not use `find()` for this: it also matches parts of other values.

## Approval reasons
`getreasonstatus("reasonVarName")` returns an Integer to compare with `BM_REASON_STATUS_APPROVED`, `_PENDING`, `_REJECTED`, `_INACTIVE`, `_INVALID`.

## Worked examples

### 1. Message function: collect every problem into one message
Use this as the **BML message function** of a validation rule, so the user sees every problem at once. The rule's condition decides *whether* it fires (e.g. `return commerce.submitChecks() <> "";` or a Boolean check); this function decides *what* it says.
```bml
messageList = string[];
if (_transaction_customer_id == "") {
	append(messageList, "Select a customer.");
}
if (requestedDeliveryDate_t == "") {
	append(messageList, "Enter a requested delivery date.");
}
for line in transactionLine {
	if (line._parent_doc_number == "" and line.requestedQuantity_l <= 0) {
		append(messageList, "Line " + string(line._group_sequence_number) + ": quantity must be more than 0.");
	}
}
if (isempty(messageList)) {
	return "";
}
return join(messageList, " ");
```

### 2. Discount limit by user group
A library that returns the problem text (`""` = no problem). The rule's advanced condition is `return commerce.discountLimitMessage() <> "";` and its message function is `return commerce.discountLimitMessage();`.
```bml
MAX_DISCOUNT_STANDARD = 15.0;
isManager = util.containsExact(_system_user_groups, "salesManager", "+");
if (isManager) {
	return "";
}
messageSb = stringbuilder();
for line in transactionLine {
	if (line.discountPercent_l > MAX_DISCOUNT_STANDARD) {
		sbappend(messageSb, "Line ", string(line._group_sequence_number), ": discount above ", string(MAX_DISCOUNT_STANDARD), "% needs a sales manager. ");
	}
}
return sbtostring(messageSb);
```

### 3. Action: stop with an error before doing work
In actions and libraries (not rules), `throwerror` stops the script and shows the message.
```bml
if (status_t == "SUBMITTED") {
	throwerror("This quote was already submitted and cannot be changed.");
}
settingsRecords = bmql("SELECT SettingValue FROM IntegrationSettings WHERE SettingName = 'orderUrl'");
orderUrl = "";
for settingRecord in settingsRecords {
	orderUrl = get(settingRecord, "SettingValue");
}
if (orderUrl == "") {
	throwerror("Order integration is not set up. Contact your administrator.", true);   // details go to the error log
}
```

### 4. React only when a value changed
```bml
oldCustomerId = getoldvalue("_transaction_customer_id");
result = stringbuilder();
if (oldCustomerId <> "" and oldCustomerId <> _transaction_customer_id) {
	sbappend(result, "1~priceListCode_t~|");                // clear: pricing must be redone
	sbappend(result, "1~statusMessage_t~Customer changed: prices will be recalculated.|");
}
for line in transactionLine {
	oldQty = getoldvalue("requestedQuantity_l", line._document_number);
	if (oldQty <> "" and oldQty <> string(line.requestedQuantity_l)) {
		sbappend(result, line._document_number, "~quantityChanged_l~true|");
	}
}
return sbtostring(result);
```

### 5. Workflow step and approval checks
Advanced condition of a validation rule linked to the Submit action (`true` = block, with the rule's message "Discount approval is still pending."):
```bml
isEditableStep = findinarray(string[]{"start_step", "pending_process"}, _system_current_step_var) > -1;
discountStatus = getreasonstatus("discountApproval");
isDiscountApproved = discountStatus == BM_REASON_STATUS_APPROVED;
return not(isEditableStep) and not(isDiscountApproved);
```
