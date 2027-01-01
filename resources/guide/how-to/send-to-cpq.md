# Save and deploy a script

1. [Validate](validate.md) the script.
2. Press `Ctrl+Alt+S`, or right-click in the script and choose **BML > Save to CPQ Server**. Test the script there.
3. Press `Ctrl+Alt+D`, or choose **BML > Deploy to CPQ Server**, and confirm.

## Before it is sent

| You see | Why | What to do |
| --- | --- | --- |
| **Validate First** or **Continue Anyway** | The script changed after it was validated, or failed | Choose **Validate First** |
| A message that somebody changed the script on CPQ | The version there is newer than the one you started from | [Decide what to keep](resolve-conflict.md) |
| A message that the check failed | CPQ did not answer the question what it has | Cancel and try again |
| The environment is read-only | Its mode stops every change of the site | See [Mode](../user-guide/environments.md#mode) |
| Production is blocked | Save and Deploy are off for production | See [Production](../user-guide/publishing.md#production) |

## After it is sent

- Save: the mark is purple, `MS`.
- Deploy: the mark is a green `✓`.
- When a BML unit test fails, CPQ does not deploy. The Output has the reason.

Sent the wrong thing? [Restore CPQ's Earlier Version](undo-changes.md#bring-back-what-cpq-had).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
