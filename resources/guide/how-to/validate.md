# Validate scripts

Validate asks CPQ whether it accepts the code. Nothing changes on the site.

## One script

Press `Ctrl+Alt+V`, or right-click in the script and choose **BML > Validate on CPQ Server**. The result is a message, the mark of the script and, after an error, a line in the **Problems** panel. Text that you did not save in the editor is included.

## Every changed script

Run **BML: Validate All Modified Files**. It validates each script that you changed or that failed before, and shows how many passed.

## Without asking

On a test site with a stored password, a script is validated about 1.5 seconds after you save the file. Turn this off with `argano.bml.autoValidateOnChange`.

## When it fails

1. Read the error in the **Problems** panel and click it to go to the line.
2. When there is no line, open **View > Output** and choose **Oracle CPQ BML Workbench**. The full answer of CPQ is there.

| Answer | Usual cause |
| --- | --- |
| 401 | The password is wrong or expired. Enter it again in **BML: Manage Customer Environments**. |
| 403 | Your CPQ user may not change BML. |
| An attribute or library is unknown | It is missing in the metadata. See [Fix a problem](fix-problem.md). |

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
