# Update to a new version

The extension looks for a new version when a window opens and once a day, and tells you when there is one. The first version that does this is 0.1.127: **update an older version by hand once more**.

## Install with one click

![The message about a new version](../images/update-notice.webp)

1. Select **Install Update** in the message. **What Changed** shows the release on GitHub, and **Later** hides the message until the next start or the next day.
2. Select **Reload Window** when the installation is ready. The new version works only after this; until then you can finish your work.
3. Read **What's New**, which opens by itself and links to the guide page of each new feature.
4. [Run the setup steps again](#run-the-setup-steps-again).

To look at once, run **BML: Check for Updates**. To stop the daily look, turn off `argano.bml.updates.checkAutomatically` in the settings; the command still works.

Your settings, customers, passwords and files stay.

## Install by hand

When **Install Update** does not work, for example because your network blocks the download, the page **Update to a New Version** opens. It says what went wrong and has a button for each step:

![The page with the steps to update by hand](../images/update-page.webp)

Without that page:

1. Download the newest `.vsix` from the [releases page](https://github.com/singhramandeep/arganoCPQExtension/releases).
2. Install it the same way [as the first time](install.md). It replaces the version you have: **do not uninstall the old one first**.
3. Run **Developer: Reload Window**.

From a terminal:

```powershell
code --install-extension C:\Temp\argano-oracle-cpq-bml-<version>.vsix --force
```

## What is sent to GitHub

Each look, at the start of a window, once a day or with **BML: Check for Updates**, asks one page of GitHub for the number of the newest version. Only after you select **Install Update** does the extension also ask for the checksum of the file and download it. The requests hold nothing about you, your customers, your environments or how you use the extension. GitHub sees your IP address, as every website does.

The file is installed only when its checksum is the one that GitHub gives, and when it is this extension in the offered version. This shows that the file arrived complete and unchanged. It is no protection when somebody takes over the GitHub account, because the file and the checksum come from the same place.

## Run the setup steps again

After every update, open BML: Manage Customer Environments and run Step 1: Download Code to Step 8: Analyze Code again for each environment, so the metadata files are created again. Optional steps only when you use them. Step 1 keeps your changes: a script that also changed on CPQ waits for your decision.

**Run All Steps** on that page [runs them one after the other](run-setup-steps.md#run-all-steps).

## The new name

Until version 0.1.119 the extension was called **Argano Oracle CPQ BML Extension**. From 0.1.120 it is **Oracle CPQ BML Workbench**. It is the same extension, so the new version replaces the old one and you never have both.

| Before | Now |
| --- | --- |
| Argano Oracle CPQ BML Extension | Oracle CPQ BML Workbench |
| Argano CPQ (side bar) | CPQ Workbench |
| Argano CPQ Explorer | CPQ Explorer |
| Argano BML (Output and Settings) | Oracle CPQ BML Workbench |

The names of the settings (`argano.bml...`) and of the `.vsix` file did not change.

## VS Code and Cursor

VS Code and Cursor each keep their own extensions. When you use both, install the new version in both, or one of them keeps the old name and the old features.

To see what is installed:

```powershell
code --list-extensions --show-versions
cursor --list-extensions --show-versions
```

Each should list `argano.argano-oracle-cpq-bml` once, with the new version.

## Go back to an older version

Install the older `.vsix` with `--force`. If VS Code refuses, remove the extension first and install again:

```powershell
code --uninstall-extension argano.argano-oracle-cpq-bml
```

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
