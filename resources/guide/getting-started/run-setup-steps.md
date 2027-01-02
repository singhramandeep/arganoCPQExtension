# Run the setup steps

The setup steps bring the code and the names of your site to your computer. Until you run them, the extension cannot suggest attributes or check names.

![Setup steps in Manage Customer Environments](../images/setup-steps.webp)

## Run All Steps

1. In **BML: Manage Customer Environments**, select **Run All Steps**.
2. Leave the steps ticked that you want. The optional ones can wait.
3. Answer the questions. They come before the first step. Only the question about [AI summaries](../user-guide/ai-and-your-code.md) can come later, and the run waits for your answer.

The steps run one after the other. The page and a notification show which step is running and for how long. A step that finishes gets a tick.

## What each step brings

| Step | What you get |
| --- | --- |
| **1. Download Code** | Your Util and Commerce libraries as files |
| **2. Get All Code** (optional) | Every script of the site, also of rules and configuration, to read and search |
| **3. Fetch System Attributes** | The attributes that CPQ itself provides |
| **4. Fetch Commerce Attributes** | The header and line attributes of your processes |
| **5. Fetch Commerce Attribute Details** | The options of menu attributes |
| **6. Get Configuration Attributes** (optional) | The attributes of your product families, lines and models |
| **7. Fetch Data Tables** | The names of tables and columns, with keys and indexes |
| **8. Analyze Code** | How often your scripts use each attribute, library and table, so that the most used come first |
| **9. Get Users and Groups** (optional) | The CPQ users and user groups, to search them and to see which ones your code names |

You can also run one step with its own button. [Setup steps](../user-guide/setup-steps.md) explains each one in detail.

## When to run them again

- After every [update](upgrade.md) of the extension.
- When somebody added attributes or data tables in CPQ: steps 3 to 7.
- When others changed code in CPQ: step 1. It never replaces your changes without asking.

**Next:** [Open your first script](open-a-script.md)

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
