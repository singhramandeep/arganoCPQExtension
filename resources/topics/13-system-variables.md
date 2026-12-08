# Standard system variables and attributes
tags: system variable _system_ buyside id company name user groups step selected document number process site url date standard attribute transaction customer ship to bill to tax charge

## System variables (read-only)
| Variable | Meaning |
|---|---|
| `_system_buyside_id` | current transaction id |
| `_system_company_name` | site name (host prefix of the CPQ URL) |
| `_system_supplier_company_name` | supplier company name |
| `_system_selected_document_number` | selected line document numbers, `~` separated |
| `_system_current_step_var` | current workflow step variable name |
| `_system_user_groups` | current user's groups, `+` separated |
| `_system_user_login` | current user's login |
| `_system_current_user_language` | user's language |
| `_system_user_time_zone` | user's time zone |
| `_system_date` | current date |
| `_system_process_name`, `_system_site_url` | process name and site URL |

## CPQ constants (Oracle reference)
| Constant | Meaning |
|---|---|
| `BM_UNCHANGED_STR`, `BM_UNCHANGED_NUM`, `BM_UNCHANGED_DATE` | "leave value unchanged" for String, number and Date |
| `BM_CM_RULES_OPERATOR`, `_VALUES`, `_MESSAGE`, `_LOCATION` | configuration rule dictionary keys |
| `BM_REASON_STATUS_APPROVED`, `_PENDING`, `_REJECTED`, `_INACTIVE`, `_INVALID` | approval reason statuses from `getreasonstatus()` |
| `BM_CONFIGURATION_KEY`, `BM_PRIOR_CONFIGURATION_KEY` | current / prior configuration context |
| `BM_DEFAULT_SOURCE_IDENTIFIER` | commerce process or external application identifier |

## Session and global storage
- `usersessionset(key, value)`, `usersessionget(key [, valueType])`, `usersessionremove(key)`: values kept for the user's session.
- `globaldictset(key, value [, minTimeToLive])`, `globaldictget(key [, updateTimeToLive])`, `globaldictremove(key)`: site-wide String cache.

## Standard transaction (header) attributes
Read these directly by variable name in commerce scripts — never use placeholder strings for them:

| Business term | Standard BML variable |
|---|---|
| Transaction / Buyside ID (`bsId`) | `_system_buyside_id` |
| Transaction / Quote number | `_transaction_document_number` |
| Customer ID | `_transaction_customer_id` |
| Transaction total | `_transaction_transaction_total` |

Additional standard header attributes:
`_transaction_customer_t_company_name`, `_transaction_customer_t_address`,
ship-to `_transaction_shipTo_t_*` / `_shipTo_t_*` (`_address`, `_address_2`, `_city`, `_state`, `_zip`, `_country`, `_company_name`),
bill-to `_transaction_s_billTo_t_*` / `_s_billTo_t_*`, sold-to `_transaction_soldTo_t_*`,
tax `_transaction_tax_taxAmount_t`.

## Common attributes (header `_t`, line `_l`)
Many commerce processes also have common header (`_t`) and line (`_l`) attributes (for example header net price or line extended list price) that are **not** system variables — their exact variable names are configured per commerce environment.
- Read header attributes directly by name and line attributes as `line.<name>`.
- Header price and total fields are **never negative (`>= 0`)** — do not add `< 0` checks for them (only guard against `0` when dividing).
- If an exact `_t` / `_l` variable name is not confirmed in the workspace or prompt, ask the user rather than inventing a name or writing a `REPLACE_WITH_...` placeholder.
- **TODO:** replace this note with the verified common header (`_t`) and line (`_l`) variable names once identified from a real commerce environment.

## Standard line attributes
See "Looping over line items". Line quantity: `requestedQuantity_l` is the standard quantity attribute. Pricing engine line fields include `_chargeSet` and `_chargeSet_unitPrice`, `_chargeSet_netPrice`, `_chargeSet_discountType`, `_chargeSet_discountValue`, `_chargeSet_discountAmount`, `_chargeSet_priceType`, `_chargeSet_pricePeriod`, `_chargeSet_netAmount`; tax fields `_tax_totalPrice_l`, `_tax_totalAmount_l`, `_tax_taxPrice_l`, `_tax_totalPriceMinusTax_l`.

## Worked examples

### 1. Build environment-independent URLs and links
```bml
CPQ_REST_VERSION = "v19";
restBase = "https://" + lower(_system_company_name) + ".bigmachines.com/rest/" + CPQ_REST_VERSION + "/";
quoteUrl = restBase + "commerceDocumentsOraclecpqoTransaction/" + _system_buyside_id;
```
The same script then works on dev, test and production without changes.

### 2. Behave differently by step and user
```bml
isSalesOps = util.containsExact(_system_user_groups, "salesOps", "+");   // groups are + separated
isDraft = _system_current_step_var == "start_step";
canEditPrices = isDraft or isSalesOps;
```

### 3. Cache a lookup for the user's session
Avoid repeating the same expensive lookup on every save:
```bml
regionKey = "region_" + _transaction_customer_id;
region = usersessionget(regionKey);
if (isnull(region) or region == "") {
	region = "";
	customerId = _transaction_customer_id;                  // bind a plain variable
	regionRecords = bmql("SELECT Region FROM CustomerRegions WHERE CustomerId = $customerId");
	for regionRecord in regionRecords {
		region = get(regionRecord, "Region");
	}
	usersessionset(regionKey, region);
}
```

### 4. Site-wide flag in the global dictionary
```bml
// Turn remote debug on for everyone (from an admin action)
dummy = globaldictset("pricingDebug", "Y");
// Read it in any script
isDebug = globaldictget("pricingDebug") == "Y";
```
The global dictionary is shared by every user: store only small, non-sensitive Strings.

### 5. Copy the ship-to address to a text summary
```bml
addressSb = stringbuilder();
sbappend(addressSb, _transaction_shipTo_t_company_name, ", ", _transaction_shipTo_t_address, ", ");
sbappend(addressSb, _transaction_shipTo_t_city, " ", _transaction_shipTo_t_state, " ", _transaction_shipTo_t_zip);
result = stringbuilder();
sbappend(result, "1~shipToSummary_t~", sbtostring(addressSb), "|");
return sbtostring(result);
```
