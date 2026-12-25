# 05: Right-click Leave Out of Checks and Include in Checks

Spec: `TODO/BatchC-EditorChecks-spec.md` (#23, stories 38-40 and 46-49). Follow batch mode in `AGENTS.md`.

**What to build:** A user leaves a file or folder out of the checks, or includes it again, with a right-click. The extension writes the rules file for them.

**Blocked by:** 04

**Status:** done

- [x] Both commands are in the File Explorer menu for `.bml` files and folders, in the menu of Scripts in the Argano CPQ Explorer, and in the Command Palette for the active Script. (manifest test)
- [x] They write to the rules file in the Environment's folder, or in the workspace folder for a file outside an Environment, and create it when needed. (unit test)
- [x] Other settings in that file are kept. An entry is never listed twice. An empty `leftOut` list is removed. (unit test)
- [x] A rules file that cannot be read is not changed, and a message says so with a way to open it. (unit test)
- [x] Including a file whose folder is left out explains this and offers to include the folder. (unit test for the decision)
- [x] A command with nothing to do says so. (unit test for the decision)
- [ ] Leaving a file out hides its warnings, and including it brings them back, without reopening the file. (e2e test) (e2e pending)
