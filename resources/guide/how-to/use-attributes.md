# Use commerce attributes

You need steps 3 to 5 of the [setup steps](../getting-started/run-setup-steps.md) for this.

## Find the right name

- Type a part of the name in a Commerce library. The list shows matching attributes with their type and label.

  ![Suggestion of an attribute](../images/attribute-completion.webp)

- Or press `Ctrl+T` and type a part of the name.
- Or open the [Attributes panel](../find-your-way/attributes-panel.md) and search by label.

## Check what it is

Hover the attribute. You see its label, type, description, menu options and which scripts use it.

![Hover on an attribute](../images/attribute-hover.webp)

## Add it to the metadata

CPQ gives a script only the attributes that its metadata lists. An attribute that is not listed has a yellow squiggle.

1. Put the cursor on it and press `Ctrl+.`.
2. Choose **Add to mainDocAttributes** (header) or **Add to subDocAttributes** (line).

   ![Quick fix that adds an attribute to the metadata](../images/attribute-quick-fix.webp)

The link in the hover box does the same.

## In a Util library

A Util library cannot read attributes of the quote. Give it the value as a parameter.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
