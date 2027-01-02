// What the settings page of the User Guide says about each setting. Names, defaults and values come from package.json.

export interface SettingText {
  what: string;
  /** When somebody would change it. */
  why: string;
  /** What is different after the change. */
  effect: string;
}

export interface SettingGroup {
  title: string;
  settings: Record<string, SettingText>;
}

export const SETTING_GROUPS: readonly SettingGroup[] = [
  {
    title: "Customers",
    settings: {
      "argano.bml.customers": {
        what: "Your customers and their environments, with address and user name.",
        why: "Do not edit it by hand: use **BML: Manage Customer Environments**, which checks what you enter.",
        effect: "Settings Sync copies it to your other computers. Passwords are never in it.",
      },
      "argano.bml.authorName": {
        what: "Your name.",
        why: "So that others see who wrote a script or report.",
        effect: "It is in the header of new libraries and scripts by AI, and on the Data Tables Report.",
      },
    },
  },
  {
    title: "Window",
    settings: {
      "argano.bml.guideToExplorer": {
        what: "Opens the CPQ Explorer in a folder with a CPQ environment, and says once that it exists when you open a script while it is not visible.",
        why: "Turn it off when you want VS Code to open with another side bar.",
        effect: "The CPQ Explorer opens only when you click its icon.",
      },
      "argano.bml.showMetadataBeside": {
        what: "Shows the Script panel when you go to a library from the File Explorer, a tab or a link.",
        why: "Turn it off on a small screen.",
        effect: "The panel still opens for a click in the CPQ Explorer, and with **Script** in the bottom bar.",
      },
      "argano.bml.showOutsideLibraryPrompt": {
        what: "Shows a message for a script outside a library folder, with a button that moves it into one.",
        why: "Turn it off when you keep loose scripts on purpose.",
        effect: "No message. **BML > Move to CPQ Library** still works.",
      },
    },
  },
  {
    title: "Metadata",
    settings: {
      "argano.bml.syncMetadataOnSave": {
        what: "Updates the metadata when you save a script: the return type when it is certain, and the libraries and system attributes that the code uses.",
        why: "Turn it off when you want to change metadata only by hand.",
        effect: "A library that you call for the first time is not added, and CPQ can refuse the script until you add it. Nothing is ever removed, with the setting on or off.",
      },
    },
  },
  {
    title: "Checks",
    settings: {
      "argano.bml.diagnostics.undefinedVariablesWithoutMetadata": {
        what: "Reports variables without a value in Util libraries that have no metadata file.",
        why: "Turn it off when you read many old scripts without metadata: their parameters look like unknown names.",
        effect: "Spelling mistakes in such scripts are not found. Scripts with metadata are still checked.",
      },
      "argano.bml.diagnostics.commerceUndefinedAttributes": {
        what: "Reports attributes in a Commerce library that its metadata does not list.",
        why: "Turn it off when you only read code.",
        effect: "You find out from CPQ, at Validate, that an attribute is missing in the metadata.",
      },
      "argano.bml.diagnostics.bmqlSchema": {
        what: "Reports tables and columns in a query that do not exist.",
        why: "Turn it off when the tables on your computer are old and you cannot fetch them.",
        effect: "A mistake in a name shows only when the script runs. Without fetched data tables, the check is silent anyway.",
      },
      "argano.bml.diagnostics.undocumentedSyntax": {
        what: "Reports syntax that Oracle does not document: `&&`, `||`, `!=`, `!`, `else if` and `while`.",
        why: "Turn it off when your site accepts it and your team uses it.",
        effect: "You are not warned that Oracle can change or refuse it.",
      },
      "argano.bml.diagnostics.undocumentedSyntaxSeverity": {
        what: "How serious those reports are.",
        why: "Choose `error` when your team does not allow the syntax, or `hint` when you only want to know.",
        effect: "Changes the colour of the squiggle, and its place in the Problems panel.",
      },
      "argano.bml.diagnostics.standards.unusedVariable": {
        what: "Reports variables that get a value and are never read.",
        why: "Turn it off when you clean up old code later.",
        effect: "Such variables are no longer grey.",
      },
      "argano.bml.diagnostics.standards.unreachableCode": {
        what: "Reports code after `return`, `break` or `continue`.",
        why: "Rarely: this code never runs.",
        effect: "Dead code stays without a warning.",
      },
      "argano.bml.diagnostics.standards.deprecatedFunction": {
        what: "Reports functions that Oracle advises against.",
        why: "Turn it off when you must keep them for now.",
        effect: "You are not reminded to replace them.",
      },
      "argano.bml.diagnostics.standards.printStatement": {
        what: "Reports `print` statements that can run. One behind `DEBUG_PRINT = false;` is not reported.",
        why: "Turn it off while you look for an error with many prints.",
        effect: "Prints are easier to forget. The Pre-Publish Check still finds them.",
      },
      "argano.bml.diagnostics.standards.duplicateDeclaration": {
        what: "Reports a variable that gets a new `dict()`, `json()`, `jsonarray()` or `stringbuilder()` before the first one was used.",
        why: "Rarely: this is nearly always a mistake of copying.",
        effect: "Data in the first object can be lost without a warning.",
      },
    },
  },
  {
    title: "Save and deploy",
    settings: {
      "argano.bml.autoValidateOnChange": {
        what: "Validates a script on its test site about 1.5 seconds after you save the file.",
        why: "Turn it off when the site is slow, or when many people share one CPQ user.",
        effect: "Scripts stay orange until you press `Ctrl+Alt+V`.",
      },
      "argano.bml.publish.checkCpqFirst": {
        what: "Checks just before Save and Deploy whether somebody changed the script on CPQ.",
        why: "Turn it off when you work alone on a test site and the check of Commerce libraries takes too long.",
        effect: "**You can overwrite the work of a colleague without knowing it.** Production is always checked.",
      },
      "argano.bml.publish.allowProd": {
        what: "Allows Save and Deploy on production.",
        why: "Turn it on only for the time that you deploy to production.",
        effect: "Each save and deploy there asks for confirmation, and then changes the live site.",
      },
      "argano.bml.users.allowProduction": {
        what: "Allows changing CPQ users on production.",
        why: "Turn it on only for the time that you change users on production.",
        effect: "Each change there asks for confirmation, and then changes the live site.",
      },
    },
  },
  {
    title: "Global BML Workspace",
    settings: {
      "argano.bml.globalWorkspace.countInAnalysis": {
        what: "Counts the scripts of All Code and the Open Workspace in each list of **Used by**, in Analyze Code, and in the search for user groups and CPQ users.",
        why: "Turn it off when you want to see only the libraries that you deploy.",
        effect: "An attribute or index that only a rule uses shows as not used, and a user group that only a rule names shows **No reference found**. Run Step 8: Analyze Code after a change.",
      },
      "argano.bml.globalWorkspace.hideLibraries": {
        what: "Hides the libraries in All Code, because the normal download has them already.",
        why: "Turn it on when **Compare Libraries** shows that nothing is missing.",
        effect: "All Code shows only rules, actions and configuration. No file is deleted.",
      },
    },
  },
  {
    title: "AI",
    settings: {
      "argano.bml.ai.scriptReview": {
        what: "Whether Review Script, Regenerate Code and Developer Document may send a script to a model.",
        why: "Choose `always` to skip the question, or `never` when a customer does not allow AI.",
        effect: "With `always`, the script goes to the model you chose last. A developer document still asks about the libraries that the script calls. With `never`, these commands send nothing.",
      },
      "argano.bml.ai.callToAction": {
        what: "Whether **Improve with AI** and **Generate with AI** on the BML Search page may send your texts and keywords to a model.",
        why: "Choose `always` to skip the question, or `never` when a customer does not allow AI.",
        effect: "With `never`, the two buttons are hidden. Code and names of scripts are never sent.",
      },
      "argano.bml.ai.librarySummaries": {
        what: "Whether Step 1, Step 8 and **Get Latest from CPQ** may send libraries to a model for a short summary.",
        why: "Choose `always` to skip the question, or `never` when a customer does not allow AI.",
        effect: "With `never`, the library directory has only the descriptions from the metadata.",
      },
      "argano.bml.ai.claudeBlockCustomerCode": {
        what: "Stops Claude Code from reading scripts that you did not name, open or ask it to change.",
        why: "Turn it off only when the customer allows it and Claude must study existing code.",
        effect: "Claude can read every script in the folder, with saved reviews, developer documents, and the names and emails of CPQ users.",
      },
      "argano.bml.ai.debugPrints": {
        what: "AI assistants write debug prints in new scripts, behind a switch that is off.",
        why: "Turn it off when you want shorter scripts.",
        effect: "New scripts have no prints. You can still ask for them in the chat.",
      },
      "argano.bml.ai.inlineCommentEveryLines": {
        what: "How often AI assistants write a comment: about one for each number of lines. The highest value is 50.",
        why: "Use a lower number for code that others must learn, and `0` for no comments.",
        effect: "Changes only code that AI writes from now on.",
      },
      "argano.bml.ai.includePromptComment": {
        what: "AI assistants write your request, with the date, in the header of the script.",
        why: "Turn it off when your requests must not be in the code.",
        effect: "Others cannot see what was asked.",
      },
      "argano.bml.ai.maxValidateRetries": {
        what: "How often an assistant may correct a script after CPQ refused it, before it asks you.",
        why: "Use a lower number to step in earlier, or a higher one for long scripts.",
        effect: "Each try is a call to the test site and to the model.",
      },
    },
  },
  {
    title: "CPQ tasks",
    settings: {
      "argano.bml.tasks.allowCancelAndDelete": {
        what: "Shows **Cancel Task** and **Delete Tasks** on the CPQ Tasks page.",
        why: "Turn it on when you must stop or remove tasks on a test site.",
        effect: "Both change the CPQ server and cannot be undone. The page asks first. They are never available for production.",
      },
    },
  },
  {
    title: "Updates",
    settings: {
      "argano.bml.updates.checkAutomatically": {
        what: "Asks GitHub for a new version of the extension when a window opens and once a day.",
        why: "Turn it off when your computer may not contact GitHub by itself.",
        effect: "No message about a new version. **BML: Check for Updates** still works.",
      },
    },
  },
];
