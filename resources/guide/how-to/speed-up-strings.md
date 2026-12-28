# Speed up text that grows

`x = x + "..."` in a loop copies the whole text each time. With many lines this gets slow. A `stringbuilder` does not.

![Quick fix that converts to a stringbuilder](../images/string-concat-fix.webp)

- **One place:** put the cursor on the warning, press `Ctrl+.` and choose the fix. For a selection, right-click and choose **BML > Convert to stringbuilder**.
- **The whole file:** right-click and choose **BML > Convert all string concatenations to stringbuilder**.

Before:

```bml
result = "";
for line in transactionLine {
	result = result + line._part_number + ",";
}
return result;
```

After:

```bml
resultSb = stringbuilder();
for line in transactionLine {
	sbappend(resultSb, line._part_number, ",");
}
return sbtostring(resultSb);
```

Validate and test the script afterwards. Counters such as `count = count + 1` are not touched.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
