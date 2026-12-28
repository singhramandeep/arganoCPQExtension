# Query a data table

You need **Step 7: Fetch Data Tables** for this.

1. Type `bmql("SELECT ` and a space after `FROM`. The list shows the real table names.
2. Go back to `SELECT` and press `Ctrl+Space`. The list shows the columns, with **Key** and **Indexed** beside them.
3. Hover the table name to check your query.

   ![Hover on a data table in a query](../images/data-table-hover.webp)

A warning appears for a table or column that does not exist, and for a `WHERE` on a column without an index.

## Read the result

Inside `for record in result`, type `get(record, "`. The list shows the columns of that query.

## Keep it fast

- Filter on indexed columns. A key column does not count as an index.
- Do not put a `bmql()` inside a loop. Read all rows once, before the loop.
- Select only the columns you use. The extension marks the others.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
