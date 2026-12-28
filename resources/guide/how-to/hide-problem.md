# Hide a problem you accept

Hide as little as possible: one line rather than a file.

## On one line

1. Put the cursor on the problem and press `Ctrl+.`.
2. Choose **Ignore this warning (rule) on this line**.

This adds `//bml-ignore <rule>` at the end of the line. The next line is still checked.

![A warning hidden on one line](../images/bml-ignore.webp)

## In a whole file or folder

For code that is not yours to fix, such as code of a vendor, right-click the file or folder and choose **BML > Leave Out of Checks**. Only syntax errors still show. **Include in Checks** undoes it.

## One rule everywhere

Put a file `.bmlrules.json` in the folder:

```json
{ "rules": { "print-statement": "off", "unused-variable": "warning" } }
```

It works for that folder and everything below it.

## See everything that is hidden

Run **BML: Show Skipped Checks** before a release. [Leaving out checks](../user-guide/leaving-out-checks.md) has all the details.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
