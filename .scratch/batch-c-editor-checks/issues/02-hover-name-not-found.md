# 02: Hover says when a name is not found

Spec: `TODO/BatchC-EditorChecks-spec.md` (#15, stories 10-15). Follow batch mode in `AGENTS.md`.

**What to build:** Hovering a name that is not a parameter, a system name, a constant or a known attribute, and that never gets a value in the Script, says that it was not found instead of calling it a local variable. The hover says what to do next.

**Blocked by:** 01 (same hover code)

**Status:** ready-for-agent

- [ ] In a Commerce library with fetched attributes, the hover says that the name is not in the attributes, and to check the spelling or fetch them again, with a link. (unit test)
- [ ] When the attributes were never fetched, the text says that instead and does not call the name wrong. (unit test)
- [ ] The link runs Fetch Commerce Attributes for the Script's own Environment without asking which one. Hovering alone never contacts CPQ. (unit test for the link and its arguments)
- [ ] In a Util library, the hover says that the name is not a parameter and that a Util library cannot read quote attributes, and has no fetch link. (unit test)
- [ ] A Loose script gets a text that fits it: assign the name first, or move the file into a library folder. (unit test)
- [ ] A name that gets a value anywhere in the Script, also as a loop variable, is never called "not found". (unit test)
- [ ] Where the editor also reports the name, the hover and the warning do not contradict each other. (unit test)
