# Save and deploy to CPQ

There are two steps to get your code live, as in CPQ itself.

| Command | Keys | What CPQ does | Mark after it |
| --- | --- | --- | --- |
| **Save to CPQ Server** | `Ctrl+Alt+S` | Stores your version. Users do not notice it. | `MS`, purple |
| **Deploy to CPQ Server** | `Ctrl+Alt+D` | Stores it, runs its BML unit tests, and makes it live when they pass. | `✓`, green |

1. Press `Ctrl+Alt+S` and wait for the message.
2. Test your change in CPQ.
3. Press `Ctrl+Alt+D` and confirm.

## What protects you

- Just before sending, the extension checks whether somebody changed the script on CPQ. If so, nothing is sent and [you decide what to keep](../how-to/resolve-conflict.md).
- When the script is not validated, you are asked whether to validate first.
- Production is blocked until you [turn it on](../user-guide/publishing.md#production).
- The version that you replaced on CPQ [can be restored](../how-to/undo-changes.md) for 90 days.

You now know the daily work: open, change, validate, save, deploy. [Find Your Way Around](../find-your-way/window.md) shows the rest of the window, and the [How-to](../how-to/create-library.md) pages cover one task each.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
