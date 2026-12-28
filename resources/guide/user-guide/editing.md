# Editing

## Suggestions

They appear while you type, or with `Ctrl+Space`.

| Where | What is suggested |
| --- | --- |
| Anywhere | Built-in functions, keywords, snippets and your local variables |
| After `util.` or `commerce.` | Libraries of the same environment, with their parameters |
| A name in a Commerce library | Header, line and system attributes, in the order of the [Attributes panel](../find-your-way/attributes-panel.md) |
| A name in a configuration script | Attributes of its own product and the levels above it |
| In a return string, after `1~` | Header attributes. After a line number: line attributes |
| In `bmql("...")` | Data tables after `FROM`; columns after `SELECT`, `WHERE` and `ORDER BY` |
| In `get(record, "...")` | The columns of the query that the loop reads |

![Suggestion of an attribute](../images/attribute-completion.webp)

Attributes marked WRONG are left out.

## Hover

Rest the mouse on a name.

| Name | What you see |
| --- | --- |
| Built-in function | Parameters, rules, examples, and a link to the full documentation |
| Library | Its parameters, return type and description |
| Attribute | Label, type, description, required, menu options, the matching `_t` or `_l` attribute, and the scripts that use it |
| Data table | Columns, keys, indexes, number of records, and how old this information is |
| Local variable | Its type when that is certain, its first value with a link, and how often it is assigned |
| A name that is not found | What to do next |

![Hover on an attribute](../images/attribute-hover.webp)

A hover never calls CPQ. A click on a link in it can.

## Parameters

Type `(` after a function, or press `Ctrl+Shift+Space`, to see its parameters. In a finished call their names are in grey before each value. A name is left out when the value has the same name.

## Move around

| Keys | What it does |
| --- | --- |
| `F12`, or `Ctrl` and click | Opens the library, or goes to the first use of a variable |
| `Shift+F12` | Lists every use |
| `Ctrl+T` | Finds a library, attribute or data table in all environments. The environment of the open script comes first. |
| `Ctrl+Shift+O` | Goes to a variable or call in the script |
| `Shift+Alt+H` | Shows who calls this library, and what it calls |

## Rename

`F2` renames a local variable or a parameter everywhere in the script. For a parameter, the metadata changes too. **BML: Select All Occurrences of Variable** selects every use, so that you can type over all of them.

## Format

`Shift+Alt+F` formats the script with tabs. To do this at every save, add to your settings:

```json
"[bml]": { "editor.formatOnSave": true }
```

## Fold

Click the arrow beside a block, a long comment, or `// region Name` to `// endregion` to close it.

## Snippets and examples

Type `for`, `if` or `bmql` and choose the snippet. **BML: Insert Example** has longer examples.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
