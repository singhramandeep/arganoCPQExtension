# All settings

Choose **File > Preferences > Settings** (`Ctrl+,`) and type `argano.bml`.

![Settings of the extension](../images/settings.webp)

**User** settings work in every folder. **Workspace** settings work only in this folder and win over the user settings. A setting marked "only in your user settings" cannot be changed by a folder that you open.

## Customers

### `argano.bml.customers`

Your customers and their environments, with address and user name.

- Default: empty. Only in your user settings.
- **Why change it:** Do not edit it by hand: use **BML: Manage Customer Environments**, which checks what you enter.
- **Effect:** Settings Sync copies it to your other computers. Passwords are never in it.

### `argano.bml.authorName`

Your name.

- Default: empty. Only in your user settings.
- **Why change it:** So that others see who wrote a script or report.
- **Effect:** It is in the header of new libraries and scripts by AI, and on the Data Tables Report.

## Window

### `argano.bml.guideToExplorer`

Opens the CPQ Explorer in a folder with a CPQ environment, and says once that it exists when you open a script while it is not visible.

- Default: on.
- **Why change it:** Turn it off when you want VS Code to open with another side bar.
- **Effect:** The CPQ Explorer opens only when you click its icon.

### `argano.bml.showMetadataBeside`

Shows the Script panel when you go to a library from the File Explorer, a tab or a link.

- Default: on.
- **Why change it:** Turn it off on a small screen.
- **Effect:** The panel still opens for a click in the CPQ Explorer, and with **Script** in the bottom bar.

### `argano.bml.showOutsideLibraryPrompt`

Shows a message for a script outside a library folder, with a button that moves it into one.

- Default: on.
- **Why change it:** Turn it off when you keep loose scripts on purpose.
- **Effect:** No message. **BML > Move to CPQ Library** still works.

## Metadata

### `argano.bml.syncMetadataOnSave`

Updates the metadata when you save a script: the return type when it is certain, and the libraries and system attributes that the code uses.

- Default: on.
- **Why change it:** Turn it off when you want to change metadata only by hand.
- **Effect:** A library that you call for the first time is not added, and CPQ can refuse the script until you add it. Nothing is ever removed, with the setting on or off.

## Checks

### `argano.bml.diagnostics.undefinedVariablesWithoutMetadata`

Reports variables without a value in Util libraries that have no metadata file.

- Default: on.
- **Why change it:** Turn it off when you read many old scripts without metadata: their parameters look like unknown names.
- **Effect:** Spelling mistakes in such scripts are not found. Scripts with metadata are still checked.

### `argano.bml.diagnostics.commerceUndefinedAttributes`

Reports attributes in a Commerce library that its metadata does not list.

- Default: on.
- **Why change it:** Turn it off when you only read code.
- **Effect:** You find out from CPQ, at Validate, that an attribute is missing in the metadata.

### `argano.bml.diagnostics.bmqlSchema`

Reports tables and columns in a query that do not exist.

- Default: on.
- **Why change it:** Turn it off when the tables on your computer are old and you cannot fetch them.
- **Effect:** A mistake in a name shows only when the script runs. Without fetched data tables, the check is silent anyway.

### `argano.bml.diagnostics.undocumentedSyntax`

Reports syntax that Oracle does not document: `&&`, `||`, `!=`, `!`, `else if` and `while`.

- Default: on.
- **Why change it:** Turn it off when your site accepts it and your team uses it.
- **Effect:** You are not warned that Oracle can change or refuse it.

### `argano.bml.diagnostics.undocumentedSyntaxSeverity`

How serious those reports are.

- Default: `warning`. Values: `error`, `warning`, `information`, `hint`.
- **Why change it:** Choose `error` when your team does not allow the syntax, or `hint` when you only want to know.
- **Effect:** Changes the colour of the squiggle, and its place in the Problems panel.

### `argano.bml.diagnostics.standards.unusedVariable`

Reports variables that get a value and are never read.

- Default: on.
- **Why change it:** Turn it off when you clean up old code later.
- **Effect:** Such variables are no longer grey.

### `argano.bml.diagnostics.standards.unreachableCode`

Reports code after `return`, `break` or `continue`.

- Default: on.
- **Why change it:** Rarely: this code never runs.
- **Effect:** Dead code stays without a warning.

### `argano.bml.diagnostics.standards.deprecatedFunction`

Reports functions that Oracle advises against.

- Default: on.
- **Why change it:** Turn it off when you must keep them for now.
- **Effect:** You are not reminded to replace them.

### `argano.bml.diagnostics.standards.printStatement`

Reports `print` statements that can run. One behind `DEBUG_PRINT = false;` is not reported.

- Default: on.
- **Why change it:** Turn it off while you look for an error with many prints.
- **Effect:** Prints are easier to forget. The Pre-Publish Check still finds them.

### `argano.bml.diagnostics.standards.duplicateDeclaration`

Reports a variable that gets a new `dict()`, `json()`, `jsonarray()` or `stringbuilder()` before the first one was used.

- Default: on.
- **Why change it:** Rarely: this is nearly always a mistake of copying.
- **Effect:** Data in the first object can be lost without a warning.

## Save and deploy

### `argano.bml.autoValidateOnChange`

Validates a script on its test site about 1.5 seconds after you save the file.

- Default: on.
- **Why change it:** Turn it off when the site is slow, or when many people share one CPQ user.
- **Effect:** Scripts stay orange until you press `Ctrl+Alt+V`.

### `argano.bml.publish.checkCpqFirst`

Checks just before Save and Deploy whether somebody changed the script on CPQ.

- Default: on. Only in your user settings.
- **Why change it:** Turn it off when you work alone on a test site and the check of Commerce libraries takes too long.
- **Effect:** **You can overwrite the work of a colleague without knowing it.** Production is always checked.

### `argano.bml.publish.allowProd`

Allows Save and Deploy on production.

- Default: off. Only in your user settings.
- **Why change it:** Turn it on only for the time that you deploy to production.
- **Effect:** Each save and deploy there asks for confirmation, and then changes the live site.

### `argano.bml.users.allowProduction`

Allows changing CPQ users on production.

- Default: off. Only in your user settings.
- **Why change it:** Turn it on only for the time that you change users on production.
- **Effect:** Each change there asks for confirmation, and then changes the live site.

## Global BML Workspace

### `argano.bml.globalWorkspace.countInAnalysis`

Counts the scripts of All Code and the Open Workspace in each list of **Used by**, in Analyze Code, and in the search for user groups and CPQ users.

- Default: on.
- **Why change it:** Turn it off when you want to see only the libraries that you deploy.
- **Effect:** An attribute or index that only a rule uses shows as not used, and a user group that only a rule names shows **No reference found**. Run Step 8: Analyze Code after a change.

### `argano.bml.globalWorkspace.hideLibraries`

Hides the libraries in All Code, because the normal download has them already.

- Default: off.
- **Why change it:** Turn it on when **Compare Libraries** shows that nothing is missing.
- **Effect:** All Code shows only rules, actions and configuration. No file is deleted.

## AI

### `argano.bml.ai.scriptReview`

Whether Review Script, Regenerate Code and Developer Document may send a script to a model.

- Default: `ask`. Values: `ask`, `always`, `never`. Only in your user settings.
- **Why change it:** Choose `always` to skip the question, or `never` when a customer does not allow AI.
- **Effect:** With `always`, the script goes to the model you chose last. A developer document still asks about the libraries that the script calls. With `never`, these commands send nothing.

### `argano.bml.ai.callToAction`

Whether **Improve with AI** and **Generate with AI** on the BML Search page may send your texts and keywords to a model.

- Default: `ask`. Values: `ask`, `always`, `never`. Only in your user settings.
- **Why change it:** Choose `always` to skip the question, or `never` when a customer does not allow AI.
- **Effect:** With `never`, the two buttons are hidden. Code and names of scripts are never sent.

### `argano.bml.ai.librarySummaries`

Whether Step 1, Step 8 and **Get Latest from CPQ** may send libraries to a model for a short summary.

- Default: `ask`. Values: `ask`, `always`, `never`. Only in your user settings.
- **Why change it:** Choose `always` to skip the question, or `never` when a customer does not allow AI.
- **Effect:** With `never`, the library directory has only the descriptions from the metadata.

### `argano.bml.ai.claudeBlockCustomerCode`

Stops Claude Code from reading scripts that you did not name, open or ask it to change.

- Default: on.
- **Why change it:** Turn it off only when the customer allows it and Claude must study existing code.
- **Effect:** Claude can read every script in the folder, with saved reviews, developer documents, and the names and emails of CPQ users.

### `argano.bml.ai.debugPrints`

AI assistants write debug prints in new scripts, behind a switch that is off.

- Default: on.
- **Why change it:** Turn it off when you want shorter scripts.
- **Effect:** New scripts have no prints. You can still ask for them in the chat.

### `argano.bml.ai.inlineCommentEveryLines`

How often AI assistants write a comment: about one for each number of lines. The highest value is 50.

- Default: `7`.
- **Why change it:** Use a lower number for code that others must learn, and `0` for no comments.
- **Effect:** Changes only code that AI writes from now on.

### `argano.bml.ai.includePromptComment`

AI assistants write your request, with the date, in the header of the script.

- Default: on.
- **Why change it:** Turn it off when your requests must not be in the code.
- **Effect:** Others cannot see what was asked.

### `argano.bml.ai.maxValidateRetries`

How often an assistant may correct a script after CPQ refused it, before it asks you.

- Default: `3`.
- **Why change it:** Use a lower number to step in earlier, or a higher one for long scripts.
- **Effect:** Each try is a call to the test site and to the model.

## CPQ tasks

### `argano.bml.tasks.allowCancelAndDelete`

Shows **Cancel Task** and **Delete Tasks** on the CPQ Tasks page.

- Default: off. Only in your user settings.
- **Why change it:** Turn it on when you must stop or remove tasks on a test site.
- **Effect:** Both change the CPQ server and cannot be undone. The page asks first. They are never available for production.

## Updates

### `argano.bml.updates.checkAutomatically`

Asks GitHub for a new version of the extension when a window opens and once a day.

- Default: on. Only in your user settings.
- **Why change it:** Turn it off when your computer may not contact GitHub by itself.
- **Effect:** No message about a new version. **BML: Check for Updates** still works.

## Settings of VS Code for BML

For `.bml` files the extension uses tabs and does not format when you save. To change that:

```json
"[bml]": { "editor.formatOnSave": true, "editor.insertSpaces": true }
```

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
