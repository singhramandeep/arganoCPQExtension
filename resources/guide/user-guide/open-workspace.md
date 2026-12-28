# Open Workspace

Your copies of scripts that CPQ does not let you save from outside, such as rules. [Edit the script of a rule](../how-to/edit-rule.md) shows the daily use.

## Script details

The panel on the right shows the category, the process or product, the level, the type of script, the path in CPQ and its dates. For Commerce and Util scripts it also lists the attributes and libraries in the code.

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

Select **+** on the **Open Workspace** row, or right-click it and choose **New Script in Open Workspace**. Choose the type, the process or product, and a name. The script starts with the return statement that its type needs. For a library, use [New Library](../how-to/create-library.md).

## Checks

- The script must return what its type needs, for example a Boolean for a condition.
- **Names from CPQ** in the panel lists names that the version of CPQ uses and that no attribute list has. They are not reported. For a name you type yourself, the quick fix adds it.
- A script of an unknown type is checked for syntax only.

## Delete

**Delete Modifications** moves your copy to the Recycle Bin. All Code does not change. For a script that you made here, the command is **Delete**.
