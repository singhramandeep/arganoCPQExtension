# Fix a problem

1. Rest the mouse on the squiggle and read the message.
2. Put the cursor on it and press `Ctrl+.`, or click the light bulb.
3. Choose a fix.

![Quick fix for text that grows in a loop](../images/string-concat-fix.webp)

`Ctrl+Z` takes a fix back.

## Common problems

| Message | What to do |
| --- | --- |
| Variable is not defined | Correct the spelling, or choose **Add as a parameter** when the caller gives the value |
| Library is not declared | Choose **Add to libraryFunctions** |
| No such library | Check the name, and run Step 1: Download Code when it is new on CPQ |
| Attribute is not declared | Choose **Add to mainDocAttributes** or **subDocAttributes** |
| Text grows in a loop | Choose **Convert to stringbuilder** |
| Second declaration of a variable | Choose **Remove the first declaration** or **Give the second its own name...** |
| Loop over a JSON array | Choose the fix that loops by index; CPQ refuses the direct loop |

A problem without a light bulb needs a decision by you. [Checks](../user-guide/checks.md) explains every one.

## When the message is wrong

First check that the names are up to date: run the [setup steps](../getting-started/run-setup-steps.md) again. If it is still wrong, [hide it](hide-problem.md).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
