# Search results leave memory only as a document of the user

Results of a BML Search hold customer code, so they stay in memory. Users also want to give the results to the people who change the code. **Create Document** is therefore the one way to write them to disk: only after a click, only the ticked results, and only where the user chooses. The extension suggests a place outside the workspace and says that the file holds customer code, because its protection against AI assistants does not cover such a file.

A saved search holds only what the user entered. Results are not stored with it, because they would be customer code on disk and soon out of date. It is kept in VS Code's storage and not in `settings.json`: settings are synchronised and shared, and keywords can be customer code. To share a search, the user exports it to a file (user decisions, 2026-12-28).
