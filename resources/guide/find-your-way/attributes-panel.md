# Attributes panel

A table with all attributes of a commerce process, or the system attributes. To open it, click **Commerce Attributes** in the CPQ Explorer, or right-click it and choose **Open Attributes Panel**.

![Attributes panel](../images/attributes-panel.webp)

## What you can do

- **Search** by label or variable name.
- Write a **User Description**: what the attribute means for this customer. It shows in hover boxes and helps AI assistants to choose the right attribute.
- Change the order with **To top**, **Up** and **Down**. Suggestions use the same order.
- Tick **WRONG** for an attribute that nobody should use. It is no longer suggested, and a script that uses it gets a warning.
- **Copy from another environment** fills in what you have not decided here: empty descriptions, **WRONG** marks, and the order when you did not change it. It never replaces your own notes.

Every change is saved at once, in `attribute-notes.json` of the process.

The attributes come from steps 3 to 5 of the [setup steps](../user-guide/setup-steps.md). [Commerce attributes](../user-guide/commerce-attributes.md) has the details.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
