# Release Notes

All notable changes to the **Oracle CPQ BML Workbench** (until 0.1.119: Argano Oracle CPQ BML Extension) are documented here.
`test/resources/guide.test.ts` enforces that every released version in `package.json` has an entry below.

**After every update, open BML: Manage Customer Environments and run Step 1: Download Code to Step 8: Analyze Code again for each environment, so the metadata files are created again. Optional steps only when you use them. Step 1 keeps your changes: a script that also changed on CPQ waits for your decision.**

## 0.1.130 (2027-01-02)

- **Users and groups**: the new optional **Step 9: Get Users and Groups** fetches the CPQ users and user groups of an environment. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/setup-steps.md#step-9-get-users-and-groups-optional)
- **Users and Groups page**: search and filter the users and groups, and see who is in which group. **Inactive users** and **Not active lately** find the people who do not log in. When you fetched several companies, the company is shown too. Open it from the new rows **Users** and **User Groups** in the CPQ Explorer, or with **BML: Show Users and Groups**. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/users-and-groups.md)
- **Access of a group**: which parts of the CPQ administration a group may use. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/users-and-groups.md#access-of-a-group)
- **Changes**: each fetch shows what is different from the one before. The last 10 lists with changes are kept, for 90 days. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/users-and-groups.md#changes)
- **References in BML**: which scripts name a user group or a user, as **Used** or **Possible**. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/users-and-groups.md#references-in-bml)
- **Export...** saves the users, the groups or the changes as Excel or CSV. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/users-and-groups.md#export)
- **Edit User...** changes a CPQ user, with groups, access permissions and administrator rights. Groups can also be added and removed in the details of a user or group, but not for a login that exists in two companies. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/users-and-groups.md#change-a-user)
- **Create Similar User...** creates a user with the groups and permissions of another one. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/users-and-groups.md#create-a-similar-user)
- **Reset Password...**, **Inactivate User...** and **Activate User...**. A password can be generated from four words that are easy to remember. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/users-and-groups.md#passwords)
- Users on production can be changed only after you turn on the new setting `argano.bml.users.allowProduction`. A **Read-only** environment refuses every change. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/users-and-groups.md#change-a-user)
- **Personal data**: users are stored in a folder that Git ignores, and those of production stay in memory unless you choose to keep them. **Delete Users and Groups Data...** removes them from your computer. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/users-and-groups.md#where-the-data-is)
- When you delete an environment or a customer and keep its files, you can delete the stored users and groups. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/environments.md#delete-an-environment)
- Fixed: **Clear Cache** on the CPQ Tasks page could say that the cache was empty while a list was still being saved. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/tasks-and-operations.md#what-is-kept-on-your-computer)
- Fixed: in the CSV files of the access console, some values could still run as a formula in a spreadsheet, for example after a space or a semicolon. They now get an apostrophe too. <!-- no guide -->

## 0.1.129 (2027-01-01)

- **Read-only environments**: each environment has a **Mode** in **BML: Manage Customer Environments**. **Read-only** stops Save, Deploy, commerce operations, and cancelling or deleting tasks on that site; downloading and validating still work. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/environments.md#mode)
- A new production environment starts as **Read-only**. Environments that you had before keep **Read and write**. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/environments.md#mode)
- Versions before this one do not know the mode: they allow every change, and remove the mode when they save the settings. Update all computers that share your settings. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/environments.md#mode)
- The word **Read-only** stands beside the environment in the CPQ Explorer, the bottom bar, the pages and the lists. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/environments.md#mode)
- **Access and activity**: an administrator can decide what each person does on each site, send messages, set AI limits and see how the extension is used. This version is prepared for it, but it is not switched on: nothing is asked, recorded or refused yet. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/access-and-activity.md)
- **BML: Show My Access** will show your own access, messages and recorded activity when it is switched on. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/access-and-activity.md#my-access)

## 0.1.128 (2026-12-30)

- **Environment** is now a list in **BML: Manage Customer Environments**: DEV, SIT, TEST, UAT, QA, STAGE, TRAIN, PRODFIX and PROD, most also with 1 to 3. A customer can have each one once. The name stays your own text, and both are shown, such as `DEV-FIX (DEV)`. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/environments.md#environment-and-name)
- An environment from an earlier version keeps working. When its name is not in the list, **Edit** asks you to choose before you can save the connection. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/environments.md#environment-and-name)
- The type follows from the environment: PROD and PRODFIX are production, all others are test sites. The page warns you when saving changes the type of an environment. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/environments.md#connection)
- **Fetch Commerce Attributes** and **Get Configuration Attributes** also save the ID that CPQ gives each attribute. The setup step says when yours were saved without them. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/manage-environments.md#setup-steps)

## 0.1.127 (2026-12-30)

- **Updates**: the extension tells you when a new version is available, and **Install Update** installs it. Turn the check off with `argano.bml.updates.checkAutomatically`. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/getting-started/upgrade.md#install-with-one-click)
- **BML: Check for Updates** looks for a new version at once. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/getting-started/upgrade.md#install-with-one-click)
- When an update cannot be installed, the page **Update to a New Version** says why and shows the steps to do it by hand. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/getting-started/upgrade.md#install-by-hand)
- **See All Releases** on the Welcome page and in What's New, and the address of the releases at the top of the extension's page. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/getting-started/upgrade.md#install-by-hand)

## 0.1.126 (2026-12-30)

- Fixed: **Cancel** in a setup step is no longer shown as an error. A step now saves only when everything has arrived from CPQ, and the message says whether files were changed. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/setup-steps.md#cancel-a-step)
- Fixed: **Download Code** counted as finished when some scripts could not be written. It now asks you to run it again, and **Run All Steps** stops there. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/setup-steps.md#cancel-a-step)
- Fixed: when only the folder of one environment was open, most steps saved in a second folder inside it. All of them now use the environment's own folder. If you have such a second folder, a message shows once where it is; the extension does not change it. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/files-and-folders.md)
- **Several open folders**: the CPQ Explorer and every step find an environment in each of them. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/files-and-folders.md)
- Fixed: the Data Tables Report could overwrite tables that were fetched while it counted records. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/data-tables.md#the-report)
- **Open pages follow a fetch**: the attributes page and the data table page show the new data. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/setup-steps.md#cancel-a-step)
- **Damaged file**: a metadata file that cannot be read is treated the same everywhere, and the CPQ Explorer offers to fetch it again. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/troubleshooting.md#editor)

## 0.1.125 (2026-12-29)

- **The Script panel is the same for every script**: scripts of All Code and the Open Workspace have the CPQ and Versions tabs too. **Validate**, **Save** and **Deploy** are visible but grey there, with the reason. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/metadata-panel.md#scripts-of-all-code-and-the-open-workspace)
- **Configuration rules** list the attributes, Util libraries and data tables in their code. In a copy you can add names that you plan to use. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/metadata-panel.md#attributes-libraries-and-tables-of-a-configuration-rule)
- **Insert in Code**: puts an attribute or library of the lists at the cursor, also for downloaded libraries. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/metadata-panel.md#metadata)
- **Used by** is also shown for the libraries of All Code and their copies, when you downloaded the library. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/metadata-panel.md#used-by)
- **A calmer BML Search page**: saving a search and creating a document are in closed panels above the results. The boxes for the script name are folded too. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/bml-search.md#save-and-create-a-document)
- Fixed: the Script panel could stay on the previous script when you opened another one. <!-- no guide -->

## 0.1.124 (2026-12-29)

- **Used by**: the Metadata tab of a Util or Commerce library lists every script that calls it, also rules and actions of All Code. Click one to open it at the call. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/metadata-panel.md#used-by)
- **Libraries in a developer document**: it can explain each library that the script calls. You choose each time whether their code goes to the AI model. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/how-to/developer-document.md#libraries-that-the-script-calls)
- **How to use it**: the developer document of a library shows up to five real calls from your scripts. They do not go to the model. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/how-to/developer-document.md#the-document-of-a-library)
- **Developer Documents** in the CPQ Explorer lists all documents of an environment. Click one to read it beside its script. Scripts of All Code and the Open Workspace have the **Document** tab too. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/how-to/developer-document.md#read-it-again)
- **Save as PDF**: save a developer document as a PDF, from the Document tab, the CPQ Explorer or the `.md` file itself. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/how-to/developer-document.md#save-it-as-a-pdf)
- **Fewer libraries go to AI after a download**: only those whose code, name or description changed. Libraries without an AI summary are offered again. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/ai-features.md#library-summaries)
- **Guides** is always in the bottom bar, and every guide page ends with links to all guides. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/bottom-bar.md)

## 0.1.123 (2026-12-28)

- **Saved searches.** Save a BML search with its filters, a name and a description, and open it later from the BML Search page or from **Saved Searches** in the CPQ Explorer. It runs again, so the results are always new. If you want, it also remembers which results you ticked. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/saved-searches.md)
- **Share a search**: export one saved search to a JSON file, and import it for another customer or on another computer. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/saved-searches.md)
- **Call to action**: write what must be done with the results, and let an AI model improve it or write a first version. The model gets no code. The new setting `argano.bml.ai.callToAction` turns it off. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/saved-searches.md)
- **Create Document**: make a Markdown or PDF file of the ticked results for the people who change the code, with every line that was found and, if you want, the suggested new text. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/saved-searches.md)
- **Fixed: Occurrences in BML Search** could be one too low for a keyword when the search had several keywords or options. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/bml-search.md)

## 0.1.122 (2026-12-28)

**Argano Oracle CPQ BML Extension is now called Oracle CPQ BML Workbench. Your settings, passwords and files are unchanged.**

- **New name.** The side bar is now **CPQ Workbench**, with the **CPQ Explorer** in it. This version replaces the old one, so you have nothing to uninstall. Update VS Code and Cursor each, when you use both. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/getting-started/upgrade.md)
- **Script panel.** The Metadata panel now has every option of a script, in six tabs: **Metadata**, **CPQ**, **Code**, **Review**, **Document** and **Versions**. The status, **Validate**, **Save** and **Deploy** are always at the top. An option that does not apply is grey and says why. The right-click menus stay as they were. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/metadata-panel.md)
- **Results in the CPQ tab**: the last result of Validate, Save, Deploy and Pre-Publish Check. Click a line number to go to it. Pre-Publish Check now always includes the script you start it from. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/metadata-panel.md)
- **Review and Document tabs**: the script review and the developer document open in the panel instead of a separate page. A dot on the tab shows that one is ready. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/metadata-panel.md)
- **Versions tab**: the stored versions of a library with their dates. Preview one, compare it with your file or with another version, and restore it. **Restore My Version** and **Restore CPQ's Earlier Version** open this tab. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/metadata-panel.md)
- **Four guides in the extension**: **Getting Started**, **Find Your Way Around**, **How-to** and **User Guide**, with about 70 pages and new pictures. They replace the single user guide. Open them with the book button in the CPQ Explorer or with **BML: Open User Guide**. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/README.md)
- **Search in the guides** on their page, or with **BML: Search Guides**. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/explorer.md)
- **Help** at the top of each page of the extension opens the guide page about it. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/window.md)
- **What's New and Welcome** link to the four guides, and each new release note links to its page. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/getting-started/upgrade.md)
- **Every setting explained**: what it does, why you would change it, and what happens then. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/settings.md)
- **The 20 most useful shortcuts** of VS Code and the extension on one page. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/getting-started/shortcuts.md)
- **AI assistants can read the guides**, so you can ask in chat how to do something in the extension. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/ai-assistants.md)

## 0.1.121 (2026-12-28)

- **BML: Search Tasks replaces Fetch Tasks.** The **CPQ Tasks** page asks CPQ for all categories, or only the ones you tick, and shows the tasks in a table. Sort it, and filter it by ID or name, category, status, date and files; a filter does not call CPQ again. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/tasks-and-operations.md)
- **Details and files of a task.** Select a task to see its status, its messages and its files. Show a text file on the page, open it in a tab, copy its content or download it. A zip with one file is shown as that file; a zip with more files is shown as a list, and you can also download the zip. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/tasks-and-operations.md)
- **Watch a task.** **Watch** asks CPQ every 15 seconds, also when the page is closed, and tells you when the task ends. The bottom bar shows how many tasks are watched, and stays coloured until you look. **Refresh** asks at once. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/tasks-and-operations.md)
- **Task cache.** The last list, finished tasks and the files you opened are kept on this computer for 30 days, up to 200 MB. The page says **From cache** or **Cached** with the date, and **No longer on CPQ** when CPQ does not have the task any more. Files of a production environment are never written to disk. **Clear Cache** on the page, or **BML: Clear Task Cache**, removes them. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/tasks-and-operations.md)
- **Cancel and delete tasks**, only when you turn on `argano.bml.tasks.allowCancelAndDelete` in your user settings, and never on production. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/tasks-and-operations.md)
- The **Tasks** row in the Argano CPQ Explorer opens the page, shows how many tasks run or failed, and lists the tasks of your last search with the filters of the page. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/tasks-and-operations.md)

## 0.1.119 (2026-12-28)

- **BML Search combines keywords.** Fill in **Contains all of**, **Contains any of** and **Does not contain**, one keyword per line, and tick **Match case**, **Whole word** or **Ignore comments**. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/bml-search.md)
- **BML Search shows a table of the scripts it found**, with category, process or product, level and number of occurrences. Sort it, filter it, tick the scripts you want and select **Show Selected Results**. Keywords are in colour, **Ctrl+F** works on the page, and up to 200 scripts are shown at once in place of pages of 25. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/bml-search.md)
- **Preview a search result without opening it.** **Preview** in the table shows the lines around your keywords below the row. In the Argano CPQ Explorer, point at a result to see the same. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/how-to/search-site.md)
- **Lines of code in BML Search**: the table, each result and the rows in the Explorer show the number of lines. Point at the number to see code, comment and blank lines, and the lines of your own version when it differs. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/bml-search.md)
- **A folder for each rule**: All Code and the Open Workspace show the scripts of one rule together, with its own icon (scales), below its type: **Access Rule > Hide Address > Access Rule Condition**, then **Access Rule Action**. A rule with one Script type has that type in grey instead of a folder. Scripts that were shown as `(duplicate)` are now called by what they return, for example `return boardNumberArray`, with **Script 1**, **Script 2** and so on, their lines and date in grey, and pointing at one shows its first lines of code. Files on disk do not change. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/all-code.md)
- **Edit a whole rule**: **Edit in Open Workspace** asks whether to copy only this script or the whole rule with its conditions and actions, when the rule has more scripts. The folder of a rule in All Code has **Edit Rule in Open Workspace**, and a copy has **Copy Rest of Rule** while scripts are missing. Copies that you have already never change. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/how-to/edit-rule.md)
- **Compare scripts**: select two to ten scripts in the Argano CPQ Explorer with Ctrl or Shift, right-click one and choose **Compare Selected Scripts**. A folder with several scripts of one type has **Compare Scripts**. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/how-to/compare-scripts.md)
- **Export as Zip**: right-click scripts or a folder of scripts to save them as a zip in a place that you choose. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/how-to/export-zip.md)
- **Search by name**: BML Search has three boxes for the name of the script, with or without a text in the code. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/bml-search.md)
- **Shorter names of configuration rules**: All Code, the Open Workspace and BML Search show `Set Voltage` in place of `Recommendation Rule (Set Voltage)`, because the folder or the category already says the group. Files and CPQ paths keep the full name, and the tooltip shows it. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/all-code.md)
- **Open Metadata Panel** is in the right-click menu of a script in the Argano CPQ Explorer, and **Metadata** in the bottom bar opens it for the open script. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/metadata-panel.md)
- **The Argano CPQ Explorer opens by itself** in a folder with an Argano environment, and a hint points to it when you open a script from the File Explorer. **argano.bml.guideToExplorer** turns both off. What's New and Manage Customer Environments also point to it after an update. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/find-your-way/explorer.md)
- **The File Explorer hides internal files**: Meta files, All Code, and other files that the extension keeps for itself. **BML: Show All Files** shows them again, and **BML: Hide Internal Files** hides them. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/files-and-folders.md)
- **Delete Customer and Delete Environment** in the right-click menu remove the settings, the password and the files on this computer. Files go to the Recycle Bin, and nothing changes on CPQ. A customer without environments can be deleted too, and Manage Customer Environments lists it. The delete buttons on that page now do the same, and ask whether to keep the files. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/user-guide/environments.md)
- **Run All Steps** shows a tick only for a step that finished in this run. The last run and the time taken stay visible, and the notification shows the time of the step and of the whole run. [Guide](https://github.com/singhramandeep/arganoCPQExtension/blob/main/resources/guide/getting-started/run-setup-steps.md)
- The seconds in a notification follow the clock, also while many files are worked on. <!-- no guide -->

## 0.1.118 (2026-12-28)

- A script that you merged until it is the same as on CPQ turns green after **Keep Mine**, also with other blank space at the end or another layout of the Meta file.
- The message after **Keep Mine** says that a version that differs from CPQ turns green only after you deploy it.
- A newer change on CPQ that is found while you answer a conflict stays open, and you are told.
- What you type just after a download updated an open script is kept.

## 0.1.117 (2026-12-28)

- **Save and Deploy check CPQ first.** When somebody changed or deleted the script on CPQ since you fetched it, nothing is sent, and you decide with **Resolve Conflicts with CPQ**. A Util library usually takes a second, a Commerce script as long as **Download Code**, which then also updates the scripts you did not change.
- If the check fails, for example without a connection, you are asked before anything is sent. Cancel stops the Save. A download that updates the script during the check stops it too.
- **argano.bml.publish.checkCpqFirst** turns the check off for non-prod environments. Production is always checked.
- **Restore CPQ's Earlier Version** brings back, in your file, what a Save or Deploy from this computer replaced on CPQ in the last 90 days.
- After a Save or Deploy of a Util library, it is read back, and you get a warning when CPQ has other code than you sent.
- When CPQ does not answer a Save, the text of your last Save is no longer taken for a change of somebody else.
- Blank space at the end of a script no longer counts as a change.

## 0.1.116 (2026-12-28)

- **Download Code keeps your changes.** It updates the scripts you did not change, keeps yours when CPQ has nothing new, and asks about a script that changed here and on CPQ. The question that overwrote everything is gone, also in **Run All Steps**.
- **Resolve Conflicts with CPQ** opens a comparison and then offers **Keep Mine** or **Use CPQ's**. A script waits until you decide, also after a restart, and **Save and Deploy are blocked** for it, so a colleague's change that a download found is not replaced by accident. The Explorer marks these scripts.
- A script that was **deleted on CPQ** stays on your computer until you choose **Keep Mine** or **Delete**.
- **Get Latest from CPQ** works the same way for one Util library.
- **Revert to Last Fetched** and **Compare with Last Fetched** for a script you changed, in the Explorer; revert is also in the Metadata panel. **Revert All Changes...** on an environment or a group lets you tick scripts. They do not call CPQ.
- **Restore My Version** brings back a script that a revert, a delete or Use CPQ's replaced in the last 30 days.
- A script that you save, fetch or decide on while a download runs is left as it is, because the answer of CPQ can be older.
- A new library with the name of one that was fetched from CPQ before waits for your decision before it can be saved.
- **Delete Modifications** removes your copy of a script from the Open Workspace, and **Delete** a script that you created there. All Code does not change.
- The first download after this update asks about every script that you changed and that differs from CPQ, because the version you started from was not stored before.
- Not yet: a check of CPQ just before Save and Deploy. Run **Get Latest from CPQ** or **Download Code** first when others work on the same scripts.

## 0.1.115 (2026-12-27)

- **Run All Steps** in **Manage Customer Environments** runs the setup steps you tick, one after the other. It asks everything before the first step and uses your answers of the last time, but always asks when changes that are not saved to CPQ would be replaced or folders deleted. A required step that fails, or Cancel, stops the run.
- **One step at a time**: while a step runs, the other step buttons and Save, Apply and Delete are off, also when the step was started from the Explorer or the Command Palette. The page shows which step runs and for how long.
- Steps that ask you something say **Requires input** in their description.
- **Elapsed time**: every progress notification counts the seconds, and the message at the end says how long it took.
- **Util Libraries** and **Commerce** in the Explorer show the name in CPQ, such as `Get Rate.bml`, with the variable name behind it, as All Code does. The files keep their names.
- **All Code** marks the libraries that you also have as a download, such as **in Util Libraries, different code**. Right-click one and choose **Open Downloaded Library**.
- **Delete Environment Folder** (right-click an environment) moves its folder to the Recycle Bin. The settings, the password and the CPQ server do not change.
- **BML Search** says **Not certain** when several downloaded libraries have the name of a result.

## 0.1.114 (2026-12-27)

- **Names from CPQ**: commerce processes and product families, lines and models show the name in CPQ with the variable name behind it, such as `Oracle Quote to Order (oraclecpqo)`, in the Explorer, lists, pages, messages and hovers. The name in CPQ comes before the label in the settings. A product of a family that you did not choose shows what is known.
- **Compare Libraries** (right-click **All Code**): shows why the number of Util and Commerce libraries in the download and in All Code differs, with the name of each library that is missing on one side or has different code. It changes nothing and does not call CPQ.
- **BML Search** shows for each result whether the script is on this computer and whether its code is the same. When it differs, both versions are shown, with **Compare**. Opening the version on this computer also selects its row in the Explorer.
- **Also search this computer**, a new option of BML Search, finds text that only your own files have.
- Fixed: **Open Downloaded Library** did not find most libraries, because All Code uses the name in CPQ and the download uses the variable name.

## 0.1.113 (2026-12-26)

- **Configuration Attributes in the Explorer** now have the same rows and icons as Commerce Attributes: each product shows its attributes by type, such as Boolean, Float, Integer and Text, and by array set.
- A product line or model also has a row for each level above it, such as **From All Products**, because its scripts can use those attributes too.
- The options of a menu are not in the tree, because they are not downloaded: click the product and use **Show Options** on its page, now also for pick lists.
- Right-click an attribute to copy its variable name. The tooltip shows its label, its type in BML, how it is shown and whether it is required.

## 0.1.112 (2026-12-26)

- **Types of configuration attributes**: a copy of a configuration script gets an `attribute-type` warning when a value of another type goes into an attribute, for example text into an Integer attribute, with the function that converts it. A whole number may go into a Float attribute. Nothing is reported when the type of the value is not certain, or for HTML and Date attributes and menus with several values. The hover shows the type as BML has it.
- **All Products attributes** are recognised when CPQ repeats them in every product family, when at least three families were downloaded and one of them has no attributes of its own. They have their own row in the Explorer, and an unknown name then gets a warning in place of a hint. You do not have to fetch the attributes again.
- Fixed: lines and models without attributes of their own showed **0 attributes**. The Explorer now shows how many a script of the product can use, and how many of them are its own.
- Fixed: a configuration attribute that a script only gives a value to was marked as an unused variable.
- Fixed: **Review Script** on a result of **BML Search** saved the review, with customer code, in a file. Such a review now stays in memory.

## 0.1.111 (2026-12-26)

- **Configuration attributes**: the new optional **Step 6: Get Configuration Attributes** reads the attributes and array sets of the product families you choose, with their product lines and models.
- **Configuration Attributes in the Explorer**, arranged as family, line and model. A click opens a page with label, variable name, type, required, status and number of uses. **Show Options** reads the options of one menu.
- **Suggestions and hovers in configuration scripts**: a script gets the attributes of its own product and of every level above it, never those of a product beside it. **Analyze Code** counts how many configuration scripts use each attribute, and the most used come first.
- **Name checks in configuration copies** of the Open Workspace: a warning for a name that no level has, or only a hint when CPQ did not give the attributes of All Products. Nothing is reported for a product that was not read completely, and names of the CPQ version are accepted.
- **AI tools** find the names, types and number of uses of configuration attributes, never the scripts.
- The setup steps after it have new numbers: Fetch Data Tables is step 7 and Analyze Code is step 8.
- Fixed: **Reset** and **Show Changes** could use the code of another rule with the same name after one of them was deleted in CPQ.
- Fixed: a copy whose changes you pasted into CPQ still counted as changed after **Get All Code**.
- Fixed: libraries were treated as copies when a folder above the workspace was named like the folder of All Code or the Open Workspace.
- Fixed: the review of a search result and that of its All Code file shared one panel.
- Fixed: developer documents of rules with long names could overwrite each other.
- Fixed: scripts of a deleted Open Workspace folder still counted in **Used by**.
- Fixed: generating the metadata of a copy again lost the names that came from CPQ, which then got warnings.
- Fixed: the metadata of a copy could use attributes of a commerce process that is not selected.

## 0.1.110 (2026-12-26)

- **Script types**: **All Code** and the **Open Workspace** now have a folder for each group of rules, such as **Access Rule**, **Constraint Rule**, **Validation Rule**, **Default Value**, **Modify** and **Email** under a commerce process, and **Pricing Rule**, **Recommendation Rule** and **Hiding Attribute Rule** under a product. The list of types is part of the extension and the same for every environment. A type that is not in it gets its own folder with a warning sign, is named after **Get All Code**, and is checked for syntax only.
- **Level of a configuration rule**: the details panel says whether a rule is for all products, a product family, a product line or a model.
- **Counts**: each script shows its lines and each folder its scripts. **All Code** shows how many scripts CPQ found, and its tooltip says why some are not shown. Run **Get All Code** again to see the full number.
- **Excluded processes**: scripts of commerce processes that are not selected no longer show in **All Code** and **BML Search**. The search page says how many it hides. Your copies in the Open Workspace stay visible.
- **BML Search is a page**: type the text there, tick **Newest first**, and search again without closing it. The two popups are gone.
- **Change Type**: a button in the details panel gives a script of the Open Workspace another type, and takes it back. It changes the checks and the place in the Explorer, never the file.
- **New Script in Open Workspace**: the **+** button on the **Open Workspace** row asks for a type, a process or product and a name. The script starts with the return statement that its type needs, where that is certain, and says **not in CPQ**.
- **Return value check** (`script-type-return`): a warning when a condition does not return a Boolean, or when a commerce constraint or validation action does not return a Dictionary of String Dictionaries. Those actions also suggest the `BM_CM_RULES_*` keys first.
- **Setup steps in groups**: **Code**, **Attributes and Data**, and **Analysis**, each step with one line about what it does. **Get All Code** is now step 2 and stays optional, so the later steps have a new number.
- Two new topics list every supported Script type, what it returns and whether that is confirmed: one for Commerce, one for Configuration.

## 0.1.109 (2026-12-26)

- **Script details**: a click on a script of **All Code** or on a result of **BML Search** opens it with a panel on the right: its category, process or product, path in CPQ, the dates it was added and modified, and buttons to copy it, edit it, review it or make a developer document. For Commerce and Util scripts the panel also lists the attributes and libraries the code uses. Run step 1a again to see the dates.
- **All Code is read-only**: a lock shows this in the Explorer and on the tab, and no problems are reported there, because the code already runs on the server.
- **Open Workspace**: a new row under **Global BML Workspace** with your own copies. **Edit in Open Workspace** makes a copy in the same folders, with a metadata file for Commerce and Util scripts. Names of the CPQ version that are in no attribute list are kept as **Names from CPQ** and are not reported; a new name is. Copies cannot be validated, saved or deployed: **Copy BML** puts the code on the clipboard for CPQ.
- **Show Changes** compares a copy with its CPQ version, and **Reset to CPQ Version** puts that version back. The Explorer marks a copy as **changed**, and as **changed in CPQ** when step 1a brought another version.
- **Used by** in the hover of an attribute or a data table, and **Analyze Code**, now also count the scripts of rules, and for data tables those of configuration (#52). Each script counts once: a copy counts in place of its All Code file, and libraries count only from the normal download. The new setting `argano.bml.globalWorkspace.countInAnalysis` turns this off.
- **Write Description with AI** on a copy in the Open Workspace.
- AI assistants may read a script of All Code or the Open Workspace only when you name it or open it.

## 0.1.108 (2026-12-26)

- **Global BML Workspace**: **All Code** moved into this new row under **BML**. It now shows **Commerce**, with the libraries and rules of each process, **Configuration**, with the rules at their product family, line or model, and **BML Utility**. Scripts that were deleted in CPQ ("Function with id … not found") are not shown. An earlier download shows in the new arrangement without getting it again.
- **BML Search**: click it to find a text in every script on the CPQ server, optionally with the newest scripts first. Each result is a row and a block of code with a **Copy BML** button.
- **Get All Code** is now the optional, experimental step 1a in Manage Customer Environments; the button on the environment row is gone. Running it again replaces the whole `all-code` folder (#51).
- Scripts of All Code no longer show warnings about unknown variables and attributes, or the message that the file is outside a library.
- New settings: `argano.bml.globalWorkspace.hideLibraries` hides the libraries in All Code that the download already has (#50), and `argano.bml.showOutsideLibraryPrompt` turns off the message about files outside a library everywhere.

## 0.1.107 (2026-12-26)

- **Get All Code (WIP)** (#49): a button on each environment in the Explorer gets every script that CPQ's BML Global Search finds, including scripts of rules and configuration, and shows them under **BML > All Code** in folders made from their location in CPQ. The files are saved in the `all-code` folder of the environment, with `all-code-paths.txt`, a list of every different location. The files cannot be sent to CPQ, and Analyze Code, library lookups and AI tools leave them out. This is a first version: libraries you downloaded appear there a second time.

## 0.1.106 (2026-12-26)

- **The REST version of a site** (#47): the extension now finds the version of the CPQ REST API that a site supports, instead of always using `v19`. It tries `v19`, then `v18` to `v14`, then `v20` to `v24` when you save the connection or select **Refresh list** in **BML: Manage Customer Environments**, and shows the version there. Existing environments stay on `v19` until then. A refused login is tried only once, and a "not found" error now says what to check.
- **BML: Get Latest from CPQ** (#37): right-click a Util library, or use the button in its Metadata panel, to replace only that library with the version CPQ has. With local changes it asks first and can show the differences. An AI summary is written again only when the library was different.
- **BML: Fetch Tasks** (#41): a new **Tasks** row in the Explorer lists the data table imports, exports and deploys and the migrations of a site, the newest 10 of each category, with **Show more**. It is read only when you click, and nothing is written to the workspace.
- **Files of a task** (#42): click a file under its task. A text log opens in a read-only tab, and a zip asks where to save it.
- **Commerce Operations** (#43): right-click a commerce process of a test environment for **Deploy Process...** or **Repopulate Column Data...**. Each asks once and follows the task on CPQ to its end. They are never available for production, and AI tools cannot start them.
- **Last deployment** (#44): the commerce process row shows when the process was last deployed from this computer and how long it took. Deployments made on the CPQ site or by other people are not known to the extension.
- Manage Customer Environments could show the state from before the last save for a moment, for example an empty process list on a fast connection.

## 0.1.105 (2026-12-26)

- **Attribute hover shows more** (#15): Required, Last Modified, the menu options (10 at most, with a link to the rest) and the matching `_t` or `_l` attribute, in code and in return strings. It also says when an attribute, or the matching one, is marked as `WRONG` in the Attributes panel. The text is your User Description when there is one, and **Show in Attributes panel** opens the panel at that attribute. Completion shows Required and Last Modified. Run **Fetch Commerce Attributes** again to get Required, and after that **Fetch Commerce Attribute Details**, because fetching the attributes replaces the file and its menu options.
- **Names that are not found** (#15): the hover now says so instead of calling the name a local variable. In a commerce library it says to check the spelling or fetch the attributes again, with a link that uses the script's own environment. In a Util library it says that the name is not a parameter and that quote attributes cannot be read. When the attributes were never fetched, it says that instead. This also works for `line.<name>`.
- **Local variables and parameters** (#15): the hover on a local variable shows its type when it is certain, its first value, a link to the line and the number of assignments. Loop variables and parameters are explained too.
- **BML: Show Skipped Checks** (#22): one page with the ignored warnings and unverified variables of an environment. A click opens the script at that line, and `//bml-ignore` comments that are no longer needed are marked. **Remove from comment** and **Mark as verified** remove one comment in the editor without saving. A third section lists what the `.bmlrules.json` files turn off.
- **Leave Out of Checks** (#23): right-click a `.bml` file or folder to see only its syntax errors, and **Include in Checks** to bring the warnings back. The extension keeps the list under `leftOut` in `.bmlrules.json`, with your other settings, and you can also edit it by hand. The Pre-Publish Check skips left-out files and says how many, and the AI diagnostics tool says that a file is left out. The Metadata panel has a button for it, and a left-out script says **not checked** in the Explorer and in the language status.
- **Quick fixes for a duplicate declaration** (#24): the light bulb removes the first one when that cannot change what the script does, or gives the second one and every later use a name that you type, when every later use is certain to mean the second object. The warning now also suggests a name.
- A name repeated on one line now shows once in the `//VERIFY_VARIABLE` message, and a data table page says so when a script was moved or deleted.
- The link in a data table hover that fetches old tables again uses the script's own environment and no longer asks which one.
- **Parameters named like an attribute**: when a script assigns a value to such a parameter, saving or **Generate / Update Metadata** no longer adds it to the attribute lists, and it gets no attribute warning. An entry that is already in the lists stays: remove it in the Metadata panel.
- The hover on `_document_number` or `_parent_doc_number` outside a line shows the error instead of saying that CPQ provides the name.
- The Attributes panel also finds the environment when its own folder is the one that is open in VS Code.

## 0.1.104 (2026-12-26)

- **`Ctrl+N` works in every Argano list and page**: it opens **BML: New Library** (`Cmd+N` on macOS) in a `.bml` editor, in all three lists of the Argano CPQ side bar and in every page of the extension. Everywhere else it still opens an empty file.
- **New Library is one page**: kind, environment, process, library name, description, variable name and author together. The variable name is suggested from the library name. After a mistake everything you typed stays. An author name you type there is saved as `argano.bml.authorName`.
- **Standard header with a change log**: every new script, and a script moved with **Move to CPQ Library** that has no header, starts with its name, author, date, description and a `Log:` list. **Review Script** and **Regenerate Code** add a log line when you apply them. AI assistants use the same header and add one line for each edit. Existing scripts are not changed.
- **AI description before the first save or deploy**: tick this on the New Library page. At the first **Save** or **Deploy** you choose a model, read its text and accept or refuse it. If you refuse it, or the model fails, your own description stays and publishing goes on.
- **BML: Open Attributes Panel**: click **Commerce Attributes**, a process or **System** in the Explorer. Write User Descriptions, put attributes in your own order, search, and show the ones no script uses. **Copy from another environment** fills what is still empty.
- **User Descriptions moved**: they are now kept in `attribute-notes.json`. `common-variables.md` and `system-attributes.md` are written from it after every change and open for reading only. Texts you already typed in them are taken over by the first run. Do not type in those files any more.
- **Wrong attributes**: mark an attribute as `WRONG` in the panel. Completion, the Metadata panel, the Markdown files and the AI tools no longer offer it, and a script that uses it gets the warning `wrong-attribute`. It does not block Save or Deploy.
- **The panel's order everywhere**: the Metadata panel's lists, completion and the AI attribute search use it: your own order first, then the most used. In completion, local variables come first, then attributes, then everything else.
- Large numbers in the download message, the table page and the data tables report now have a comma, such as `1,200`.

## 0.1.103 (2026-12-25)

- **Data tables in folders**: the Explorer groups data tables by their folder in CPQ, `_default` first, with the number of tables and a warning mark on a folder that needs attention. Open a table to see its indexes: green is used, red is unused, grey is not certain (the tooltip says why), orange is missing. The tooltip has the number of queries.
- **More missing-index warnings**: a key column no longer counts as an index. A query that filters on a column that is only a key is now reported, in the editor, the hover, the table page, the Explorer and the report. You can see new warnings for scripts that did not change.
- **Large data tables**: tables with more than 5,000 records have their own icon and show the number. **Fetch Data Tables** now also reads the number of records of every table. A large table with a missing index comes first in its folder and in the report.
- **Reanalyze table**: one button on the table page reads the columns, the indexes and the number of records again and checks your scripts. It replaces **Scan scripts** and **Refresh row count**. Without a connection it still checks your scripts and says which parts are old. Opening the page no longer calls CPQ.
- **Data tables report**: used, unused, not certain and missing indexes for each table, the free index places (5 per table), and a **Fix first** section. The PDF has the same sections as the Markdown file.
- **AI**: assistants filter on an index, always on a large table, and tell you which column needs one. The data table tool returns the number of records.
- **Script and line counts**: the environment, BML, Util Libraries, Commerce and process rows show for example `42 scripts · 12,480 lines · 3 not deployed`. The tooltip splits the lines into code, comment and blank, also for one script. The message after a download names the number of BML scripts.
- **BML: Show Legend**: an information button in the Explorer's title bar explains every colour, mark and icon in words.
- **Manage Customer Environments is always near**: a gear button in the Explorer's title bar, a right-click on an environment, and the item in the bottom bar, which now stays visible when no script is open.
- **Metadata Files**: each environment lists its library directory, system attributes and common variables. A click opens the file as text. A missing file says which setup step creates it.
- **Right-click menu**: copy the variable name of a script or attribute, copy the name of a data table or index, and show a script in File Explorer.
- **BML: Generate / Update Metadata**: one command, also a button in the Metadata panel, creates the metadata file or updates it. It replaces **Generate Metadata File** and **Regenerate Metadata File**; shortcuts for those still work. A metadata file that cannot be read is no longer overwritten.

## 0.1.102 (2026-12-25)

- **Variables used only in a query count as used**: a variable that only a `bmql` query reads, such as `$region`, was reported as unused, and **BML: Comment Out Unused Variables** commented it out, which broke the query. A name written as `$name` in any text of the script now counts as a use, also when the query text is built in a variable first.
- **The Claude Code hook no longer blocks commands that only mention a customer script**: writing a file, a commit message, a search for a file name or a list of files is allowed. Commands that read customer scripts, saved reviews or developer documents stay blocked, unless you named or opened the script. When the hook cannot be sure, for example because the command also runs a shell script or uses `$(...)`, it still blocks. It cannot look inside a Python or Node program that a command writes and then runs.

## 0.1.101 (2026-12-24)

- **BML: Create Developer Document**: an AI model explains one script for a developer who takes it over. The Markdown document has an overview, a table of attributes, data tables and calls, every part of the code with a short explanation, links between the parts, and the watch-outs. Start it from the Command Palette, the **BML** right-click menu, or a script in the Argano CPQ Explorer.
- **Exact code**: the extension puts the code into the document, not the model, so every line is there once and unchanged. The table comes from the code and its `-meta.json`.
- **Where it is saved**: `<environment folder>/bml-developer-docs/`. It asks before it replaces a document. The files hold your code, so AI assistants are told not to read them, and the Claude Code hook blocks it unless you name the script.
- **Your choice of model**: the command follows `argano.bml.ai.scriptReview`, so nothing is sent before you pick a model, unless the setting is `always`.
- Documents of commerce processes that are not selected are offered for deletion after a download, with the process's other folders.

## 0.1.100 (2026-12-24)

- **New look for all six pages**: Manage Customer Environments, Metadata, Script review, Data table, Inbuilt Functions and Welcome / What's New share one design. It follows your VS Code theme, including light and high contrast themes.
- **Where you are**: a band at the top of every page names the script, table or environment. It is blue for a test environment and red for production, the live site.
- **Manage Customer Environments**: the environment dropdown is in the band. Saved settings are shown as text, with fields only while you edit. The setup steps are a track with ticks and last run times, and the next step has the main button. Delete buttons are at the bottom.
- **Metadata**: the **Save / Update** button is gone, because every change is saved as you make it. Text you are still typing is now saved too when you leave the panel. **Edit Raw JSON** is now **Open as JSON**, and "Saved." is no longer shown in red.
- **Script review**: the issues, the compile check and **Apply rewrite** come first. "Positives" and "Negatives" are now **What is good** and **Issues**, also in **Copy as Markdown**.
- **Data table**: missing indexes come first, and you open the queries of a script with a click or the keyboard instead of hovering. **Scan scripts** looks for uses again.
- **Inbuilt Functions**: search all functions, or the functions of a folder.
- **What's New**: the newest version is open and older ones open on a click.

## 0.1.99 (2026-12-24)

- **Open on CPQ Server**: opens a library's own page on the CPQ server in your browser. Right-click a script in the Argano CPQ Explorer, the File Explorer or the editor, or use the link at the top of the Metadata panel, which also has a **Copy link** button. The link names the environment, and says so when it is production.
- It is only a link: the extension does not call CPQ for it. It is there for scripts that were downloaded from CPQ, or saved or deployed to it, from this computer; other scripts show why there is no link. The commerce link uses the main document name from **Manage Customer Environments**.

## 0.1.98 (2026-12-24)

- **Direct loops over a JSON array are an error**: BML cannot run `for item in items` on a JSON array, and AI assistants sometimes wrote it. The editor now reports it (`json-array-loop`) when the code shows that the value is a JSON array. The Quick Fix rewrites the loop with `range(jsonarraysize(items))` and `jsonarrayget`; when the code does not show what the items are, you choose JSON objects or text. The AI rules, the loops and JSON guides and the pages of `jsonarray`, `jsonarrayget` and `jsonarraysize` show the correct loop.
- **Debug prints happen where they belong**: AI assistants print each message directly instead of collecting them in a string builder and printing once at the end, where a `throwerror` lost all of them. The editor warns about collected debug text (`debug-text-collected`).
- **More debug prints in AI-written scripts**: the request body just before each `urldata` call, the status code just after it (with `Error-Message` when the call failed), and the reason before each `throwerror`. Request bodies can hold customer data, so they are printed only while `DEBUG_PRINT` is `true`. The AI is told never to print headers, passwords or tokens.
- **Return type JsonArray is recognised**: when a library clearly returns a JSON array, for example `return jsonget(body, "lines", "jsonarray");`, saving it now updates the return type in its metadata to `JsonArray`.

## 0.1.97 (2026-12-24)

- **Debug prints in AI-written scripts**: AI assistants write `print` lines in every new script for the entry, each exit, each branch, each loop iteration and each `bmql` record, all behind `DEBUG_PRINT = false;` at the top. Set it to `true` to see them in CPQ's Function Editor. Turn this off with `argano.bml.ai.debugPrints`.
- **Ask for them in chat**: "add debug print statements to this script" adds them to an existing script, with the switch on. Set it to `false` before you deploy. Regenerate Code and Review Script keep the prints a script has and add none.
- **Prints that are switched off are no longer reported**: the Problems panel, the pre-publish check, the complexity count and **Comment All print Statements** skip a `print` inside `if (DEBUG_PRINT) { }` while the script sets the switch to `false`. Other prints, and prints behind a switch that is on, are still reported.

## 0.1.96 (2026-12-24)

- **Script status in the Explorer, in words and colours**: each script now shows how far it has got: *Not validated* (orange), *Validated, not saved to CPQ* (blue), *Saved to CPQ, not deployed* (purple), *Deployed* or *Same as CPQ* (green), or what failed (red). A mark tells a new script (`N`, `NV`, `NS`) from one that CPQ already has and you changed (`M`, `MV`, `MS`). The marks and colours also show in VS Code's File Explorer and on the editor tabs. Hover for when it was last downloaded, saved or deployed, or why it failed. A script that CPQ no longer has shows as new after the next download.
- **Counts**: **Util Libraries** and each commerce process show how many scripts are not deployed yet.
- **No extra calls to CPQ**: the status comes from the last download and from CPQ's answers to Validate, Save and Deploy, for exactly the code and metadata that were sent. Editing sets a script back to *Not validated*; undoing the edit brings the status back. In an environment that was never downloaded on this computer, scripts show a grey `?` until you run **Step 1: Download code**.
- **Download warns about lost work**: the overwrite question says how many scripts have changes that are not saved to CPQ.
- Scripts you changed before this version count as modified, also new ones, until you run **Step 1: Download code** again.

## 0.1.95 (2026-12-24)

- **System attributes can be edited in the Metadata panel**: add one from a dropdown (filled by **Fetch system attributes**) or type its name, and remove one the code does not use, as for Header and Line attributes. Util libraries have the same list. Saving the script and **Regenerate Metadata File** keep what you add.
- **The panel shows the system attributes that are in the metadata file**: before, it showed only the ones the code uses, so an entry the code did not use was hidden. One you just typed in the code appears after you save the script.

## 0.1.94 (2026-12-24)

- **Return type follows the code**: when you change what a script returns, for example from `return "";` to `return 1.5;`, saving it now updates `returnType` in its `-meta.json`. Before, the old type stayed and the CPQ validation failed. The type changes only when every `return` makes it certain; otherwise the declared type stays, also while the code has syntax errors, when a Float library returns a whole number, or when the script returns a String parameter (String is the default type of a new parameter, so it proves nothing). **Generate** and **Regenerate Metadata File** do the same. `argano.bml.syncMetadataOnSave` turns it off for saves.
- **Validation waits for the metadata**: Validate, Save, Deploy and the check on save wait until the metadata is updated, so CPQ no longer gets new code with old metadata. Validating unsaved code also sends metadata that matches it.

## 0.1.93 (2026-12-24)

- **Inbuilt Functions in the Explorer**: a new folder under **BML** holds every built-in function, in 16 folders by type. Click the top folder for links to all folders with a line on what each contains, a folder for its functions with their syntax, or a function for its full documentation. All pages open in one reused tab.
- **Examples on hover**: hovering a built-in function shows its parameters, main rules and up to three examples, with an **Open full documentation** link. Every function you can call now has at least one example. Array types such as `string[3]`, statements such as `if`, and both forms of `getdate` show their own examples.
- **Function documentation merged with the CPQ function API**: arguments and return types follow the API; our extra notes, longer explanations and examples stay. `configureabo` and `getcoveragesupportdict` are new. A few help page texts that were wrong are gone, such as a `generatehmacmessage` example that showed the MD5 result for SHA256.
- **Valid calls are no longer flagged**: `urldata`, `urldatabyget`, `urldatabypost`, `urldatabypostasync`, `urlmultipartbypost`, `gettransaction`, `globaldictset` and `addtotransaction` accept every argument the API documents.
- **Documented syntax no longer marked as an error**: `makeurlparam({'name': value})` and the constants `$BM_UNCHANGED_NUM$`, `$BM_UNCHANGED_STR$` and `$BM_UNCHANGED_DATE$`. Oracle's constants, such as `BM_REASON_STATUS_PENDING` and `jNaN`, are no longer reported as undefined variables.
- **Missing required arguments are reported**: the check now knows which arguments the API requires, so calls such as `round(x)`, `join(list)` or `strtodate(text)` show an error.
- **"Check this" notes**: where Oracle's documentation contradicts itself or our guide (for example `strtodate`, `globaldictset`, `getdiffindays`), the documentation says what may be wrong and why.
- **BML topics corrected**: `pricingTriggerPoint` in `addpartstotransaction` and `addtotransaction`, the argument order of `urldatabypost`, and `max` and `min` with dates. `getdiffindays` is marked as not confirmed.

## 0.1.92 (2026-12-24)

- **Only the selected commerce processes are used**: CPQ's download holds the code of every process, but **Download code** now saves only the ones ticked in **BML: Manage Customer Environments**. If folders of other processes are already on disk (code or `metadata/<process>/`), it names them and asks before moving them to the Recycle Bin. The Explorer, Analyze Code, the library directory, data table usage, **New Library**, **Move to CPQ Library**, search, completion, checks, the **Metadata panel**, metadata updates on save, **Regenerate Code**, Validate, Save, Deploy, Script review and the AI tools ignore them. Environments whose processes were never saved use every process, as before.
- **Commerce processes are never combined**: `metadata/<process>/common-variables.md` counts only that process's own scripts. Run **Analyze code** once to correct existing files.
- **Explorer**: a new **BML** folder holds **Util Libraries** and **Commerce**, with one folder per commerce process. **Commerce Attributes** always shows the process name, also when there is only one. **New Library** on a process does not ask for it.
- **AI assistants use the right process**: attribute and library lookups answer from one process. When an environment has several and the script is not in one yet, the assistant asks which one instead of guessing. A process it names itself wins over the file open in the editor.
- **Changing only the password keeps the finished setup steps**: they no longer start again from Step 1.
- **Upgrade reminder**: the **What's New** page and the release notes now say to run all setup steps again after every upgrade.

## 0.1.91 (2026-12-24)

- **Commerce processes are loaded from CPQ**: in **BML: Manage Customer Environments**, saving a connection loads the site's commerce processes (`GET /migrationResources`, category `COMMERCE`) into a multi-select list with `oraclecpqo` ticked. **Apply** adds one row per ticked process, with the main document and sub-document names read from CPQ; you can change them before you save. At least one process must stay ticked. If the list cannot be loaded, you can still type a process by hand.
- **One environment at a time**: a dropdown lists the environments with the time each was last updated, and only the selected one is shown. **+ Add environment** starts a new one.
- **Setup steps appear in order**: Save is no longer a step, so the steps are now **Step 1: Download code** to **Step 6: Analyze code**, and **Fetch system attributes is Step 2**. They sit in their own section, show only when a password is stored and the processes are saved, and each appears when the one before it has finished.
- **Saved settings are read-only** until you select **Edit**. Saving a change starts the steps again from Step 1; downloaded files are kept.

## 0.1.90 (2026-12-24)

- **New mandatory Step 3: Fetch system attributes**: **BML: Manage Customer Environments** now fetches the environment's system attributes (`/commerceProcessSetups/systemAttributes`) before the commerce attributes and saves them as `metadata/system-attributes.json` and `metadata/system-attributes.md` (usage counts and an editable **User Description**). The old Steps 3-6 are now Steps 4-7. **Ctrl+T** also finds these attributes. **Environments that are already set up must run Step 3 once**: fetching attributes, attribute details and Analyze Code wait for it.
- **System node in the Argano CPQ Explorer**: **Commerce Attributes** shows **System** beside **Transaction** and **Transaction Line**, and each attribute appears under one node only.
- **Fix: attributes in the wrong `-meta.json` list**: generated metadata could be rejected with "does not belong in 'mainDocAttributes'". Only attributes in the fetched list (and `_system_*`) now go in `systemAttributes`; `usageType` no longer decides. `_parent_doc_number` is line-only, like `_document_number`.
- **Fix: missing `_transaction` prefix**: header attributes whose name starts with `_` are now offered, looked up and listed under their BML name. For example, `_shipTo_t_company_name` in `attributes.json` is `_transaction_shipTo_t_company_name` in BML. This covers completion, hover, the Explorer, `common-variables.md` and the AI attribute lookup.
- **New warnings `misplaced-attribute` and `missing-transaction-prefix`**: the first has a Quick Fix. Saving a script or running **BML: Regenerate Metadata File** also corrects the lists, and the **Metadata panel** refuses a name typed into the wrong list or without its prefix.
- **AI assistants**: the attribute lookup returns the exact `-meta.json` list (`metaList`), and the BML rules and topics no longer contradict each other about it.

## 0.1.89 (2026-12-21)

- **Metadata panel from Argano CPQ Explorer**: clicking a Util or Commerce library script in the Argano CPQ Explorer always opens the **Metadata panel** beside it (even when `argano.bml.showMetadataBeside` is off). That setting still controls auto-open from File Explorer, tabs, Go to Definition, New Library, and other non-Explorer activations. Closing the script's `.bml` tab closes the Metadata panel; dismissing the panel yourself still stops auto-follow until **BML: Edit Metadata** or another Explorer click.

## 0.1.88 (2026-12-21)

- **Explorer problem counts stay on every open script**: Util and Commerce library rows in the Argano CPQ Explorer show the error/warning count next to the process name (for example `oraclecpqo · 7`) for every script that still has markers, not only the file you have selected. Clicking a script opens it without replacing your other tabs (`preview: false`).

## 0.1.87 (2026-12-21)

- **Setup step last-run hints**: each Step 1–6 button in **BML: Manage Customer Environments** shows when it last succeeded (`Never`, or `Last: <date/time> (<relative>) · took <duration>`). Times are stored in extension `globalState`, update only on success, and are computed once when the panel opens (they do not tick live).
- **CPQ request logging**: while a server-backed command runs, the **Argano BML** Output channel logs each CPQ request as `METHOD <url>` when it starts and `← <status> in <duration>` when it finishes (never Authorization headers, passwords, or tokens).

## 0.1.86 (2026-12-21)

- **Fusion CPQ support**: each environment in **BML: Manage Customer Environments** now has a **Platform** selector: **Standalone CPQ** (default, Basic auth, `/rest/v19/...`) or **Fusion CPQ** (OAuth 2.0 `client_credentials` Bearer auth, `/cpq/rest/v19/...`). For Fusion CPQ, enter the URL, OAuth Token URL, OAuth Client ID, OAuth Client Secret (stored only in OS secure storage, never in settings), and OAuth Scope. Bearer tokens are cached in memory until 60 seconds before expiry and refreshed automatically on `401`. All server commands (Download, Validate, Save, Deploy, Fetch Attributes, Fetch Data Tables, Open Data Table) work with both platforms.

## 0.1.85 (2026-12-21)

- **`Ctrl+N` for New Library**: pressing `Ctrl+N` (`Cmd+N` on macOS) while a `.bml` editor or the Argano CPQ Explorer is focused opens **BML: New Library** without affecting `Ctrl+N` in other file types.
- **New Library prompts & header**: **BML: New Library** now prompts for Variable name, Library name (display name), and a required Description, writing the description to `-meta.json` and to the top header comment of the new `.bml` file alongside Author and Created date.
- **Comment Out Unused Variables**: new command in the right-click **BML** submenu on `.bml` files (Explorer and editor) and the Command Palette. Comments out unused local variable assignments unsaved in the editor, skipping assignments whose right-hand side calls a function for side-effect safety.
- **Regenerate Code**: new command in the right-click **BML** submenu on `.bml` files (Explorer and editor) and the Command Palette. Uses the vendor-neutral model picker gated by `argano.bml.ai.scriptReview` to understand the script's logic and rewrite it more efficiently, checks BML syntax (retrying once if syntax errors appear), opens a side-by-side diff, and applies the rewrite unsaved only when you confirm.

## 0.1.84 (2026-12-21)

- **File right-click for print commenting and stringbuilder conversion**: **Comment All print Statements** and **Convert all string concatenations to stringbuilder** are now available in the **BML** submenu when right-clicking a `.bml` file in the VS Code File Explorer as well as in the `.bml` editor. Right-clicking a file acts directly on that file (skipping the workspace scope prompt for print statements), opens it in an editor with the edit applied unsaved so you can review or undo before saving, and shows an info message if there is nothing to change.

## 0.1.83 (2026-12-20)

- **Ignore this warning quick fix**: press `Ctrl+.` on a warning (or any rule problem except `//VERIFY_VARIABLE` and the unknown-rule notice) and choose **Ignore this warning (rule) on this line**. It adds `//bml-ignore <rule>` at the end of that line only. If the line already has a `//bml-ignore` comment, the rule is added to it after a comma. A line with another `//` comment does not get the action, because a line can carry only one line comment. A `//` inside a string is not treated as a comment.
## 0.1.82 (2026-12-20)

- **Problems in Current File view**: a new view in the Argano CPQ sidebar lists the problems of the active `.bml` file only, in line order, with a count in its title (for example `2 errors, 1 warning`). Clicking a problem goes to it. It updates when diagnostics change or you switch files. The built-in Problems panel is unchanged, because VS Code has no API to set its "Show Active File Only" filter from an extension.

## 0.1.81 (2026-12-20)

- **Rename parameters**: **Rename Symbol** (`F2`, or right-click) now works on a script's parameters as well as its local variables. A parameter's declaration changes with it: its entry in the `-meta.json` `parameters` list, or its `// PARAM:` line when the script has no meta file. If the meta file cannot be read or does not declare the parameter, nothing is renamed. Commerce attributes are still not renamable.
- **Highlight all uses**: clicking a local variable or parameter highlights every use of it in the file (document highlights).
- **Select All Occurrences of Variable**: new BML command (Command Palette and the right-click **BML** menu) that selects every use of the variable under the cursor as multiple cursors.

## 0.1.80 (2026-12-20)

- **New library from the explorer**: right-click the **Util Libraries** or **Commerce Libraries** group and choose **New Library**. The kind and environment are taken from the group, so only the process (commerce), variable name and display name are asked. The Command Palette entry still asks for everything.

## 0.1.79 (2026-12-20)

- **Fix autosuggest inside strings in VS Code**: enabled `"editor.quickSuggestions": { "other": "on", "comments": "off", "strings": "on" }` in `[bml]` `configurationDefaults` so typing inside `get(record, "...")`, return strings (`"1~..."`, `"~..."`), and `bmql("...")` pops up suggestions automatically (ordinary strings still return no suggestions).
- **Line return strings with `+` concatenation**: `l._document_number + "~"` and `<n> + "~"` (for `n >= 2`) now also suggest Line attributes, matching `sbappend(..., l._document_number, "~")`.

## 0.1.78 (2026-12-20)

- **Autocomplete inside string literals**:
  - **SELECT columns in `get()`**: typing `"` in `get(record, "...")` (also `getfloat`, `getint`, `getdate`, `getcurrency`) inside a `for record in rcrd` loop over a static `bmql("SELECT ...")` query lists every column from that `SELECT` clause, in SELECT order.
  - **Attributes in return strings**: in a commerce script, typing `~` after `1~` lists Header attributes, and typing `~` after a line document number (`l._document_number`, or `2~` and up) lists Line attributes, both from `attributes.json`. Accepting one inserts `<attr>~`, and adds the trailing `~` only when none already follows the cursor.
- **Removed the `return-string-unknown` warning**: attribute names inside return strings are no longer flagged when they are missing from `-meta.json`, so return strings no longer produce false warnings. Scope (`return-string-scope`) and overwrite (`return-string-overwritten`) warnings are unchanged.
- Updated the user guide, README, `04-setting-attributes.md` and the AI rules to match.

## 0.1.77 (2026-12-20)

- **BMQL `SELECT` vs `get()` diagnostics**: inside `for record in rcrd` loops over a static `bmql("SELECT ...")` query, the extension now checks `get`, `getfloat`, `getint`, `getdate`, and `getcurrency` calls (case-insensitive; `SELECT *` and dynamic queries/keys are skipped):
  - **Error (`bmql-get-unselected-column`)**: fetching a column that was not listed in the `SELECT` clause.
  - **Warning (`bmql-duplicate-column`)**: listing the same column twice in `SELECT` or fetching the same column twice on one flow in the loop (separate `if`/`else` branches are not flagged).
  - **Warning (`bmql-unused-select-column`)**: selecting a column in `SELECT` that is never fetched in the loop.
- Documented all three rules in `11-data-tables-bmql.md`, `32-coding-standards.md`, `33-anti-patterns.md`, `bml.instructions.md`, and `bml-developer.agent.md`.

## 0.1.76 (2026-12-20)

- **Fix huge Data Table Excel (`.xlsx`) downloads**: `createZip()` previously wrote every ZIP entry uncompressed (`STORE`, method 0), making `.xlsx` exports ~6× larger than the raw CSV. `createZip()` now supports DEFLATE compression (`method 8`, via Node's built-in `node:zlib`), and `csvToXlsx()` enables it while skipping empty body cells and redundant `xml:space="preserve"` attributes — shrinking typical exports by ~95% (~22× smaller, roughly 0.28× of raw CSV).

## 0.1.75 (2026-12-19)

- **Structured, Argano-branded Data Tables PDF Report**: upgraded `metadata/data-tables-report.pdf` (still pure TypeScript, zero dependencies) with an Argano Navy & Blue title banner, a 5-card KPI summary strip (Total, Used, Missing Indexes, Unused, Undeployed), bordered tables with shaded headers and alternating row stripes that repeat their header row across page breaks, colored priority/undeployed badges, shaded monospace boxes for BMQL statements, and running headers + page-number footers. `metadata/data-tables-report.md` is unchanged.

## 0.1.74 (2026-12-19)

- **Two-step Script review (findings first, rewrite in background)**: **BML: Review Script** now splits its work into two steps so results appear much faster. Part 1 asks the model only for **Summary**, **Positives** and **Negatives**, saves the findings to `metadata/script-reviews.json` immediately, and opens the side panel right away. When there is at least one negative, Part 2 runs automatically in the background to generate the rewrite and run the local + CPQ server compile checks, then updates the panel in place (or saves silently if you closed the panel).
- **Cancel and retry rewrite**: while Part 2 is running, you can cancel it from the panel or the progress notification without losing Part 1's findings. If Part 2 is cancelled, fails, or was interrupted, the panel (and **BML: Show Last Review**) shows a **Generate rewrite** / **Retry rewrite** button that runs only Part 2. Clicking **Review again** while Part 2 is running cancels Part 2 and starts a fresh review.

## 0.1.73 (2026-12-19)

- **Duplicate declaration warning**: a variable that is given a new `dict()`, `json()`, `jsonarray()` or `stringbuilder()` before the object it held was used is flagged on the second declaration, with "keep one of them". BML has no declaration keyword, so a declaration is one of these calls assigned to a name. Reassigning plain values is never flagged, and the two branches of one `if`/`else` are never flagged against each other. A declaration that is unread on only some paths is flagged. Turn it off with `argano.bml.diagnostics.standards.duplicateDeclaration`, or suppress one line with `//bml-ignore duplicate-declaration`.
- The best-practice topics (the `32-coding-standards.md` checklist and `33-anti-patterns.md`), the AI rules and the BML Developer agent all teach the rule, so AI-written code keeps one declaration per object.

## 0.1.72 (2026-12-18)

- **Script review (`BML: Review Script`, `Ctrl+Alt+R`)**: an AI model reviews the open `.bml` file for best practices, readability, ambiguity, unnecessary checks and maintainability, on code that already compiles. Start it from the new **Review** status-bar button, the editor title bar, the right-click **BML** submenu or the Command Palette; it never runs by itself. The result opens beside the editor in a fixed order of bullets: Summary, Positives, Negatives (High, Medium, Low, each with category, impact, line link and fix), Rewritten script, Why it is better, Readability improvements, Code size and Compile check. A rewrite is made only when there is at least one negative, and it changes only what the findings cover.
- **The rewrite is checked before you can apply it.** Local rules find syntax errors and new problems; on a non-production environment with a saved password the CPQ server validates the rewrite read-only, and the model fixes server errors up to `argano.bml.ai.maxValidateRetries` times. **Show diff** compares it with your script. **Apply rewrite** replaces the editor text as one undoable edit and never saves; it is off when the script changed since the review, when the rewrite has syntax errors or was rejected by the server, and it asks first when the server could not check it.
- **Consent:** the new user-level setting `argano.bml.ai.scriptReview` (`ask`, `always`, `never`; default `ask`) is separate from `argano.bml.ai.librarySummaries`. The picker names the script, its size and what goes with it (the `-meta.json` and bundled guidance, never other scripts). A script too large for the model is refused rather than cut. With no model available you can copy the review prompt.
- **Saved reviews:** the last review of each script is kept in `<environment folder>/metadata/script-reviews.json` (at most 100, oldest dropped). **BML: Show Last Review** reopens it without calling a model, the Review button's tooltip shows when the script was last reviewed, and **BML: Clear Saved Script Reviews** deletes the environment's reviews. The file contains customer code: AI assistants are told never to read it, the Claude Code hook blocks reads of it (and of `metadata/` searches that could reach it), and the guide tells teams they can add it to `.gitignore`.
- A saved review this version cannot read (for example one written by a newer build) is kept exactly as it is whenever the file is written back, so it is never lost. **Clear Saved Script Reviews** still removes everything.
- **Review criteria** are a new bundled topic, `36-script-review.md`, so they can be edited without touching code.
- Library summaries and Script review now share one model picker (`src/client/lm-models.ts`).

## 0.1.71 (2026-12-18)

- **Ctrl+T finds libraries, commerce attributes and data tables by name across the workspace**: type part of a name and the results come from every environment in the workspace, each labelled `Customer / Environment`. The environment of the file you are editing comes first, and at most 200 results are shown. A library opens at the top of its `.bml`; an attribute or data table opens at its entry in `attributes.json` or `dataTables.json`. Names come from the files on disk, so an unsaved rename in `-meta.json` does not show until you save. Read-only views are never listed.

## 0.1.70 (2026-12-18)

- **AI-written code now uses a string builder for any string of two or more parts, in a loop or not.** Copilot built an error text with `missingFields = missingFields + ", unit price"` in `if`/`else` branches: the rule only named loops and the local check only flagged loops, so nothing caught it. The rules (`bml.instructions.md`), the style topics and the BML Developer agent now say any multi-part string uses `stringbuilder()` / `sbappend()` / `sbtostring()`.
- **New warning `string-concat-append`:** a string appended to itself with `x = x + ...` outside a loop is flagged, with the same **Convert to stringbuilder** quick fix as the loop rule. Numeric totals (`count = count + 1`) and one-off `a + b` expressions are not flagged. Hide it per line with `//bml-ignore string-concat-append` or per project in `.bmlrules.json`. The agent fixes it in its check step like every other warning.

## 0.1.69 (2026-12-18)

- **Setting for inline comments in AI-written code**: AI-generated `.bml` code had no comments. The new `argano.bml.ai.inlineCommentEveryLines` (default `7`, `0` turns them off, maximum `50`) tells Copilot, the BML Developer agent, Claude Code, Cursor and Antigravity to write about one comment line for every that many lines of code. Each comment is a short plain-English line directly above a block (a query, a loop, an `if`, a return string) saying what it does or why; blank lines, comment lines and lone braces are not counted, and a script shorter than the number gets none. It applies only to code the AI writes or changes (the lines it adds or edits are what count) and never touches your existing comments. The header comment (prompt history, author) keeps its own settings, and a request in your prompt wins. The bundled style guide (`34-oracle-bml-style.md`) now says its section and dictionary comments follow the setting and are skipped at `0`. Changing the setting rewrites the Cursor/Antigravity rules and the Claude Code files; those keep one rules file per user, so they use the value from the window that synced last.

## 0.1.68 (2026-12-18)

- **Data table export no longer sends your password to another host**: the export's download link comes from the CPQ server's reply. It is now followed only when it points at the same host as the environment URL; otherwise the export stops with a clear message.
- **Data Tables Report errors are logged**: a failure while building or writing the report now shows an error message and writes the cause to Output > Argano BML. A damaged `metadata/data-table-usage.json` is also logged, with the hint to run **BML: Analyze Code**.
- **Author name reaches plain Copilot chat**: with `argano.bml.ai.includePromptComment` off, the BML rules still tell Copilot to read `authorName` with `#bmlSettings` and write `* Author:` in the header comment.
- Tests added for the data table export (start, poll, download, failed task, foreign host), the Explorer indicators (undeployed, missing index, unused) and the author name.

## 0.1.67 (2026-12-18)

- **Guide search finds more on the first try**: the 101 queries Copilot sent to `#bmlDocs` in recent sessions were replayed, and the guides they missed got the missing words in their `tags:` line (loops: iterate, iteration, range, index; strings: length, strlen; dates: parse, compare; errors: try, catch, exception; and others). Names and content are unchanged. A test keeps 14 of those real queries pointing at the right guide.
## 0.1.66 (2026-12-18)

- **Code generation was slow (4-5 minutes)**: the `#bmlDocs` guide search only matched a guide containing every word of the query, so most questions returned "No matching BML topic found" and the agent kept rephrasing (up to 76 searches in one request). It now ranks guide sections by the words they share with the query, weights titles and tags, returns whole sections (about 6,000 characters), accepts a guide name such as `03-meta-json`, and lists the guides when nothing matches. The BML Developer agent searches once per subject.
- **Claude Code hook blocked harmless shell commands**: any `sed`/`grep` command that merely mentioned "-meta.json" was blocked. Only real `.bml`/`-meta.json` paths inside a CPQ environment, or wildcard reads where the folder holds one, are blocked now.

## 0.1.65 (2026-12-18)

- **AI points to an existing library instead of creating a wrapper**: asked for a utility that already existed, the BML Developer agent created a new library whose only line called the existing one. The agent and the BML rules (so Cursor, Antigravity and Claude Code too) now say: when an existing library already does the job, create nothing, name the library with its exact signature and an example call, and never create a wrapper. If you asked for a script that uses it, the script is still written and calls the library. If the library almost fits, the AI asks you before changing it, because other scripts may call it.
- **New `.bml` scripts open automatically**: when VS Code creates a `.bml` file (**New File**, a pasted file, or an edit that VS Code applies, such as an AI chat's file create), it opens in the editor without taking focus from the chat box. `-meta.json` files stay closed, at most three files open per batch, and **Download Environment Code** does not open any. Tools that write files from their own process, such as Claude Code, are not covered.

## 0.1.64 (2026-12-18)

- **BML Developer agent no longer searches outside the workspace**: asked to create a new script, the agent globbed the home folder for `bml.instructions.md`. The rules attach only when a `.bml` file is in context, so a new script got only the file name. The agent now loads the rules with the new `#bmlRules` tool (`argano_bml_get_rules`, also on the Claude Code MCP server) as its first step and is told never to search for the extension's files. The Claude Code subagent keeps the rules built into its own file. The rules point to the bundled topic guides (`#bmlDocs`) instead of `resources/...` paths, and Cursor and Antigravity no longer see the VS Code-only `#bmlDocs`/`#bmlFunction` notes.

## 0.1.63 (2026-12-18)

- **Explorer Data Tables indicators & red undeployed flag**:
  - Data Tables in the **Argano CPQ** Explorer tree are highlighted by severity: **red** for undeployed changes (`hasUndeployedChanges`), **amber** for missing indexes, and **muted** for tables unused in any BML script (with suffix tags like `undeployed · 2 missing idx` / `unused` and detailed tooltips).
  - The Data Table detail tab highlights `Has undeployed changes` in **red** next to `State`.
  - The Explorer tree auto-refreshes after **BML: Analyze Code**, **BML: Fetch Data Tables Metadata**, and the Data Table tab's **Refresh** button.
- **Data Tables Report (`BML: Generate Data Tables Report`, `.md` + `.pdf`)**:
  - Inline button on the **Data Tables** Explorer node and Command Palette command.
  - Generates both `<customer>/<environment>/metadata/data-tables-report.md` (opened as Markdown preview) and `metadata/data-tables-report.pdf` (pure TypeScript, zero external dependencies, with an **Open PDF** button).
  - Includes Date generated, Author name, Summary, prioritized **Missing Indexes** (multi-file/multi-BMQL tables at the top, with record counts, clickable BML links, and exact BMQL statements), **Unused Data Tables**, and **Undeployed Data Tables**, with an option to use cached row counts or fetch live counts from CPQ.
- **Data Table Export (CSV & auto-widened Excel `.xlsx`)**:
  - **Download CSV** and **Download Excel (.xlsx)** buttons on the Data Table detail tab using Oracle CPQ's async `/rest/v19/datatables/actions/export` task API, plus a post-CSV **Convert to Excel (.xlsx)** action with automatically widened columns (pure TypeScript, zero external dependencies).
- **Author Name (`argano.bml.authorName`)**:
  - New **Author name** field at the top of **Manage Customer Environments**, copied into header comments of generated `.bml` files (AI rules + `#bmlSettings` + **BML: New Library**) and printed on both Data Tables report formats.

## 0.1.62 (2026-12-18)

- **Data Table detail tab — script usage, BMQL hover popovers, and missing indexes**:
  - **BML: Analyze Code** now scans all `.bml` scripts in the environment for both static and intra-script dynamic BMQL queries (`SELECT`, `INSERT`, `UPDATE`, `MODIFY`, `DELETE`, `JOIN`s, `+` concatenation, `stringbuilder()`/`sbappend()`/`sbtostring()`, and `fieldMap` `put()` substitutions) and saves `<customer>/<environment>/metadata/data-table-usage.json`.
  - **Used in scripts (N)** panel beside the table metadata lists clickable library links (`util.<name>`, `commerce.<name> (<process>)`, or relative path for loose scripts) with `×N` badges and a scrollable list; clicking opens the `.bml` file at the first matching `bmql(...)` line, and hovering shows a popover with each matching line number and BMQL statement.
  - **Missing indexes**: flags `WHERE` columns on `SELECT`, `UPDATE`, `MODIFY`, and `DELETE` where `Key = No` and `Indexed = No`, shown both in a warning callout in the usage panel and as a **Missing index** badge in the **Columns** grid.
  - **Refresh** button in the usage panel re-scans the environment (preferring open editor buffers), updates `data-table-usage.json`, and re-renders the tab.

## 0.1.61 (2026-12-17)

- **Analyze Code works the same with Claude Code**: the AI library summary picker now also lists **Claude Code (Haiku)** when Claude Code is installed, next to any Copilot or other VS Code models and **Use static summaries**. Same question, same setting (`argano.bml.ai.librarySummaries`), same output in `library-directory.md`. The extension runs Claude Code's own CLI one-shot (`claude -p`) with every tool and MCP server off, in the temp folder, with the code on stdin: it can only read what it is sent. It uses your Claude plan and takes about 10 seconds a library (5 at a time); unchanged libraries are reused on later runs. If it fails, that library gets a static summary.

## 0.1.60 (2026-12-17)

- **Claude Code hook that enforces the "no copying customer code" rule**: after **BML: Set Up Claude Code**, a `PreToolUse` hook in `~/.claude/settings.json` blocks `Read`, `Grep` and shell reads (`cat`, `grep`, `Get-Content`, ...) of existing `.bml` and `-meta.json` files inside a downloaded CPQ environment. Claude gets the reason and is pointed to the metadata tools and bundled guides. Allowed: a script you named or opened in the editor, a script Claude created or edited, a script the main agent named in a subagent's task, metadata files and the bundled guides. Projects without a CPQ environment are not affected. If the hook fails it lets the call through. Turn it off with `argano.bml.ai.claudeBlockCustomerCode`, which removes it from `settings.json`.
- **Fix: test runs rewrote the Claude Code files**: the end-to-end tests (and the Extension Development Host) pointed `~/.claude.json`, the skill and the hook at the test copy of VS Code. The Claude Code files are now only written by the installed extension.

## 0.1.59 (2026-12-17)

- **The AI copied patterns from existing customer code**: the rules allowed opening another `.bml` "when you need a control-flow pattern", so Claude read three existing integration scripts and reused their pattern. The rules, `INDEX.md`, the Cursor/Antigravity banner and the BML Developer agent now say: never read existing workspace `.bml` or `-meta.json` files, for names or for patterns. Patterns come from the bundled guides, the function catalog and the grammar; names from the metadata tools; library signatures from the library tool. Only the script being edited may be opened.

## 0.1.58 (2026-12-17)

- **Claude's bml-developer agent ignored the BML rules**: a Claude Code subagent sees only its own file, so it never had the rules Copilot attaches by itself. The rules are now inside `~/.claude/agents/bml-developer.md`.
- **Diagnostics tool said "no problems" for a new file**: the language server only checks open documents. `argano_bml_get_diagnostics` (`#bmlDiagnostics`) now opens the file if needed and waits up to 5 seconds for the result.
- **Warnings were skipped**: the BML Developer agent (Copilot and Claude) now fixes every error and every warning before it validates.
- **New rule**: strings built in a loop use `stringbuilder()`, `sbappend()` and `sbtostring()`, never `+`. Until now only the linter had it.

## 0.1.57 (2026-12-17)

From `CAPABILITIES.md` (A1): the BML tools, rules and agent now work in **Claude Code**, not only Copilot.

- **MCP server `argano-bml`**: Claude Code (and any MCP client) gets the same nine tools as Copilot, with the same names and inputs (`argano_bml_find_metadata`, `argano_bml_find_attribute`, `argano_bml_validate`, ...). Claude Code starts `dist/mcp.cjs` with VS Code's own runtime, so no separate Node.js is needed. Each call is passed to the VS Code window that has the workspace open, through a local bridge on 127.0.0.1 with a random token (`~/.argano-bml/bridges/<pid>.json`, removed when the window closes). Validate keeps its limits: non-production only, a saved password, never saves or deploys. Claude Code asks before it runs a tool.
- **BML: Set Up Claude Code**: on your yes (offered once when Claude Code is installed), the extension adds the server to `~/.claude.json`, writes the BML rules as the skill `~/.claude/skills/argano-bml/SKILL.md`, and the BML Developer agent as the subagent `~/.claude/agents/bml-developer.md`. It keeps them current on each start and when the AI settings change. Nothing is written to the workspace. A damaged `~/.claude.json` is never overwritten.

## 0.1.56 (2026-12-17)

- **`#bmlMetadata` said "no metadata" when given a folder**: the BML Developer agent passed the workspace or customer folder, and the tool only matched environments that contain the path, not environments inside it. It told the user to run Analyze Code although the files existed. It now matches a file or folder inside an environment, the environment folder, or any folder above it. A path outside every environment lists all environments instead of saying metadata is missing. The other lookup tools use the same matching.

## 0.1.55 (2026-12-17)

From `CAPABILITIES.md` (A2 and A5).

- **BML Developer agent**: a custom agent in Copilot's agent picker. It looks up every attribute, library and data table with the tools below before writing code, asks once for anything still unknown, writes the script and its `-meta.json`, checks it locally, validates it on the server within the retry limit, and never saves or deploys.
- **New AI tools**:
  - `#bmlAttribute`: the exact attribute (variable name, header or line, type, menu values, usage, user description) for a business term or name.
  - `#bmlLibraries`: existing util and commerce libraries by name or purpose, with the call signature from their `-meta.json`.
  - `#bmlDataTable`: a data table's columns, or the tables that match some words.
  - `#bmlDiagnostics`: the problems shown for a `.bml` file (local checks and the last server validation).
  - `#bmlValidate`: validates a file on its own non-production environment, after a confirmation. It saves the file first, refuses production and environments without a saved password, and never opens a picker.
- The rules for VS Code mention these tools; Cursor and Antigravity rules leave that line out.

## 0.1.54 (2026-12-17)

- **AI agents found no `common-variables.md` although it existed**: the rules described the file as `metadata/<process>/common-variables.md` but gave no search pattern, and the Copilot agent searched `**/metadata/common-variables.md`, which skips the process folder (for example `metadata/<process>/`). It then asked the user to run Analyze Code again. The rules now give the exact patterns (`**/metadata/*/common-variables.md`, `**/metadata/*/attributes.json`), say how to read `<process>` from the script path, and forbid saying a file is missing after one failed search.
- **New AI tool `#bmlMetadata`** (`argano_bml_find_metadata`): returns the exact paths of `library-directory.md`, `dataTables.json`, and each process's `common-variables.md` and `attributes.json`. Given a script path, it returns only that environment and names the script's process. The VS Code instructions tell agents to call it first; Cursor and Antigravity get the search patterns instead.

## 0.1.53 (2026-12-17)

Polish fixes from `REVIEW.md` (B6, B11, B12, B13).

- **Retry limit in VS Code (B6)**: a new language model tool, `#bmlSettings` (`argano_bml_get_settings`), returns `argano.bml.ai.maxValidateRetries` and `argano.bml.ai.includePromptComment`. The bundled instructions tell agents in VS Code to call it before retrying a failed validation, so the setting now works there too. Cursor and Antigravity still get the number written into their rule file, without the VS Code note.
- **Upper-case `.BML` files (B12)**: diagnostics, validate, save, deploy, auto-validate, metadata, the Library Directory and the language server now recognise `.bml` and `-meta.json` in any letter case (`Pricing.BML`).
- **Picker text (B12)**: when Validate, Save or Deploy cannot tell a file's environment, the picker now says so and asks where to send it, instead of "download BML code from".
- **Validate All Modified Files (B11)**: one cancel listener for the whole run, disposed at the end, instead of one per file.
- **Repo hygiene (B13)**: Office lock files (`~$*`) and `releases/` are git-ignored; old `.vsix` builds now go to `releases/`; `npm run e2e` is part of the release steps in `AGENTS.md`.

## 0.1.52 (2026-12-17)

Fix from `REVIEW.md` (B4).

- **Anonymised example corpus**: `resources/examples.json` (959 examples, used by **BML: Insert Example**) is now produced by `scripts/redaction/build-examples.ts` instead of being a copy of the client corpus. Every user-chosen name is replaced by a made-up one (`var12`, `attr7_t`, `libFunction3`), words inside strings are replaced one by one so `bmql` queries and return strings keep their shape (with `$variables` still matching their code names), and comments are removed. Oracle functions, keywords, types, `_system` variables and SQL/HTTP words are kept. A leak check fails the build when any replaced word or any scan-report customer term remains. The file now carries `version: 2` and a `source` line naming the script. `resources/arity-observed.json` is unchanged.

## 0.1.51 (2026-12-17)

Second half of the deploy decision from `REVIEW.md`.

- **Never-validated files ask first**: **Save to CPQ Server** and **Deploy to CPQ Server** now ask **Validate First** or **Continue Anyway** for a file that was never validated (for example one created locally), not only for modified or failed files. The question says which case applies: "has never been validated", "failed its last validation" or "has changes that were not validated". Only a file whose current text passed a server check goes straight on. Files downloaded with the extension count as checked.

## 0.1.50 (2026-12-17)

Deploy decision from `REVIEW.md`.

- **Deploy runs the BML unit tests**: **Deploy to CPQ Server** now posts to `adminMeta/actions/deploy` (`cpq-toolkit push -d`) instead of `forceDeploy`. The server validates, saves, runs the BMLT unit tests and deploys only when they pass. The progress reads "Deploying (with unit tests)". **Save to CPQ Server** still uses `forceSave`.
- **Log parsing**: a summary line counts as clean only when every count on it is zero (`0 errors`, `3 passed, 0 failed`, `no failures`). Before, `2 failed, 0 errors` was read as clean because of the `0 errors`. Oracle does not document the exact unit-test log wording, so check the first real deploy log in the **Argano BML** output.

## 0.1.49 (2026-12-17)

Fixes from `REVIEW.md` (B5, B8, B10).

- **Save and Deploy send what is on disk (B5)**: **Save to CPQ Server** and **Deploy to CPQ Server** first save the `.bml` file and its `-meta.json` when they have unsaved edits, so the server receives exactly what is on disk and in git. If a save fails, the publish stops. The save does not also start an auto-validate, and the file no longer shows as modified right after a successful deploy.
- **Closing without saving (B8)**: when you close a `.bml` editor and discard its edits, the language server reads the file from disk again, so other scripts stop resolving library calls, references and hovers against the discarded text.
- **Time limits and size caps (B10)**: every CPQ request now has a time limit (10 minutes for zip downloads and adminMeta validate, save and deploy; 60 seconds for each JSON page) and reports "CPQ server did not answer within N seconds" instead of hanging. Cancel still cancels. JSON responses are capped at 50 MB, and error bodies at 64 KB.

## 0.1.48 (2026-12-17)

Fixes from `REVIEW.md` (B1, B2, B3, B7, B9).

- **Auto-validate no longer floods the server (B1)**: `argano.bml.autoValidateOnChange` now runs only when you save a `.bml` file in the editor, about 1.5 seconds after the save. Requests go through one queue, one at a time. Downloads, `git` operations and other bulk file changes no longer trigger it. It skips unchanged (already validated) files, `prod`, files without a stored password, and files whose environment is unknown; it never opens the environment picker. Results show in the status bar and **Problems** only, without opening the output or a notification.
- **AI library summaries ask first (B2)**: before `library-directory.md` sends any library script to a language model, a picker names how many scripts will be sent and lists every VS Code language model (Copilot, Claude or any other provider extension), plus **Use static summaries** to send nothing. The choice is remembered. New setting `argano.bml.ai.librarySummaries` (`ask` by default, `always`, `never`), read from user settings only. Nothing is asked when every summary is up to date. README no longer claims that nothing leaves the machine.
- **https only (B7)**: environment URLs must use `https://`; plain `http://` is accepted only for `localhost`, `127.0.0.1` and `[::1]`. Every CPQ request checks this again before sending the password.
- **Packaging (B3, B9)**: `.vscodeignore` keeps files by exact pattern, because vsce lets any `!` line win over later excludes; `resources/topics/others` no longer ships. `scripts/check-vsix.ts` reads the `.vsix` with the project's own zip reader instead of `tar` (works in Git Bash), and refuses any file under `resources/` that is not `.md`, `.json`, `.png` or `.svg`.

## 0.1.47 (2026-12-16)

- **Return string checks**: a new shared extractor reads attribute writes made through return strings (`"1~<attr>~"` for a **Header attribute**, `"<n>~<attr>~"` with `n >= 2` or `sbappend(..., l._document_number, "~<attr>~", ...)` for a **Line attribute**, in `sbappend` or `+` concatenation). Three warnings, never errors:
  - `return-string-scope`: a line attribute written after `1~`, or a header attribute written after a line document number.
  - `return-string-unknown`: an attribute name that is in neither `attributes.json` nor the script's `-meta.json` (only when `attributes.json` is loaded).
  - `return-string-overwritten`: an attribute set again later in the same sequential block, so only the last set takes effect. Separate `if`/`elif`/`else` branches are not reported.
- **Coloring**: attribute names inside return strings and line attributes read through a loop variable (`line.holdCode_l`) use the attribute token; keywords (`if`, `else`, `return`, ...) have their own keyword token; local variables have a local token distinct from parameters, system variables, and commerce attributes.
- **Hover**: a local variable reads `(local variable) <name>`; hovering a keyword shows `(keyword) <word>` with a one-line BML description; hovering an attribute name inside a return string shows the same attribute tooltip as in code.
- **AI knowledge**: `bml.instructions.md` and the attributes topic document the scope rule for `1~` versus line document numbers, the last-write-wins rule for repeated sets, and that unknown return-string attribute names must be reported.

## 0.1.46 (2026-12-16)

- **Line attribute hover tooltips**: hovering on `<loopVar>.<attr>` (e.g. `line.holdCode_l`, `line._document_number`) now shows the **Line attribute** hover tooltip (`subDocAttributes` scope, label, usage, description, declaration status / quick-add link, and script usage links), disambiguating shared header/line attribute names and falling back to a `(line attribute)` note for `<loopVar>._*` when `attributes.json` is not fetched, without triggering local-variable Go to Definition / Rename.

## 0.1.45 (2026-12-16)

- **Fix `_document_number` line-only handling across Analyze Code, metadata sync, diagnostics, hover, and AI rules**:
  - `analyzeEnvironmentVariables` (`common-variables.md`) and `WorkspaceIndex.commerceAttributes` now exclude line-only `_document_number` from `transaction` / Header lists so it appears only under Line attributes.
  - `buildMetadata`, `syncMetaText`, and `regenerateMetaText` now strip `_document_number` from `systemAttributes` as well as `mainDocAttributes` (keeping it only in `subDocAttributes`).
  - `undefinedVariableRule` now flags bare `_document_number` in commerce scripts as an error (`line._document_number` is line-only).
  - Updated `resources/ai/bml.instructions.md` and `resources/topics/03-meta-json.md` to state explicitly that `_document_number` is line-only and must never be read bare at header level or placed in `mainDocAttributes` / `systemAttributes`.

## 0.1.44 (2026-12-16)

- **AI rules & Integration Center topic fix**: updated `resources/ai/bml.instructions.md` and `resources/ai/INDEX.md` to explicitly forbid calling any `util.*` or `commerce.*` library that does not exist in `<customer>/<environment>/metadata/library-directory.md` (clarifying that `util.*`/`commerce.*` names in `resources/topics/*.md` are illustrative examples, not built-in CPQ functions), and replaced the assumed `util.getGenericIntegration(...)` snippets in `12-special-tables-integration-center-parts.md` and `15-fusion-and-oic-rest.md` with self-contained inline `bmql(...)` queries against `integration.genericIntegration`.

## 0.1.43 (2026-12-15)

- **Security hardening (credential exfiltration & command-link injection)**: environment commands (`downloadEnvironment`, `fetchDataTables`, `fetchCommerceAttributes`, `fetchAttributeDetails`, `analyzeCode`) now re-resolve any `preselected` argument strictly against configured environments in `EnvironmentService` instead of trusting caller-supplied URLs or usernames; workspace/CPQ metadata text is now escaped before interpolation into trusted hover, completion, signature-help, and library-summary Markdown.
- **PROD publish guardrail & metadata edit bounds**: `argano.bml.publish.allowProd` is now `application`-scoped and read strictly from global user settings (preventing workspace `.vscode/settings.json` overrides); `editMeta` / `addAttributeToMeta` now verify the target is a recognized BML library script inside the open workspace.
- **ZIP, HTTP & LSP DoS hardening**: added per-entry/total/count and overlapping-offset protections to `extractZip`; added page/item limits to `fetchAllPages` and response byte limits to CPQ ZIP fetches; restricted `WorkspaceLoader` to regular files under a size cap; added parser recursion depth limits and converted AST walkers (`walk`, `calculateComplexity`, `code-transforms`) to iterative traversal; cached linear-time `nameBindings` in `isAssignedBefore`; validated `dataTables.json` entries on load; guarded catalog build cache paths against traversal; added `THREAT-MODEL.md`.

## 0.1.42 (2026-12-15)

- **Library Directory rework**: compact 6-column table (`Library`, `Summary`, `LOC`, `Called By`, `Calls`, `User Notes`) sorted by usage count (most-used first), verb-first summaries up to 50 words without mid-word truncation, clickable relative links (capped at 5 + `+N more`), 5x parallel `vscode.lm` worker pool, and **AI Summary** shown on hover over `util.*` / `commerce.*` calls.
- **What's New fix**: bundled `CHANGELOG.md` inside the `.vsix` so the update onboarding webview always renders release notes, and added the mandatory version bump, changelog, `.vsix` packaging, and VS Code deploy workflow to `AGENTS.md`.
- **README**: added screenshots including AI chat BML code generation.

## 0.1.41 (2026-12-15)

- **Commerce Attributes Explorer**: added a Commerce Attributes node under each environment (Transaction / Transaction Line -> usageType -> data type -> attributes, with Menu items as children), an inline Date Modified sort toggle, and **Fetch attribute details** in Manage Customer Environments.
- **System attribute classification & metadata editor**: `usageType === "System"` attributes are now classified under `systemAttributes`, AI rules respect attribute `type` for `atoi()`/`atof()`/`string()`, and the Metadata editor adds a **Save / Update** button and **Edit Raw JSON** / **Open Metadata UI** toggle.
- **BML Topics sidebar**: added a read-only **BML Topics** view (`argano.bml.topics`) that opens bundled offline topic guides as read-only Markdown previews.
- **Auto-validate, shortcuts & status-bar actions**: added automatic validation on `.bml` create/change for non-prod environments (`argano.bml.autoValidateOnChange`, default on), clean pass/fail validation summaries with automatic Output reveal, `Ctrl+Alt+V` / `S` / `D` (`Cmd` on macOS) shortcuts, prominent Validate / Save / Deploy status-bar buttons, and configurable AI validate-and-fix retry limit (`argano.bml.ai.maxValidateRetries`, default `3`).
- **Library Directory**: **Download code** and **Analyze code** now generate `<customer>/<environment>/metadata/library-directory.md` with signatures, 120–160 character AI summaries (via VS Code LM with static fallback), and calls/effects; the Metadata editor shows each script's AI summary beneath `Description` with a **Copy to Description** button.
- **Install & Update Onboarding + Guided Setup**: opens a Welcome page on fresh install (linking to GitHub) and a **What's New** page on update; **Manage Customer Environments** now orders workflow buttons as **Step 1–6** and unlocks them progressively on first setup.

## 0.1.40 (2026-12-14)

- **Metadata panel:** a library script's `-meta.json` now opens as a form beside the script whenever the script becomes the active editor. One panel follows the active script.
  - It skips diff views and loose scripts and never takes the cursor. When you switch to a file that is not a script, it keeps showing the last script.
  - Closing the panel stops it from opening until you run **BML: Edit Metadata** or click the new editor-title button. The new setting `argano.bml.showMetadataBeside` (on by default) turns automatic opening off.
  - A script without metadata shows a **Generate metadata file** button.
- **Metadata form** (the panel and any opened `-meta.json` file):
  - Every change is saved at once, and the Save button is gone. Saving updates the page in place, so a text or parameter field you are typing in keeps its focus and text, and metadata changed elsewhere (a quick fix, the JSON) shows up in the fields you are not editing. Each save writes only the field you changed, so it never undoes those other changes.
  - Header attributes, Line attributes and libraries are lists with **Add** and **Remove**. The add box searches the process's `attributes.json` or the environment's library folders (util libraries, plus the process's commerce libraries for a commerce script), or takes a typed name. Without `attributes.json` it shows how to fetch it.
  - The form refuses a name that `attributes.json` lists only on the other level, and never adds `_document_number` to the header.
  - Entries the code uses, as currently typed in the editor, are marked **used in code** and cannot be removed.
  - System attributes (commerce) and `attributes` (util) are read from the code and shown read-only.
- **Glossary:** added Header attribute, Line attribute and Metadata panel.

## 0.1.39 (2026-12-14)

- **Fix:** saving a commerce script, **Generate Metadata File** and **Regenerate Metadata File** added `_document_number` to `mainDocAttributes` when the script only read `line._document_number`.
  - **Cause:** `attributes.json` lists system attributes such as `_document_number` for both the header and the line, and the header list was always checked first.
  - **Now:** when `attributes.json` is available, the way the code reads a name decides the list. A bare name is a header attribute (`mainDocAttributes`), and a member read such as `line.<name>` is a line attribute (`subDocAttributes`). Without `attributes.json`, the `_t` / `_l` suffix still decides.
  - Generated metadata never lists `_document_number` in `mainDocAttributes`. Generate, Regenerate, save sync and the add-attribute quick fix all leave it out, and save sync and Regenerate remove an entry that is already there. It goes in `subDocAttributes` when the code reads `line._document_number`. Without `attributes.json`, only Generate and Regenerate add it, because save sync adds attributes only when `attributes.json` exists. Hand edits, including the metadata form, are not filtered; the next save sync removes the entry.
  - The AI topic `03-meta-json.md` states the same rule.

## 0.1.38 (2026-12-14)

- **AI rules:** generated BML was making one `urldata` call per line, checking `isnull` and `isempty(trim())` on every header attribute in a separate `if`, returning `"ERROR: ..."` text from a commerce library, and computing margin percent on list price. The always-loaded rules in `bml.instructions.md` (also synced into the Cursor and Antigravity skill) now say:
  - Commerce attributes are never null. A util's dictionary result is checked with `containskey`, not `isnull`.
  - `and` / `or` short-circuit, so related checks go in one condition.
  - Required inputs are checked once at the top, ending in one `throwerror(message)`. The `true` (system error) form is only for faults the user cannot fix, because it hides the message.
  - Send one HTTP request for all lines. `urldata` never returns null. Compare `Status-Code` with `"200"` or `"201"` as a String, never parse it, and read JSON fields typed with a default (`isjsonnull` first only for fields the API may send as null).
  - Never return error text from a commerce library.
  - Margin percent is `(net price - unit cost) / net price * 100`.

  Before, these rules were only in topic files that the assistant did not reliably open. After upgrading, run **BML: Sync AI Rules** in Cursor; the synced skill still pointed at 0.1.31.

## 0.1.37 (2026-12-14)

- **File association warning:** when `files.associations` maps `*.bml` to another language (for example Cursor's `"*.bml": "javascript"`), a startup warning offers **Remove it**, which deletes the entry from user or workspace settings.
- **Ignore diagnostics:** `//bml-ignore <rule>[, <rule>]` at the end of a line silences those rules on that line; an unknown rule name gets a warning. A `.bmlrules.json` at the workspace or environment root sets rules to `off` or changes their severity, and the file nearest the script wins. Both apply in the editor and in the Pre-Publish Check. The file has a JSON schema with every rule name.
- **`//VERIFY_VARIABLE`:** on a tagged line, an undefined variable or attribute is an information note ("needs verification") with the line dimmed instead of an error. **BML: Mark Variable as Verified** (quick fix and right-click **BML** submenu) removes the tag. Leftover tags still fail the Pre-Publish Check.
- **Data table hover:** shows every column (first 25) with type, key and index flags, the indexes or a "no index" hint, the row count cached by **Open Data Table** with its date, the fetch date with a stale hint after 7 days, the scripts that query the table, unindexed WHERE columns, column order, and a note for a column that does not exist. **Fetch Data Tables** keeps cached row counts.
- **Attribute hover:** a header or line badge with the process, the scripts that use the attribute, a note when both a header and a line attribute share the name, and an **Add to mainDocAttributes** / **Add to subDocAttributes** link when the script's `-meta.json` does not declare it.
- **Document links:** `Ctrl+Click` a table name inside `bmql("...")` to open its entry in `dataTables.json`.
- **Metadata form as editor:** `-meta.json` files open in the metadata form by default. **Reopen Editor With...** gives the JSON text, and an invalid file shows its errors with **Open as JSON**. **BML: Edit Metadata** opens the same editor.
- **Tasks:** **Terminal > Run Task > BML** offers **Validate this file on CPQ** and **Pre-publish check** (`"type": "bml"`, `"action": "validate" | "prePublishCheck"`).
- **BML: Get Started:** a first-run prompt, shown once per session when a `.bml` file is opened before setup is complete, offers the next step (set up environment, download code, fetch attributes). **Not now** skips it, **Don't show again** turns it off, and the command runs it any time. It never blocks editing.
- **Docs:** README, user guide and TODO updated; configuration attributes added to TODO; Timeline dropped because it is a proposed API.

## 0.1.36 (2026-12-14)

- **Fix:** the **Download code**, **Fetch attributes**, **Fetch data tables** and **Analyze code** buttons in Manage Customer Environments now run the same commands as before the palette change. Download code marks the downloaded files clean again, and Fetch data tables refreshes the Explorer.
- **Fix:** data tables from one environment are no longer offered to scripts in another environment. A loose scratch file outside any environment still uses the only fetched set.
- **Fix:** **Sync AI Rules** reports a failure when the skill or rule file cannot be written, instead of always saying it synced.
- **Logging:** unreadable `dataTables.json` and malformed `attributes.json` files are now written to the **Argano BML** output log instead of being skipped silently.
- **Docs:** the user guide's command table names the right-click **BML** submenu and the Manage Environments buttons instead of the Command Palette, and the TODO data-table items reflect what already ships.

## 0.1.35 (2026-12-14)

- **Fix:** **Pre-Publish Check** had no entry point after it was hidden from the palette; it now sits in the **BML** right-click submenu after Validate. **Generate Metadata File** and **Regenerate Metadata File** were still shown in the palette for `.bml` files because an older palette entry remained; those entries are removed. Manifest tests now fail if a hidden command keeps a second palette entry or loses its last entry point.

## 0.1.34 (2026-12-14)

- **Right-click menu:** Validate, Save, Deploy, Move to CPQ Library, Regenerate Metadata File and the two stringbuilder conversions now sit under one **BML** submenu in the Explorer and editor context menus, with separators between server, file and code actions. Pinned by the manifest test.

## 0.1.33 (2026-12-14)

- **Command palette:** nine more commands hidden from `BML:` palette search; they stay available from menus, the Explorer, title bar and shortcuts: Refresh Argano BML Explorer, Pre-Publish Check, Convert to stringbuilder, Deploy to CPQ Server, Move to CPQ Library, Save to CPQ Server, Validate on CPQ Server, Generate Metadata File, Regenerate Metadata File. Pinned by the manifest test.

## 0.1.32 (2026-12-14)

- **Command palette:** hidden from `BML:` palette search (still available from menus and the Explorer): Download Environment Code, Fetch Commerce Attributes, Fetch Data Tables Metadata, Analyze Code, Open Data Table. Enforced by a manifest test.

## 0.1.31 (2026-12-14)

- **AI rule clarified:** the assign-above-first-use rule now states that assigning a local in *both* branches of an `if`/`else` (or inside a loop body) still does not declare it for code after the block. Added to `bml.instructions.md`, `32-coding-standards.md` and `33-anti-patterns.md`. The extension's own `undefined-variable` diagnostic already flagged this case; a regression test now covers it.

## 0.1.30 (2026-12-14)

- **Cursor AI skill delivery:** installs must target Cursor separately from VS Code; stale `~/.cursor/skills/argano-bml` was still pointing at 0.1.26. Added **BML: Sync AI Rules**, a first-action banner in the Cursor/Antigravity skill forbidding browsing other `.bml` for attribute names, and stronger INDEX/instructions wording.

## 0.1.29 (2026-12-14)

- **AI attribute lookup:** `INDEX.md` and `bml.instructions.md` now tell assistants to use `metadata/<process>/common-variables.md` (usage-sorted from **Analyze Code**) and `attributes.json` for `_t`/`_l` names, and **not** to guess names from nearby `.bml` scripts.

## 0.1.28 (2026-12-14)

- **Expanded BML topics**: reorganized and expanded `resources/topics/` (`01`–`34`) with a matching `resources/ai/INDEX.md`. Offline AI search loads every `topics/*.md`; INDEX must stay in sync (enforced by test). Scratch notes file `topics/others` is not packaged.

## 0.1.27 (2026-12-12)

- **Convert to stringbuilder**: in a `.bml` editor, right-click a string `+` concatenation (assignment or `return`) for **Convert to stringbuilder**, or **Convert all string concatenations to stringbuilder** for the whole file. Menus hide when not applicable. Skips numeric `+` and existing `stringbuilder` / `sbappend` / `sbtostring` usage. Loop `string-concat-in-loop` quick fix still works via the same engine family.
- **Oracle BML style topic**: added `resources/topics/19-oracle-bml-style.md` (now `34-oracle-bml-style.md` after the topic renumbering) and glossary term **String builder**.

## 0.1.26 (2026-12-11)

- **Explorer Data Tables**: the Argano CPQ side bar view is renamed **Explorer**. Under each Environment, a **Data Tables** group lists tables from `metadata/dataTables.json` (or a **Not fetched** leaf that runs **Fetch Data Tables Metadata**). Clicking a table opens a webview with schema stats and columns; row count loads on demand from CPQ.
- **Assign-before-use diagnostics**: locals that are assigned only later (or only inside a nested block) report `undefined-variable` as used before assigned. AI instructions remind agents to declare and assign locals above first use.

## 0.1.25 (2026-12-11)

- **Language status**: a script inside a customer environment shows `Customer / Environment` next to the BML language label, with `(PROD)` on production. Clicking it opens **Manage Customer Environments**. A loose `.bml` file shows **Move to CPQ library**, and opening it asks once per window to move it into an existing Util or Commerce library.
- **Argano CPQ activity bar**: the Libraries tree moves out of the Explorer onto its own activity-bar icon. With no customers configured, the view offers **Manage Customer Environments**.
- **JSON schema**: `*-meta.json` and `.bmlenv.json` report missing required fields in the editor. Extra fields stay allowed.

## 0.1.24 (2026-12-10)

- **Fix missing `_`-prefixed CPQ attributes in metadata generation**: `collectCommerceAttributeNames` (`src/shared/meta-actions.ts`) no longer skips underscore-prefixed standard CPQ attributes (such as `_document_number`, `_part_number`, `_price_list_price_each`, `_transaction_customer_id`) when they are present in `attributes.json`.

## 0.1.23 (2026-12-10)

- **Commerce library `_c` suffix enforcement**: `BML: New Library` and `BML: Move to CPQ Library` automatically append `_c` to Commerce library variable names if missing (e.g. `hello` → `hello_c`), matching Oracle CPQ server validation rules.
- **Commerce process tags & default selection**: In **Manage Customer Environments**, each commerce process can now be tagged with a friendly name (defaulting to `Default` for `oraclecpqo`, `New One` for clones, or custom names like `Division B`) and marked as the environment's **Default** process.
- **Complete `-meta.json` generation & right-click Regenerate Metadata**:
  - `buildMetadata`, `syncMetaText`, and `Move to CPQ Library` now scan reads, writes, and `line.<attr>` member accesses against `attributes.json` so `mainDocAttributes` and `subDocAttributes` are populated immediately.
  - Added **BML: Regenerate Metadata File** to Explorer and Editor right-click menus for `.bml` files to refresh `-meta.json` while preserving manual `name`, `description`, `returnType`, and parameter types.
- **AI instructions for CPQ directory layout**: Updated `resources/ai/bml.instructions.md` so AI assistants always create new `.bml` files inside the proper `<customer>/<environment>/` Util or Commerce (`_c`) library folder with a complete companion `-meta.json`.
- **Guide & walkthrough fixes**: Fixed the `Ctrl+Alt+V` shortcut and command names in `resources/guide/user-guide.md`, and fixed the User Guide link in `resources/walkthrough/03-first-script.md`.

## 0.1.22 (2026-12-10)

- **All 7 Editor Features from TODO**:
  - **Document Symbols** (`documentSymbolProvider`): Outline view & breadcrumbs for parameters, assigned variables, and `util.`/`commerce.` library calls.
  - **Folding Ranges** (`foldingRangeProvider`): fold `{ ... }` blocks, multi-line `/* ... */` comments, and `// region` / `// endregion` sections.
  - **Semantic Tokens** (`semanticTokensProvider`): distinct highlighting for parameters, `_system_*` variables, `_t`/`_l` commerce attributes, and deprecated built-in functions.
  - **Call Hierarchy** (`callHierarchyProvider`): incoming ("who calls this script?") and outgoing ("what does this script call?") call trees.
  - **CodeLens** (`codeLensProvider`): clickable `N references` and `Edit metadata` links on line 0 of library scripts alongside CPQ validation status.
  - **Sidebar Tree View (`Argano BML`)**: Explorer tree listing Customers → Environments → Util & Commerce Libraries with click-to-open and refresh (`BML: Refresh Argano BML Explorer`).
  - **Get Started Walkthrough**: interactive 3-step Welcome page walkthrough (`Get Started with Oracle CPQ BML`).

## 0.1.21 (2026-12-10)

- **Fix `string-concat-in-loop` false positive on numeric counters**: `findLoopStringConcats` now ignores numeric increments and totals inside loops (e.g., `selectedLineCount = selectedLineCount + 1;` or variables initialized to numbers like `0` / `0.0`).

## 0.1.20 (2026-12-10)

- **Move loose `.bml` files to CPQ Library (`BML: Move to CPQ Library`)**: checks whether a new/loose `.bml` file uses any commerce attributes from `metadata/<process>/attributes.json` (Commerce library under `transaction`) or not (Util library), and offers a right-click action in Explorer/Editor plus a top-of-file CodeLens (`Move to CPQ Library (start baselining)`). Moves the `.bml` (and `-meta.json`, generating one if missing) into the CPQ library layout so validation and dirty-flag baselining work immediately.

## 0.1.19 (2026-12-10)

- **Unindexed `WHERE` column warning**: `bmqlSchemaRule` now warns (`unindexed-where-column`) when a `bmql("...")` `WHERE` clause filters on a column that is neither indexed nor a key in `metadata/dataTables.json`.

## 0.1.18 (2026-12-10)

- **Cleaner `bmql()` autocomplete & richer hover**: removed `editor.quickSuggestions.strings` default so BML snippets no longer appear inside `bmql("...")` queries (space and comma still trigger table/column suggestions automatically). Column hover now always shows explicit **Key: Yes/No** and **Indexed: Yes/No**, and data table hover now shows **State** (Live/Standard, Deployed/Has undeployed changes), **Deployed** date, and **Last Modified** date from `metadata/dataTables.json`.

## 0.1.17 (2026-12-10)

- **Instant `bmql()` autocomplete while typing**: added space and comma trigger characters plus `[bml]` `editor.quickSuggestions.strings: "on"` so table names after `FROM` and column names in `SELECT`/`WHERE` pop up automatically inside `bmql("...")` strings without pressing `Ctrl+Space`. Also falls back to the workspace's `dataTables.json` for scratch `.bml` files outside an environment folder.

## 0.1.16 (2026-12-10)

- **Fetch Data Tables Metadata (`BML: Fetch Data Tables Metadata`)**: downloads all Oracle CPQ data tables (`GET /rest/v19/datatables`) and their column schemas including `key` and `index` flags (`GET /rest/v19/datatables/{tableName}/fields`) into `<customer>/<environment>/metadata/dataTables.json`. Also available as a **Fetch data tables** button in **BML: Manage Customer Environments**.
- **BMQL autocomplete, hover & schema validation**: inside static `bmql("...")` queries, suggests real table names after `FROM` and real column names (with type, `Key`, and `Indexed` badges) in `SELECT`/`WHERE`/`ORDER BY`; shows table and column metadata on hover; and warns on unknown tables or columns when `metadata/dataTables.json` is present (`argano.bml.diagnostics.bmqlSchema`, on by default).
- **AI instructions**: updated `bml.instructions.md` so AI assistants check `metadata/dataTables.json` before writing `bmql()` queries.

## 0.1.15 (2026-12-09)

- **Save to CPQ Server (`BML: Save to CPQ Server`)**: posts the current `.bml` and its `-meta.json` to CPQ's `forceSave` endpoint (same as `cpq-toolkit push --no-test`). Shows the result like Validate and marks the file clean on success.
- **Deploy to CPQ Server (`BML: Deploy to CPQ Server`)**: same upload to `forceDeploy` (same as `cpq-toolkit push --no-test -d`). Asks for confirmation before deploying.
- **Guardrails**: `prod` environments are blocked unless `argano.bml.publish.allowProd` is turned on, and each allowed prod publish is confirmed. Modified or failed files ask **Validate First** or **Continue Anyway** before publishing.
- **Shared server flow**: Validate, Save and Deploy use one upload and log path, so their results, Problems entries and status bar look the same.

## 0.1.14 (2026-12-09)

- **Undeclared commerce attribute warnings on by default**: `argano.bml.diagnostics.commerceUndefinedAttributes` now defaults to `true`, warning whenever a commerce script with an existing `-meta.json` reads, writes, or accesses (`line.<attr>`) a transaction (`_t`) or transaction line (`_l`) attribute not listed in `mainDocAttributes` / `subDocAttributes`.

## 0.1.13 (2026-12-09)

- **Batch Validation (`BML: Validate All Modified Files`)**: validates every modified (`●`) or previously failed (`✗`) `.bml` file tracked in the workspace against its CPQ server in one pass, updating diagnostics, badges, and CodeLens.
- **Pre-Publish Checklist (`BML: Pre-Publish Check`)**: audits modified `.bml` scripts (or the active editor) for validation status, `//VERIFY_VARIABLE` tags, undeclared libraries, `print` statements, loop string concatenations, `bmql()` inside loops, and cyclomatic complexity.
- **Loop String Concatenation → `stringbuilder()` Quick Fix**: warns on `x = x + ...` inside `for`/`while` loops (`string-concat-in-loop`) and offers an automated quick fix converting it to `stringbuilder()`, `sbappend()`, and `sbtostring()`.
- **Bulk `print` Commenter (`BML: Comment All print Statements`) & Quick Fix**: adds a one-click **Comment out print statement** quick fix and a bulk command to comment out all `print` statements in the current file or entire workspace.
- **Cyclomatic Complexity & Size Warnings**: calculates cyclomatic complexity (warns > 15), block nesting depth (> 4), script size (> 300 lines), and `bmql()` calls inside loops (N+1 query warning).

## 0.1.12 (2026-12-09)

- **Commerce attribute intelligence (`attributes.json` wired into the LSP)**:
  - **Commerce attribute autocomplete**: typing inside a commerce `.bml` script now autocompletes header (`_t`) and line (`_l`) attributes from `metadata/<process>/attributes.json` with their scope, type, label, default value, and description.
  - **Attribute hover tooltips**: hovering any known commerce attribute shows its CPQ label, scope (`header` / `line`), data type, usage type, default value, description, and whether it is declared in `-meta.json`.
  - **Smarter undefined-attribute checks & quick fixes**: flags unknown names as possible typos when `attributes.json` is present, and offers a single exact quick fix (`Add '<name>' to mainDocAttributes` or `subDocAttributes`) for valid CPQ attributes missing from `-meta.json`.
  - **Auto-meta sync on save**: saving a commerce `.bml` file automatically adds used CPQ header and line attributes found in `attributes.json` to `mainDocAttributes` / `subDocAttributes` in `-meta.json` (when `argano.bml.syncMetadataOnSave` is enabled).

## 0.1.11 (2026-12-09)

- **Clean/Dirty/Failed file indicators & last-verified timestamp**:
  - Downloading code from CPQ (`BML: Download Environment Code`) marks every fetched `.bml` file as **clean** (`✓` green badge in Explorer & editor tabs).
  - Editing either the `.bml` file or its sibling `-meta.json` hashes both together and marks the file **dirty** (`●` yellow badge) until re-validated—or automatically **clean** again if edits are reverted.
  - Running **BML: Validate on CPQ Server** marks the file **clean** (`✓` green) on pass or **failed** (`✗` red) on failure, with the full timestamp in the hover tooltip.
  - Displays a clickable **CodeLens** banner at line 1 of every CPQ `.bml` file showing the status and last-verified timestamp (e.g. `✓ Verified on DEV · 2026-12-09 01:00`).
  - Persisted in VS Code's `workspaceState` so no extra files are written to the workspace.

## 0.1.10 (2026-12-09)

- **Validate on CPQ Server toolbar icon & shortcut**: changed the editor title bar icon for **BML: Validate on CPQ Server** from `$(cloud-upload)` to `$(verified)` and added the keyboard shortcut `Ctrl+Alt+V` (`Cmd+Alt+V` on macOS) when editing `.bml` files.

## 0.1.9 (2026-12-09)

- **Improved CPQ Server Validation UX (`BML: Validate on CPQ Server`)**:
  - Shows a clickable status bar badge on pass (`$(check) BML Validated (<env>)`, auto-clearing after 10s or on edit) and on failure (`$(error) BML Validation Failed (<env>)`, clearing on edit).
  - Success toast includes a **Show Log** button without hijacking the bottom panel; failure focuses the **Problems** panel when line-numbered errors exist (or **Output** otherwise) and offers **Show Problems** / **Show Output** buttons.
  - Reads the live editor buffer (for both `.bml` and `-meta.json`) so unsaved edits can be validated immediately.
  - Automatically clears stale `CPQ Server Validate` diagnostics when the `.bml` file is edited.
  - Ignores zero-error summary lines (`0 errors`, `no errors`) in `parseValidationLog` to prevent false-positive failures.

## 0.1.8 (2026-12-08)

- **Validate on CPQ Server (`BML: Validate on CPQ Server`)**: zips the selected `.bml` file (using the current editor buffer, including unsaved edits) and its sibling `-meta.json` in their CPQ folder layout, posts to `POST <url>/rest/v19/adminMeta/actions/validate` via `multipart/form-data` with Basic Auth, unzips the server's validation log, displays pass/fail notifications, logs the full output to **Argano BML**, and surfaces line-numbered errors in the **Problems** panel. Available via Explorer right-click, editor right-click, editor title bar icon, and Command Palette.

## 0.1.7 (2026-12-08)

- **Analyze Code (`BML: Analyze Code`)**: scans all downloaded `.bml` scripts and `-meta.json` files in an environment, matches used header and line variables against `metadata/<processVarName>/attributes.json`, and generates `<workspace>/<customer>/<environment>/metadata/<processVarName>/common-variables.md` sorted by usage count with `Variable Name`, `Label`, `Type`, `Description`, `User Description`, and `Used In`. Re-running preserves any custom `User Description` edits. Also available as an **Analyze code** button in **BML: Manage Customer Environments**.
- **AI instructions (`resources/ai/bml.instructions.md`)**: updated to consult `common-variables.md` (and `attributes.json`) when mapping business terms to exact CPQ variable names.

## 0.1.6 (2026-12-08)

- **Parsed commerce attributes (`attributes.json`)**: **BML: Fetch Commerce Attributes** now extracts only `label`, `description`, `userDefault`, `variableName`, `type` (`displayValue`), `usageType` (`displayValue`), and `dateModified` for both transaction and transactionLine, saving them into a single JSON file per commerce process at `<workspace>/<customer>/<environment>/metadata/<processVarName>/attributes.json`.
- **Multiple commerce processes in Environment Setup**: **BML: Manage Customer Environments** now lets you configure one or more commerce processes per environment (auto-defaulting the 1st to `oraclecpqo`, 2nd to `oraclecpqo_bmClone_1`, 3rd to `oraclecpqo_bmClone_2`, with `transaction` and `transactionLine`), and includes a **Fetch attributes** button next to each environment. **BML: Fetch Commerce Attributes** reads the configured processes directly without prompting for variable names.

## 0.1.5 (2026-12-08)

- **Fetch Commerce Attributes (`BML: Fetch Commerce Attributes`)**: prompts for commerce process, transaction, and transaction line variable names (defaulting to `oraclecpqo`, `transaction`, `transactionLine`), fetches all paginated attributes from `GET <url>/rest/v19/commerceProcesses/<process>/documents/<doc>/attributes` using Basic Auth, and saves the raw JSON files under `<workspace>/<customer>/<environment>/metadata/<process>/`.

## 0.1.4 (2026-12-08)

- **Prompt History header comment for AI-generated BML**: added `resources/ai/bml-prompt-comment.instructions.md` (instructions-only, not in `resources/topics/`) instructing AI assistants to record the user's verbatim prompt with timestamps (`YYYY-MM-DD HH:MM`) inside the top header comment block (`Prompt History:`) on new and edited `.bml` files, preserving CPQ's auto-generated header and redacting any pasted secrets.
- **Toggleable setting (`argano.bml.ai.includePromptComment`, default `true`)**: enabled/disabled via `when` clause in VS Code `chatInstructions` and live-synced to Cursor/Antigravity user rules when the setting changes.

## 0.1.3 (2026-12-08)

- **Download Environment Code (`BML: Download Environment Code`)**: fetches the BML `adminMeta` zip from Oracle CPQ (`GET <environment.url>/rest/v19/adminMeta`) using Basic Auth with credentials from `argano.bml.customers` and `SecretStorage`, extracts it safely (pure `node:zlib`, zero new dependencies) into `<workspace>/<customer>/<environment>/`, and writes `.bmlenv.json` so the language server indexes it immediately. Also available as a **Download code** button in **BML: Manage Customer Environments**.

## 0.1.2 (2026-12-08)

- **Inlay hints**: parameter names are shown before each argument of `util.` / `commerce.` library calls (from their metadata) and of built-in functions that have a single signature. Hints are hidden when the argument already has the parameter's name.
## 0.1.1 (2026-12-08)

- **CPQ data guarantees in bundled BML docs** (`resources/topics/03-line-items.md`, `13-system-variables.md`, `16-coding-standards.md`, `resources/ai/bml.instructions.md`): documented that `requestedQuantity_l` is never null/blank/`0`, `_document_number` is non-blank numeric text `>= 1` and unique per line, and quote header/line price fields are never negative — so AI-generated BML skips redundant defensive checks.
- **Release notes tracking**: added `CHANGELOG.md` with an automated test ensuring every version bump is documented.

## 0.1.0 (2026-12-08)

- Initial release of the standalone, fully local Oracle CPQ BML extension.
- Language server (LSP): syntax highlighting, snippets, completion, hover, signature help, diagnostics (including undefined variables, unknown functions, arity, library resolution, standards), go-to-definition, references, rename, quick fixes, and layout formatter.
- Metadata (`-meta.json`): generate, edit in a form, quick fixes, and additive sync on save.
- Customer environments with `SecretStorage` passwords and a red PROD status-bar badge.
- Bundled User Guide (`BML: Open User Guide`) with 13 screenshots and smoke-test checklist.
- Offline AI assistant knowledge (`resources/ai/`, `resources/topics/`, `resources/catalog.json`) auto-configured on activation for VS Code (`chatInstructions` + `#bmlFunction`/`#bmlDocs`), Cursor, and Antigravity — zero workspace files and zero internet use.
