# 01: Attribute hover shows the missing facts

Spec: `TODO/BatchC-EditorChecks-spec.md` (#15, stories 1-9). Follow batch mode in `AGENTS.md`.

**What to build:** Hovering a commerce attribute also shows whether it is required, when it was last modified, its menu options and its matching `_t` or `_l` attribute. It works for a name in code and for a name inside a Return string.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Fetch Commerce Attributes saves `required`. Attribute files from before this version still load. (unit test)
- [ ] Required is shown only when it is true. Last modified is shown when it is known. (unit test)
- [ ] Menu options show the value first, then the label when it differs. At most 10 are shown, then "and N more" as a link that opens the saved attributes file at that attribute. (unit test for the text and link, e2e test for the jump)
- [ ] A menu attribute whose options were never fetched shows a link to Fetch Commerce Attribute Details for the Script's Environment. An attribute that is not a menu shows none. (unit test)
- [ ] A Header attribute ending in `_t` and a Line attribute ending in `_l` with otherwise equal BML names in the same Commerce process name each other. Other processes and near matches never count. (unit test)
- [ ] The hover inside a Return string shows the same facts. (unit test)
- [ ] Completion shows Required and Last modified, without links. (unit test)
- [ ] CPQ really sends `required`. (by hand, on a non-production site)
