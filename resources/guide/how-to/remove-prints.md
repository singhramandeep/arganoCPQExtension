# Remove debug prints

A `print` in live code makes the script slower and fills the log.

## Switch them off

Keep the prints for next time, behind a switch:

```bml
DEBUG_PRINT = false;
if (DEBUG_PRINT) {
	print "total: " + string(total);
}
```

With `false`, the extension does not report them. Set it to `true` to see them in the Function Editor of CPQ, and back before you deploy.

## Turn them into comments

- One: put the cursor on it, press `Ctrl+.` and choose the fix.

  ![Quick fix for a print](../images/print-quick-fix.webp)

- All in one file: right-click it and choose **BML > Comment All print Statements**.
- All in the workspace: run **BML: Comment All print Statements** and choose the workspace.

The files open with the change but are not saved, so you can check them.

**Comment Out Unused Variables** in the same menu does this for variables that are never used.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
