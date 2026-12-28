# BML Search in detail

[Search the whole site](../how-to/search-site.md) shows how to start, and [BML Search page](../find-your-way/bml-search.md) what is on the page.

## How it searches

CPQ can look only for one text, without capital letters. The extension asks for the most useful keyword and does the rest itself, so a search with several keywords is exact.

- **Name** fields look at the full name with the type in front, such as `Recommendation Rule (Set Voltage)`. Capital letters do not matter.
- A search with only a name first reads every script of the site, which takes longer.
- The oldest scripts come first. Tick **Newest first** for the opposite.

## Columns and filters

| Column | Details |
| --- | --- |
| **Lines** | Point at it to see code, comment and blank lines, and those of your own version when it differs |
| **Occurrences** | Point at it to see the number for each keyword |
| **Level** | Transaction or Transaction Line for library functions, and the product level for configuration. For other scripts CPQ does not say it. |

Filter by area, process or product, level, group, type, date, or scripts that differ on this computer. Filters do not call CPQ.

At most 200 scripts are shown at once. `Ctrl+F` finds text on the page.

## Your version and the one of CPQ

Each result says whether the script is on your computer: a copy in the Open Workspace, else a downloaded library, else All Code. When the code differs, both show, with a button to compare them. In the CPQ Explorer, right-click the row and choose **Open the Version on This Computer**.

**Only on this computer** marks a result that CPQ does not have.

## What is not shown

Results of processes that you did not tick are hidden. The page says how many.

Only the last search of each environment is kept, until you reload VS Code. Results are not saved to disk, except in a document that you create yourself. To keep the search itself, [save it](saved-searches.md).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
