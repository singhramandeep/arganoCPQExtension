# Conditionals and loops
tags: json array jsonarray conditional if else elif else if for loop break continue boolean null blank control flow iterate iteration range range() index for-in while

Source: Oracle CPQ BML Reference (`Conditional.htm`).

## Branching: `if`, `elif`, `else`
- **Use `elif`, never `else if`.** `else if` is undocumented in Oracle CPQ BML and triggers the `undocumented-syntax` diagnostic.
- Use `and`, `or`, `not(...)`, and `<>` (not `&&`, `||`, `!`, or `!=`).
- Every condition must evaluate to a Boolean (`true` or `false`).

```bml
// Single branch
if (isnumber(valueText)) {
	amount = atof(valueText);
}

// Two branches
if (isnumber(valueText)) {
	amount = atof(valueText);
} else {
	amount = 0.0;
}

// Multiple branches — always use elif, never else if
if (tier == 100) {
	discount = 0.10;
} elif (tier == 200) {
	discount = 0.20;
} else {
	discount = 0.0;
}
```

## Loops: `for ... in`, `break`, `continue`
BML has no `while` loop; iterate with `for <var> in <array>` (or `for i in range(MAX)` with `break`). It works on arrays, `bmql` results and `transactionLine`.

**Never loop directly over a JSON array:** `for item in items` is an error (`json-array-loop`). Loop by index (more in `19-json-arraysets.md`):
```bml
for i in range(jsonarraysize(items)) {
	item = jsonarrayget(items, i, "json");                      // "string", "integer", ... for plain values
	sku = jsonget(item, "sku", "string", "");
}
```

```bml
// 1-D array
for item in myArray {
	if (item == "skip") {
		continue;                                                 // skip this element, keep looping
	}
	if (item == "stop") {
		break;                                                    // exit the loop immediately
	}
	append(outList, item);
}

// 2-D array (loop within a loop)
for row in tableArray {
	for cell in row {
		sbappend(result, string(cell), ",");
	}
}
```

## `NULL` vs blank Integer values
- In Oracle CPQ, `NULL` and blank Integer values are treated as separate values (`NULL` = `0`, Blank = `""`).
- Using `NULL` as an attribute value is strongly discouraged. If a script tests for `NULL` in conditions, account for that difference.
