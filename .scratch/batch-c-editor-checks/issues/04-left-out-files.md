# 04: Left-out files are skipped by the checks

Spec: `TODO/BatchC-EditorChecks-spec.md` (#23, stories 41-45 and 49-51). Follow batch mode in `AGENTS.md`.

**What to build:** Files and folders listed under `leftOut` in a rules file show only syntax errors in the editor, and the Pre-Publish Check skips them and says how many. In this ticket the list is edited by hand.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] `leftOut` is a list of paths relative to the rules file's folder, with `/` between folders. A path ending in `/` covers everything below that folder. Letter case does not matter, and there are no wildcards. (unit test)
- [x] A rules file with only `leftOut`, only `rules` or both is valid. The JSON schema offers and checks both. (unit test)
- [x] The `leftOut` lists of all rules files above a Script are added together. `rules` works as before. (unit test)
- [x] One shared function decides whether a file is left out, and the editor, the Pre-Publish Check and the AI diagnostics tool use it. (unit test for each)
- [x] In a Left-out file only the `syntax` rule reports. The message about a process that is not selected stays. (unit test)
- [x] The Pre-Publish Check names the number of Left-out files. When every file is left out, it says so and does not say that the check passed. (unit test)
- [x] The AI diagnostics tool says that the file is left out. (unit test)
- [ ] Open files are checked again when the rules file changes. (e2e test) (e2e pending)
- [x] Validate, Save, Deploy, Script status and Validate All Modified Files behave as before. (existing tests stay green)
