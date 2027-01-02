# Setup steps in detail

The steps are in **BML: Manage Customer Environments**. The page and the command of a step can have different names: **Download Environment Code** starts Step 1 and **Fetch Data Tables Metadata** starts Step 7. [Run the setup steps](../getting-started/run-setup-steps.md) shows how to run them. One step runs at a time.

## Step 1: Download Code

Gets the Util and Commerce libraries, as `.bml` files with their metadata. It makes a list of all libraries for you and for AI assistants, `metadata/library-directory.md`. When libraries need a new summary there, you are asked which AI model may read them, or you use fixed summaries that send nothing.

Scripts you changed are [never replaced without your decision](conflicts-and-versions.md). A download never starts a validation.

## Step 2: Get All Code (optional)

Gets every script of the site through CPQ's global search: also rules, actions and configuration, and processes that you did not tick. No other step waits for it. When you run it again, it replaces the whole folder. It asks first, but not in **Run All Steps**, where you ticked it yourself. See [All Code](all-code.md).

## Step 3: Fetch System Attributes

Gets the attributes that CPQ itself provides, such as `_system_user_login`. Steps 4, 5 and 8 need it, because it decides which list of the metadata an attribute belongs to.

## Step 4: Fetch Commerce Attributes

Gets the header and line attributes of the ticked processes: label, description, type, default, required and date modified. It replaces the earlier list with its menu options, so run Step 5 after it.

## Step 5: Fetch Commerce Attribute Details

Adds the options of the menu attributes. They show in the hover box.

## Step 6: Get Configuration Attributes (optional)

Asks for the product families, then gets the attributes and array sets of each family, its product lines and its models. Your choice is remembered. See [Configuration attributes](configuration-attributes.md).

## Step 7: Fetch Data Tables

Gets the names of the tables and columns, the keys and indexes, and the number of records. It never reads the records. When one table cannot be counted, the earlier number stays.

## Step 8: Analyze Code

Reads the scripts on your computer. It does not call CPQ. It counts how often each attribute, library and data table is used, so that:

- the most used attributes come first in suggestions;
- a hover box can say which scripts use something;
- the [Data Tables Report](data-tables.md) knows which indexes are missing or unused.

## Step 9: Get Users and Groups (optional)

Gets the users of the companies you choose, all user groups of the site, and who is in them. Nothing in CPQ changes, and no other step needs it. [Users and Groups](users-and-groups.md) says what you can do with them.

1. The first time in an environment, a message says what is stored and where. This is [personal data](users-and-groups.md#where-the-data-is).
2. For production you choose whether to **Keep production users on this computer**. You are asked each time.
3. Choose the companies to include. Your own site is ticked, and your choice is remembered. You are not asked when the site has only one company. When your login may not see the companies, type their login names with commas between them.

Each run replaces the users and groups, and [shows what changed](users-and-groups.md#changes). When CPQ refuses it, your login may not read users or groups: ask the administrator of the site.

## Run All Steps

Runs the steps you tick in order. The questions come first, with your last answers filled in. Step 9 is not ticked the first time, and uses the companies of its last run without asking. Only the question about AI summaries comes during Steps 1 and 8, when `argano.bml.ai.librarySummaries` is `ask`. It always asks again before it deletes folders, and it never replaces changes that are not on CPQ. When a required step fails, the steps after it do not run.

## Progress and errors

The page and a notification count the seconds. Every request to CPQ is in **View > Output > Oracle CPQ BML Workbench**, with its answer and duration. A step without an answer stops after 60 seconds for lists and 10 minutes for downloads.

## Cancel a step

A step first gets everything from CPQ and then saves it. So when you select **Cancel**, or when CPQ gives an error, no files were changed, and the message says so. Two steps keep what is finished:

- **Step 5** saves each commerce process when it is complete. The message names the processes that were saved.
- **Step 7** counts the records last. **Cancel** during the count keeps the new tables, with their earlier counts.

In the other steps there is no **Cancel** any more once the files are being saved. If saving fails, for example because the disk is full, the message asks you to run the step again. In **Step 1**, the scripts that could be written are saved.

When a step has saved its files, the CPQ Explorer and the open pages show the new data.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
