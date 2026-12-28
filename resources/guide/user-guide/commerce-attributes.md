# Commerce attributes

Steps 3 to 5 of the [setup steps](setup-steps.md) get them. They are under **Commerce Attributes** in the CPQ Explorer: **System**, then each process with its header and line attributes.

## In the CPQ Explorer

- The button **Toggle Commerce Attributes Sort** on the row sorts by name or by date modified.
- Right-click an attribute and choose **Copy Variable Name** to copy the name that works in BML, with its prefix where it needs one.
- A click on the group of a process opens the [Attributes panel](../find-your-way/attributes-panel.md).

## Names in BML

An attribute can have another name in BML than in the admin pages. A header name that starts with `_` gets the name of the main document in front: `_shipTo_t_company_name` becomes `_transaction_shipTo_t_company_name`. In a return string you write the name without it.

Suggestions and **Copy Variable Name** always give the right one.

## Your notes

The Attributes panel saves your descriptions, order and WRONG marks in `attribute-notes.json`. Fetching the attributes again does not change them. The order is:

1. The key attributes, then the ones that your scripts use most.
2. Your own order, as soon as you move a row.

Your notes also go in `common-variables.md`, which AI assistants read to choose the right attribute.

## In a hover box

- **Required** shows only when the attribute is required.
- **Menu options** shows 10 at most. **and N more** opens the full list.
- **Show in Attributes panel** opens the panel with this attribute.
- **Used by** lists the scripts. With [All Code](all-code.md), rules count too.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
