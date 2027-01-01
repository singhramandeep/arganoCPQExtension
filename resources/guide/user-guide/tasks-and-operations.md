# Tasks and operations on the server

## The CPQ Tasks page

CPQ does long work as a task: the upload, deploy and export of data tables, and the import and export of migration packages. The **CPQ Tasks** page shows them, with their messages and files. You see only the tasks that your own CPQ user can see.

Click **Tasks** under an environment in the CPQ Explorer, or run **BML: Search Tasks**.

![CPQ Tasks page with the details of a task](../images/tasks.webp)

1. Tick the categories you want, or leave **All categories** ticked.
2. Select **Search**. Nothing is read from CPQ before that.
3. Use the filters above the table: ID or name, category, status, date, and tasks with files. Click the name of a column to sort. Filters and sorting do not call CPQ.

The page shows at most 500 rows; use the filters to find older tasks.

## Details and files

Click the name of a task to see its messages, its parts and its files below the row.

| Button | What it does |
| --- | --- |
| **Show** | Shows a text file on the page, up to the first 200 KB |
| **Open in Tab** | Opens the whole file in the editor, to read it |
| **Copy Content** | Copies the text, up to 5 MB |
| **Download** | Saves the file where you choose |
| **Download Zip** | Saves a zip as it is. The files in it are also listed one by one. |

A file can hold customer data, so be careful where you save it. When CPQ gives no list of files, the page says why.

## Running tasks

While the page is visible, it reads the 10 newest running tasks again every 15 seconds, for half an hour after your last search. **Stop Updating** ends that, and **Refresh** reads the list at once. This needs a saved password.

To follow one task while you do something else, select **Watch** in its details, or right-click it in the CPQ Explorer:

- CPQ is asked every 15 seconds, for up to 4 hours, also when the page is closed.
- The bottom bar shows how many tasks are watched. It stays coloured after a task has ended, until you click it.
- A message tells you how the task ended, with **Show Task** and **Open File**.
- After a restart of VS Code you are asked whether to go on.

**Stop Watching** ends it. The task itself goes on.

## What is kept on your computer

The last list, finished tasks and the files you opened are kept for 30 days, up to 200 MB. The page marks them with **From cache** or **Cached** and the date. **No longer on CPQ** means that only your computer still has the task.

Files of a production environment are never saved, and neither are files larger than 50 MB. **Clear Cache** on the page removes what is kept for this environment, and **BML: Clear Task Cache...** does it for all environments.

## Cancel or delete tasks

**Cancel Task** and **Delete Tasks** are hidden until you turn on [`argano.bml.tasks.allowCancelAndDelete`](settings.md) in your own settings. They change the CPQ server, cannot be undone, and are never available for production or a [Read-only](environments.md#mode) environment.

- **Cancel Task** is in the details of a running task.
- To delete, tick finished tasks in the table and select **Delete** below it.

## Commerce operations

Right-click a commerce process of a test site and point at **Commerce Operations**. [Deploy a commerce process](../how-to/deploy-process.md) shows how.

| Operation | What it does |
| --- | --- |
| **Deploy Process...** | Everything that is saved in the process goes live |
| **Repopulate Column Data...** | Fills the data columns of the process again |

- They are never available for production, and no setting changes that.
- Only you can start them: there is no shortcut, and AI assistants cannot.
- The row of the process shows when it was last deployed from this computer. Deployments by others are not shown.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
