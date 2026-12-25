# Spec: Batch C, Editor checks

Status: built. Changed on 2026-12-26 by the user's later answers: see "Later additions" at the end; they win over the text above them. Kept as a local file by user decision (2026-12-25), not as a GitHub issue.
Items from `TODO.md`: #15, #22, #23, #24. Branch: `batch/editor-checks`, made from `main` at 0.1.103 or later. Terms are those of `GLOSSARY.md`.

## Problem Statement

A developer relies on the editor to say what is wrong with a Script and what a name means. Today it falls short in four places:

- The hover on an attribute leaves out facts that are already known or easy to get: whether it is required, when it last changed, its menu options and its matching line or header attribute. A mistyped attribute is shown as a "local variable", which is wrong. A local variable shows only its name.
- Ignored warnings and Unverified variables can be found only by opening each file, so nobody checks them before a release.
- Vendor and generated code produces warnings that nobody will fix. Single rules can be turned off for a folder, but a file cannot be left out as a whole.
- The warning about a Duplicate declaration has no quick fix.

## Solution

Hovers show the missing facts in a short form, and say so when a name is not found. One page per Environment lists the Ignored warnings and Unverified variables. A file or folder can be left out of the checks with a right-click, and included again the same way. A Duplicate declaration gets a quick fix when removing the first declaration is certain to be safe.

## User Stories

### Attribute hover (#15)

1. As a developer, I want to see that an attribute is required, so that I know it must have a value.
2. As a developer, I want nothing shown when an attribute is not required or this is not known, so that the hover stays short.
3. As a developer, I want to see when an attribute was last modified, so that I can spot a recent change in CPQ.
4. As a developer, I want the menu options of a menu attribute with the value first and the label after it, so that I compare with the right text in code.
5. As a developer, I want at most 10 menu options, then the number of the others as a link to the full list, so that the hover stays readable.
6. As a developer, I want a link to Fetch Commerce Attribute Details when the options of a menu attribute were never fetched, so that I know how to get them.
7. As a developer, I want the matching `_t` or `_l` attribute named, so that I find the header or line version quickly.
8. As a developer, I want the match to come from the name and the same Commerce process only, so that I am never pointed at an unrelated attribute.
9. As a developer, I want the same facts for an attribute name inside a Return string, so that it does not matter where I hover.

### Names that are not found (#15)

10. As a developer, I want a name in a Commerce library that is not found to say so, so that I notice a typing mistake.
11. As a developer, I want a link to Fetch Commerce Attributes there, so that I can update an old list.
12. As a developer, I want that link to use the Environment of my Script, so that I do not have to choose it again.
13. As a developer, I want CPQ to be contacted only when I click, so that hovering never sends anything.
14. As a developer, I want a Util library to say that the name is not a parameter and that it cannot read quote attributes, so that I understand why it fails.
15. As a developer, I want a different text when the attributes were never fetched, so that a correct name is not called wrong.

### Local variables and parameters (#15)

16. As a developer, I want the type of a local variable when the code makes it certain, so that I use it correctly.
17. As a developer, I want no type when it is not certain, so that I am never misled.
18. As a developer, I want the first value of a local variable and a link to its line, so that I see where it comes from.
19. As a developer, I want the number of times it is assigned, so that I know whether it changes later.
20. As a developer, I want a long first value shortened, so that the hover stays readable.
21. As a developer, I want a loop variable described as one, so that I know that it has no first value.
22. As a developer, I want a parameter to show its type and that it is declared in the Meta file, so that I know where to change it.

### Skipped checks page (#22)

23. As a developer, I want one page with the Ignored warnings and the Unverified variables of an Environment, so that I can check them before a release.
24. As a developer, I want to open it with a command and by right-clicking an Environment, so that I find it from where I am.
25. As a developer, I want it to use the Environment of the active Script, or ask me when there is none, so that it opens quickly.
26. As a developer, I want only the Scripts of Selected processes and Util libraries, so that it matches the rest of the extension.
27. As a developer, I want each row to show the Script, the line number, the rule or names and the text of the line, so that I can often judge it without opening the file.
28. As a developer, I want a click on a row to open the Script at that line, so that I can fix it there.
29. As a developer, I want one row per rule when a comment lists several, so that I can judge each one.
30. As a developer, I want an Ignored warning that is no longer needed to be marked, so that I can remove its comment.
31. As a developer, I want those rows first in the list, so that I clean them up first.
32. As a developer, I want the number of rows in each section title, so that I see the amount at once.
33. As a developer, I want text I have not saved yet to be used, so that the page matches my editor.
34. As a developer, I want a Refresh button, so that I can update the page after my changes.
35. As a developer, I want a clear text when a section is empty, so that I know that nothing was found.
36. As a developer, I want the page to be red for production, so that I notice the live site.
37. As the owner of customer code, I want the page to stay on my PC, so that no code is sent anywhere.

### Left-out files (#23)

38. As a developer, I want to right-click a `.bml` file and choose Leave Out of Checks, so that I no longer see warnings I will not fix.
39. As a developer, I want to do the same with a folder, so that a whole vendor package is left out at once.
40. As a developer, I want Include in Checks to undo it, so that I can change my mind.
41. As a developer, I want a syntax error in a Left-out file to stay visible, so that I still notice broken code.
42. As a developer, I want Validate, Save and Deploy to work as before on a Left-out file, so that I can still publish it.
43. As a developer, I want the Pre-Publish Check to skip Left-out files and say how many, so that nothing is hidden silently.
44. As a developer, I want to be told when every file to check is left out, so that I do not mistake it for a passed check.
45. As a team, we want the choice kept in the rules file, so that everyone has the same Left-out files.
46. As a developer, I want my other rule settings kept when the extension writes that file, so that I lose nothing.
47. As a developer, I want a rules file that cannot be read to be left alone, with a message, so that my text is not overwritten.
48. As a developer, I want a message when I include a file whose folder is left out, with the offer to include the folder, so that I understand why it is still left out.
49. As a developer, I want open files checked again straight after the change, so that I see the effect.
50. As a developer, I want to edit the list by hand with completion and a check, so that I can manage it in the file too.
51. As a developer who uses AI, I want the diagnostics tool to say that a file is left out, so that the AI does not report it as free of problems.
52. As a developer, I want Unverified variables in a Left-out file to stay on the skipped checks page, marked as left out, so that they are not forgotten.

### Duplicate declaration (#24)

53. As a developer, I want a quick fix that removes the first declaration, so that I do not have to do it by hand.
54. As a developer, I want the fix only when it is certain to be safe, so that it never changes what my Script does.
55. As a developer, I want a comment on the removed line kept, so that I lose no notes.
56. As a developer, I want one undo to bring the line back, so that I can try it without worry.
57. As a developer, I want the warning to suggest another name for the second object, so that I know what to do when I meant two.
58. As a developer, I want the warning to stay when there is no fix, so that I still know about it.

## Implementation Decisions

**Hover**

- Oracle documents `required` and `dateModified` for commerce attributes. It documents no read-only flag and no general hidden flag, so neither is shown. The `hideFor…` fields are not used.
- `required` is added to the saved attributes. It is optional: files saved before this version stay valid and show nothing until the attributes are fetched again. `dateModified` is saved already.
- Menu options are read from the saved attributes. They are there only after Fetch Commerce Attribute Details. The link to the full list opens the saved attributes file at that attribute.
- Two attributes match when they are in the same Commerce process, one is a Header attribute ending in `_t`, the other a Line attribute ending in `_l`, and the rest of the name is equal. Names are compared as BML names.
- A name is "not found" when it is not a parameter, a system name, a constant or a known attribute, and never gets a value in the Script. Wherever the editor also reports the name, the hover and the warning must not contradict each other.
- The type of a local variable comes from the existing type inference, which answers only when it is certain.
- The first value is the text of the first assignment in document order, on one line and shortened to 80 characters.
- Commands behind hover links are added to the existing list of allowed hover commands. The fetch commands accept the Environment, so that nothing is asked.
- Completion shares the attribute text with the hover. It gets Required and Last modified, but no links.

**Skipped checks page**

- The command is **BML: Show Skipped Checks**. The page has two sections: Ignored warnings and Unverified variables. It has no actions other than opening a line and Refresh.
- A new pure module makes the list from the Scripts of one Environment. It reads the comments with the same code that applies them in the editor, so a `//bml-ignore` inside a string never counts.
- An Ignored warning is no longer needed when the rule reports nothing on that line without the comment. Rules that only the Pre-Publish Check runs count too. It is not marked when that cannot be judged: the rule is turned off, or the file is left out. An unknown rule name is marked as unknown.
- The page is built with the shared page pieces from the UI guide and gets the place of the Environment.
- Scripts of processes that are not selected are never read (ADR 0011). Loose scripts inside the Environment's folder are included.

**Left-out files**

- The rules file gets a second, optional list beside `rules`, named `leftOut`, with paths relative to its own folder, with `/` between folders. A path ending in `/` is a folder and covers everything below it. There are no wildcards. Letter case does not matter.
- A rules file with only `leftOut`, or only `rules`, is valid. The JSON schema covers both.
- The lists of all rules files above a Script are added together. This differs from `rules`, where the nearest file wins.
- The commands write to the rules file in the Environment's folder, or in the workspace folder for a file outside an Environment. They create it when it does not exist, and remove the empty list after the last entry is included again.
- One shared function decides whether a file is left out. The editor, the Pre-Publish Check, the skipped checks page and the AI diagnostics tool all use it.
- In a Left-out file only the `syntax` rule reports. The message about a process that is not selected also stays.
- Script status, colours, auto-validate and Validate All Modified Files do not change.
- Leave Out of Checks and Include in Checks are in the right-click menus of the File Explorer (files and folders) and of Scripts in the Argano CPQ Explorer, and in the Command Palette for the active Script. Where a menu cannot know the state, both are shown, and the one with nothing to do says so.

**Duplicate declaration**

- The fix is offered only when all of these are true: both declarations are in the same list of statements, nothing between them reads the variable, nothing between them can leave the loop or the Script, and the first declaration's arguments are only literal values.
- The rule decides this and passes it on with the warning. The quick fix does not judge again.
- The fix deletes the whole line when nothing else is on it. Otherwise it deletes only the statement and keeps the comment or other code.
- There is no fix that renames the second one, because the extension cannot know which later lines belong to which object.

## Testing Decisions

A good test checks what the user gets (hover text, warnings, the text after a fix, list rows, the content of the rules file), not how it is made. No test reads source text to prove behaviour where the behaviour itself can be called.

Proposed seams, highest first:

1. **Hover** (exists): every kind of hover above, including attributes files from before this version. Prior art: the attribute hover tests.
2. **Diagnostics of one Script** (exists): Left-out files, the changed duplicate message, and when the fix is offered. Prior art: the duplicate declaration, suppressions and quick fix tests.
3. **Fix result** (exists for other fixes): the Script text before and after. After a fix, the same warning is gone. Both CRLF and LF are tested.
4. **Skipped checks list** (new, pure): Scripts in, rows out, including unneeded, unknown and left-out rows.
5. **Rules file editing** (new, pure): file text and a path in, new file text or a refusal out.
6. **Pre-Publish audit** (exists): the count of Left-out files, and the case where all are left out.
7. **Webview tests** (exist): the new page, including the shared-design test, which must not be loosened.
8. **Manifest tests** (exist): commands, menus and the JSON schema.
9. **End-to-end**: leave a file out and include it again, open the skipped checks page and jump to a line, apply the duplicate fix and undo it.

By hand at the end: the look of a hover with all facts, the page in a light, dark and high contrast theme, and one Fetch Commerce Attributes on a non-production site to see that `required` arrives.

## Out of Scope

- Read-only, hidden and `potentialStates` of an attribute.
- Attributes for configuration scripts (#17, batch F) and the `WRONG` mark (#16, batch B).
- Removing comments from the skipped checks page, and one page for several Environments.
- Wildcards in the list of Left-out files.
- Renaming the second object of a Duplicate declaration.
- Fixing every Duplicate declaration at once.

## Further Notes

- Batch A (0.1.103) changed the hover, the Explorer and the menus, and is on `main`. The missing-index text in the table hover comes from the shared index rule: leave it as it is.
- An older version of the extension ignores a rules file that has only `leftOut`, and reports it as invalid in its log. This does no harm.
- Tickets: `.scratch/batch-c-editor-checks/issues/`, 01 to 07.
- Release as one version, with batch mode from `AGENTS.md`. Update the hover, ignoring and Pre-Publish parts of the user guide, `README.md` where needed, and add the shared "left out" rule to `AGENTS.md`.
- The repository is public: use made-up names in tests, tickets and commit messages.

## Later additions (user decisions, 2026-12-26)

1. The Metadata panel has a button **Leave Out of Checks** / **Include in Checks**.
2. A Left-out file says "not checked" beside its name in the Argano CPQ Explorer and in the language status.
3. The attribute hover shows the User Description, or the description from CPQ when there is none, and a link **Show in Attributes panel**.
4. The Skipped checks page has one button on each row: it removes that rule from the comment, or marks the variable as verified. It changes one line in the editor and never saves.
5. The page has a third section with what the rules files turn off: rules set to `off`, and Left-out files and folders.
6. A second quick fix for a Duplicate declaration asks for a new name for the second object, and changes the second declaration and every later use. It is not offered when a later use could mean either object. A name that the Script, its parameters or its attributes already use is refused with a message. It never saves.
