# Users and Groups

The CPQ users of an environment, its user groups and their access, what changed since the last fetch, and which of them your BML code names. You can also change a user and create one.

Get the data with [Step 9](setup-steps.md#step-9-get-users-and-groups-optional). Then click **Users** or **User Groups** under the environment in the CPQ Explorer, or run **BML: Show Users and Groups**. **Fetch Again** on the page runs the step again.

You see only the users that your own CPQ login may see.

![Users tab of the Users and Groups page](../images/users-and-groups.webp)

## Search users and groups

- Each number at the top counts everybody, not only the filtered rows. Select it to set its filter and clear the others.
- All filters work together. The rarer filters of the users are behind **More filters**. One that is set always stays in sight, and the line beside **Clear Filters** names every filter that is set. **Clear Filters** shows everybody again.
- Select the name of a column to sort. In **Last login**, users who never logged in count as the longest ago.
- The table shows at most 200 rows. The filters look at all of them.
- When you fetched several companies, the company stands beside each user and group.

| Word | What it means |
| --- | --- |
| **Not known** | CPQ did not send the value. It is not the same as empty, "no" or "never". |
| **Several emails** | The email field of this user holds more than one address |
| **Same email** | Another user has the same address. This filter also lists who shares which one. |
| **at least 5** | CPQ did not say of every user which groups they have, so the group can have more users |

Select a name to see the details. In the details every group and every user is a link, which also selects its row in the CPQ Explorer. **Back to List** keeps your filters.

**Show All Details** asks CPQ for everything about one user, also phone and address. It is not stored, and is gone when the page closes.

## Who is not active

Two buttons above the users set filters:

- **Inactive users** cannot log in. Each row has **Activate User...**.
- **Not active lately** are active users who did not log in for more than 90 days, or never, the longest ago first. Users whose last login is not known are left out.

Select the button again to see everybody.

## Access of a group

The details of a group show which parts of the CPQ administration it may use, as **On**, **Partly** or **Off**. They are read from CPQ when you open the group the first time, and then kept with their date. **Refresh** reads them again.

**Load Access of All Groups**, above the list, reads them for every group. You can cancel it; what was read stays. The filter **Access segment** finds only groups whose access is loaded.

![Details of a user group with its access](../images/user-group.webp)

## Changes

When a fetch finds changes, the page opens on the tab **Changes**, with the old and the new value of each. The first fetch has nothing to compare with.

- **Last login** and **Date modified** do not count as a change.
- Only companies that are in both fetches are compared.
- A user with a new login shows as one user removed and one added.
- A warning shows when the two fetches used different CPQ logins, because each login can see other users.
- When the access of a group is read again and is different, that is listed here too.
- Your own changes from this page are not listed.

The last 10 lists with changes are kept, for 90 days. Choose an older one under **Fetch**.

![Changes between two fetches](../images/user-changes.webp)

## References in BML

The details of a user or group list the scripts that name it. Click one to open it at the line. The path starts at the folder of the environment; point at it to see the full path. Your downloaded scripts, All Code and the Open Workspace are searched, without the processes that you did not tick.

| Result | For a group | For a user |
| --- | --- | --- |
| **Used** | Its variable name, in a script that also reads `_system_user_groups` | The login, in a script that also reads `_system_user_login`, or the full email in any script |
| **Possible** | Its variable name in another script | The login in another script |
| **No reference found** | Nothing was found | Nothing was found |

**No reference found does not mean "not used".** A name that a script builds while it runs cannot be found. The name must be a whole text between quotes, or a whole part of a list such as `"sales,service"`. Comments do not count.

A note on the page says when something was not searched, for example because you have no All Code. The setting [`argano.bml.globalWorkspace.countInAnalysis`](settings.md#global-bml-workspace) can leave All Code and the Open Workspace out.

## Export

**Export...** saves the users or groups that the filters leave, also those beyond the 200 rows, or the list of changes you look at. Choose Excel or CSV, and where to save it. The file holds personal data, so be careful who gets it.

A value that a spreadsheet could run as a formula gets an apostrophe (`'`) in front.

## Change a user

The actions are in the details of a user, and in the menu of a right-click on the user in the CPQ Explorer. They work on one user at a time.

- A [Read-only](environments.md#mode) environment refuses all of them.
- On production, turn on [`argano.bml.users.allowProduction`](settings.md#save-and-deploy) first.
- Your administrator can [refuse them](access-and-activity.md) too, and CPQ decides what your login may change.

Before something is sent, a question shows the user, the environment and each change. It is sent once. When CPQ does not answer, the page says that CPQ may have done it all the same, and reads the user again.

The extension never takes the user admin right from the user that it signs in with, gives that user a new password, or inactivates it, because it would lock itself out. When it cannot tell whether it is that user, the question warns you.

### Edit a user

**Edit User...** reads the user from CPQ and opens a page. **Save to CPQ...** sends only what you changed.

![Edit User page](../images/edit-user.webp)

- **Type**, **Language** and the other lists offer only values that users of this site already have. CPQ may offer more; choose those in CPQ.
- **Not known** in a list or a field means that CPQ did not send the value. It is sent only when you choose or type another one.
- **Access permissions** can be changed only when CPQ sent the whole list, because CPQ takes away each permission that is not sent. Otherwise the page says why they cannot be changed.
- **Administrator rights** have a section of their own. The question names each one that you turn on.
- When somebody else changed the same field on CPQ meanwhile, nothing is sent. The page shows both values. Save again to send yours, or select **Use CPQ's**.
- The login cannot be changed.

### Change groups

Add or remove groups on the edit page, or at once with **Add Group...** and **Remove** in the details of a user, and **Add User...** and **Remove** in the details of a group.

A group that is read-only on CPQ cannot be chosen. Each group is sent on its own: when one fails, the earlier ones stay changed, and the page says which. Groups themselves cannot be created or changed here.

When two companies have a user with the same login, the groups of these users cannot be changed here, because a group names its users by login only. Change them in CPQ. The extension knows only the companies that you fetched.

### Create a similar user

**Create Similar User...** opens a page for a new user like this one.

![Create Similar User page](../images/create-user.webp)

1. Fill in the login, first name, last name and email.
2. Look at what was copied: company, type, groups, access permissions, job title, language, currency, time zone, formats, units, and whether SSO is on. You can change all of it.
3. Tick the administrator rights that the new user must have. The page shows those of the other user, but ticks none.
4. Choose a [password](#passwords) and select **Create User...**.

Phone and external SSO ID start empty. The new user is active, also when the other one is not. A login that exists on CPQ is refused.

The new user cannot get two groups with the same variable name, or a group whose company is not known, because CPQ gets only the variable name. The page says which group to remove.

### Passwords

For a new user, and with **Reset Password...**, you type a password twice or select **Generate**. A generated one has four English words, a number and dashes, so that it is easy to remember. Select **Generate** again until you like one.

- CPQ decides which passwords it accepts. When it refuses one, the page shows why.
- **Let CPQ email the password to the user** is ticked at first.
- **Show** and **Copy** work until you close the page. Then the password is gone: the extension does not store it or write it to the log.
- A new password does not activate an inactive user.

### Inactivate and activate

**Inactivate User...** stops a person from logging in. Groups, access permissions and rights stay as they are. The question shows the last login, and in how many scripts BML names the user. **Activate User...** lets the person log in again.

CPQ has no way to delete a user.

## Where the data is

This is personal data. It is stored on your computer, in the folder `users-and-groups` of the environment, without phone numbers and addresses. The folder has its own `.gitignore`, so Git leaves it out.

**Production** stays in memory until you close VS Code, and then you fetch it again. To keep it, tick **Keep production users on this computer** in Step 9. Without the tick, files from before are deleted. That also happens when you change an environment to production.

AI tools of the extension do not get this data, and [Claude Code is blocked](ai-and-your-code.md#what-assistants-may-not-read) from reading it; other AI assistants in VS Code can still open the files, and a cloud backup of your folder, such as OneDrive, copies them.

**Delete Users and Groups Data...**, at the bottom of the page and in the menu of **Users** and **User Groups**, deletes the users, groups, access and changes from your computer, without the Recycle Bin. Nothing changes on CPQ. [Delete an environment](environments.md#delete-an-environment) says what happens to them there.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
