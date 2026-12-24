# Setting header and line attributes (the update string)
tags: set update attribute header line return string tilde pipe document number 1~ modify action stringbuilder sbappend clear value arrayset setattributevalue jsonarrayrefid

A commerce modify script does not assign attributes. It **returns a String** that CPQ applies:
```
<documentNumber>~<attributeVarName>~<value>|
```
- Header attributes use document number `1`; line attributes use the line's `_document_number`.
- Every entry ends with `|`; entries are concatenated into one String.
- An empty value clears the attribute: `1~notes_t~|`.
- Values must not contain `~` or `|`. Strip them from text you did not write: `replace(replace(text, "~", " "), "|", " ")`.
- If the same attribute appears twice, the **last** entry wins.
- Only attributes the code reads go into the metadata; written-only attributes do not (`03-meta-json.md`).

## Rule 1: every value must be a String
Wrap every non-String value with `string()`: Integer, Float and Boolean variables and attributes, arithmetic results, `getfloat`/`getint`/`atof`/`atoi` results, typed `jsonget` results, values from non-String dictionaries. Never convert a value that is already a String: CPQ documents that as a compile error, so check the attribute's type when unsure.
- Money: `string(round(x, 2))`.
- Dates: `datetostr(date, "yyyy-MM-dd HH:mm:ss")` (`23-dates.md`).
```bml
sbappend(result, "1~quoteTotal_t~", total, "|");            // wrong: total is a Float
sbappend(result, "1~quoteTotal_t~", string(total), "|");    // right
```

## Rule 2: build with a string builder
Use `stringbuilder()` / `sbappend()` / `sbtostring()`, not `+`, especially in loops. `sbappend` takes any number of values. A single fixed entry may be returned directly: `return "1~quoteStatus_t~PENDING|";`

## Header and lines together
```bml
result = stringbuilder();
total = 0.0;
for line in transactionLine {
	if (line._parent_doc_number == "") {                       // root lines only
		netPrice = line.listPrice_l * (1 - line.discountPercent_l / 100);
		total = total + netPrice * line.requestedQuantity_l;
		sbappend(result, line._document_number, "~netPrice_l~", string(round(netPrice, 2)), "|");
	}
}
sbappend(result, "1~quoteTotal_t~", string(round(total, 2)), "|");
isApprovalRequired = total > 100000;
sbappend(result, "1~approvalRequired_t~", string(isApprovalRequired), "|");   // Boolean
return sbtostring(result);
```

## Scope and repeated sets (return string warnings)
- The document number chooses the scope: `1` writes a **header attribute**; `2`, `3`, … (or `line._document_number` followed by `"~attr~"`) writes a **line attribute**. A line attribute after `1~`, or a header attribute after a line number, is accepted by CPQ but never applied. The editor reports it as `return-string-scope`.
- Attribute names inside a return string do not need an entry in the script's `-meta.json`. Type them exactly as `attributes.json` spells them, so without the `_transaction` prefix that reading a header attribute needs: completion offers them after `1~` (Header) or after a line write (Line), and accepting one inserts `name~`.
- Setting the same attribute twice in one sequential block: only the last set takes effect, so the earlier set is `return-string-overwritten`. Setting it once in `if` and once in `else` is correct and not reported.

```bml
if (line.holdCode_l == "") {
	sbappend(result, line._document_number, "~netPrice_l~", "0", "|");   // line attribute, valid
} else {
	sbappend(result, line._document_number, "~netPrice_l~", string(price), "|");   // other branch, valid
}
```

## Combining other libraries' results
```bml
result = stringbuilder();
sbappend(result, commerce.updateStatus_c("CANCELLED"));      // returns an update string
sbappend(result, "1~cancelReason_t~", reason, "|");
return sbtostring(result);
```

## Setting a commerce arrayset
Return the rows as a JSON array text; each row is an object keyed by the arrayset's column variable names. (Configuration arraysets work differently: `29-config-arraysets.md`.)
```bml
rows = jsonarray();
for memberRecord in memberRecords {
	row = json();
	jsonput(row, "memberName_c", get(memberRecord, "UserName"));
	jsonput(row, "memberEmail_c", get(memberRecord, "UserEmail"));
	jsonarrayappend(rows, row);
}
result = stringbuilder();
sbappend(result, "1~teamMembers_arrayset_c~", jsonarraytostr(rows), "|");
return sbtostring(result);
```
Reading and changing existing rows: `19-json-arraysets.md`.

## Alternative: setattributevalue()
Oracle also provides a direct setter:
```bml
setattributevalue("quoteStatus_t", "PENDING");                          // header
setattributevalue(line._document_number, "netPrice_l", netPrice);       // line
setattributevalue(1, "teamMembers_arrayset_c", jsonarrayrefid(rows));   // arrayset
```
- The value's type must match the attribute (no `string()` needed). Dates may be Date or text; Currency/Float accept Float or Integer.
- Only in Advanced Default (header; line Before/After Formulas), Advanced Modify Before/After Formulas (header and line), and commerce libraries called from those. Not for dynamic menu attributes. Commerce attributes only.
- The team uses the return string; use `setattributevalue` only in those contexts when it is clearer.

## Common mistakes
- A non-String value appended without `string()`.
- A missing `|`, including in error branches (`return "1~error_t~" + msg;` lacks it).
- `+` concatenation in loops.
- Text with `~` or `|` written without cleaning.
