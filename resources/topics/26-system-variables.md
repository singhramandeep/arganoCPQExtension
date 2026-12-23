# System attributes, constants and standard attributes
tags: system attribute system variable _system_ buyside id company name user groups step selected document number process site url date constant BM_ standard attribute transaction customer ship to bill to sold to tax charge

## System attributes (read-only; list them in `systemAttributes`)
The full list for an environment, with descriptions, is in `<customer>/<environment>/metadata/system-attributes.md`. Common ones:

| Attribute | Meaning |
|---|---|
| `_system_buyside_id` | current transaction id (also called bsId) |
| `_system_company_name` | site name (host prefix of the CPQ URL); use it to pick per-environment settings |
| `_system_supplier_company_name` | supplier company name |
| `_system_selected_document_number` | selected lines' document numbers, `~` separated |
| `_system_current_document_number` | the line being evaluated in a sub-document rule |
| `_system_current_step_var` | current workflow step variable name |
| `_system_user_groups` | current user's groups, `+` separated |
| `_system_user_login`, `_system_user_name`, `_system_user_first_name`, `_system_user_email` | current user |
| `_system_current_user_language`, `_system_user_time_zone` | user's language and time zone |
| `_system_date` | current date as text |
| `_system_process_name`, `_system_site_url` | process name, site URL |

## CPQ constants
| Constant | Meaning |
|---|---|
| `BM_UNCHANGED_STR`, `BM_UNCHANGED_NUM`, `BM_UNCHANGED_DATE` | "leave the value unchanged" for String, number, Date |
| `BM_CM_RULES_OPERATOR`, `_VALUES`, `_MESSAGE`, `_LOCATION` | rule action dictionary keys (`30-commerce-rules-validation.md`) |
| `BM_REASON_STATUS_APPROVED`, `_PENDING`, `_REJECTED`, `_INACTIVE`, `_INVALID` | approval reason statuses (`24-validation-errors.md`) |
| `BM_CONFIGURATION_KEY`, `BM_PRIOR_CONFIGURATION_KEY` | current / prior configuration context |
| `BM_DEFAULT_SOURCE_IDENTIFIER` | commerce process or external application identifier |

## Standard header attributes
Read directly by variable name; never use placeholders. Except for `_system_buyside_id`, these are **not** system attributes: list them in `mainDocAttributes`. The `_transaction` prefix is the main document's variable name; `attributes.json` leaves it out (`_shipTo_t_city` there is `_transaction_shipTo_t_city` in BML).

| Business term | Variable |
|---|---|
| Transaction / Buyside ID | `_system_buyside_id` |
| Quote number | `_transaction_document_number` |
| Customer ID | `_transaction_customer_id` |
| Transaction total | `_transaction_transaction_total` |
| Customer name, address | `_transaction_customer_t_company_name`, `_transaction_customer_t_address` |
| Ship-to | `_transaction_shipTo_t_*` (`_company_name`, `_address`, `_address_2`, `_city`, `_state`, `_zip`, `_country`) |
| Bill-to, sold-to | `_transaction_s_billTo_t_*`, `_transaction_soldTo_t_*` |
| Tax | `_transaction_tax_taxAmount_t` |
| Price freeze flag | `_transaction_freezePrice` |

## Common (site-defined) attributes
Many processes have common header (`_t`) and line (`_l`) attributes, such as a header net price or a line extended list price, whose names are configured per environment.
- Look them up in `<customer>/<environment>/metadata/<process>/common-variables.md` and `attributes.json` by label and description.
- If the name is not there, ask the user; never invent a name or write a placeholder.
- Header price and total fields are never negative; guard against 0 only when dividing.

## Standard line attributes
See `06-line-items.md`. Pricing engine line fields: `_chargeSet` and `_chargeSet_unitPrice`, `_chargeSet_netPrice`, `_chargeSet_discountType`, `_chargeSet_discountValue`, `_chargeSet_discountAmount`, `_chargeSet_priceType`, `_chargeSet_pricePeriod`, `_chargeSet_netAmount`. Tax: `_tax_totalPrice_l`, `_tax_totalAmount_l`, `_tax_taxPrice_l`, `_tax_totalPriceMinusTax_l`.

## Related
- Environment-independent CPQ URLs from `_system_company_name`: `17-cpq-rest-api.md`.
- Session and site-wide storage (`usersessionset`, `globaldictset`): `28-session-and-global-storage.md`.
