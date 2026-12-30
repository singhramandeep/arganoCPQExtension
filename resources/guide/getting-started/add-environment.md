# Add a customer and an environment

An **environment** is one CPQ site of a customer, such as DEV, TEST or PROD.

## Open a folder first

1. Make an empty folder for all your CPQ work, for example `C:\cpq`.
2. In VS Code, choose **File > Open Folder** and select it.

The extension makes a folder for each customer and environment inside it. Always open this top folder, not the folder of one customer.

## Add the environment

1. Run **BML: Manage Customer Environments** from the Command Palette (`Ctrl+Shift+P`).
2. Add a customer, then add an environment.

   ![The connection form of a new environment](../images/add-environment.webp)

3. Fill in the connection:

   | Field | What to enter |
   | --- | --- |
   | **Environment** | Which environment this is, such as `DEV`, `TEST1` or `PROD`. A customer can have each one once. |
   | **Name** | Your own name for it, or empty to use the same. It is also the name of the folder. |
   | **Type** | Follows from **Environment**: `prod` for `PROD` and `PRODFIX`, otherwise `non-prod`. For `prod`, [Save and Deploy are off](../user-guide/publishing.md#production) until you turn them on. |
   | **Platform** | **Standalone CPQ** with a user name and password, or **Fusion CPQ** with OAuth 2.0 and a client secret. |
   | **URL** | The address of the site, starting with `https://`. |
   | **User name** and **Password** | Your CPQ user. It needs the rights to read and change BML. |

4. Select **Save connection**.

Passwords go to the secure storage of your computer, never to a settings file. The band at the top of the page is blue for a test site and red for production.

**Next:** [Choose the commerce processes](choose-processes.md)

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
