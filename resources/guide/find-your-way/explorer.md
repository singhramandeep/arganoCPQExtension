# CPQ Explorer

The CPQ Explorer shows your customers, their environments and everything in them. Open it with the **CPQ Workbench** icon at the left edge, or with **BML: Open CPQ Explorer**. It opens by itself in a folder with a CPQ environment.

![CPQ Explorer with an environment opened](../images/explorer.webp)

## What is in an environment

| Row | What it holds |
| --- | --- |
| **BML > Util Libraries** | Your downloaded Util libraries |
| **BML > Commerce** | The Commerce libraries, by commerce process |
| **BML > Inbuilt Functions** | Oracle's functions by type, with documentation |
| **BML > Global BML Workspace** | [All Code](../user-guide/all-code.md), [BML Search](../user-guide/bml-search.md) and the [Open Workspace](../user-guide/open-workspace.md) |
| **Data Tables** | The data tables in their CPQ folders, with columns and indexes |
| **Commerce Attributes** | System, header and line attributes |
| **Configuration Attributes** | Attributes by product family, line and model |
| **Metadata Files** | The library directory, system attributes and common variables as text |
| **Developer Documents** | The [documents made with AI](../how-to/developer-document.md), once there is one. Click one to read it beside its script, or select its PDF button. |
| **Tasks** | Exports, imports and migrations on the CPQ server |
| **User Groups** and **Users** | The [CPQ users and groups](../user-guide/users-and-groups.md), once you have fetched them, the users by type. Click one to see its details. |

A name is shown as in CPQ, with the variable name behind it, such as `Oracle Quote to Order (oraclecpqo)`.

## What a row tells you

- **Messages**: a message from your administrator is at the top until you open it. See [Access and activity](../user-guide/access-and-activity.md#messages).
- **Counts**: a row such as **BML** says for example `42 scripts · 12,480 lines · 3 not deployed`. Point at it to see code, comment and blank lines.
- **Status**: a script shows in words and colour how far it has got. See [Colours and marks](colours-and-marks.md).
- **A number at the end** of a script is how many errors and warnings the editor found in it.
- **Used in BML** or **Possible in BML** at a user group: your scripts [name it](../user-guide/users-and-groups.md#references-in-bml). It shows after the scripts were searched, for example when you opened the Users and Groups page.
- **Search all...** is the last row of a long list of users or groups, which shows the first 200.

## Buttons in the title

![Buttons in the title of the CPQ Explorer](../images/explorer-title.webp)

From left to right: **Show Legend** with the colours and marks, **Open User Guide** with these guides, **Manage Customer Environments**, and **Refresh CPQ Explorer**. The `...` menu has **Show All Files**, which shows the [internal files](../user-guide/files-and-folders.md#hidden-files) in the File Explorer again.

## Click and right-click

- A click on a script opens it with its [Script panel](metadata-panel.md).
- A right-click shows what you can do with that row. Almost every feature is there. **Reveal in File Explorer** shows the file of a script on your computer.
- Hold `Ctrl` or `Shift` and click to select several scripts, to [compare](../how-to/compare-scripts.md) or [export](../how-to/export-zip.md) them.
- `Ctrl+N` in the list makes a [new library](../how-to/create-library.md).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
