### Feature: BMQL Index Usage Highlighting in Explorer

When a user expands or opens a Data Table in the Explorer tree view, display its indexed columns with color-coded status indicators based on whether each index is actually used in BMQL queries across the workspace.

#### 1. Detection Logic
- Scan all BML/BMQL files in the workspace for `bmql(...)` queries referencing the selected Data Table.
- Check whether each indexed column of that table appears in a `WHERE` clause (case-insensitive match on table and column names).
- **Used (Green):** The indexed column is referenced in at least one BMQL `WHERE` clause for that table.
- **Unused (Red):** The indexed column is not referenced in any BMQL `WHERE` clause for that table.

#### 2. Visual & UI Requirements
- Render each index node in the Explorer tree view using VS Code's native `ThemeIcon` and `ThemeColor` (so it adapts to light/dark themes):
  - **Used:** Green icon/badge (e.g., `ThemeColor("charts.green")` or `ThemeColor("testing.iconPassed")`).
  - **Unused:** Red icon/badge (e.g., `ThemeColor("charts.red")` or `ThemeColor("testing.iconFailed")`).
- Include a hover tooltip on each index showing its status and usage count (e.g., `"Used in 3 BMQL queries"` or `"Unused in workspace BMQL"`).

#### 3. Refresh Behavior
- Compute or retrieve the cached index usage when the Data Table node is expanded.
- Automatically refresh the tree item colors when a BML file is saved, created, or deleted.