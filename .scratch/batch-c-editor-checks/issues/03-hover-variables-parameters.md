# 03: Hover explains local variables and parameters

Spec: `TODO/BatchC-EditorChecks-spec.md` (#15, stories 16-22). Follow batch mode in `AGENTS.md`.

**What to build:** Hovering a local variable shows its type when certain, its first value, a link to the line of that value and the number of times it is assigned. Hovering a parameter shows its type and that it is declared in the Meta file.

**Blocked by:** 02 (same hover code)

**Status:** done

- [x] The type comes from the existing type inference, and is left out when that is not certain. (unit test)
- [x] The first value is the text of the first assignment in document order, on one line and shortened to 80 characters. Text that looks like Markdown is shown as plain code. (unit test)
- [ ] The line number is a link that opens the Script at that line. (unit test for the link, e2e test for the jump) (e2e pending)
- [x] The number of assignments is shown when there is more than one. (unit test)
- [x] A loop variable is described as one and has no first value. (unit test)
- [x] A parameter shows its type and "declared in `-meta.json`", also when the Script assigns it again. (unit test)
- [ ] The look of a hover with all facts is readable. (by hand) (by-hand pending)
