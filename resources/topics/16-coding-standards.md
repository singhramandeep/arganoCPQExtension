# BML coding standards (Oracle best practices)
tags: coding standards style naming convention header comment indentation braces constant variable array dict records boolean readability review

#Last modified by Raman
#Last Udpated 11-12-2026

From Oracle's "BML Coding Best Practices", plus the team's rules. Oracle-only structural/inline style (no team overlay): `19-oracle-bml-style.md`.

## Header comment
Every script starts with a header describing it:
```bml
/*
 * Name:        calculateLineDiscounts
 * Location:    Commerce > Transaction > Library Functions
 * Description: Sets netPrice_l on each root line from the discount table.
 * Parameters:  none
 * Returns:     String (attribute update string)
 * Cautions:    Runs on every save; keep it fast.
 * History:
 *   Name        Date        Comments
 *   J. Doe      2026-01-15  Created
 */
```
Mark major sections with a short comment saying what they do (like chapters), and keep related lines together.

## Naming
| Kind | Rule | Example |
|---|---|---|
| Variable | lowerCamelCase, no underscores, describes itself | `totalListPrice = 0.0;` |
| Constant | UPPER_CASE with underscores | `ITEM_DELIM = "*@*@*";` |
| Array | suffix `List`, `Arr`, `Array` or `2D` | `docNumList`, `upgradedPartsArray`, `partsData2DArray` |
| Dictionary | suffix `Dict` and a comment explaining key and value | `sequenceNumDict = dict("string"); // Key: Document Number, Value: Sequence Number` |
| Record set | suffix `Records`; the loop variable is the singular | `for partRecord in partRecords {` |
| Boolean | prefix `is` or `has` (except standard ones like `debug`) | `isUpgrade`, `hasRelatedLicense` |

## Layout
- Indent each nested block by exactly one tab.
- Open `{` at the end of the line; nothing after it on that line.
- Close `}` on its own line; nothing else on that line (the only exception is hard-coded 2-D array literals).
- One statement per line (never two `;` on one line).
- Always put a single argument in parentheses: `not(hasLicensing)`, not `not hasLicensing`.
- Split very long statements (long concatenations) across several lines.
- Put `print` statements in a debug-flag `if` block.
- If there are a lot of exit points in the code, ensure that there is only 1 return statement . Maybe you can try to do early standalone returns only for the invalid scenarios/inputs

## Team rules
- Convert non-String values with `string()` before appending; build results with `stringbuilder()`.
- declare variables before using them 
- print statements should be avoided instead of debugging
- Guard inputs (`isnull`, `""`, `isnumber`) before converting or using them — **except** for CPQ-guaranteed fields: `requestedQuantity_l` (never null, blank, or `0`), `_document_number` (text, never blank, numeric `>= 1`, unique per line), and quote header/line price fields (never negative; only guard against `0` when dividing). Do not add redundant defensive checks for these.
- No `bmql` or `urldata` inside line loops.
- Read standard header attributes directly by variable name (e.g. `_system_buyside_id`, `_transaction_document_number`, `_transaction_customer_id`) and line attributes as `line.<name>` (e.g. `line._part_number`, `line._price_list_price_each`). Never use placeholder strings for CPQ attributes.
- Reserve placeholders only for external values the user must supply (such as external API URLs or credentials). If a common `_t` / `_l` attribute name is unknown, ask the user to confirm it.
- No hard-coded credentials or environment URLs.
- Every script ends with `return` (return `""` when there is nothing to return).

## Before and after
Not following the standards:
```bml
x=0; s="";
for l in transactionLine { if(l.discountPercent_l>10) { x=x+1; s=s+l._document_number+"~flag_l~true|"; } }
return s;
```
Following them:
```bml
/*
 * Name:        flagHighDiscountLines
 * Location:    Commerce > Transaction > Library Functions
 * Description: Sets highDiscount_l on lines above the discount threshold.
 * Parameters:  none
 * Returns:     String (attribute update string)
 */
DISCOUNT_THRESHOLD = 10.0;
flaggedCount = 0;
result = stringbuilder();

// Flag lines above the threshold
for line in transactionLine {
	if (line.discountPercent_l > DISCOUNT_THRESHOLD) {
		flaggedCount = flaggedCount + 1;
		sbappend(result, line._document_number, "~highDiscount_l~true|");
	}
}

// Header summary
sbappend(result, "1~highDiscountLineCount_t~", string(flaggedCount), "|");
return sbtostring(result);
```
What changed: header comment, named constant, descriptive names, one statement per line, tab indents, `{` at line end and `}` alone, string builder instead of `+`, `string()` on the Integer.
