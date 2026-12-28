# Resolve a conflict with CPQ

A **conflict** means that a script changed on your computer and on CPQ since you last fetched it. The extension finds it when you download, or just before you save or deploy. Until you decide, that script cannot be saved or deployed. Nobody's work is lost by accident.

## Decide

1. Right-click the script or the environment in the CPQ Explorer and choose **Resolve Conflicts with CPQ**.
2. A comparison opens: CPQ's version on the left, yours on the right.

   ![Comparison of both versions](../images/conflict.webp)

3. Choose:

   | Choice | What happens |
   | --- | --- |
   | **Keep Mine** | Your file stays. Your next save replaces the other change on CPQ. |
   | **Use CPQ's** | Your file becomes the version of CPQ. Yours can be [restored](undo-changes.md) for 30 days. |

Closing the question changes nothing. The script keeps waiting.

## Keep both changes

1. In the comparison, copy what you need from the left to the right side. The arrows between the sides do this for one change at a time.
2. Choose **Keep Mine**.
3. Validate, save and test the script, because now it has the work of two people.

## The script was deleted on CPQ

The choices are **Keep Mine** and **Delete**. After **Keep Mine**, a save makes the script on CPQ again.

[Conflicts and versions](../user-guide/conflicts-and-versions.md) explains how the extension compares.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
