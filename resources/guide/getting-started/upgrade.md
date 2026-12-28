# Upgrade to a new version

VS Code does not update this extension by itself.

## Install the new version

1. Download the newest `.vsix` from the [releases page](https://github.com/singhramandeep/arganoCPQExtension/releases).
2. Install it the same way [as the first time](install.md). It replaces the version you have: **do not uninstall the old one first**.
3. Run **Developer: Reload Window**. The new version works only after this.
4. Read **What's New**, which opens by itself and links to the guide page of each new feature.

From a terminal:

```powershell
code --install-extension C:\Temp\argano-oracle-cpq-bml-<version>.vsix --force
```

Your settings, customers, passwords and files stay.

## Run the setup steps again

After every upgrade, open BML: Manage Customer Environments and run Step 1: Download Code to Step 8: Analyze Code again for each environment, so the metadata files are created again. Optional steps only when you use them. Step 1 keeps your changes: a script that also changed on CPQ waits for your decision.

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
