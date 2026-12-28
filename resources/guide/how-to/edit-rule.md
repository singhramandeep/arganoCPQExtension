# Edit the script of a rule

CPQ has no way to save the script of a rule or a configuration from outside. You edit a copy with all the help of the editor, and paste it into CPQ.

1. Run the optional **Step 2: Get All Code** once in **BML: Manage Customer Environments**.
2. In the CPQ Explorer, open **BML > Global BML Workspace > All Code [WIP]** and find the rule. A rule has a scales icon, with its conditions and actions below it.

   ![A rule in All Code](../images/all-code.webp)

3. Right-click the rule and choose **Edit Rule in Open Workspace**. This copies all its scripts.
4. Change the copy and save the file. Its row says **changed**.
5. Select **Copy BML** in the panel on the right, and paste the code into the rule in CPQ.
6. Run Step 2 again later, so that All Code has your version.

## Useful on a copy

- **Show Changes** compares it with the version of CPQ.
- **Reset to CPQ Version** drops your changes.
- **Copy Rest of Rule** adds the other scripts of the rule.

**Validate**, **Save** and **Deploy** do not work on a copy. The extension checks what it can: the syntax, and what the type of script must return.

[Open Workspace](../user-guide/open-workspace.md) has the details.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
