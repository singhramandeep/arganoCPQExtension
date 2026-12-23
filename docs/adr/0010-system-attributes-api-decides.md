# The system attributes API alone decides what is a System attribute

`-meta.json` sorts attributes into Header, Line and System lists, and the CPQ server rejects an entry in the wrong one. Until 0.1.89 the extension treated every attribute with `usageType: "System"` in `attributes.json` as a **System attribute**. That is wrong: CPQ also marks ordinary header and line attributes that way, such as the ship-to address and `_parent_doc_number`.

An attribute is now a System attribute only when `GET /rest/v19/commerceProcessSetups/systemAttributes` returns it, or its name starts with `_system_`. The list belongs to the environment, not to a commerce process, so it is saved once in `metadata/system-attributes.json`, with `system-attributes.md` for people and AI assistants.

We considered keeping `usageType` as a fallback while the list is not fetched. We rejected it, because it gives the same wrong answers without saying so. Fetching the list is a mandatory setup step instead, and until it has run the extension leaves unclear attributes where they are.

The same metadata also uses BML names, not REST names: a header attribute whose REST name starts with `_` gets the main document's variable name in front (`_shipTo_t_company_name` is `_transaction_shipTo_t_company_name`). Sources are in `docs/research-meta-attribute-lists.md`.
