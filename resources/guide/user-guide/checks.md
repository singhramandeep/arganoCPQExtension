# Checks

The extension checks a script while you type, without CPQ. Each problem has a code, which the **Problems** panel shows after the message. You use the code to [leave out a check](leaving-out-checks.md).

![Problems panel](../images/diagnostics.webp)

**Fix** says whether `Ctrl+.` offers a solution.

## Names

| Code | What it means | Fix |
| --- | --- | --- |
| `undefined-variable` | The name is read but never gets a value, and is not a parameter | Yes |
| `undefined-attribute` | An attribute is not in the metadata of the script | Yes |
| `unresolved-library` | No such library in this environment | |
| `undeclared-library` | The library is not in `libraryFunctions` of the metadata | Yes |
| `library-arg-count` | A library is called with another number of values than it declares | |
| `unknown-function` | No built-in function has this name | |
| `wrong-arg-count` | A built-in function got too many or too few values | |
| `deprecated-function` | Oracle advises against this function | |
| `verify-variable` | AI wrote this name and nobody checked it yet | Yes |

## Attributes

| Code | What it means | Fix |
| --- | --- | --- |
| `misplaced-attribute` | The attribute is in the wrong list of the metadata. A save corrects it. | Yes |
| `missing-transaction-prefix` | The header attribute needs its `_transaction` name in BML | |
| `wrong-attribute` | Somebody marked it WRONG in the Attributes panel | |
| `attribute-type` | A value of another type is given to the attribute, for example text to an Integer | |

## Return strings

| Code | What it means | Fix |
| --- | --- | --- |
| `return-string-scope` | A line attribute is written to the header, or the other way round | |
| `return-string-overwritten` | A later write in the same path replaces this one | |
| `missing-return` | The metadata has a return type, but the script does not return a value | |
| `script-type-return` | A rule returns something else than its type needs | |

## Data tables

| Code | What it means | Fix |
| --- | --- | --- |
| `unknown-data-table` | No such table in this environment | |
| `unknown-data-table-column` | No such column in the table | |
| `unindexed-where-column` | The query filters on a column without an index | |
| `bmql-in-loop` | A query runs again for each turn of a loop | |
| `bmql-unused-select-column` | A selected column is never read | |
| `bmql-duplicate-column` | A column is selected twice | |
| `bmql-get-unselected-column` | `get()` reads a column that the query does not select | |

## Speed and quality

| Code | What it means | Fix |
| --- | --- | --- |
| `string-concat-in-loop` | Text grows with `+` in a loop | Yes |
| `string-concat-append` | Text is built with many `+` steps | Yes |
| `json-array-loop` | A `for` runs over a JSON array, which CPQ refuses | Yes |
| `print-statement` | A `print` that can run | Yes |
| `debug-text-collected` | Debug text is collected and printed at the end, so an error loses it | |
| `duplicate-declaration` | A new object replaces one that was never used | When it is safe |
| `unused-variable` | A variable gets a value and is never read | |
| `unreachable-code` | Code after `return`, `break` or `continue` | |
| `high-complexity` | Many branches in one script | |
| `deep-nesting` | Blocks in blocks in blocks | |
| `large-script` | The script is very long | |

## Syntax and files

| Code | What it means | Fix |
| --- | --- | --- |
| `syntax` | The code cannot be read, for example because of a missing `;` or bracket | |
| `undocumented-syntax` | `&&`, `\|\|`, `!=`, `else if` or `while`, which Oracle does not document | |
| `missing-metadata` | The script has no metadata file | Yes |
| `invalid-metadata` | The metadata file cannot be read | |
| `not-library-script` | The file is not in a library folder, so fewer checks run | |
| `process-not-selected` | The commerce process of the script is not ticked | |
| `unknown-ignore-rule` | `//bml-ignore` names a rule that does not exist | |

A script that is left out of the checks still reports `syntax`.

## Before you publish

**BML > Pre-Publish Check** on a right-click checks one script or all changed ones for the status, prints, unverified names, slow text and queries, and complexity. The result is in the Output.

![Result of the Pre-Publish Check](../images/pre-publish-check.webp)

You can also start it with **Terminal > Run Task > BML**, or from `tasks.json`:

```json
{ "type": "bml", "action": "prePublishCheck" }
```

`"action": "validate"` validates the open file on CPQ.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
