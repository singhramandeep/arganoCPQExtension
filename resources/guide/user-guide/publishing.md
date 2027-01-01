# Validate, save and deploy

| | Validate | Save | Deploy |
| --- | --- | --- | --- |
| Keys | `Ctrl+Alt+V` | `Ctrl+Alt+S` | `Ctrl+Alt+D` |
| CPQ compiles the code | Yes | Yes | Yes |
| CPQ stores the code | | Yes | Yes |
| BML unit tests run | | | Yes |
| The code goes live | | | Yes, when the tests pass |
| Saves the file on your computer first | No, it sends what is in the editor | Yes | Yes |

Only the script and its metadata are sent. All three are at the top right of the editor, in the bottom bar, in the Script panel and in the **BML** menu on a right-click.

## The check before Save and Deploy

Just before sending, the extension looks at what CPQ has now. When somebody changed the script since you fetched it, nothing is sent and the script gets a [conflict](conflicts-and-versions.md).

- A Util library usually takes a second.
- A Commerce library takes as long as a download, which also updates the scripts you did not change.
- When the check fails, you are asked before anything is sent.
- After the save of a Util library it is read back, and you get a warning when CPQ has other code than you sent.

[`argano.bml.publish.checkCpqFirst`](settings.md#save-and-deploy) turns the check off for test sites. Production is always checked.

## Production

**Save** and **Deploy** are blocked for an environment of the type `prod`. To allow them, turn on [`argano.bml.publish.allowProd`](settings.md#save-and-deploy). Each one then asks for confirmation. A new production environment is also **Read-only**, so change its [mode](environments.md#mode) too. **Validate** changes nothing, so it always works.

## Automatic validation

On a test site, a script is validated about 1.5 seconds after you save its file, when a password is stored. The result shows in the bottom bar and the Problems panel, without a message.

It does not run for production, for a file that did not change, or after a download or a Git command. Turn it off with [`argano.bml.autoValidateOnChange`](settings.md#save-and-deploy).

## Open the script on CPQ

**BML: Open on CPQ Server** opens the page of the library in your browser. The top of the [Script panel](../find-your-way/metadata-panel.md) has the same link, and one to copy it. It works for scripts that are on CPQ, as far as this computer knows.

## Time limits

A save, deploy or download without an answer stops after 10 minutes. When a save got no answer, look at the script on CPQ before you try again.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
