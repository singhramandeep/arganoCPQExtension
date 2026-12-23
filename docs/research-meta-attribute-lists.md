# Which `-meta.json` list does a commerce attribute belong in?

Researched 2026-12-24 from Oracle's public documentation only. No CPQ server was called and no customer file was read.

Confidence labels: **Confirmed** = an Oracle source says it. **Inferred** = follows from Oracle sources, but none says it directly. **Not found** = no public Oracle source answers it.

## Short answer

- Oracle does not publish a definition of `mainDocAttributes`, `subDocAttributes` or `systemAttributes`. It does document the matching sections of the BML editor: Main Document, Sub-Document and System Attributes. Those sections split by **where the variable comes from**. No source connects them to `usageType`.
- **The names in the REST attributes response are not always the names BML uses.** A main-document attribute whose own name starts with `_` can appear in BML with `_<main document variable name>` in front: `_customer_id` becomes `_transaction_customer_id`. This is the likely cause of the `_shipTo_t_company_name` rejection.

| Name in the script | List | Confidence |
|---|---|---|
| `line._parent_doc_number` | `subDocAttributes` | Confirmed for the editor section |
| `line._document_number` | `subDocAttributes` | Confirmed for the editor section |
| `_transaction_document_number` | `mainDocAttributes` | Confirmed for the editor section |
| `_transaction_customer_id` | `mainDocAttributes` | Confirmed for the editor section |
| `_transaction_shipTo_t_company_name` | `mainDocAttributes` | Inferred; this exact name was not found |
| `_shipTo_t_company_name` | None: it is the REST and data name, not the BML name | Inferred |
| `_system_*` | `systemAttributes` | Confirmed for the editor section |

"Confirmed for the editor section" means Oracle shows the attribute in that section. The step from section to JSON list rests on the matching names, and on Oracle's statement that the `-meta.json` files "represent BML Editor options" [1].

`resources/topics/03-meta-json.md` agrees with the sources on all of these names. The `usageType` rule in `resources/ai/bml.instructions.md` line 42 and `src/shared/meta-actions.ts` has no support in them.

## 1. How Oracle defines the lists

- **Not found:** the three JSON keys. They appear in none of these: the toolkit topics [1][2], the v19 `adminMeta/actions/validate` page [3], the roughly 580 topics in the current Administration Online Help contents, the 24 Oracle PDF guides searched, or web search. Nor does the error text "does not belong in".
- **Confirmed:** both the `.bml` and the `-meta.json` file must be sent when pushing BML [2]. The published `-meta.json` samples are unit tests and show only `name`, `variableName`, `description` and `libraryFunctions` [1].
- **Confirmed:** the Commerce library editor has "Main Document, Sub-Document and System Attributes sections", which a Util library does not have. The attribute picker has the tabs "System Variable Name", "Variable Name for (Transaction)" and "Variable Name for (Transaction Line)" [4]. The Redwood editor has System, Transaction and Transaction Line Attributes tabs [5].
- **Confirmed:** Oracle publishes a "Commerce System Attributes" table [6].
  - Nearly every name in it starts with `_system_`. The exceptions are `_auto_update_triggered_from` and `_mobile_device_enabled`.
  - None of the disputed names (`_document_number`, `_parent_doc_number`, `_shipTo_t_*`, `_transaction_*`) is in it.
  - It is not exhaustive: the page says further user attributes are also available.
- **Confirmed:** `GET /rest/v19/commerceProcessSetups/systemAttributes` returns system attributes with `variableName`, `label`, `type` and `description` [7]. It is separate from the document attributes endpoint and has no `usageType`.
- **Inferred:** the deciding question is which editor section offers the variable: the main document, the sub-document or the system variable list. A name prefix is only a hint:
  - `_transaction_currency_pref` starts with `_transaction` but is on the Transaction Line in the REST schema [8].
  - `_auto_update_triggered_from` is a system variable without the `_system_` prefix [6].

**Oracle uses "system attribute" in two senses.** It calls `_transactionLine_id` a "Commerce sub-document system attribute" [9], and `_config_attr_info` a "System Attribute" [10] although it belongs to the Config Attribute Set, a Transaction Line set [11][12]. In that sense it means "supplied by CPQ", not "listed under System Variable Name".

## 2. `_parent_doc_number` and `_document_number`

**`_parent_doc_number`: `subDocAttributes`.**

- **Confirmed:** Oracle's steps for the commerce library function `calculateDeltaAndRollUpPrice` say "Add the following sub-document attributes" and list `_document_number` and `_parent_doc_number`. The script reads `line._parent_doc_number` [13, PDF p. 31].
- **Confirmed:** Document Designer help labels it "(Sub-Document Attribute)" [14].
- **Confirmed for the standard process:** the v19 schema has it on Transaction Line and not on Transaction [8].

**`_document_number`: `subDocAttributes` when read as `line._document_number`.**

- **Confirmed:** listed under sub-document attributes in the same steps [13, PDF p. 31], and under "Variable Name for (Transaction Line)" in another guide [15, PDF p. 26].
- **Confirmed:** the attribute exists at **both** levels in the v19 schema [8].
- **Confirmed:** the BML name `_transaction_document_number` is selected from the "Variable Name for (Transaction)" tab [16]. **Inferred:** it is the header `_document_number` under its BML name.

## 3. `_shipTo_t_company_name` and `_transaction_shipTo_t_company_name`

- **Confirmed:** `_shipTo_t_company_name` is in the standard Ship To Attributes, a **Transaction** (header) attribute set [17][12]. In the v19 schema it is on Transaction and not on Transaction Line [8].
- **Confirmed:** administrators can add an Additional Address Set at transaction or line level [12]. A customised process could therefore have a similar name on the line.
- **Confirmed:** the naming rule, stated for `_transaction_customer_id`: "_transaction prefix is from the main document variable name" [13, PDF p. 70].
- **Confirmed:** Oracle documents the same pair for another address set. The attribute is `_customer_t_company_name` in the REST schema [8], and `_transaction_customer_t_company_name` under "Variable Name for (Transaction)" in an integration guide [18, PDF p. 17].

Other pairs in Oracle's documentation:

| Attribute name | Name in BML or a picker |
|---|---|
| `_customer_id` | `_transaction_customer_id` [19] |
| `_revenueCategory_t` | `_transaction_revenueCategory_t` [20][21] |
| `_s_skipSellerReview_t` | `_transaction_s_skipSellerReview_t` [20][22] |
| `_eSignatureAttributeSet_esig_status` | `_transaction_eSignatureAttributeSet_esig_status` [23][22] |

- **Inferred:** `_shipTo_t_company_name` and `_transaction_shipTo_t_company_name` are one header attribute under two names. BML and `mainDocAttributes` use the prefixed one.
- **Inferred:** this explains the rejection. `_shipTo_t_company_name` is on the right document level but has the wrong name for BML. Moving it to another list should not fix it. Both the script and the metadata need the prefixed name.
- **Not found:** the literal name `_transaction_shipTo_t_company_name` in any Oracle source.
- **Not ruled out:** the process may not have the Ship To set, or its main document may have a different variable name.

The prefix does not apply to every main-document attribute. `currency_t`, `paymentTerms_t` [13, PDF p. 96] and `bs_id` [24] are selected without it. Every prefixed example found has an attribute name that starts with `_`. Oracle does not state that as a rule.

## 4. `_transaction_customer_id` and `_transaction_document_number`

**`_transaction_customer_id`: `mainDocAttributes`.**

- **Confirmed:** listed under "Commerce Main Document Attributes", separately from "System Attribute: `_system_buyside_id`" [13, PDF p. 70].
- **Confirmed:** selected from the "Variable Name for (Transaction)" tab, while `_system_buyside_id` comes from the "System Variable Name" tab [13, PDF p. 96].
- **Confirmed:** `_customer_id` "is displayed as `_transaction_customer_id` in mapping UI" [19, PDF p. 39].

**`_transaction_document_number`: `mainDocAttributes`.**

- **Confirmed:** selected from the "Variable Name for (Transaction)" tab [16].

These examples are for action and rule functions, which use the attribute picker. The `calculateDeltaAndRollUpPrice` example in section 2 is a real commerce library function.

## 5. `usageType`

- **Confirmed:** in the schema it is only a lookup, an object with `lookupCode` and `displayValue`. The attributes endpoint pages list no allowed values and give no meaning [25][26].
- **Not found:** a full list of values. Oracle's samples show only these:

| `lookupCode` | `displayValue` | Shown on |
|---|---|---|
| `1` | General | attributes [27] |
| `14` | Additional Address | the header attribute `_customer_t_email` [26] |
| `0` | System | an **action**, `_update_line_items` [28] |

- **Not found:** any public definition of "System", or any Oracle sample of an *attribute* with that value. The repo's changelog reports that `_document_number` comes back as "System" at both levels. That is a project observation, not an Oracle source.
- **Inferred:** `usageType` describes what kind of attribute or action it is ("Additional Address" is also an attribute set type). "System" there probably means "supplied by CPQ", which is a different thing from the System Variable Name tab.
- **Confirmed:** the same sample returns the header attribute as `_customer_t_email`, with no `_transaction` prefix [26]. The endpoint's `variableName` is therefore not always the BML name.

## Contradictions with the repo

### `resources/topics/03-meta-json.md`

It agrees with the sources on every list asked about. Three points:

- "`_document_number` is line-only" is right for the BML name, but the attribute also exists on the header. In BML the header one is `_transaction_document_number`.
- It never explains the `_transaction` prefix, so nothing tells a reader that `_shipTo_t_company_name` from `attributes.json` must be written differently.
- `_standard_abo_enabled` and `_primary_charge_enabled` as `systemAttributes`: **not found** in any Oracle source searched. `_system_subscription_order_enabled` is confirmed [6].

### `resources/ai/bml.instructions.md` line 42

- "`usageType` is System, so `systemAttributes`" has no support in the sources. If `_parent_doc_number` comes back as "System", the rule puts it in the wrong list. That would explain the reported `_parent_doc_number` problem, but its `usageType` is not public.
- "Place non-System `transaction` attributes in `mainDocAttributes`" is right about the level. It leads to the REST name being copied, which gives the rejected `_shipTo_t_company_name` entry.

### `src/shared/meta-actions.ts`

From reading the code, not from running it:

- `knownCommerceAttributesFrom` puts every "System" attribute in the system set, except names in `LINE_ONLY_ATTRIBUTES`. That set holds only `_document_number`, so `_parent_doc_number` has no such protection.
- Names are matched exactly against `attributes.json`. If that file holds only REST names, a script that correctly reads `_transaction_customer_id` matches nothing, and the attribute is left out of the metadata without a message.
- A script that reads the bare name `_shipTo_t_company_name` does match, and it goes to `mainDocAttributes`. That is the entry the server rejected.

## What only a real environment can settle

Use a non-production site. Validate does not save.

| Open question | Smallest check |
|---|---|
| Is `_transaction_shipTo_t_company_name` accepted in `mainDocAttributes`? | Validate a throwaway library that returns `""` and lists only that name. Then swap in `_shipTo_t_company_name`; the original error should return. |
| Is `_parent_doc_number` accepted only in `subDocAttributes`? | Same library: list it in `subDocAttributes`, then in `systemAttributes`. |
| Do the two `_transaction_*` names pass in `mainDocAttributes` and fail in `systemAttributes`? | Same method, one name per run. |
| What `usageType` does `_parent_doc_number` have? | Look it up in `transactionLine` in a fetched `attributes.json`, and check that it is absent from `transaction`. |
| Which `usageType` values exist? | List the distinct values in a fetched `attributes.json`. That covers one site only. |
| What is the full system variable list? | One `GET /rest/v19/commerceProcessSetups/systemAttributes`. If it returns every name in the editor's System section, it is a better source for `systemAttributes` than `usageType`. |
| When exactly is the prefix added? | Compare the "Main Document Attributes" picker in the library editor with the `transaction` names in `attributes.json`. |

One check covers most rows: in the CPQ editor, create a throwaway commerce library, add these attributes from the sections where they appear, download it, and read the generated `-meta.json`. Unlike validate, this saves a library on the site.

## Sources

All are Oracle sources. `help.bigmachines.com` and `help-cxsales.oraclecloud.com` host Oracle's CPQ Administration Online Help. PDF page numbers count from the first page of the file. Some guides are for older releases (19B, 21B).

1. BML Unit Tests: https://help.bigmachines.com/cpq/Content/DeveloperToolkit/BMLT.htm
2. Using the Developer Toolkit CLI: https://help.bigmachines.com/cpq/Content/DeveloperToolkit/useDevToolkit.htm
3. Developer Toolkit Validate: https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-adminmeta-actions-validate-post.html
4. Library Functions: https://help.bigmachines.com/cpq/Content/BML/Library_Functions.htm
5. Commerce Library Functions (Redwood): https://help.bigmachines.com/cpq/Content/Quotes/LibraryFunctions.htm
6. Commerce System Attributes: https://help.bigmachines.com/cpq/Content/Commerce_Process/Attributes/SystemAttributes.htm
7. Get System Attributes: https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-commerceprocesssetups-systemattributes-get.html
8. Get Transactions (Transaction and Transaction Line schemas): https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-commercedocumentsoraclecpqotransaction-get.html
9. New Transaction Line ID System Attribute (24A): https://docs.oracle.com/en/cloud/saas/readiness/sales/24a/scpq-24a/24A-cpq-wn-f31618.htm
10. Other Functions (`getconfigattrvalue`): https://help.bigmachines.com/cpq/Content/BML/FunctionsScripts/Others.htm
11. Configuration Attribute Set: https://help.bigmachines.com/cpq/Content/Quotes/Attributes/AttributeSets/configAttributeSet.htm
12. Attribute Sets: https://help.bigmachines.com/cpq/Content/Quotes/Attributes/AttributeSets/AttributeSets.htm
13. ABO Implementation Guide, 19B and later: https://help-cxsales.oraclecloud.com/cpq/Content/resources/pdf/Guides/ABO_Implementation_Guide_19B.pdf
14. Document Designer Custom XSL: https://help.bigmachines.com/cpq/Content/DocumentDesigner/Document_Designer_Custom_XSL.htm
15. CPQ-EBS Order Management guide: https://help-cxsales.oraclecloud.com/cpq/Content/resources/pdf/Guides/CPQ-EBS_OM_Integration_Implmentation_Guide.pdf
16. Transaction arrays: https://help.bigmachines.com/cpq/Content/Quotes/Attributes/ArraySets/Arrays.htm
17. Address Attribute Sets: https://help.bigmachines.com/cpq/Content/Quotes/Attributes/AttributeSets/addressAttributeSets.htm
18. CPQ-EBS Customer Data Management guide: https://help-cxsales.oraclecloud.com/cpq/Content/resources/pdf/Guides/CPQ-EBS_CDM_Integration_Implementation_Guide.pdf
19. Integrating Oracle Sales with Oracle CPQ: https://docs.oracle.com/en/cloud/saas/configure-price-quote/faicp/integrating-oracle-sales-with-oracle-cpq.pdf
20. Standard Process Transaction Attributes: https://help.bigmachines.com/cpq/Content/Commerce_Process/Attributes/TransactionAttributes.htm
21. Commerce Integration Attribute Mapping: https://help.bigmachines.com/cpq/Content/Integrating_With_BigMachines/CommerceIntegrations/AttributeMapping.htm
22. Commerce Self-Service Portal guide: https://help.bigmachines.com/cpq/Content/Integrating_With_BigMachines/Integration_Guides/CommerceCloudSelfPortal.htm
23. eSignature Attribute Set: https://help.bigmachines.com/cpq/Content/Quotes/Attributes/AttributeSets/eSigSetAttribute.htm
24. Approval Notifications: https://help.bigmachines.com/cpq/Content/Approval_Sequences/ApprovalNotifications.htm
25. Get Attributes Metadata: https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-commerceprocesses-processvarname-documents-docvarname-attributes-get.html
26. Get Attribute Metadata: https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-commerceprocesses-processvarname-documents-docvarname-attributes-attributevarname-get.html
27. Get Array Set Attribute Metadata: https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-commerceprocesses-processvarname-documents-docvarname-arraysets-arraysetvarname-attributes-attributevarname-get.html
28. Get Action Metadata: https://docs.oracle.com/en/cloud/saas/configure-price-quote/cxcpq/op-rest-v19-commerceprocesses-processvarname-documents-docvarname-actiondefs-actionvarname-get.html
