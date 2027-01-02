# Oracle CPQ BML Workbench

**All releases:** [https://github.com/singhramandeep/arganoCPQExtension/releases](https://github.com/singhramandeep/arganoCPQExtension/releases)

Every version with its `.vsix` file and what changed. Always use the newest one, marked **Latest**.

Write, check, validate and deploy Oracle CPQ BML (BigMachines Language) in VS Code and Cursor. The extension talks only to the Oracle CPQ sites you configure and, to look for a new version of itself, to GitHub, over `https://`. A version with an access service also calls that service; [Access and activity](resources/guide/user-guide/access-and-activity.md) says what it records. AI features can use a VS Code language model or Claude Code, and they ask before code is sent.

This extension was called **Argano Oracle CPQ BML Extension** until 0.1.119. It is the same extension: a new version replaces the old one, and your settings, passwords and files stay.

## Guides

Read them here, or run **BML: Open User Guide** in the extension.

| Guide | For |
| --- | --- |
| [Getting Started](resources/guide/getting-started/requirements.md) | Install the extension, connect a CPQ site, and change your first script |
| [Find Your Way Around](resources/guide/find-your-way/window.md) | What each part of the window and each page of the extension does |
| [How-to](resources/guide/how-to/create-library.md) | Steps for one task, such as creating a library or resolving a conflict |
| [User Guide](resources/guide/user-guide/environments.md) | Every feature, command and setting in detail |

[All pages](resources/guide/README.md)

## Features

- **[Editing](resources/guide/user-guide/editing.md)**: highlighting, completion, hover, signature help, rename, go to definition, formatting and snippets.
- **[Checks](resources/guide/user-guide/checks.md)**: more than 40 checks while you type, many with a quick fix.
- **[Skipped checks](resources/guide/find-your-way/skipped-checks.md)**: one page with every warning that somebody turned off.
- **[Commerce attributes](resources/guide/user-guide/commerce-attributes.md)**: names, types, menu options and your own descriptions, in completion and hover.
- **[Configuration attributes](resources/guide/user-guide/configuration-attributes.md)**: the attributes that each product can use.
- **[Data tables](resources/guide/user-guide/data-tables.md)**: columns, indexes and record counts, with a warning for a missing index.
- **[Customers and environments](resources/guide/user-guide/environments.md)**: Standalone and Fusion CPQ, test and production, with passwords in the safe storage of your computer.
- **[CPQ Explorer](resources/guide/find-your-way/explorer.md)**: all libraries, attributes, tables and tasks of an environment.
- **[Script status](resources/guide/user-guide/script-status.md)**: how far each script has got, in words and colours.
- **[Metadata](resources/guide/user-guide/metadata-files.md)**: the `-meta.json` file of a library as a form, created from the code, with the list of scripts that call the library.
- **[Validate, save and deploy](resources/guide/user-guide/publishing.md)**: with a check of CPQ just before sending. Production is off unless you allow it.
- **[Your changes are safe](resources/guide/user-guide/conflicts-and-versions.md)**: a download never replaces your work without your decision.
- **[Global BML Workspace (WIP)](resources/guide/user-guide/all-code.md)**: read and search every script of a site, also those of rules and configuration.
- **[Saved searches](resources/guide/user-guide/saved-searches.md)**: keep a search, and make a Markdown or PDF document of its results for the people who change the code.
- **[Tasks and commerce operations](resources/guide/user-guide/tasks-and-operations.md)**: exports, imports and migrations, and the deployment of a whole process.
- **[Users and groups](resources/guide/user-guide/users-and-groups.md)**: search the CPQ users and user groups of a site, see what changed and which ones your code names, and change or create a user.
- **[Script review and developer documents](resources/guide/user-guide/ai-features.md)**: an AI model finds issues, suggests a rewrite, or explains a script with the libraries it calls, also as a PDF.
- **[AI assistants](resources/guide/user-guide/ai-assistants.md)**: Copilot, Claude Code and Cursor get the BML rules and the names of your environment.
- **[Read-only environments](resources/guide/user-guide/environments.md#mode)**: protect a site from Save, Deploy and other changes by this extension.
- **[Access and activity](resources/guide/user-guide/access-and-activity.md)**: an administrator can decide what each person does on each site, and sees how the extension is used. Not switched on yet in this version.
- **[Updates](resources/guide/getting-started/upgrade.md)**: a message when a new version is available, and one click to install it.

## Screenshots

All customers, sites and data in these pictures are made up.

### CPQ Explorer

![CPQ Explorer](resources/guide/images/explorer.webp)

### Manage Customer Environments

![Manage Customer Environments](resources/guide/images/environments.webp)

### Checks while you type

![Checks while you type](resources/guide/images/diagnostics.webp)

### Data table details in BMQL

![Data table details in BMQL](resources/guide/images/data-table-hover.webp)

### Script panel

Every option of a script in one panel beside the editor, in tabs: metadata, CPQ, code, review, developer document and earlier versions.

![Script panel](resources/guide/images/metadata-panel.webp)

## Quick Install

1. Download `argano-oracle-cpq-bml-<version>.vsix` from the [latest release](https://github.com/singhramandeep/arganoCPQExtension/releases/latest). It needs VS Code 1.91 or newer.
2. Run **Extensions: Install from VSIX...** in VS Code or Cursor, or in a terminal:
   ```text
   code --install-extension argano-oracle-cpq-bml-<version>.vsix --force
   ```
3. Run **Developer: Reload Window**.
4. After an update, run the setup steps again: see [Update to a new version](resources/guide/getting-started/upgrade.md). You do not have to uninstall the old version.
