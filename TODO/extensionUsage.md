### Feature: Local BML Usage & Impact Metrics Tracker

Implement a lightweight, local usage-tracking service in the VS Code extension to quantify developer activity on BML code across commands, manual edits, AI generation, and CPQ artifacts.

#### 1. Metrics to Capture
Track both **workspace-level** and **lifetime (global)** totals, grouped by date (`YYYY-MM-DD`) so daily/weekly trends can be computed:

- **Command Invocations (counts + success/failure):**
  - `validate` (count, pass/fail)
  - `save` (count)
  - `deploy` (count, pass/fail)
- **Manual Code & File Volume (BML files only):**
  - `linesAdded` and `linesDeleted` (net and total lines edited/created)
  - `uniqueFilesEdited` (set of distinct BML file paths/URIs modified)
  - `filesCreated` (new BML files created via the extension)
- **AI-Assisted Code Volume:**
  - `aiLinesGenerated` (total lines inserted by the extension's AI code-generation/refactor features)
  - `aiGenerationsCount` (number of AI generation/refactor actions triggered)
  - `aiSharePercent` (computed: `aiLinesGenerated / (linesAdded + aiLinesGenerated)`)
- **CPQ Artifact / Fragment Coverage:**
  - `artifactsModified` broken down by type (e.g., Util Library, Commerce Action, Pricing Rule, Config Rule, Code Fragment) using unique artifact identifiers.

#### 2. Capture Mechanism
- **Commands:** Wrap `validate`, `save`, and `deploy` command handlers with a `metricsService.recordCommand(name, status)` call.
- **Edits & Line Counts:** Listen to `vscode.workspace.onDidChangeTextDocument` (filtered to BML language IDs and `event.contentChanges.length > 0`), debounced to avoid UI lag, and compute line deltas from `contentChanges`. Ignore non-content events (e.g., dirty-state flips).
- **AI Attribution:** Tag programmatic edits made by the extension's AI features before applying `WorkspaceEdit` so those line deltas increment `aiLinesGenerated` instead of manual `linesAdded`.
- **Save / File Tracking:** Use `vscode.workspace.onDidSaveTextDocument` to record `uniqueFilesEdited` and artifact types reliably on save.

#### 3. Storage & Export
- Persist lifetime metrics in `context.globalState` and per-project metrics in `context.workspaceState` (schema-versioned JSON).
- Provide a command (`BML: Export Usage Metrics`) to export the raw metrics as JSON or CSV for reporting.

#### 4. Viewing the Metrics
- Add a command (`BML: Show Usage Summary`) that displays a clean summary view (Webview panel or Output Channel table) showing:
  - Command counts (`Validate`, `Save`, `Deploy`)
  - Manual vs. AI-generated lines of code (with AI %)
  - Unique BML files and artifact/fragment types modified
  - Date range filter (Today / Last 7 Days / All Time) and a **Reset Stats** action.