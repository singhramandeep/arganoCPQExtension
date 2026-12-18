# Errors, input guards, previous values, user groups and steps
tags: validation error throwerror system error message user group permission step status approval reason getreasonstatus check guard null empty getoldvalue try catch exception handling

## Stop with an error: throwerror
```bml
if (_system_selected_document_number == "") {
	throwerror("Select at least one line.");
}
throwerror("Integration settings missing.", true);   // system error: the user sees a generic message, the text goes to the error log
```
- `throwerror(errorMessage [, isSystemError])` stops the script.
- Use it in **actions and libraries**. Oracle does **not** recommend it in configuration or commerce **rules**: the message may not show. Rules return Booleans and set the message in the rule (`30-commerce-rules-validation.md`).
- Use `isSystemError = true` for technical details (missing settings, integration faults) the user cannot fix.
- BML has no try/catch: validate inputs and check status codes instead.

## Guard inputs
```bml
if (isnull(customerId) or customerId == "") {
	return "";
}
amount = 0.0;
if (amountText <> "" and isnumber(amountText)) {
	amount = atof(amountText);
}
```
- `atoi`/`atof` throw on `""` or text; `atoi` also on a decimal point.
- NULL and blank differ: for Integer attributes NULL is treated as `0`, blank as `""`. Oracle discourages NULL as an attribute value.
- No guards for CPQ-guaranteed fields (quantity, `_document_number`, prices: `06-line-items.md`).

## Previous values: getoldvalue
`getoldvalue(variableName [, documentNumber])` returns the value before the change (default document 1), as text; `""` in the debugger or when not found.
```bml
result = stringbuilder();
oldCustomerId = getoldvalue("_transaction_customer_id");
if (oldCustomerId <> "" and oldCustomerId <> _transaction_customer_id) {
	sbappend(result, "1~priceListCode_t~|");                    // clear: pricing must be redone
}
for line in transactionLine {
	oldQty = getoldvalue("requestedQuantity_l", line._document_number);
	if (oldQty <> "" and oldQty <> string(line.requestedQuantity_l)) {
		sbappend(result, line._document_number, "~quantityChanged_l~true|");
	}
}
return sbtostring(result);
```

## Current user and step
```bml
groupList = split(_system_user_groups, "+");                   // groups are + separated
isSalesOps = findinarray(groupList, "salesOps") > -1;          // or util.containsExact(_system_user_groups, "salesOps", "+")
isDraft = _system_current_step_var == "start_step";
canEditPrices = isDraft or isSalesOps;
login = _system_user_login;
language = _system_current_user_language;
```
Never test group membership with `find()`: it also matches inside other group names.

## Approval reasons
`getreasonstatus("reasonVarName")` returns an Integer to compare with `BM_REASON_STATUS_APPROVED`, `BM_REASON_STATUS_PENDING`, `BM_REASON_STATUS_REJECTED`, `BM_REASON_STATUS_INACTIVE`, `BM_REASON_STATUS_INVALID`.
```bml
isDiscountApproved = getreasonstatus("discountApproval") == BM_REASON_STATUS_APPROVED;
```

## Action example: check before doing work
```bml
if (status_t == "SUBMITTED") {
	throwerror("This quote was already submitted and cannot be changed.");
}
orderUrl = "";
settingRecords = bmql("SELECT SettingValue FROM IntegrationSettings WHERE SettingName = 'orderUrl'");
for settingRecord in settingRecords {
	orderUrl = get(settingRecord, "SettingValue");
}
if (orderUrl == "") {
	throwerror("Order integration is not set up. Contact your administrator.", true);
}
```
