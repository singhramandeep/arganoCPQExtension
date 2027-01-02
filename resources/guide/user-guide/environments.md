# Customers and environments

You add and change them in **BML: Manage Customer Environments**. [Add a customer and an environment](../getting-started/add-environment.md) shows how to start.

## Connection

| Field | Details |
| --- | --- |
| **Environment** | One of a fixed list: `DEV`, `SIT`, `TEST`, `UAT`, `QA`, `STAGE`, `TRAIN` and `PRODFIX`, each also with 1, 2 or 3, and `PROD`. See [Environment and name](#environment-and-name). |
| **Name** | Free text. It is the name of the folder and cannot be changed later. |
| **Type** | `non-prod` or `prod`. It follows from **Environment**: `PROD` and every `PRODFIX` are production. Production has a red band and badge, and [Save and Deploy are blocked](publishing.md#production) by default. |
| **Mode** | **Read and write**, or **Read-only** to protect the site from changes by this extension. See [Mode](#mode). |
| **Platform** | **Standalone CPQ** signs in with user name and password. **Fusion CPQ** gets a token with OAuth 2.0 client credentials, and its addresses start with `/cpq/rest`. |
| **URL** | Must be `https`. Plain `http` is accepted only for `localhost`. |
| **REST version** | Found by the extension when it loads the commerce processes: `v19` first, then `v18` to `v14`, then `v20` to `v24`. **Refresh list** tests it again. |

Changing the address, the type or the processes starts the setup steps again from Step 1. Downloaded files stay. Changing only the password keeps the finished steps.

## Environment and name

When the name says something else than the environment, you see both: an environment with the name `DEV-FIX` that is `DEV` is shown as `DEV-FIX (DEV)`. When they are the same, also in other capitals, you see only `DEV`.

- A customer can have each environment once. One that is in use is grey in the list and shows which one uses it.
- An environment that you added before 0.1.128 keeps working. When its name is not in the list, the page says **Not chosen**: select **Edit** and choose one. The connection cannot be saved without it.
- You can choose another one later. The name, the folder and the password stay the same.
- When your choice changes the type, the page says so before you save. The setup steps then start again.

## Mode

**Read-only** stops everything in this extension that changes the CPQ site: Save, Deploy, commerce operations, changing CPQ users, and cancelling or deleting tasks. Downloading, fetching and validating still work, and so does editing files on your computer. The word **Read-only** stands beside the environment wherever you see it.

- A new production environment starts as **Read-only**, a new test environment as **Read and write**. Environments that you had before stay **Read and write**.
- Changing **Read-only** to **Read and write** asks you first.
- Production also needs its [own setting](publishing.md#production). The mode does not replace it.
- Versions up to 0.1.128 do not know the mode: they allow changes, and remove the mode when they save the settings.

Your administrator can restrict your access too. [Access and activity](access-and-activity.md) explains that.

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

When you delete an environment or a customer, you choose what happens to the files:

| Button | What it does |
| --- | --- |
| **Delete Everything** | Moves the folder to the Recycle Bin |
| **Delete, but Keep the Files** | Leaves the folder as it is, with the CPQ users when they are stored there |
| **Delete, but Keep the Files without Users and Groups** | Leaves the folder, but deletes the [CPQ users and groups](users-and-groups.md#where-the-data-is) in it, without the Recycle Bin. You see it only when they are stored. |

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
