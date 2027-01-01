# Data tables

**Step 7: Fetch Data Tables** gets them. They are under **Data Tables** in the CPQ Explorer, in the folders they have in CPQ.

## Rows and colours

Open a table to see its columns and indexes. **Download CSV** and **Download Excel** make an export task on CPQ, which others can see in the list of tasks.

| Colour of an index | Meaning |
| --- | --- |
| Green | A query uses it |
| Red | No query uses it |
| Grey | Not certain, for example because a query is built from parts |
| Orange | Missing: queries filter on the column and it has no index |

A table with more than 5,000 records has a database icon. When it also misses an index, it comes first in its folder.

Right-click a table or index and choose **Copy Name** to use it in a query. In a script, `Ctrl` and a click on a table name opens its entry in `dataTables.json`.

## The page of a table

See [Data table page](../find-your-way/data-table.md). It calls CPQ only when you select **Reanalyze table** or a download.

## The report

**BML: Generate Data Tables Report** writes `metadata/data-tables-report.md` and a PDF with:

- **Fix first**: large tables with a missing index;
- every index: used, unused, not certain or missing, and how many of the 5 places are free;
- missing indexes by number of queries, with the scripts and their queries;
- tables that no script uses, and tables that are not deployed.

## How old is it?

A hover box says when the data was fetched, and marks it **Stale** after 7 days. The counts of queries come from Step 8: Analyze Code. The setting [`argano.bml.globalWorkspace.countInAnalysis`](settings.md#global-bml-workspace) decides whether rules and configuration count too.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
