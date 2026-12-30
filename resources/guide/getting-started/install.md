# Install the extension

The extension comes as a `.vsix` file, not from the Marketplace. If you already have an older version, read [Update to a new version](upgrade.md) instead.

## Install from VS Code

1. Download `argano-oracle-cpq-bml-<version>.vsix` from the [releases page](https://github.com/singhramandeep/arganoCPQExtension/releases).
2. Press `Ctrl+Shift+P`. This opens the **Command Palette**, the box where you can start every command by typing part of its name.
3. Type `Install from VSIX` and choose **Extensions: Install from VSIX...**.

   ![Command Palette with Extensions: Install from VSIX](../images/install-from-vsix.webp)

4. Choose the file and wait for the message that the installation is complete.
5. Press `Ctrl+Shift+P` again and run **Developer: Reload Window**.

## Install from a terminal

```powershell
code --install-extension C:\Temp\argano-oracle-cpq-bml-<version>.vsix
```

Use the real file name. When `code` is not found on macOS, first run **Shell Command: Install 'code' command in PATH** from the Command Palette. For Cursor, type `cursor` in place of `code`.

## Check that it works

- The Extensions view (`Ctrl+Shift+X`) lists **Oracle CPQ BML Workbench** with the version you installed.
- A **CPQ Workbench** icon is in the bar at the left edge of the window.
- `Ctrl+Shift+P`, then `BML:`, lists the commands of the extension.

![BML commands in the Command Palette](../images/command-palette.webp)

The Command Palette shows only the commands that work at that moment. Many need an open `.bml` file or start from a right-click in the CPQ Explorer. [All commands](../user-guide/commands.md) says where to find each one.

**Next:** [Add a customer and an environment](add-environment.md)

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
