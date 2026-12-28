# Script status

The status says how far a script has got on its way to CPQ. [Colours and marks](../find-your-way/colours-and-marks.md) lists the signs.

## Where it comes from

From your last download, and from the answers of CPQ to Validate, Save and Deploy on this computer. It never asks CPQ. It does not show what somebody else did on the server; a download does.

## What changes it

| You do | New status |
| --- | --- |
| Download | Same as CPQ, for every script you did not change |
| Type and save the file | Not validated |
| Undo your typing | The earlier status comes back |
| Validate | Validated, or failed |
| Save to CPQ | Saved, not deployed |
| Deploy | Deployed |

An orange, red or blue mark with `N` is a new script; `M` is one that you changed after the download.

- `!` alone is a script that is the same as in CPQ, but failed validation.
- `?` is a script of an environment that was never downloaded on this computer.

## Counts

The rows above the scripts count the ones that are **not deployed**. A deploy of a [whole process](tasks-and-operations.md) does not change the status, because the extension cannot know which scripts went live.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
