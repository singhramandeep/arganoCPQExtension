# Oracle BML coding style (structural and inline)
tags: oracle style readability header section indentation braces naming constant camelcase array dict records boolean print parentheses

Summarized from Oracle's **BML Coding Best Practices** help topic. Goal: code that another programmer can scan, debug, and change safely. For Argano team overlays (string builders, CPQ attribute guarantees, no `bmql` in line loops), see `16-coding-standards.md`.

## Structural style

### Function header
Start every script with a header that covers the whole function:

- Script or function name (useful for global BML search)
- Where it lives in CPQ (for example Commerce → Transaction → Library Functions)
- Parameters and return type
- Short description and any cautions for editors
- Author, dates, and a short history of who changed what

```bml
/*
 * Name:        notifyManagers
 * Location:    Commerce > Transaction > Library Functions
 * Parameters:  none
 * Returns:     String
 * Description: Sends manager notifications after quote save.
 * Cautions:    Keep under save-path time limits.
 * History:
 *   Name        Date      Comments
 *   John Doe    1/1/19    Created
 *   Jane Doe    5/1/19    Added additional managers to notifications
 */
```

### Major and secondary sections
- Mark **major** sections with a short banner-style comment: purpose, who wrote or last touched it, and when. Treat them like chapters (for example pricing load, line loop, return string).
- Mark **secondary** sections the same way when a major block has distinct sub-tasks.
- Prefer visual contrast so someone can skim a large Commerce script without reading every line.

### Group related lines
Keep lines that implement one piece of behaviour next to each other. Proximity tells the reader which statements belong to which feature (helps debugging, changes, and extensions).

### Indentation and braces
- Indent each nested block by exactly one tab relative to its parent.
- Put `{` at the **end** of the line that opens the block; put nothing after it on that line.
- Put `}` alone on its line (start and end of that line).
- Exception: inner rows of a hard-coded 2-D array literal may keep braces compact on one line.

## Inline style

### Naming
| Kind | Convention | Example |
|---|---|---|
| Constant | All caps, words separated by `_` | `ITEM_DELIM = "*@*@*";` |
| Variable | lower camelCase, no underscores | `totalListPrice = 0.0;` |
| Array | Suffix `List`, `Arr`, `Array`, and/or `2D` | `docNumList`, `partsData2DArray` |
| Dictionary | Suffix `Dict` plus a Key/Value comment on the declaration | `sequenceNumDict = dict("string"); // Key: Document Number, Value: Sequence Number` |
| Record set | Suffix `Records`; loop variable is singular `…Record` | `for partRecord in partRecords {` |
| Boolean | Prefix `is` or `has` (yes/no); `debug` is an allowed exception | `isUpgrade`, `hasRelatedLicense` |

Names should describe themselves: `totalListPrice` is clearly the sum of line list prices. Dictionary Key/Value comments may be skipped only when the name is the usual `for …Record in …Records` pattern.

### Statement shape
- One statement per line (never two `;` endings on the same line).
- Always parenthesize a single function argument: `not(hasLicensing)`, not `not hasLicensing`.
- Split very long lines (especially long concatenations) across several lines.
- Keep `print` calls out of dense logic; prefer a debug-flag `if` block when that stays readable.

```bml
DEBUG = false;
if (DEBUG) {
	print("totalListPrice: " + string(totalListPrice));
}
```

## How this relates to other topics
- `16-coding-standards.md` — same Oracle baseline plus Argano team rules and a before/after example.
- `14-debug-performance.md` — debug flags, timing, and performance anti-patterns.
