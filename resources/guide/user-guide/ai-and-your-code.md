# AI and your code

## When code leaves your computer

| Feature | What is sent | Setting |
| --- | --- | --- |
| Review Script, Regenerate Code, Developer Document, description of a library | This script, its metadata and BML guidance | `argano.bml.ai.scriptReview` |
| Developer Document, when you choose it | Also the code of the libraries that the script calls, or only their description, parameters and summary | `argano.bml.ai.scriptReview` |
| Library summaries, in Step 1, Step 8 and **Get Latest from CPQ** | Up to 6,000 characters of each library that changed or has no AI summary yet, with its description | `argano.bml.ai.librarySummaries` |
| Improve with AI and Generate with AI on the BML Search page | Name, description, call to action, keywords and texts to replace of the search, with the number and types of its results. No code or script names from the results. | `argano.bml.ai.callToAction` |
| Chat with an assistant | What the assistant reads. That is up to the assistant. | The settings of the assistant |

Nothing else sends code to a model. The access service of your administrator gets script names and numbers of lines, but never code; see [Access and activity](access-and-activity.md).

## Ask, always or never

These settings have three values:

- `ask`: each time you choose a model, or send nothing. This is the default.
- `always`: the model you chose last is used.
- `never`: nothing is sent.

Only your own settings count, so a folder that you open cannot turn them on.

## What assistants may not read

The extension tells every assistant not to read existing scripts for names or patterns, because they are customer code. It gives them the names in another way.

For Claude Code this is enforced: a hook blocks reading of scripts that you did not name, saved reviews, developer documents and stored versions. It also blocks the [CPQ users and groups](users-and-groups.md#where-the-data-is), even when you name their files. The setting [`argano.bml.ai.claudeBlockCustomerCode`](settings.md#ai) turns the hook off. For other assistants it is an instruction, which a model can fail to follow.

Files that you copy elsewhere, such as an exported zip, are not protected.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
