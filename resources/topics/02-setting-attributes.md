# Setting header and line attributes (modify return string)
tags: set update attribute header line return string tilde pipe document number 1~ modify action stringbuilder sbappend clear value arrayset

A commerce modify script does not assign attributes directly. It **returns a string** that CPQ applies:

```
<documentNumber>~<attributeVarName>~<value>|
```

- Header (transaction / main document) attributes use document number `1`.
- Line attributes use the line's `_document_number`.
- Entries are separated by `|`. Several entries are concatenated into one string.
- An empty value clears the attribute: `docNum~attr~|`.
- Values must not contain `~` or `|`.

## Rule 1: every value must be a String
The update string is text, and `sbappend` / `+` can only append Strings. Convert every value that is not already a String with `string()`:
- Integer, Float, Boolean variables and attributes: `string(qty)`, `string(round(price, 2))`, `string(isApproved)`
- Results of `getfloat`, `getint`, `atof`, `atoi`, arithmetic, `jsonget(..., "float")` and similar
- Values from `get()` on a dictionary that is not `dict("string")`
- **When unsure of the type, convert with `string()`.** Converting a String again is harmless; forgetting the conversion is an error.

Keys and fixed text (`line._document_number`, `"~netPrice_l~"`, `"|"`) are already Strings.

```bml
// wrong: total is a Float
sbappend(result, "1~quoteTotal_t~", total, "|");
// right
sbappend(result, "1~quoteTotal_t~", string(total), "|");
```

## Rule 2: build the result with a string builder
Use `stringbuilder()` / `sbappend()` / `sbtostring()` instead of `+` concatenation. It is more efficient, especially in loops, and the team uses it as the default. `sbappend` takes any number of values, so each entry is one call:

```bml
result = stringbuilder();
sbappend(result, "1~quoteStatus_t~PENDING|");
return sbtostring(result);
```
A single fixed entry may be returned directly: `return "1~quoteStatus_t~PENDING|";`

## Several header attributes
```bml
result = stringbuilder();
sbappend(result, "1~approvalRequired_t~", string(approvalRequired), "|");   // Boolean
sbappend(result, "1~totalMargin_t~", string(round(totalMargin, 2)), "|");   // Float
sbappend(result, "1~lineCount_t~", string(lineCount), "|");                 // Integer
sbappend(result, "1~approver_t~", approverName, "|");                       // already a String
return sbtostring(result);
```

## Line attributes in a loop (preferred: string builder)
```bml
result = stringbuilder();
for line in transactionLine {
    if (line._parent_doc_number == "") {   // root lines only
        netPrice = line.listPrice_l * (1 - line.discountPercent_l / 100);
        sbappend(result, line._document_number, "~netPrice_l~", string(netPrice), "|");
    }
}
return sbtostring(result);
```
`netPrice` is a Float, so it is wrapped in `string()`.

## Header and lines together
```bml
result = stringbuilder();
total = 0.0;
for line in transactionLine {
    total = total + line.extendedPrice_l;
    sbappend(result, line._document_number, "~lineChecked_l~true|");
}
sbappend(result, "1~quoteTotal_t~", string(total), "|");
return sbtostring(result);
```

## Combining the results of other libraries
Modify libraries can call other modify libraries and append their strings:
```bml
result = stringbuilder();
sbappend(result, commerce.updateStatus_c("CANCELLED"));   // returns an update string
sbappend(result, "1~cancelReason_t~", reason, "|");
return sbtostring(result);
```

## Setting an arrayset (commerce)
This is for **commerce** arraysets only. Configuration arraysets are set with arrays instead (see "Setting arraysets in configuration").
A commerce arrayset attribute is set with its rows as a JSON array string (each row a JSON object keyed by the arrayset's column variable names):
```bml
rows = jsonarray();
for rec in records {
    row = json();
    jsonput(row, "memberName_c", get(rec, "UserName"));
    jsonput(row, "memberEmail_c", get(rec, "UserEmail"));
    jsonarrayappend(rows, row);
}
result = stringbuilder();
sbappend(result, "1~teamMembers_arrayset_c~", jsonarraytostr(rows), "|");
return sbtostring(result);
```

## Alternative: setattributevalue() (Oracle reference)
Oracle also provides a function that sets a Commerce attribute directly instead of through the return string:
```bml
setattributevalue("quoteStatus_t", "PENDING");                          // main document (header)
setattributevalue(line._document_number, "netPrice_l", netPrice);       // sub-document (line)
setattributevalue(1, "teamMembers_arrayset_c", jsonarrayrefid(rows));   // arrayset: pass jsonarrayrefid()
```
- The value's type must match the attribute (no `string()` needed here). Dates can be Date objects or text; Currency/Float accept Float or Integer.
- Supported only in: Advanced Default (main document; sub-document Before/After Formulas), Advanced Modify Before/After Formulas (main and sub-document), and Commerce BML libraries called from those. Not for dynamic menu attributes. Commerce attributes only.
- The team's scripts use the return-string format; keep to it unless the script runs in one of the contexts above and `setattributevalue` makes it clearer.

## Common mistakes
- Appending an Integer, Float or Boolean without `string()`. When unsure of a type, convert.
- Forgetting the trailing `|` between entries.
- Building the result with `+` instead of `stringbuilder()` / `sbappend()` / `sbtostring()`.
- Money values without rounding: `string(round(x, 2))`.
