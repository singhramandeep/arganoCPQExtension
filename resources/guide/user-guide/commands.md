# All commands

Press `Ctrl+Shift+P` and type `BML:` to start a command from the **Command Palette**. It shows only the commands that work at that moment. **Where** says where else to find a command. On macOS, use `Cmd` in place of `Ctrl`.

## Set up

| Command | What it does | Where |
| --- | --- | --- |
| **BML: Get Started** | Shows the Welcome page and offers the next setup step. [Read more](../user-guide/troubleshooting.md) | Command Palette |
| **BML: Check for Updates** | Looks for a new version of the extension and offers to install it. [Read more](../getting-started/upgrade.md) | Command Palette |
| **BML: Open User Guide** | Opens these guides. [Read more](../find-your-way/explorer.md) | Command Palette; CPQ Explorer, title |
| **BML: Search Guides** | Finds a guide page by its title or text. | Command Palette |
| **BML: Manage Customer Environments** | Adds customers and environments, and runs the setup steps. [Read more](../find-your-way/manage-environments.md) | Command Palette; CPQ Explorer, on a row; CPQ Explorer, title |
| **BML: Delete Customer** | Deletes a customer with its settings, passwords and files. [Read more](../user-guide/environments.md) | CPQ Explorer, on a row |
| **BML: Delete Environment** | Deletes the settings, password and files of an environment. [Read more](../user-guide/environments.md) | CPQ Explorer, on a row |
| **BML: Delete Environment Folder** | Moves only the files of an environment to the Recycle Bin. [Read more](../user-guide/environments.md) | CPQ Explorer, on a row |
| **BML: Download Environment Code** | Step 1: gets the Util and Commerce libraries. [Read more](../user-guide/setup-steps.md) | Buttons and links |
| **BML: Get All Code (WIP)** | Step 2: gets every script of the site. [Read more](../user-guide/setup-steps.md) | Buttons and links |
| **BML: Fetch System Attributes** | Step 3: gets the system attributes. [Read more](../user-guide/setup-steps.md) | Buttons and links |
| **BML: Fetch Commerce Attributes** | Step 4: gets the header and line attributes. [Read more](../user-guide/setup-steps.md) | Buttons and links |
| **BML: Fetch Commerce Attribute Details** | Step 5: gets the options of menu attributes. [Read more](../user-guide/setup-steps.md) | Buttons and links |
| **BML: Get Configuration Attributes** | Step 6: gets the configuration attributes. [Read more](../user-guide/setup-steps.md) | Buttons and links |
| **BML: Fetch Data Tables Metadata** | Step 7: gets the data tables with columns and indexes. [Read more](../user-guide/setup-steps.md) | Buttons and links |
| **BML: Analyze Code** | Step 8: counts what your scripts use. [Read more](../user-guide/setup-steps.md) | Buttons and links |
| **BML: Get Users and Groups** | Step 9: gets the users and user groups. [Read more](../user-guide/setup-steps.md) | Buttons and links |

## CPQ Explorer and files

| Command | What it does | Where |
| --- | --- | --- |
| **BML: Open CPQ Explorer** | Shows the CPQ Explorer. [Read more](../find-your-way/explorer.md) | Command Palette |
| **BML: Refresh CPQ Explorer** | Reads the files again and draws the CPQ Explorer. [Read more](../find-your-way/explorer.md) | CPQ Explorer, title |
| **BML: Show My Access** | Shows your access, messages and recorded activity. [Read more](../user-guide/access-and-activity.md) | Command Palette; CPQ Explorer, title |
| **BML: Show Legend** | Explains the colours, marks and icons. [Read more](../find-your-way/colours-and-marks.md) | Command Palette; CPQ Explorer, title |
| **BML: Open Script from Explorer** | Opens the script of a row, with its Script panel. | Buttons and links |
| **BML: Copy Variable Name** | Copies the name of a script or attribute as BML needs it. [Read more](../user-guide/commerce-attributes.md) | CPQ Explorer, on a row |
| **BML: Copy Name** | Copies the name of a data table or index. [Read more](../user-guide/data-tables.md) | CPQ Explorer, on a row |
| **BML: Reveal in File Explorer** | Shows the file of a script in the File Explorer of your computer. [Read more](../find-your-way/explorer.md) | CPQ Explorer, on a row |
| **BML: Show All Files** | Shows the internal files in the File Explorer. [Read more](../user-guide/files-and-folders.md) | Command Palette; CPQ Explorer, title |
| **BML: Hide Internal Files** | Hides the internal files again. [Read more](../user-guide/files-and-folders.md) | Command Palette; CPQ Explorer, title |

## Write code

| Command | What it does | Where |
| --- | --- | --- |
| **BML: New Library** | Makes a new Util or Commerce library. [Read more](../how-to/create-library.md) | Command Palette; CPQ Explorer, on a row; `Ctrl+N` |
| **BML: Move to CPQ Library** | Turns a loose file into a library. [Read more](../how-to/create-library.md) | Right-click > BML |
| **BML: Insert Example** | Puts an example at the cursor. [Read more](../find-your-way/bml-topics.md) | Command Palette |
| **BML: Search Docs** | Finds a BML function or topic. [Read more](../find-your-way/bml-topics.md) | Command Palette |
| **BML: Open BML Topic** | Opens a page of BML Topics. [Read more](../find-your-way/bml-topics.md) | Buttons and links |
| **BML: Open Inbuilt Function Documentation** | Opens the documentation of the built-in functions. [Read more](../find-your-way/bml-topics.md) | Buttons and links |
| **BML: Select All Occurrences of Variable** | Selects every use of the variable at the cursor. [Read more](../user-guide/editing.md) | Command Palette; Right-click > BML |

## Metadata

| Command | What it does | Where |
| --- | --- | --- |
| **BML: Open Script Panel** | Opens the Script panel: metadata, checks, code options, review, developer document and earlier versions. [Read more](../find-your-way/metadata-panel.md) | Command Palette; Editor, top right; CPQ Explorer, on a row |
| **BML: Open Metadata UI** | Goes back from the text of a metadata file to the form. [Read more](../user-guide/metadata-files.md) | Editor, top right |
| **BML: Generate / Update Metadata** | Makes the metadata from the code, or updates it. [Read more](../user-guide/metadata-files.md) | Command Palette; Right-click > BML; CPQ Explorer, on a row |
| **BML: Generate Metadata File** | Older name of Generate / Update Metadata. [Read more](../user-guide/metadata-files.md) | Buttons and links |
| **BML: Regenerate Metadata File** | Older name of Generate / Update Metadata. [Read more](../user-guide/metadata-files.md) | Buttons and links |
| **BML: Open Attributes Panel** | Opens the table of commerce or system attributes. [Read more](../find-your-way/attributes-panel.md) | Command Palette; CPQ Explorer, on a row |
| **BML: Toggle Commerce Attributes Sort** | Sorts the attributes by name or by date modified. [Read more](../user-guide/commerce-attributes.md) | CPQ Explorer, on a row |
| **BML: Open Configuration Attributes** | Opens the attributes that a script of a product can use. [Read more](../user-guide/configuration-attributes.md) | Command Palette |
| **BML: Open Data Table** | Opens the page of a data table. [Read more](../find-your-way/data-table.md) | Buttons and links |
| **BML: Generate Data Tables Report** | Writes a report about indexes and unused tables. [Read more](../user-guide/data-tables.md) | Command Palette; CPQ Explorer, on a row |

## Work with CPQ

| Command | What it does | Where |
| --- | --- | --- |
| **BML: Validate on CPQ Server** | Asks CPQ whether it accepts the script. [Read more](../how-to/validate.md) | Editor, top right; Right-click > BML; `Ctrl+Alt+V` |
| **BML: Validate All Modified Files** | Validates every script that you changed or that failed. [Read more](../how-to/validate.md) | Command Palette |
| **BML: Save to CPQ Server** | Stores the script on CPQ. [Read more](../how-to/send-to-cpq.md) | Editor, top right; Right-click > BML; `Ctrl+Alt+S` |
| **BML: Deploy to CPQ Server** | Stores the script, runs its unit tests and makes it live. [Read more](../how-to/send-to-cpq.md) | Editor, top right; Right-click > BML; `Ctrl+Alt+D` |
| **BML: Open on CPQ Server** | Opens the page of the library on CPQ in your browser. [Read more](../user-guide/publishing.md) | Command Palette; Right-click > BML; CPQ Explorer, on a row |
| **BML: Pre-Publish Check** | Looks for problems before you publish. [Read more](../how-to/check-before-release.md) | Right-click > BML |
| **BML: Get Latest from CPQ** | Gets the version of one Util library that CPQ has. [Read more](../how-to/get-latest.md) | Command Palette; CPQ Explorer, on a row |
| **BML: Resolve Conflicts with CPQ** | Lets you decide about scripts that changed here and on CPQ. [Read more](../how-to/resolve-conflict.md) | Command Palette; CPQ Explorer, on a row |
| **BML: Compare with Last Fetched** | Shows what you changed since the last download. [Read more](../how-to/undo-changes.md) | Command Palette; CPQ Explorer, on a row |
| **BML: Revert to Last Fetched** | Puts back the version of the last download. [Read more](../how-to/undo-changes.md) | Command Palette; CPQ Explorer, on a row |
| **BML: Revert All Changes...** | Does the same for the scripts that you tick. [Read more](../how-to/undo-changes.md) | CPQ Explorer, on a row |
| **BML: Restore My Version** | Brings back your own earlier version. [Read more](../how-to/undo-changes.md) | Command Palette; CPQ Explorer, on a row |
| **BML: Restore CPQ's Earlier Version** | Brings back what CPQ had before you saved. [Read more](../how-to/undo-changes.md) | Command Palette; CPQ Explorer, on a row |
| **BML: Search Tasks** | Opens the CPQ Tasks page: the imports, exports and migrations of the site, with their files. [Read more](../user-guide/tasks-and-operations.md) | Command Palette; CPQ Explorer, on a row |
| **BML: Show Users and Groups** | Opens the Users and Groups page of an environment: its CPQ users, its groups and what changed. [Read more](../user-guide/users-and-groups.md) | Command Palette |
| **BML: Edit User...** | Opens a page to change a CPQ user: names, email, groups, access permissions and rights. [Read more](../user-guide/users-and-groups.md) | CPQ Explorer, on a row |
| **BML: Create Similar User...** | Opens a page to create a CPQ user like an existing one, with the same type, groups and access permissions. [Read more](../user-guide/users-and-groups.md) | CPQ Explorer, on a row |
| **BML: Reset Password...** | Opens a page to give a CPQ user a new password, which you type or generate. [Read more](../user-guide/users-and-groups.md) | CPQ Explorer, on a row |
| **BML: Inactivate User...** | Stops a CPQ user from logging in. Groups and rights stay as they are. [Read more](../user-guide/users-and-groups.md) | CPQ Explorer, on a row |
| **BML: Activate User...** | Lets an inactive CPQ user log in again. [Read more](../user-guide/users-and-groups.md) | CPQ Explorer, on a row |
| **BML: Delete Users and Groups Data...** | Deletes the users, groups and changes of an environment from your computer. [Read more](../user-guide/users-and-groups.md) | CPQ Explorer, on a row |
| **BML: Open Saved Search** | Opens a saved search and runs it. [Read more](../user-guide/saved-searches.md) | CPQ Explorer, on a row |
| **BML: Rename...** | Gives a saved search another name. [Read more](../user-guide/saved-searches.md) | CPQ Explorer, on a row |
| **BML: Duplicate** | Makes a copy of a saved search. [Read more](../user-guide/saved-searches.md) | CPQ Explorer, on a row |
| **BML: Export...** | Writes one saved search to a JSON file, to share it. [Read more](../user-guide/saved-searches.md) | CPQ Explorer, on a row |
| **BML: Import Saved Search...** | Adds a saved search from a JSON file to a customer. [Read more](../user-guide/saved-searches.md) | CPQ Explorer, on a row |
| **BML: Delete Saved Search** | Deletes a saved search. [Read more](../user-guide/saved-searches.md) | CPQ Explorer, on a row |
| **BML: Watch** | Looks at a running task every 15 seconds and tells you when it ends. [Read more](../user-guide/tasks-and-operations.md) | CPQ Explorer, on a row |
| **BML: Stop Watching** | Stops looking at a task. [Read more](../user-guide/tasks-and-operations.md) | CPQ Explorer, on a row |
| **BML: Clear Task Cache...** | Removes the tasks and task files that are kept on this computer. [Read more](../user-guide/tasks-and-operations.md) | Command Palette |
| **BML: Deploy Process...** | Deploys a whole commerce process of a test site. [Read more](../how-to/deploy-process.md) | CPQ Explorer, right-click a process |
| **BML: Repopulate Column Data...** | Fills the data columns of a process again. [Read more](../how-to/deploy-process.md) | CPQ Explorer, right-click a process |

## Checks and clean-up

| Command | What it does | Where |
| --- | --- | --- |
| **BML: Leave Out of Checks** | Checks a file or folder only for syntax errors. [Read more](../user-guide/leaving-out-checks.md) | Command Palette; Right-click > BML; CPQ Explorer, on a row |
| **BML: Include in Checks** | Checks it completely again. [Read more](../user-guide/leaving-out-checks.md) | Command Palette; Right-click > BML; CPQ Explorer, on a row |
| **BML: Show Skipped Checks** | Lists everything that is left out. [Read more](../find-your-way/skipped-checks.md) | Command Palette; CPQ Explorer, on a row |
| **BML: Comment All print Statements** | Turns the prints that can run into comments. [Read more](../how-to/remove-prints.md) | Command Palette; Right-click > BML |
| **BML: Comment Out Unused Variables** | Turns variables that are never used into comments. [Read more](../how-to/remove-prints.md) | Command Palette; Right-click > BML |
| **BML: Convert to stringbuilder** | Rewrites one text that grows with a stringbuilder. [Read more](../how-to/speed-up-strings.md) | Right-click > BML |
| **BML: Convert all string concatenations to stringbuilder** | Does the same for the whole file. [Read more](../how-to/speed-up-strings.md) | Command Palette; Right-click > BML |
| **BML: Mark Variable as Verified** | Removes the mark from a name that you checked. [Read more](../user-guide/leaving-out-checks.md) | Command Palette; Right-click > BML |

## Global BML Workspace

| Command | What it does | Where |
| --- | --- | --- |
| **BML: New Script in Open Workspace** | Makes a script for a rule or configuration. [Read more](../user-guide/open-workspace.md) | CPQ Explorer, on a row |
| **BML: Edit Rule in Open Workspace** | Copies all scripts of a rule to the Open Workspace. [Read more](../how-to/edit-rule.md) | CPQ Explorer, on a row |
| **BML: Delete Modifications** | Deletes your copy of a script. [Read more](../user-guide/open-workspace.md) | CPQ Explorer, on a row |
| **BML: Delete** | Deletes a script that you made in the Open Workspace. [Read more](../user-guide/open-workspace.md) | CPQ Explorer, on a row |
| **BML: Open Downloaded Library** | Opens the version of a library that you can deploy. [Read more](../user-guide/all-code.md) | CPQ Explorer, on a row |
| **BML: Open the Version on This Computer** | Opens your version of a search result. [Read more](../user-guide/bml-search.md) | CPQ Explorer, on a row |
| **BML: Compare Libraries** | Compares the download with All Code. [Read more](../user-guide/all-code.md) | CPQ Explorer, on a row |
| **BML: Compare Selected Scripts** | Compares the scripts that you selected. [Read more](../how-to/compare-scripts.md) | CPQ Explorer, on a row |
| **BML: Compare Scripts** | Compares the scripts of one rule. [Read more](../how-to/compare-scripts.md) | CPQ Explorer, on a row |
| **BML: Export as Zip...** | Saves scripts as a zip. [Read more](../how-to/export-zip.md) | CPQ Explorer, on a row |

## AI

| Command | What it does | Where |
| --- | --- | --- |
| **BML: Review Script** | Lets a model look for problems in the script. [Read more](../how-to/review-script.md) | Command Palette; Editor, top right; Right-click > BML; `Ctrl+Alt+R` |
| **BML: Show Last Review** | Opens the saved review. [Read more](../how-to/review-script.md) | Command Palette |
| **BML: Clear Saved Script Reviews** | Deletes the saved reviews of the environment. [Read more](../how-to/review-script.md) | Command Palette |
| **BML: Regenerate Code** | Lets a model rewrite the script in a cleaner way. [Read more](../user-guide/ai-features.md) | Command Palette; Right-click > BML |
| **BML: Create Developer Document** | Lets a model explain the script for a colleague. [Read more](../how-to/developer-document.md) | Command Palette; Right-click > BML; CPQ Explorer, on a row |
| **BML: Open Developer Document** | Shows the document in the Script panel, beside its script. [Read more](../how-to/developer-document.md) | CPQ Explorer, on a row |
| **BML: Save Developer Document as PDF** | Makes a PDF of the saved developer document of the script. [Read more](../how-to/developer-document.md) | Command Palette; Editor, top right; Right-click > BML; CPQ Explorer, on a row |
| **BML: Set Up Claude Code** | Gives Claude Code the BML tools and rules. [Read more](../how-to/claude-code.md) | Command Palette |
| **BML: Sync AI Rules** | Writes the rules for Cursor and Antigravity again. [Read more](../how-to/claude-code.md) | Command Palette |

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
