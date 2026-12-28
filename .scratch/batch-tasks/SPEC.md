# CPQ Tasks: search, watch, files and a cache

Branch `batch/tasks`, one version after 0.1.119. All decisions are the user's (2026-12-28).

## Facts
- `GET /tasks` requires `q={category:{$in:[...]}}` with 13, 17, 26, 51, 52. Oracle documents no other filter, sort or paging. `GET /migrationTasks` is a second list, without a created or started date.
- Oracle lists no status values. An unknown status is running, never finished.
- `GET /tasks/{id}`, `GET /tasks/{id}/files` (example is an object with `items`, schema says an array: accept both), `GET /tasks/{id}/files/{name}`.
- Cancel: `PATCH /tasks/{id}` with `{"status":"Cancellation Requested"}`; 409 when it cannot be cancelled. Delete: `POST /tasks/actions/deleteTasks` with `{"selections":[ids]}`. Oracle does not say whether files go too or whether it can be undone.
- Migration tasks have `isCancel` and `isDelete`. Which request serves them is not documented.

## Tickets
1. **Pure logic**: request criteria, rows, filters, sort, status counts, merge with the cache, "No longer on CPQ" (only for categories of the last complete fetch).
2. **Cache on disk**: VS Code storage, never the workspace. Last list per environment, finished tasks with their file lists, and files that were opened or saved. 30 days since last use, 200 MB in total with the oldest out first, no file above 50 MB. Files of production stay in memory. Deleting an environment or customer deletes its cache. AI tools and the Claude hook cannot read it.
3. **CPQ Tasks page**: one environment per page. Five categories and Other migrations as criteria, all ticked. Columns: ID, name, category, status, created, last changed, duration, files. All sort, newest first. Filters: ID and name, category, status, from-to date, has files. A filter never calls CPQ. "From cache · fetched ..." with Refresh. BML: Search Tasks replaces BML: Fetch Tasks.
4. **Details below a row**: status, message, migration parts with log messages, files; Refresh for one task, which ignores its cache. "Cached" with a date.
5. **Files**: text: Open, Copy Content, Download. Zip with one file: the same on the file inside, plus Download Zip. Zip with several: a list with the three buttons each, plus Download Zip. Other binary: Download. Copy up to 5 MB. A task that is not finished says that files may appear later.
6. **Explorer**: the Tasks row opens the page and shows the numbers running and failed. Below it the tasks of the last search with the filters of the page, newest first, 50 and then Show More. A click opens the page at that task. No category folders.
7. **Updates and Watch**: while the page is visible, running tasks are read every 15 seconds for up to 30 minutes, with Stop Updating. Watch goes on with the page closed, every 15 seconds, for up to 4 hours or 5 failures in a row. Status bar "Watching 2 CPQ tasks". At the next start a message offers to go on; it never starts alone. At the end a notification with Show Task and Open File, and a coloured status bar item until the user looked. No sound.
8. **Cancel and Delete**: setting `argano.bml.tasks.allowCancelAndDelete`, off by default, user settings only. Never on production. Cancel: running or waiting, one at a time, then watched. Delete: finished, one or several ticked. A warning names tasks and environment. Sent once, never repeated. After Delete the page asks CPQ again. Migration tasks only when CPQ's flags allow it. No AI tool, key or Command Palette entry.
9. **Clear Cache** on the page for one environment, **BML: Clear Task Cache** for all. Both show the size and ask first.

## By hand
- Whether CPQ accepts more than the category in `q`: ask the user before using it.
- Cancel and delete of a normal and of a migration task on a test site.
