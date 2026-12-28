# Skipped checks page

Lists every place where somebody told the extension not to warn. Look at it before a release.

![Skipped checks](../images/skipped-checks.webp)

Open it with **BML: Show Skipped Checks**, or right-click an environment in the CPQ Explorer.

| Section | What it lists |
| --- | --- |
| **Ignored warnings** | Lines with `//bml-ignore`. The ones marked **No longer needed** come first. |
| **Unverified variables** | Lines with `//VERIFY_VARIABLE`: names that AI wrote and nobody checked |
| **Turned off by rules files** | Rules and scripts that a `.bmlrules.json` file leaves out |

- Click a row to open the script at that line.
- **Remove from comment** or **Mark as verified** changes that one line in the editor. It does not save, so you can undo it.
- Select **Refresh** after your changes.

[Leaving out checks](../user-guide/leaving-out-checks.md) explains how these are made.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
