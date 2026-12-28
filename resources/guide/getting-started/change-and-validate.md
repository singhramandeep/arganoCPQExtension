# Change and validate a script

Use a test environment and a script that nobody depends on.

## Change it

1. Type a small change, for example a comment.
2. Press `Ctrl+S`. This saves the file on your computer. CPQ does not change.

The script now has an orange mark, `M`: you changed it and it is not validated yet.

## Validate it

Press `Ctrl+Alt+V`, or select **Validate on CPQ Server** at the top right of the editor.

![Buttons at the top right of the editor](../images/editor-title-buttons.webp)

CPQ compiles the script without saving it. Then you see one of these:

- **It passed.** The mark turns blue, `MV`.
- **It failed.** The mark turns red, `M!`, and the **Problems** panel (`Ctrl+Shift+M`) lists the errors with their lines.

On a test environment the extension also validates by itself about 1.5 seconds after you save a file. [Automatic validation](../user-guide/publishing.md#automatic-validation) says how to turn this off.

**Next:** [Save and deploy to CPQ](save-and-deploy.md)

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
