# 06: Skipped checks page

Spec: `TODO/BatchC-EditorChecks-spec.md` (#22, stories 23-37 and 52). Follow batch mode in `AGENTS.md`.

**What to build:** **BML: Show Skipped Checks** opens one page with the Ignored warnings and Unverified variables of one Environment. A click on a row opens the Script at that line.

**Blocked by:** 05 (needs Left-out files, and changes the same menus)

**Status:** done

- [ ] The command is in the Command Palette and in the right-click menu of an Environment. It uses the Environment of the active Script, or asks when there is none. (manifest test, e2e test) (e2e pending)
- [x] It covers the Util libraries, the Selected processes and the Loose scripts of that Environment, and never reads other processes. (unit test)
- [x] Each row shows the Script, line number, rule or names, and the text of the line. A comment with several rules gives one row per rule. (unit test)
- [x] Comments are read by the same code that applies them in the editor, so the same text inside a string never counts. (unit test)
- [x] An Ignored warning is marked as no longer needed when the rule reports nothing on that line without the comment, including rules that only the Pre-Publish Check runs. These rows come first. (unit test)
- [x] It is not marked when the rule is turned off or the file is left out. An unknown rule name is marked as unknown. (unit test)
- [x] Unverified variables in a Left-out file are listed and marked as left out. (unit test)
- [ ] Unsaved text in open editors is used, and Refresh updates the page. (e2e test) (e2e pending)
- [x] Section titles show the number of rows, and an empty section says that nothing was found. (webview test)
- [x] The page follows `docs/UI-GUIDE.md`, is red for production, and passes the shared-design test unchanged. (webview test)
- [ ] The page looks right in a light, dark and high contrast theme. (by hand) (by-hand pending)
