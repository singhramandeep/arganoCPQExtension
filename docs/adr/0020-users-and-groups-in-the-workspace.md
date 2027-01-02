# Users and groups are stored in the workspace, in a folder that ignores itself

The extension stores the **CPQ users** and **User groups** of an **Environment**, with names, logins and emails, in `<environment>/users-and-groups/`. The user wants this data beside the rest of the environment (user decision, 2026-12-29). The first file written there is a `.gitignore` with `*`, which ignores the whole folder and itself, so the `.gitignore` of the user is never changed. When that file cannot be written, nothing else is.

We considered VS Code's own storage, as for **CPQ tasks** ([0015](./0015-tasks-are-cached-on-disk.md)). Git, a cloud backup and AI assistants do not see that place, but the user does not either.

The cost is that a cloud backup copies the folder, and that AI assistants in VS Code can open its files. Claude Code is blocked by the hook; for the others there is only an instruction and a hidden folder. So the users of a production site stay in memory until VS Code closes, unless the user ticks **Keep production users on this computer**. Phone numbers and addresses are never stored.
