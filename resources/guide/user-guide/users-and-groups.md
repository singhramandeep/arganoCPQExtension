# Users and Groups

The CPQ users of an environment, its user groups, and what changed since the last time you fetched them. Run **BML: Show Users and Groups** and choose the environment. The data comes from [the last setup step](setup-steps.md); **Fetch Again** on the page runs it again.

## Lists

- **Users** and **Groups** each have numbers at the top. Select a number to set its filter. All filters work together.
- Select the name of a column to sort. In **Last login**, users who never logged in count as the longest ago.
- The table shows at most 200 rows. The filters look at all of them.
- **Not known** means that CPQ did not send the value. It is not the same as empty or "no".

Select a user or group to see its details. **Back to List** brings you back, with the same filters. **Show All Details** reads everything that CPQ has about that user. It is not stored.

## Change a user

Select **Edit User...** in the details of a user, or right-click the user in the CPQ Explorer. The extension shows each change before it sends it to CPQ. In the details of a group, **Add User...** and **Remove** change one user at a time.

**Create Similar User...**, beside it, creates a user with the type, groups, access permissions and formats of this one. Fill in the login, the names, the email and a password. Administrator rights are not copied. The password stays on the page until you close it, and is stored nowhere.

A **Read-only** environment refuses this. On production, turn on [`argano.bml.users.allowProduction`](settings.md#save-and-deploy) first.

## Changes

When a fetch finds changes, the page opens with the **Changes** tab: what changed, with the old and the new value. The last 10 fetches with changes are kept, for 90 days.

## References in BML

- **Used**: the script also reads the groups or the login of the user, or has the full email.
- **Possible**: the script only has the name.
- **No reference found**: a name that a script builds while it runs cannot be found.

## Delete

**Delete Users and Groups Data...** at the bottom of the page deletes this data from your computer, without the Recycle Bin. Nothing changes on CPQ.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
