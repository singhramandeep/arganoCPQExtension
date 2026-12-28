# Undo or restore a script

| You want | Use |
| --- | --- |
| To undo the last typing | `Ctrl+Z` |
| To see what you changed | **Compare with Last Fetched** |
| To drop all your changes in a script | **Revert to Last Fetched** |
| To drop your changes in many scripts | **Revert All Changes...** |
| Your version back after a revert, delete or Use CPQ's | **Restore My Version** |
| The code that CPQ had before you saved | **Restore CPQ's Earlier Version** |

Right-click the script in the CPQ Explorer to find them, or use the **Versions** tab of the [Script panel](../find-your-way/metadata-panel.md#versions). **Revert All Changes...** is on an environment or a group of libraries.

## Drop your changes

1. Right-click the script and choose **Compare with Last Fetched** to see what you will lose.
2. Choose **Revert to Last Fetched** and confirm.

This does not call CPQ: it is the version of your last download.

## Bring back your own version

1. Right-click the script and choose **Restore My Version**. The **Versions** tab opens.
2. Find the row **Your version** with the right date and select **Preview** to see what changed since then.
3. Select **Restore** and confirm.

For a script that you deleted, close the open scripts and run **BML: Restore My Version**. Then you choose the version from a list.

Your versions are kept for 30 days. The version that you have now is stored too.

## Bring back what CPQ had

A save or deploy from this computer stores what it replaced on CPQ, for 90 days.

1. Right-click the script and choose **Restore CPQ's Earlier Version**. The **Versions** tab opens.
2. Select **Preview** on a row **CPQ before your Save**, then **Restore**. The earlier code is now in your file.
3. Check it, and [save it to CPQ](send-to-cpq.md). CPQ changes only then.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
