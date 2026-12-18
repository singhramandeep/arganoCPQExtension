# Saved Script reviews live in the environment's metadata folder, and AI tools never read them

The last **Script review** of each script is saved in `<environment folder>/metadata/script-reviews.json`, one file per environment, keyed by the script's path inside the environment. Each entry holds the review and the rewritten code, so the file contains customer code.

We keep it there, not in extension storage, so a review stays with the environment's code: it survives a reinstall, is found again when the same script is opened, and a team can choose to commit it or add it to `.gitignore`.

Because AI assistants read `metadata/` for attribute and data table names, the file is excluded from them:

- The Claude Code hook (`src/shared/claude-hook-policy.ts`) denies reads of `script-reviews.json`, and denies searches of `metadata/` that could reach it (a glob that matches it, or no glob at all). A `*.json` glob in `metadata/` is no longer treated as safe.
- The AI rule text (`resources/ai/bml.instructions.md`) says never to read it, and a test fails if that sentence goes missing.
- The extension itself reads the file only for the Review button tooltip, **Show Last Review** and the Script review panel.

The file is written through a temporary file and a rename, holds at most 100 readable reviews (oldest dropped) and carries a version number. An entry this version cannot read is kept exactly as it was whenever the file is written back, and only **Clear Saved Script Reviews** removes it. A file that cannot be read, or has a newer version, is never overwritten: the panel says the review was not saved and why.
