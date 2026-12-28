# Review tab

The **Review** tab of the [Script panel](metadata-panel.md) shows what an AI model found in a script. Start a review with **Review** in the bottom bar, with `Ctrl+Alt+R`, or in the tab itself.

![Review of a script in the Review tab](../images/script-review.webp)

| Part | What it shows |
| --- | --- |
| **Buttons** | **Apply rewrite**, **Show diff**, **Review again** and **Copy as Markdown** |
| **Compile check** | Whether CPQ accepts the rewrite |
| **Summary** | What the script does and how good it is |
| **Issues** | High, medium and low, each with its line, effect and fix |
| **Rewritten script** | A better version with the same logic, and why it is better |
| **What is good** | What to keep |

The issues appear first. The rewrite follows after a while, and you can cancel it. A dot on the tab and a message with **Show** tell you when each is ready while you look at something else.

Each script keeps its own review. When you go to another script, the tab shows the review of that one.

A model can be wrong. **Apply rewrite** changes only the text in the editor and saves nothing, so read the difference and validate it. It is off for a script that you can only read, and when the script changed since the review.

See [Review a script with AI](../how-to/review-script.md).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
