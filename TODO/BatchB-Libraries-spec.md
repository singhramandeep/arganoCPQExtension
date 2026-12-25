# Spec: Batch B, Libraries and metadata

Status: ready-for-agent. Items from `TODO.md`: #1, #5, #7, #16, #38. Branch: `batch/libraries-metadata`. Terms are those of `GLOSSARY.md`. Decisions agreed with the user on 2026-12-25 and 2026-12-26 (26 questions).

## Problem Statement

- `Ctrl+N` opens an empty untitled file when the focus is in the Metadata panel, another Argano page or another Argano list.
- New Library asks its questions one by one in small boxes and in an unhandy order. New scripts start with a header that does not say who changed what.
- User Descriptions are typed into a Markdown table by hand. Nobody can order the attributes or say "do not use this one".
- The lists in the Metadata panel are alphabetical, so the attributes people need are hard to find.

## Decisions

### Ctrl+N (#1)

1. `Ctrl+N` (`Cmd+N`) runs **BML: New Library** in a `.bml` editor, in every list of the Argano CPQ side bar, and in every page of the extension. Elsewhere it keeps its normal job.

### New Library page and header (#5)

2. New Library is one page: kind, environment, process (Commerce only), library name, description, AI checkbox, variable name, author. Started from an Explorer group, the first fields are filled in.
3. The variable name is suggested from the library name until the user changes it. Commerce names get `_c`.
4. Library name, description, variable name and author are required. The author comes from `argano.bml.authorName`; a name typed on the page is saved there.
5. The checkbox "Update the description with AI before the first save or deploy" is off at first. The tick is remembered on this computer until the first Save or Deploy of that script.
6. Every new script starts with this header. Date and time are those of the computer, with its time zone name:

```
/************************************************************************************************************
Library:     <library name> (<variable name>)
Author:      <author>
Date:        <DD/MM/YYYY> <HH:MM> <zone>
Description: <description>
Log:         <DD/MM/YYYY>    <author>    Initial creation
 ***********************************************************************************************************/
```

7. With the tick, the first Save or Deploy asks an AI model for a description, through the model picker and permission of Script review. The user sees the text and accepts it or not. Accepted: header and `-meta.json` change before the script is sent. Declined, cancelled or failed: the user's own description stays and Save or Deploy continues.
8. Script review and Regenerate Code add a `Log:` line when their rewrite is applied, only when the script has a library header.
9. AI rules: new scripts get this header; each AI edit adds one short `Log:` line. The prompt history stays a separate block below with its own setting. Oracle's generated header stays at the very top. The bundled style guide shows this format only.
10. Move to CPQ Library adds the header when the script has no header comment. Other existing scripts are not changed.
11. A later change of the name or description in the Metadata panel does not change the header.

### Attributes panel (#7, #16)

12. A click on **Commerce Attributes**, on a process in it or on **System** opens the panel with that list selected; the arrow still expands the row. Right-click offers **Open Attributes Panel**.
13. One list per Selected process with Header and Line attributes, and one for the System attributes. Never combined (ADR 0011).
14. Columns: row number, variable name, label, type, description, User Description, number of uses, `WRONG` mark. Only User Description, order and mark can be edited. Changes are saved as they are made.
15. Header and Line show used attributes first; a checkbox shows the unused ones, a search box filters. System shows all.
16. Moved attributes form a fixed group at the top; the rest is sorted by use, then name. Each row has **To top**, **Up** and **Down**. The first Up puts a row at the end of the fixed group; Down on the last fixed row takes it out. The row number is the position in the list.
17. The fixed group starts with `bs_id`, `transactionID_t` (header), `_document_number`, `_parent_doc_number` (line) and `_system_buyside_id` (system), where the environment has them.
18. Notes are kept in `attribute-notes.json` (ADR 0013). An attribute that CPQ stops returning keeps its note.
19. The first run takes over the User Descriptions from the Markdown files. One that equals the CPQ description or label counts as not written; the panel shows the CPQ text as a hint and the Markdown file keeps showing it.
20. Each change writes the Markdown file again. Use counts change only with Analyze Code.
21. The Markdown files hold the fixed group first, also when unused, and leave out Wrong attributes. They point to the panel at the top and open for reading only from the Explorer.
22. A notes file that cannot be read is reported and never overwritten. Without fetched attributes the panel names the setup step.
23. **Copy from another environment**: same customer and process, fills only empty User Descriptions, adds marks and order where this environment has none, and says how many before it does so.
24. A Wrong attribute disappears from completion, the Metadata panel's lists, the Markdown files and the AI tools. A script that uses one gets the warning "Marked as wrong in the Attributes panel", which `//bml-ignore` can silence and which does not block Save or Deploy. Scripts and `-meta.json` files are never changed.
25. AI tools may read the notes files. The warning before a process folder is deleted covers them.

### Order in lists (#38)

26. The Metadata panel's lists, completion and equal results of the AI attribute search use the panel's order.

## Testing

Agreed places: unit tests for the header, notes, order, Markdown, completion, AI search and warning; page tests with the VS Code stand-in for the New Library page and the Attributes panel; end-to-end tests for the `Ctrl+N` set-up, creating a script and opening the panel. By hand: looks, the real key press, the AI description with a real model.

## Out of scope

Configuration attributes (batch F), an author search command, changing headers of existing scripts.
