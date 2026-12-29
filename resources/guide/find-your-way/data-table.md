# Data table page

Click a table under **Data Tables** in the CPQ Explorer.

![Page of a data table](../images/data-table.webp)

| Part | What it shows |
| --- | --- |
| **Warnings** | Columns that your queries filter on and that have no index |
| **Facts** | Number of records, state, and whether there are changes that are not deployed |
| **Columns** | Type, key and index of each column |
| **Scripts** | The scripts that use the table, with their queries. Click one to open it. |

## Buttons

- **Reanalyze table** reads the columns, indexes and number of records from CPQ again.
- **Download CSV** and **Download Excel** export the records.

Opening the page does not call CPQ. The dates say how old the information is. After **Step 7: Fetch Data Tables** the open page shows the new data, and says so when the table is not there any more.

To find all tables with a problem, see [Find missing indexes](../how-to/find-missing-indexes.md).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
