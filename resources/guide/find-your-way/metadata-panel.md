# Script panel

Everything you can do with a script, beside the script. The options are in six tabs.

![Script panel beside a script, with the Metadata tab](../images/metadata-panel.webp)

## When it opens

- Always when you click a script in the CPQ Explorer.
- When you go to a library in another way, unless you turned off [`argano.bml.showMetadataBeside`](../user-guide/settings.md).
- With **Script** in the bottom bar, or **BML: Open Script Panel**.

It follows the script you are working in and stays on the same tab. When you close it, it stays closed until you click a script in the CPQ Explorer or ask for it.

## Always at the top

- The [status](colours-and-marks.md) of the script.
- **Open on CPQ Server** opens the page of the library in your browser. **Copy link** copies the address.
- **Validate**, **Save** and **Deploy**. They ask the same questions as the commands in the menus. See [Save and deploy a script](../how-to/send-to-cpq.md).
- **More**: **Copy Variable Name**, **Reveal in File Explorer** and **Export as Zip**.

A button that cannot be used now is grey. In a list of options, the reason is beside it, such as **No unused variables**. For another button, point at it to read the reason.

## Metadata

The metadata tells CPQ the parameters of a library, its return type, and which attributes and libraries it uses. It is in a `-meta.json` file beside the script. This tab shows it as a form, and every change is saved at once.

- **Names, return type and description.** The return type follows the code when that is certain.
- **Parameters** with their types.
- **Header, line and system attributes, and libraries.** Choose one from the list or type a name. One marked **Used in code** cannot be removed.
- **Insert in Code** puts a name at the cursor in the script; a library gets its parameters. It is grey until you click in the script. Nothing is saved, and you can undo it.
- **Generate / Update Metadata** adds what the code uses. **Open as JSON** shows the file itself.

### Used by

Below the form of a Util or Commerce library is the list of scripts that call it: libraries, and the rules and actions of [All Code](../user-guide/all-code.md). Click a name to open the script at its first call. The list is only shown here; it is not saved in the metadata or sent to CPQ.

- Without All Code, rules and actions are missing. **Get All Code** downloads them.
- Scripts of processes that you did not select are not shown. The list says how many.

A downloaded library without metadata shows **Generate metadata file** instead. [Metadata files](../user-guide/metadata-files.md) has the details.

## CPQ

![CPQ tab with the last result](../images/script-panel-cpq.webp)

- **Validate**, **Pre-Publish Check**, **Save** and **Deploy**.
- **Get Latest from CPQ** downloads a Util library again.
- **Move to CPQ Library** is for a file that is not in a library folder yet.

**Last result** shows what CPQ answered to the last Validate, Save or Deploy, and what the last Pre-Publish Check found. Click a line number to go to that line. Results are gone when you close VS Code.

## Code

![Code tab with its options](../images/script-panel-code.webp)

- **Convert This Line to stringbuilder** and **Convert All to stringbuilder**: see [Speed up text building](../how-to/speed-up-strings.md).
- **Comment All print Statements**: see [Remove prints](../how-to/remove-prints.md).
- **Comment Out Unused Variables** and **Regenerate Code**.
- **Select All Occurrences** and **Mark Variable as Verified** work at the cursor. Click in the script first; the tab says on which line the cursor is.
- **Leave Out of Checks** and **Include in Checks**: see [Leaving out checks](../user-guide/leaving-out-checks.md).

`Ctrl+Z` in the editor takes back a change to the code.

## Review

The [last review with AI](script-review.md), or a button to start one.

## Document

The [developer document](../how-to/developer-document.md) of the script with its date and **Save as PDF**, or a button to make one. The tab says when the script changed since the document was made.

## Versions

![Versions tab with one version open](../images/script-panel-versions.webp)

The versions of a library that are stored on your computer, newest first:

| Version | What it is |
| --- | --- |
| **Last fetched from CPQ** | What CPQ had at your last download |
| **CPQ before your Save** | What your Save or Deploy replaced on CPQ |
| **Your version** | What you had until a restore, a revert or CPQ's version replaced it |

The numbers behind a version, such as `+12 -3`, are the lines that were added and removed since then.

- **Preview** opens a version below its row, with **Changes** or the **Full Script**.
- There you also find **Compare Side by Side**, **Open Read-Only**, **Copy Code** and **Restore**.
- To compare two versions with each other, tick both and select **Compare Selected**.
- **Compare with Last Fetched** and **Revert to Last Fetched** are below the list.
- When the script also changed on CPQ, **Resolve** is at the top.
- A file that is not in a library folder has no **Versions** tab.

**Restore** asks first, keeps what you have now, and changes only this computer. See [Undo or restore a script](../how-to/undo-changes.md).

## A dot on a tab

A dot on **Review** or **Document** means that a new one is ready. When you are looking at something else, a message has a **Show** button that brings you there. The panel changes the tab by itself only when you started the work in the panel and still look at that script.

## Scripts of All Code and the Open Workspace

They have the same tabs as a library, and the first one is called **Details**. A search result that is not on this computer has only **Details**, **Code** and **Review**. Details shows the process or product, the type and the path in CPQ, with buttons to copy or edit the script. See [Open Workspace](../user-guide/open-workspace.md).

![Details of a script of All Code](../images/script-details.webp)

- **Validate**, **Save** and **Deploy** are grey, because CPQ can only receive libraries from here. Use **Copy BML** and paste the code in CPQ. For a library that you also downloaded, **Open Downloaded Library** is beside them.
- Scripts of [All Code](../user-guide/all-code.md) are read-only, so the options that change code are grey. To add a name to the lists, select **Edit in Open Workspace** first.
- **CPQ** shows where the script is in CPQ. **Versions** shows the version of CPQ and, for a copy, what you changed. No earlier versions are stored for these scripts.
- **Used by** is there for a library that you also downloaded.
- For a copy in the Open Workspace, **More** also has **Delete This Copy**.

### Attributes, libraries and tables of a configuration rule

Details lists what the code of a configuration rule uses:

- **Configuration attributes**, with their type. A name in a copy that the product, its line, its family and All Products do not have gets a warning, when all of these are fetched. Names of the version of CPQ never get one.
- **Util libraries**.
- **Data tables**. **Open Table** shows the table.

In a copy you can add attributes and libraries that you plan to use. The box offers the attributes of the product. A name that you add is marked **Not used in code yet**, until the code uses it. To change a name, change it in the code; the list follows.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
