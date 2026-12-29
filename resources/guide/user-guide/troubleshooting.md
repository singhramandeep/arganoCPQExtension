# Troubleshooting

## Install and upgrade

| Problem | What to do |
| --- | --- |
| "Not compatible with VS Code" | Update VS Code to 1.91 or newer |
| `code` is not found in the terminal | Use **Extensions: Install from VSIX...** in VS Code |
| New features are missing after an upgrade | Run **Developer: Reload Window**. Then look at the version in the Extensions view. |
| The old name still shows | You are in the other editor: [VS Code and Cursor](../getting-started/upgrade.md#vs-code-and-cursor) each need the new version |

## Editor

| Problem | What to do |
| --- | --- |
| No colours, checks or suggestions | Look at the language at the bottom right. If it is not **BML**, click it and choose **BML**. |
| "Your files.associations setting ... opens .bml files as another language" | Select **Remove it**. The setting makes your editor open `.bml` files as something else. |
| No problems show at all | The file can be left out: run **BML > Include in Checks**. Or it is not in a [library folder](files-and-folders.md). |
| A library is not found, but it exists | It must be in the same customer and environment, and the file must have the name of its folder |
| An attribute is not known | Run steps 3 to 5, and check that its process is ticked |
| Suggestions are old | Run steps 4 to 8 again |
| **Damaged file** in the CPQ Explorer | A file in `metadata` cannot be read, for example after a merge in Git. Click the row to fetch it again. Until then the checks do as if it is not there. |
| "... has a second folder inside its own one" | Versions before 0.1.126 saved files there when only the folder of the environment was open. The extension does not use, change or delete it. Copy what you still need, then delete it yourself. |

## Connection

| Problem | What to do |
| --- | --- |
| The bottom bar shows no environment | Open the folder above the customers. The folder names must match the names in **BML: Manage Customer Environments**. |
| "No password stored" | Passwords do not move to another computer. Enter it again. |
| 401 from CPQ | The user or password is wrong, or the password expired |
| 403 from CPQ | Your user does not have the right to do this |
| 404 at every step | Check the address, then select **Refresh list** to find the REST version again |
| A step takes very long | Look at **View > Output**: each request is there with its duration |

## Save and deploy

| Problem | What to do |
| --- | --- |
| Save is blocked with a conflict | [Decide what to keep](../how-to/resolve-conflict.md) |
| Save is blocked on production | See [Production](publishing.md#production) |
| Deploy fails, but Validate passes | A BML unit test failed. The Output says which. |
| No answer from CPQ | Look at the script on CPQ first: it can have arrived |

## Get Started does not ask any more

When you open a script before the setup is complete, a message offers the next step. After **Don't show again** it stays away. **BML: Get Started** still shows the steps.

![Message that offers the next step](../images/get-started.webp)

## Report a problem

Contact the extension owner with:

1. the version of the extension, from the Extensions view;
2. the version of VS Code, from **Help > About**;
3. what you did, and what happened;
4. the text of **View > Output > Oracle CPQ BML Workbench**.

**First remove customer names, addresses and code from the text.** Do not put any of them in an issue on GitHub, because everyone can read it.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
