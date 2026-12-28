# Search the whole site

BML Search finds text in every script of a site: libraries, rules, actions and configuration.

1. In the CPQ Explorer, open **BML > Global BML Workspace** and click **BML Search**.
2. Write one or more keywords in **Contains all of**, one on each line, and press `Enter`.

   ![Results of BML Search](../images/bml-search-results.webp)

3. Select **Preview** on a row to see the lines around the keyword.
4. Select **Open** in the preview, or click the script in the CPQ Explorer. A script from CPQ is read-only, with its details on the right. Your own file you can edit.

## Examples

| You want | Fill in |
| --- | --- |
| Every script that uses an attribute | **Contains all of**: `netPrice_t`, with **Whole word** |
| Scripts that call one of two web services | **Contains any of**: both addresses |
| Scripts with a query and without an error check | **Contains all of**: `bmql`. **Does not contain**: `isnull` |
| All recommendation rules of a subject | **Name contains all of**: `recommendation` and the subject |

A search by name only reads every script first, so it takes longer.

## Only your own files

Tick **Also search this computer** for text that is not on CPQ yet, or press `Ctrl+Shift+F` for the search of VS Code.

## Change a script you found

- A library that you downloaded: select **Open** in the preview of the version on this computer.
- Any other script: select **Edit in Open Workspace**. See [Edit a rule](edit-rule.md).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
