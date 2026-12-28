# Customers and environments

You add and change them in **BML: Manage Customer Environments**. [Add a customer and an environment](../getting-started/add-environment.md) shows how to start.

## Connection

| Field | Details |
| --- | --- |
| **Type** | `non-prod` or `prod`. Production has a red band and badge, and [Save and Deploy are blocked](publishing.md#production) by default. |
| **Platform** | **Standalone CPQ** signs in with user name and password. **Fusion CPQ** gets a token with OAuth 2.0 client credentials, and its addresses start with `/cpq/rest`. |
| **URL** | Must be `https`. Plain `http` is accepted only for `localhost`. |
| **REST version** | Found by the extension when it loads the commerce processes: `v19` first, then `v18` to `v14`, then `v20` to `v24`. **Refresh list** tests it again. |

Changing the address or the processes starts the setup steps again from Step 1. Downloaded files stay. Changing only the password keeps the finished steps.

## Passwords

Passwords and client secrets are in the secure storage of the operating system. They are never in `settings.json` or in your folder, and Settings Sync does not copy them. To change one, select **Edit** beside **Connection**. An empty field keeps the password you have.

## Commerce processes

Only ticked processes are used: for the download, suggestions, checks, counts, and to validate, save and deploy. CPQ always sends the code of every process, but only the ticked ones are saved. An environment whose processes were never saved uses all of them.

If folders of other processes are on disk, the download names them and asks before it deletes them. A script opened from such a folder shows one warning and gets no suggestions or checks.

## Create workspace folder

**Create workspace folder** makes the folder of an environment before you download anything, for example to put files there yourself.

## Delete an environment

Right-click it in the CPQ Explorer, or use the last section of the page.

| Command | Settings and password | Files |
| --- | --- | --- |
| **Delete Environment Folder** | Stay | To the Recycle Bin |
| **Delete Environment** | Deleted, and cannot be restored | To the Recycle Bin, or you keep them |
| **Delete Customer** | Deleted for all its environments | The same |

Each one first says how many scripts are not deployed. Nothing changes on the CPQ server.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
