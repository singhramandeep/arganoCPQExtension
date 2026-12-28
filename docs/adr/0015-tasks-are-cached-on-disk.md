# CPQ tasks and their files are cached on disk

Since 0.1.106, **CPQ tasks** were kept in memory only and never written anywhere, because logs and exports can hold customer data. The user now wants finished tasks and their files to stay available, also when CPQ no longer has them. Oracle does not say how long CPQ keeps them.

The extension stores the last task list of each **Environment**, the details of finished tasks, and the files that the user opened or saved. They lie in VS Code's own storage, never in the workspace, and AI assistants cannot read them. Files of a production environment stay in memory, because an export can hold live customer data (user decision, 2026-12-28).

We considered keeping everything in memory, which loses the cache at every restart, and a folder in the workspace, which AI assistants and git would see. A task that is not certainly finished is never treated as final. Files and lists go after 30 days without use, or earlier when the cache is above 200 MB, and a task that CPQ no longer has goes 30 days after that was seen. When an environment is changed to production, its files leave the disk.

A migration comes from another list than the other tasks, and its number can be the number of another task there. Files, cancel and delete use that number, so they work for a migration only when CPQ has the same task under it. Oracle does not document this; in doubt nothing is sent.
