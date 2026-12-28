# Leaving out checks

[Hide a problem you accept](../how-to/hide-problem.md) shows the quick way. This page has the details.

## One line

```bml
r = r + x; //bml-ignore string-concat-in-loop
```

- Put commas between several codes.
- It works only on that line.
- An unknown code is reported.
- A line that has another `//` comment cannot take one.

## Rules for a folder

A file `.bmlrules.json` sets the severity of a rule for its folder and everything below it.

```json
{
	"rules": { "print-statement": "off", "unused-variable": "warning" },
	"leftOut": ["vendor/", "old/tax.bml"]
}
```

- Values are `off`, `error`, `warning`, `information` and `hint`. The editor completes the codes.
- When there are several files above a script, the closest one wins.
- Put it in Git to use the same rules in a team.

Some checks also have a [setting](settings.md#checks), which works for you in all folders.

## Whole files

**BML > Leave Out of Checks** adds the script or folder to `leftOut`. Only its syntax errors show, and the CPQ Explorer says **not checked**. You can still validate, save and deploy it. **Include in Checks** takes it out again.

- A path is relative to the folder of the rules file, with `/` between folders.
- One that ends with `/` covers everything below it.
- There are no wildcards, and capital letters do not matter.
- The lists of all rules files above a script are added together.

## Names that nobody checked

AI assistants end a line with `//VERIFY_VARIABLE` when they are not certain of a name. Check the name, then use the quick fix **Mark variable as verified** or **BML > Mark Variable as Verified**. The Pre-Publish Check fails while one is left.

## See everything that is left out

**BML: Show Skipped Checks** opens the [Skipped checks page](../find-your-way/skipped-checks.md). It marks an ignore as **No longer needed** when the rule would report nothing. It does not do that for a rule that is off, or a script that is left out or has a syntax error.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
