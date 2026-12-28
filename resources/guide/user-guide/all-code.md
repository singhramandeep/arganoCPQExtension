# All Code

**This feature is a work in progress (WIP).**

All Code has every script of a site, to read and search: libraries, actions, rules and configuration. The optional **Step 2: Get All Code** gets it. It works for production too, because it only reads.

![All Code in the CPQ Explorer](../images/all-code.webp)

## How it is arranged

- **Commerce**: each process with its libraries, and a folder for each group of rules.
- **Configuration**: rules by product family, product line or model.
- **BML Utility**: the Util libraries.

A rule has a scales icon. When its scripts are of more than one type, each type has a folder, with the condition first. Several scripts of one type are called by what they return, with **Script 1**, **Script 2** in grey. CPQ sends only the name of a rule, so two rules with the same name, type and product share a folder.

A type that the extension does not know has a warning sign.

## What you can do

- Click a script to read it. It has a lock on its tab, and its details are on the right.
- **Edit in Open Workspace** makes a [copy to change](open-workspace.md).
- **Open Downloaded Library** opens the version you can deploy, for a script marked **in Util Libraries** or **in Commerce**.
- [Search](bml-search.md), [compare](../how-to/compare-scripts.md) and [export](../how-to/export-zip.md) work on it.

**Validate**, **Save** and **Deploy** do not. Nothing is reported in these files.

## What is missing

- Scripts of processes that you did not tick are on disk but not shown. The tooltip of the row says how many.
- A script without any space in its code is not found by CPQ's search.
- Scripts that CPQ reports as "not found" are left out.

## Compare Libraries

All Code has your downloaded libraries a second time. Right-click **All Code [WIP]** and choose **Compare Libraries** to see whether both have the same.

| Group | Meaning |
| --- | --- |
| **Only in All Code** | Not in your download, for example because its process is not ticked |
| **Only on this computer** | You made it here, or it was deleted on CPQ |
| **Different code** | You changed it, or one side is older |
| **Not certain** | Several libraries have the same name |

When all is well, the setting [`argano.bml.globalWorkspace.hideLibraries`](settings.md#global-bml-workspace) hides the second copy.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
