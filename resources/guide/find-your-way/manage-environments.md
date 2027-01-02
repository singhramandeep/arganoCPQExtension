# Manage Customer Environments

Here you add customers and environments, and run the setup steps. Open it with **BML: Manage Customer Environments**, the gear in the title of the CPQ Explorer, or a click on the environment in the bottom bar.

![Manage Customer Environments](../images/environments.webp)

## The band at the top

It names the environment you are looking at. It is blue for a test site and red for production. Choose another environment in the list on the right, or add one.

## Connection

Environment, name, type, [mode](../user-guide/environments.md#mode), platform, address and user are shown as text. Select **Edit** to change them. The page never shows a password; it says whether one is stored on this computer.

It also shows the **REST version** of the site, which the extension finds by itself.

## Commerce processes

The processes that you ticked, with their document names. **Refresh list** reads them from CPQ again.

## Setup steps

![Setup steps](../images/setup-steps.webp)

The steps are in four groups: **Code**, **Attributes and Data**, **Analysis**, and **Users**. Each shows what it does, when it last ran and how long it took. The next step appears when the one before is done. A step says so when an older version saved its attributes without their IDs; run it again to add them. **Run All Steps** runs the ones you choose in order.

Changing the address, the type or the processes starts the steps again from Step 1. The files stay.

## Remove

The last section deletes an environment. [Delete an environment](../user-guide/environments.md#delete-an-environment) says what is lost.

New here? Start with [Add a customer and an environment](../getting-started/add-environment.md).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
