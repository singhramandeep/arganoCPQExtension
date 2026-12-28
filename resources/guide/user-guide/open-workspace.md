# Open Workspace

Your copies of scripts that CPQ does not let you save from outside, such as rules. [Edit the script of a rule](../how-to/edit-rule.md) shows the daily use.

## Script details

The **Details** tab of the [Script panel](../find-your-way/metadata-panel.md#scripts-of-all-code-and-the-open-workspace) shows the category, the process or product, the level, the type of script, the path in CPQ and its dates. It also lists the attributes and libraries in the code, and for configuration the [data tables](../find-your-way/metadata-panel.md#attributes-libraries-and-tables-of-a-configuration-rule) too.

![Details of a script](../images/script-details.webp)

| Button | What it does |
| --- | --- |
| **Copy BML** | Copies the code, to paste into CPQ |
| **Edit in Open Workspace** | Makes a copy. Asks whether you want only this script or the whole rule. |
| **Copy Rest of Rule** | Adds the scripts of the rule that you do not have yet |
| **Show Changes** | Compares your copy with the version of CPQ |
| **Reset to CPQ Version** | Drops your changes, after a question |
| **Change Type** | Gives the script another type, for its checks and place. The file stays the same. |
| **Write Description with AI** | Saves a description in the metadata |
| **Review Code**, **Developer Document** | The [AI features](ai-features.md) |

## State of a copy

- **changed**: you changed it.
- **changed in CPQ**: Get All Code brought another version. Your copy stays as it is.
- **not in CPQ**: you made it here.

A copy that you have is never replaced by a new one.

## New script

Point at the **Open Workspace** row and select **+** (**New Script in Open Workspace**). Choose the type, the process or product, and a name. The script starts with the return statement that its type needs. For a library, use [New Library](../how-to/create-library.md).

## Checks

- The script must return what its type needs, for example a Boolean for a condition.
- **Names from CPQ** in the panel lists names that the version of CPQ uses and that no attribute list has. They are not reported. For a name you type yourself, the quick fix adds it.
- A script of an unknown type is checked for syntax only.

## Delete

**Delete Modifications**, or **More > Delete This Copy** in the Script panel, moves your copy to the Recycle Bin. All Code does not change. For a script that you made here, the command is **Delete**.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
