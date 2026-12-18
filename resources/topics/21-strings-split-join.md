# Text: split, join, find, substring and other string functions
tags: string text split join find substring len startswith endswith upper lower trim replace contains delimiter parse key value list truncate pad case insensitive isnumber atoi atof string() html length strlen size characters count

## Functions
| Function | Returns | Notes |
|---|---|---|
| `split(str, separator)` | String[] | see "split" below |
| `join(stringArray, delimiter)` | String | String[] only |
| `len(str)` | Integer | |
| `find(str, sub [, start [, end]])` | Integer | position, **-1 when not found**; case-sensitive |
| `substring(str, start [, end])` | String | from `start` (0-based) up to, **not including**, `end` |
| `startswith(str, sub)` / `endswith(str, sub)` | Boolean | |
| `upper(str)` / `lower(str)` / `trim(str)` | String | `trim`: spaces at both ends |
| `replace(str, old, new [, n])` | String | all occurrences, or the first `n` |
| `isnumber(str)` | Boolean | check before `atoi`/`atof` |
| `atoi(str)` / `atof(str)` | Integer / Float | throw on `""`, text, and (`atoi`) on a decimal point |
| `string(value)` | String | Integer, Float, Boolean to text |
| `html(str)` | String | escapes `<`, `>`, `&` (`05-html-attributes.md`) |
| `encodebase64(str)` / `decodebase64(str)` | String | Base64 |

## split
`split(str, separator)` cuts the text at every separator and **trims spaces** from each part:
- `split("a, b ,c", ",")` → `["a", "b", "c"]`
- `split("", ",")` → **one** element `""`, not an empty array: a loop over it runs once with a blank.
- `split("a~b~", "~")` → `["a", "b", ""]`: a trailing delimiter gives a blank part.
- `split("abc", "")` → `["a", "b", "c"]`: an empty separator splits every character.

So: check for blank input, and skip blank parts.
```bml
docNumList = string[];
if (_system_selected_document_number <> "") {
	for docNum in split(_system_selected_document_number, "~") {
		if (docNum <> "") {
			append(docNumList, docNum);
		}
	}
}
```

## join
`join(stringArray, delimiter)` is the reverse of split. It takes a **String[]** only: convert numbers with `string()` when you append them.
```bml
missingList = string[];
for line in transactionLine {
	if (line._parent_doc_number == "" and line.shipDate_l == "") {
		append(missingList, string(line._group_sequence_number));
	}
}
message = "";
if (not(isempty(missingList))) {
	message = "Enter a ship date on line(s) " + join(missingList, ", ") + ".";
}
```

## Reusable split/join utils
```bml
// util.splitNonBlank(text String, delimiter String) returns String[]: parts without blanks; empty array for blank text
partList = string[];
if (isnull(text) or text == "") {
	return partList;
}
for part in split(text, delimiter) {
	if (part <> "") {
		append(partList, part);
	}
}
return partList;
```
```bml
// util.joinNonBlank(valueList String[], delimiter String) returns String: joins only the non-blank values
keptList = string[];
for value in valueList {
	if (value <> "") {
		append(keptList, value);
	}
}
return join(keptList, delimiter);
```

## Key/value text ↔ dictionary
```bml
// "region=EU~currency=EUR" → dictionary
settingsDict = dict("string");                                    // Key: setting name, Value: setting value
for pair in util.splitNonBlank(settingsText_t, "~") {
	pairParts = split(pair, "=");
	if (sizeofarray(pairParts) == 2) {
		put(settingsDict, pairParts[0], pairParts[1]);
	}
}
// dictionary → text
pairList = string[];
for settingKey in sort(keys(settingsDict), "asc") {
	append(pairList, settingKey + "=" + get(settingsDict, settingKey));
}
settingsText = join(pairList, "~");
```

## Delimiters
| Delimiter | Used for |
|---|---|
| `~` | CPQ lists (`_system_selected_document_number`, constraint values) |
| `+` | `_system_user_groups` |
| `$,$` | configuration array values (`10-config-array-values-in-commerce.md`) |
| `,` `;` tab | lists typed by users, CSV |
| `\n` | lines of uploaded text |
- Keep the delimiter in a constant (`ITEM_DELIM = "##";`) and choose one that cannot appear in the values. If unsure, pass a JSON array or dictionary instead of delimited text.
- Never put `|` or `~` in text returned in an update string.

## Contains and exact match
- Text contains: `find(text, "URGENT") > -1`; case-insensitive: `find(lower(text), "urgent") > -1`. Use `> -1` consistently.
- **Value in a delimited list: never `find`** (`find("ADMIN~SALESADMIN", "SALES")` matches inside another value). Split and use `findinarray`, or the team util `util.containsExact(list, value, delimiter)`:
```bml
isPricingUser = findinarray(split(_system_user_groups, "+"), "pricingTeam") > -1;
```

## Prefixes, suffixes, parts of codes
```bml
isService = startswith(line._part_number, "SVC-");
isKit = endswith(line._part_number, "-KIT");
code = line._part_number;                                         // "ABC-1234" → "ABC", "1234"
prefix = code;
suffix = "";
dashPos = find(code, "-");
if (dashPos > -1) {
	prefix = substring(code, 0, dashPos);
	suffix = substring(code, dashPos + 1);
}
```

## Truncate, chunk, pad
Always compare with `len` before `substring`.
```bml
MAX_NAME_LENGTH = 40;
customerName = _transaction_customer_t_company_name;
if (len(customerName) > MAX_NAME_LENGTH) {
	customerName = substring(customerName, 0, MAX_NAME_LENGTH);
}

// fixed-size pieces (e.g. address lines of 40 characters)
CHUNK_SIZE = 40;
chunkList = string[];
textLength = len(addressText);
for i in range((textLength + CHUNK_SIZE - 1) / CHUNK_SIZE) {      // Integer division
	endPos = (i + 1) * CHUNK_SIZE;
	if (endPos > textLength) {
		endPos = textLength;
	}
	append(chunkList, substring(addressText, i * CHUNK_SIZE, endPos));
}

// leading zeros (no pad function)
PAD_LENGTH = 8;
orderText = string(orderNumber);
for i in range(PAD_LENGTH) {
	if (len(orderText) >= PAD_LENGTH) {
		break;
	}
	orderText = "0" + orderText;
}
```

## Clean and compare
```bml
safeText = replace(replace(responseText, "~", " "), "|", " ");    // for the update string
oneLine = replace(replace(safeText, "\r", ""), "\n", " ");        // single-line attribute
statusKey = upper(trim(status_t));                                // compare user input reliably
```

## Text to number
```bml
qty = 0;
if (qtyText <> "" and isnumber(qtyText)) {
	if (find(qtyText, ".") > -1) {
		qty = integer(atof(qtyText));                             // atoi throws on "2.0"
	} else {
		qty = atoi(qtyText);
	}
}
```
Concatenation: build every string of two or more parts with `stringbuilder()` (`sbappend`, then `sbtostring`), in a loop or not. This includes a list built up with `x = x + ", ..."` in `if` branches (flagged as `string-concat-append`).
