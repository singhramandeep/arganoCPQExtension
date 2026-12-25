# Spec: Batch A, Explorer

Status: ready-for-agent. Kept as a local file by user decision (2026-12-25), not as a GitHub issue.
Items from `TODO.md`: #4, #9, #10, #11, #12, #36, #45, #48. Branch: `batch/explorer`. Terms are those of `GLOSSARY.md`.

## Problem Statement

A developer uses the Argano CPQ Explorer to find their way around an Environment, but it leaves out much of what they need:

- All Data tables are in one long list, although CPQ keeps them in folders.
- Nothing shows which Indexes of a Data table are used, unused or missing, or which tables are large. A slow query is found only after it is slow.
- Key columns hide missing indexes, because a `WHERE` on a key counts as fine today.
- The number of Scripts and their size are not shown. The download message counts all files, not Scripts.
- The colours and letters on Scripts are not explained anywhere.
- Manage Customer Environments is hard to find once a customer exists. The item in the bottom bar disappears when no `.bml` file is open.
- The Markdown files with attributes and libraries can only be found in the File Explorer.
- A Script has few right-click actions, and there are two separate commands to create and update its Meta file.

## Solution

The Explorer shows Data tables in their Data table folders, with their Indexes below them in colour, and marks Large tables. Each level shows how many Scripts and lines it holds. A legend, a link to Manage Customer Environments and the metadata files are always one click away. Right-click menus have the actions people need. Key columns no longer count in any warning or tip about indexes.

## User Stories

### Data table folders (#12)

1. As a developer, I want Data tables grouped by their Data table folder, so that I find a table where I know it from CPQ.
2. As a developer, I want `_default` to be the first folder and the others sorted by name, so that the order is predictable.
3. As a developer, I want the number of tables beside each folder, so that I know what to expect before I open it.
4. As a developer, I want a warning mark on a folder that holds a table with a problem, so that I find problems without opening every folder.
5. As a developer, I want a table without a folder in older metadata to appear under `_default`, so that no table is lost.

### Indexes (#45)

6. As a developer, I want to open a Data table in the tree and see its Indexes, so that I know what I can filter on.
7. As a developer, I want a used Index in green, so that I know it is worth keeping.
8. As a developer, I want an unused Index in red, so that I can think about removing it.
9. As a developer, I want an Index in grey when it is not certain, with the reason in the tooltip, so that I do not remove one that a query needs.
10. As a developer, I want a missing index in orange below its table, so that I see which column needs one.
11. As a developer, I want the number of queries in the tooltip of each Index, so that I can judge how much it matters.
12. As a developer, I want the tooltip to hint that I should optimise the table's Indexes when some are missing, so that I know what to do.
13. As a developer, I want a click on a table to open its page as today, so that my habits still work.
14. As a developer, I want no arrow on a table without Indexes and missing indexes, so that I do not open an empty row.
15. As a developer, I want Key columns ignored in every index warning and tip, so that a real missing index is never hidden.
16. As a developer, I want the same rule in the tree, the table page, the report, the hover and the editor warning, so that they never disagree.
17. As a developer, I want the colours to update after a scan or Reanalyze table, so that they match my Scripts.

### Large tables (#48)

18. As a developer, I want a Large table to show its number of records and another icon, so that I am careful when I query it.
19. As a developer, I want the number of records and its date in the tooltip of every table, so that I know how current it is.
20. As a developer, I want the fetch step to read the number of records of all tables, so that I do not have to open each one.
21. As a developer, I want the fetch step to carry on when one count fails, so that one bad table does not stop it.
22. As a developer, I want a Large table with a missing index first in its folder and first in the report, so that I fix the most urgent problem first.
23. As a developer, I want its tooltip to say that queries may be slow, so that I understand why it is urgent.
24. As a developer, I want one Reanalyze table button on the table page, so that I refresh everything about that table at once.
25. As a developer, I want Reanalyze table to check my Scripts even when CPQ cannot be reached, and to say which parts are old, so that I still get what is possible.
26. As a developer, I want to see when the table was last analysed, so that I can trust the page.

### Reports and AI

27. As a developer, I want the data tables report to list used, unused and missing Indexes per table and the free index places, so that I can plan changes in CPQ.
28. As a developer, I want missing indexes sorted by number of queries, so that the few places go to the most useful columns.
29. As a developer, I want the PDF report to have the same content as the Markdown one, so that I can send either.
30. As a developer who uses AI, I want the AI to filter on an Index, and always on a Large table, so that its queries are fast.
31. As a developer who uses AI, I want the AI to tell me which column needs an Index when none fits, so that I can add it.
32. As a developer who uses AI, I want the data table tool to return the number of records, so that the AI knows which tables are large.
33. As the owner of the extension, I want the limits of 5 Indexes and 5,000 records in the data tables topic, so that I can find and change them later.

### Counts (#10)

34. As a developer, I want the number of Scripts, lines and undeployed Scripts on the Environment, BML, Util Libraries, Commerce and each Commerce process, so that I know the size of each part.
35. As a developer, I want the code, comment and blank lines and the number of comment blocks in the tooltip, so that I see the split without a crowded row.
36. As a developer, I want a line with code and a comment to count as code, so that the numbers are fair.
37. As a developer, I want every line of a comment block to count as a comment line, so that header comments and commented-out code are included.
38. As a developer, I want the split of one Script in its tooltip, so that I can judge a single Script.
39. As a developer, I want only Selected processes counted, so that the numbers match what the Explorer shows.
40. As a developer, I want counts to update after a save and a download, but not while I type, so that the tree stays quick.
41. As a developer, I want the download message to name the number of BML Scripts beside the number of files, so that the number means something.

### Legend, links and files (#36, #11, #9)

42. As a developer, I want an information button in the Explorer's title bar that opens a legend, so that I can look up a colour or letter at any time.
43. As a developer, I want the legend to cover Script colours, the letters N, M, V and S, the other marks, the Index colours and the Large table icon, so that one page explains everything.
44. As a developer who does not see colours well, I want each colour explained in words too, so that I do not depend on colour.
45. As a developer, I want a gear button in the title bar that opens Manage Customer Environments, so that it is always there.
46. As a developer, I want the item in the bottom bar to stay visible in a BML project when no Script is open, so that I can always get to my environments.
47. As a developer, I want that item hidden in projects without BML and without customers, so that it is not in the way.
48. As a developer, I want the bottom bar to stay red for production, so that I notice the live site.
49. As a developer, I want to right-click an Environment and open its settings, so that I do not have to pick it again.
50. As a developer, I want a Metadata Files group per Environment with the library directory, the system attributes and the common variables of each Selected process, so that I can open them from the Explorer.
51. As a developer, I want these files to open in the normal editor, so that I can type User Descriptions.
52. As a developer, I want a missing file to say which Setup step creates it, so that I know what to run.

### Right-click menus (#4)

53. As a developer, I want to copy a Script's variable name, so that I can paste it into code.
54. As a developer, I want to copy an attribute's BML name, so that the pasted name works in code.
55. As a developer, I want to copy the name of a Data table or Index, so that I can paste it into a query.
56. As a developer, I want to show a Script in the File Explorer, so that I can work with its files.
57. As a developer, I want one Generate / Update Metadata entry that is always there, so that I do not need to know whether a Meta file exists.
58. As a developer, I want the same action as a button in the Metadata panel, so that I can use it where I see the metadata.
59. As a developer, I want text I am typing in the Metadata panel saved before the update, so that I lose nothing.

## Implementation Decisions

**Data tables**

- The tree becomes Data Tables, Data table folder, Data table, Index. CPQ returns one folder name per table and no parent folder, so there is one level of folders.
- The existing Explorer view model for Data tables decides folders, order, Index state, texts and marks. The tree view only draws them.
- An Index has one of four states: used, unused, not certain, missing. It is *not certain* when no query is seen to use it and either the usage was never analysed, or a query on that table builds its `WHERE` clause while it runs. A query without any `WHERE` clause does not make it uncertain.
- The number of queries is counted from the saved Data table usage, matching names without regard to case.
- One shared rule decides whether a `WHERE` column lacks an Index. It looks at Index only, never at Key, and the tree, table page, report, hover and editor warning all use it. The Key column stays visible as a fact on the table page and in the hover table; it only stops counting in warnings and tips. The texts that say "nor a key" change.
- Colours: green used, red unused, grey not certain, orange missing. Theme colours only. On a table row, orange still means a missing index and red undeployed changes. A Large table is shown by text and icon, never by a colour.
- Order in a folder: Large tables with a missing index first, then by name.
- The limits (5 Indexes per table, more than 5,000 records for a Large table) are constants in one shared module, with no setting. The data tables topic states both, and a test fails when topic and code differ. The limit of 5 comes from Oracle's 18B release note and is not confirmed for newer releases.
- A table whose Indexes fill all places gets a simple hint to optimise its Indexes. The extension does not suggest which one to replace.

**Record counts**

- Fetch Data Tables reads the count of every table, with the existing request for one row and a total, a few at a time, with progress and cancel. It never reads records. A failed count keeps the earlier value and date, is logged, and the step still succeeds.
- Reanalyze table replaces Scan scripts and Refresh row count. In order: columns and Indexes from CPQ, record count, then all queries in the Scripts of the Selected processes. A failed CPQ part does not stop the scan, and the page names what is old. The tree is refreshed afterwards.
- All requests go through the existing CPQ request function. Nothing calls CPQ on its own.

**Report, topic and AI**

- The Markdown and PDF reports share one model. It gains per table the used, unused, not certain and missing Indexes, the free places, and a Fix first section for Large tables with a missing index. The report asks for live counts as before.
- The bundled AI rules and the data tables topic say: filter on an Index, always on a Large table, and tell the user which column needs one if none fits. Advice to prefer Key columns is removed. The Cursor/Antigravity and Claude Code versions come from the same text.
- The find data table AI tool returns the number of records and its date when known.

**Counts**

- A new pure module splits a Script into code, comment and blank lines and counts `/* */` blocks. Every line is exactly one kind. A line with any code is code. A comment marker inside a string is not a comment. An empty line inside a block is a comment line. Several `//` lines in a row are not a block.
- Row text: `42 scripts · 12,480 lines · 3 not deployed`, without the last part when it is zero. The tooltip has the split.
- Counts are kept in memory per file and read again only when the file changed. Only Scripts shown in the Explorer count. Loose scripts do not.
- The download message has the form "Downloaded 240 BML scripts (512 files) from …".

**Legend, links and files**

- The legend is a page in the shared design (`docs/UI-GUIDE.md`). Its Script rows come from the same source as the marks in the tree, so they cannot differ.
- The information, gear and refresh buttons are in the Explorer's title bar.
- The existing environment item in the bottom bar shows customer and Environment for an open Script, and "Argano CPQ" otherwise. It is hidden in a workspace with no BML and no customers.
- The Metadata Files group lists existing files and, for a missing one, the Setup step that creates it, with its title from the shared function for step titles. Files of processes that are not selected are never listed (ADR 0011).

**Menus**

- Copy variable name copies the bare name of a Script, without `commerce.` or `util.`. For an attribute it copies the BML name decided by the shared attribute list module (ADR 0010).
- Generate / Update Metadata creates the Meta file when there is none and updates it otherwise. The two existing command identifiers keep working for shortcuts, and the Command Palette and menus show only the new entry.

## Testing Decisions

A good test checks what the user gets (rows, texts, order, colours, copied names), not how it is made. No test reads source text to prove behaviour where the behaviour itself can be called.

Agreed seams, highest first:

1. **Explorer view model for Data tables** (exists): folders, order, the four Index states, Large tables, texts and tooltips. Prior art: the data tables explorer tests.
2. **Line counting** (new, the only new seam): one table of inputs with the expected split.
3. **Existing seams for each check**: missing-index rule, report model, hover, editor diagnostics, AI lookup tool. Each gets a Key-only case.
4. **Webview tests**: the legend and the changed table page, including the shared-design test, which must not be loosened.
5. **Manifest tests**: menus, title bar buttons and commands exist and show for the right rows.
6. **Topic test**: the two limits in the topic equal the constants.
7. **End-to-end**: the new commands run in VS Code (copy names, Generate / Update Metadata in both cases, open the legend, open a metadata file).

By hand at the end, on a non-production site: colours and icons in a light, dark and high contrast theme; Fetch Data Tables with counts; Reanalyze table with and without a connection; the bottom bar with and without a Script open.

## Out of Scope

- AI descriptions of Data tables, their date and their update button (#46, batch F).
- The Attributes panel (#7, batch B), which will later replace typing in the common variables file.
- Folders inside Data table folders: CPQ does not return them.
- Adding or removing Indexes in CPQ from the extension.
- A setting for the two limits.
- Reading records of a Data table for the marks.

## Further Notes

- The changelog must say that more missing-index warnings appear, because a `WHERE` on a Key-only column is now reported.
- Release as one version, with batch mode from `AGENTS.md`. Update `README.md`, which says that the hover warns when a filter column is not indexed, and the rules in `AGENTS.md` for the new shared modules.
- The repository is public: use made-up names in tests, tickets and commit messages.
