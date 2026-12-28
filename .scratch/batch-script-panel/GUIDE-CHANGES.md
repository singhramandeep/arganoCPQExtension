# What the guides need for 0.1.122

Work on the branch `batch/script-panel`, folder `arganoCPQExtension-tasks`. It already contains `batch/guides` and the released 0.1.121 (CPQ Tasks).

## Script panel (was: Metadata panel)

The behaviour is in `.scratch/batch-script-panel/SPEC.md` and the 0.1.122 entry of `CHANGELOG.md`. The options, their tab and their grey reasons are in `src/shared/script-options.ts`.

- `find-your-way/metadata-panel.md`: needs a rewrite, with the title **Script panel**. The form is now one tab of six: Metadata, CPQ, Code, Review, Document, Versions. "Links at the top": Get Latest from CPQ is in the CPQ tab; Revert to Last Fetched is in Versions, always there, and grey when nothing changed. Scripts of All Code and the Open Workspace have the tabs Details, Code and Review. Keep the file name, or change `HELP.metadata` in `src/shared/guides.ts` and the links in `CHANGELOG.md` with it.
- `find-your-way/script-review.md`: the review is the **Review** tab, no separate page. A dot and a message with **Show** tell when it is ready.
- `how-to/review-script.md`: mention the tab, the dot and **Show**.
- `how-to/developer-document.md`: for a library, the document opens in the **Document** tab, with Open in VS Code Tab, Open Preview and Create Again. For All Code and copies it still opens as a preview.
- `how-to/undo-changes.md`: Restore My Version and Restore CPQ's Earlier Version open the **Versions** tab: preview, compare, Restore. The list to pick from stays for deleted scripts and processes that are not selected.
- Pre-Publish Check always includes the script it was started from. Results show in the CPQ tab.
- Old name "Metadata panel" in: `find-your-way/editor.md`, `window.md`, `explorer.md`, `getting-started/open-a-script.md`, `how-to/create-library.md`, `how-to/get-latest.md`, `user-guide/publishing.md`, `user-guide/metadata-files.md`.
- More > Delete This Copy, for a copy in the Open Workspace.

## CPQ Tasks (0.1.121)

`user-guide/tasks-and-operations.md` has the text from the released guide. Check it, and add pictures.

## Pictures

Retaken: `metadata-panel`, `script-review`. Still old: `window`, `bottom-bar`, `codelens`, `editor-title-buttons`, `script-details`. New ones that would help: the CPQ, Code and Versions tabs, and the CPQ Tasks page.

## Old single guide

`resources/guide/user-guide.md` was deleted on `batch/guides` but is still here. Delete it only when the user says so.
