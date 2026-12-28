# Editor

Scripts open in the normal editor of VS Code. The extension adds the following.

## Buttons at the top right

![Buttons at the top right of the editor](../images/editor-title-buttons.webp)

**Validate**, **Save to CPQ**, **Deploy to CPQ**, **Review Script** and **Open Script Panel**. Point at a button to read its name.

## The line above the code

Line 1 of a library shows its status, the number of scripts that use it, and a link to the [Script panel](metadata-panel.md). Click the status to validate, or the number to see who uses it.

![Line above the code of a library](../images/codelens.webp)

## Squiggles

| Colour | Meaning |
| --- | --- |
| Red | An error: CPQ will probably refuse the script |
| Yellow | A warning: it works, but it is probably wrong or slow |
| Blue, or three dots | Information or a hint |

Rest the mouse on a squiggle to read it, and press `Ctrl+.` for the fixes.

## Boxes and grey text

- **Hover**: rest the mouse on a name to see what it is.
- **Suggestions**: a list appears while you type. `Tab` or `Enter` takes one, `Esc` closes it.
- **Grey names in a call**, such as `p:`, are the names of the parameters. They are not in your file.

![Grey parameter name in a call](../images/inlay-hints.webp)

## The BML menu

Right-click in a script and point at **BML**. The menu has everything you can do with this file, such as **Pre-Publish Check**, **Leave Out of Checks** and **Comment All print Statements**.

![BML menu on a right-click](../images/context-menu.webp)

[Editing](../user-guide/editing.md) describes all of it in detail.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
