# Conflicts and versions

[Resolve a conflict](../how-to/resolve-conflict.md) and [Undo or restore](../how-to/undo-changes.md) show what to do. This page explains how it works.

## Three versions

For each script the extension compares:

1. your file;
2. the version you **last fetched** from CPQ;
3. the version that CPQ has now.

| You changed it | CPQ changed it | A download does |
| --- | --- | --- |
| No | No | Nothing |
| No | Yes | Updates your file |
| Yes | No | Keeps your file |
| Yes | Yes, in the same way | Nothing: both are the same |
| Yes | Yes, in another way | Makes a conflict |

A script that was deleted on CPQ stays on your computer until you choose **Keep Mine** or **Delete**. A new library with the name of one that exists on CPQ also waits for your decision.

Blank space at the end of a script does not count as a change.

## While a script waits

It cannot be saved or deployed, also after a restart. The CPQ Explorer marks it. When CPQ gets yet another change while you decide, you are told and the script keeps waiting.

## Stored versions

| Command | What is stored | How long |
| --- | --- | --- |
| **Revert to Last Fetched** | The version you last fetched | Until the next one |
| **Restore My Version** | Your file before a revert, delete, restore or Use CPQ's | 30 days |
| **Restore CPQ's Earlier Version** | What a save or deploy from this computer replaced on CPQ | 90 days |

The **Versions** tab of the [Script panel](../find-your-way/metadata-panel.md#versions) shows them all. They are in the storage of VS Code on this computer. They are not in your folder and do not move to another computer. A script that was never fetched has no last fetched version.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
