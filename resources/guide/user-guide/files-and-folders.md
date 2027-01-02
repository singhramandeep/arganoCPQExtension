# Files and folders

Open the folder that holds all customers. Below it, each environment has its own folder.

```text
<your folder>
  <customer>/<environment>/
    developerTools/bmlLibrary/<name>/<name>.bml            Util libraries
    commerceAndDocuments/processDefinition/<process>/
      transaction/libraries/<name>/<name>.bml              Commerce libraries
    metadata/                                              attributes, data tables, counts
    open-workspace/                                        your copies of rules
    all-code/                                              every script of the site
    bml-developer-docs/                                    documents made with AI
    users-and-groups/                                      CPQ users and user groups
```

You can also open several folders, or only the folder of one environment. A new environment gets its folder in the first folder that is open. An existing one is used where it is.

Each library, and each copy in the Open Workspace, has its metadata beside it, in `<name>-meta.json`.

## Rules

- The file must have the same name as its folder: `helper/helper.bml`. Otherwise the extension treats it as a loose file.
- `util.name()` is looked up only in the same customer and environment.
- A file `.bmlenv.json` marks the folder of an environment. Leave it there.

## Files in metadata

| File | What it holds |
| --- | --- |
| `library-directory.md` | Every library with its signature and a summary |
| `system-attributes.json` and `.md` | System attributes, and the same as text with counts |
| `<process>/attributes.json` | Commerce attributes |
| `<process>/attribute-notes.json` | Your descriptions, order and WRONG marks |
| `<process>/common-variables.md` | The attributes that your scripts use, most used first |
| `configuration-attributes.json` | Configuration attributes |
| `dataTables.json` | Data tables, columns and indexes |
| `script-reviews.json` | The last review of each script, the newest 100. Holds customer code. |

Do not edit the `.md` files: the extension writes them again.

## Hidden files

The File Explorer hides what you do not edit by hand: `-meta.json` files, All Code, `.bmlenv.json`, saved reviews, CPQ users and the CPQ versions beside your copies. The search of VS Code (`Ctrl+Shift+F`) and Quick Open skip them too.

**BML: Show All Files** shows them, and **BML: Hide Internal Files** hides them again. Both change only this workspace.

## Files and Git

Think about whether customer code may be in your repository. These hold code beside the libraries themselves: `all-code/`, `open-workspace/`, `bml-developer-docs/` and `metadata/script-reviews.json`. Add them to `.gitignore` when they should not be there.

`users-and-groups/` holds [personal data](users-and-groups.md#where-the-data-is) and has its own `.gitignore`, so Git leaves it out without your help.

Earlier versions of your scripts are not in the folder but in the storage of VS Code.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
