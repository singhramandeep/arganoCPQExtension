# Tasks and operations on the server

## Tasks

**BML: Search Tasks**, or a click on **Tasks** under an environment, opens the **CPQ Tasks** page: imports, exports and deploys of data tables, and migrations with their parts.

![Tasks of an environment](../images/tasks.webp)

- You see only the tasks that your own CPQ user can see.
- Search all categories, or tick only the ones you want. The filters and the sort order of the table never call CPQ.
- Select a name to see the messages, parts and files of a task. **Show** shows a text file on the page, **Open in Tab** opens it, and **Copy Content** and **Download** take it with you. When there is no list of files, the page says why.
- **Watch** looks at a running task every 15 seconds, for up to 4 hours, also when the page is closed. A message tells you when it ends. **Stop Watching** ends it.
- The last list, finished tasks and opened files are kept on this computer for 30 days, up to 200 MB. The page marks them with **From cache** or **Cached**. Files of production are never saved. **BML: Clear Task Cache...** removes everything.
- **Cancel Task** and **Delete Tasks** show only when you turn on `argano.bml.tasks.allowCancelAndDelete`, and never for production.

## Commerce operations

Right-click a commerce process of a test site and point at **Commerce Operations**. [Deploy a commerce process](../how-to/deploy-process.md) shows how.

| Operation | What it does |
| --- | --- |
| **Deploy Process...** | Everything that is saved in the process goes live |
| **Repopulate Column Data...** | Fills the data columns of the process again |

- They are never available for production, and no setting changes that.
- Only you can start them: there is no shortcut, and AI assistants cannot.
- The row of the process shows when it was last deployed from this computer. Deployments by others are not shown.
