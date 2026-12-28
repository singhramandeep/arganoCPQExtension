# Tasks and operations on the server

## Tasks

**BML: Fetch Tasks** reads the tasks of the site into the **Tasks** row of the environment: imports, exports and deploys of data tables, and migrations with their parts.

![Tasks of an environment](../images/tasks.webp)

- You see only the tasks that your own CPQ user can see.
- The newest 10 of each kind show. **Show more** adds 10.
- Click a file to download it. A log opens in a tab, and a zip asks where to save it.
- The list is kept until you close VS Code. It is not saved, because logs can hold customer data.
- The extension cannot cancel or delete a task.

## Commerce operations

Right-click a commerce process of a test site and point at **Commerce Operations**. [Deploy a commerce process](../how-to/deploy-process.md) shows how.

| Operation | What it does |
| --- | --- |
| **Deploy Process...** | Everything that is saved in the process goes live |
| **Repopulate Column Data...** | Fills the data columns of the process again |

- They are never available for production, and no setting changes that.
- Only you can start them: there is no shortcut, and AI assistants cannot.
- The row of the process shows when it was last deployed from this computer. Deployments by others are not shown.
