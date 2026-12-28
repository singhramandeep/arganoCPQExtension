# Find missing indexes and unused tables

1. Run steps 7 and 8 of the [setup steps](../getting-started/run-setup-steps.md), so that the tables and counts are up to date.
2. In the CPQ Explorer, point at **Data Tables** and select the report button on its row, or run **BML: Generate Data Tables Report**.

The report starts with **Fix first**: large tables with a missing index. After that come the indexes that no query uses, the tables that no script uses, and the tables that are not deployed. It is saved as Markdown and PDF in the `metadata` folder of the environment.

## One table

Click the table. The [data table page](../find-your-way/data-table.md) shows the missing index first, with the queries that need it.

![Page of a data table](../images/data-table.webp)

## Before you add an index

- A table can have at most 5 indexes. The report says how many places are free.
- An index helps only a table with many records; the report counts from 5,000.
- "Unused" means that no script on your computer uses it. Get [All Code](../user-guide/all-code.md) to include rules.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
