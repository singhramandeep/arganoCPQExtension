# Metadata of a library

CPQ needs to know the parameters, return type, attributes and libraries of each library. They are in `<name>-meta.json` beside the script. You normally change them in the [Script panel](../find-your-way/metadata-panel.md#metadata).

## Generate and update

**BML > Generate / Update Metadata** creates the file from the code, or updates it. It keeps your name, description and parameter types. A file that cannot be read is not replaced.

- Names that the script reads and never sets become parameters.
- Attributes go to the header, line or system list.
- Library calls go to `libraryFunctions`.

## What happens when you save

With [`argano.bml.syncMetadataOnSave`](settings.md#metadata) on:

- The return type follows the code when it is certain.
- Libraries and system attributes that the code uses are added.
- An attribute in the wrong list, or without its `_transaction` prefix, is corrected.
- Nothing is removed. An entry that the code no longer uses stays.

## The copy of a configuration rule

A copy in the [Open Workspace](open-workspace.md) has this file too. For a configuration rule it holds your description, the names in the code, and the names that you added and do not use yet. It is only a help for you: CPQ never gets it, and the checks do not read it. When you save the script, the file follows the code, so a name that you removed from the code also leaves the list. A copy from before 0.1.125 gets the file when you save it or add a name. With `argano.bml.syncMetadataOnSave` off, saving the script does not change the file; the form always follows the code.

## Lists of attributes

| List | What belongs in it |
| --- | --- |
| `mainDocAttributes` | Header attributes |
| `subDocAttributes` | Line attributes |
| `systemAttributes` | Attributes from Step 3, and names that start with `_system_` |

The form refuses a name that belongs in another list. A Util library has only system attributes and libraries.

## See the file itself

A `-meta.json` file opens as a form. Choose **Open as JSON** to see its text, and **BML: Open Metadata UI** at the top right to go back.

Older shortcuts for **BML: Generate Metadata File** and **BML: Regenerate Metadata File** still work and do the same as **Generate / Update Metadata**.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
