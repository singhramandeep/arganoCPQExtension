# 07: Quick fix for a Duplicate declaration

Spec: `TODO/BatchC-EditorChecks-spec.md` (#24, stories 53-58). Follow batch mode in `AGENTS.md`.

**What to build:** The light bulb on a Duplicate declaration removes the first declaration when that is certain to be safe. The warning also says what to do when two objects were meant.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] The fix is offered only when both declarations are in the same list of statements, nothing between them reads the variable, nothing between them can leave the loop or the Script, and the first one's arguments are only literal values. (unit test for each condition, with a case that is refused)
- [x] The rule makes this decision and passes it on with the warning. The quick fix does not judge again. (unit test through the diagnostics)
- [x] The whole line is deleted when nothing else is on it. Otherwise only the statement goes, and a comment or other code on the line stays. (unit test)
- [x] It works with CRLF and LF line ends. (unit test)
- [x] After the fix the warning is gone and the rest of the Script is unchanged. With three declarations in a row, applying it again also works. (unit test)
- [x] The message suggests another name for the second object. The warning stays when there is no fix. (unit test)
- [ ] One undo brings the line back. (e2e test) (e2e pending)
