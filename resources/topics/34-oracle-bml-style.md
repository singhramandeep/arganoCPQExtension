# Oracle BML coding style: header, layout, naming
tags: oracle style readability header comment section indentation braces naming constant camelcase array dict records boolean print parentheses

From Oracle's "BML Coding Best Practices". Team rules on top of these: `32-coding-standards.md`.

## Header comment
Every new script starts with the library header. **BML: New Library** writes it.
```bml
/************************************************************************************************************
Library:     <library name> (<variable name>)
Author:      <author>
Date:        <DD/MM/YYYY> <HH:MM> <time zone>
Description: <what the script does>
Log:         <DD/MM/YYYY>    <author>    Initial creation
             <DD/MM/YYYY>    <author>    <what changed>
 ***********************************************************************************************************/
```
- The last `Log:` line says what changed most recently. Add one line for each change and keep the earlier ones.
- Say in the description what a caller or editor must know, such as that the script runs on every save.
- Parameters and the return type are in the `-meta.json`, not in the header.
- Keep the Oracle auto-generated header, if present, at the very top. The prompt history block goes right below the library header (see `bml-prompt-comment.instructions.md`).

## Sections
- Mark **major** sections with a short comment (what the block does), like chapters: constants, variables, lookups, line loop, result. Mark secondary sections the same way, with the comment on its own line directly above the sub-block.
- AI assistants write these comments, and the `// Key: …, Value: …` comment on a dictionary (see Naming), only as often as the user's `argano.bml.ai.inlineCommentEveryLines` setting allows; they are skipped when the setting is `0`.
- Keep the lines of one behaviour together.

## Layout
- Indent each nested block by exactly **one tab**.
- `{` at the end of the opening line, nothing after it.
- `}` alone on its line (exception: rows of a hard-coded 2-D array literal).
- One statement per line.
- Always parenthesise a single argument: `not(hasLicensing)`, not `not hasLicensing`; `not(isnull(x))`, not `NOT isnull(x)`.
- Split very long statements across lines.
- `print` only inside `if (DEBUG_PRINT) { }` (`31-debug-performance.md`).

## Naming
| Kind | Rule | Example |
|---|---|---|
| Constant | UPPER_CASE with `_` | `ITEM_DELIM = "*@*@*";` |
| Variable | lowerCamelCase, no underscores, self-describing | `totalListPrice = 0.0;` |
| Array | suffix `List`, `Arr`, `Array`, or `2D` | `docNumList`, `partsData2DArray` |
| Dictionary | suffix `Dict` + a Key/Value comment | `sequenceNumDict = dict("string"); // Key: Document Number, Value: Sequence Number` |
| Record set | suffix `Records`; loop variable singular | `for partRecord in partRecords {` |
| Boolean | prefix `is` / `has` (`debug` allowed) | `isUpgrade`, `hasRelatedLicense` |
Never name a variable after a BML function (`values`, `keys`, `json`, `string`, `len`, `sort`, `max`).
