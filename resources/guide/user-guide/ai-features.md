# AI features of the extension

These features send one script to a model that you choose. They need a model in VS Code, such as Copilot or Claude, or Claude Code. [AI and your code](ai-and-your-code.md) says what is sent.

## Review Script

`Ctrl+Alt+R`, or **Review** in the bottom bar. The result is in the [Review tab](../find-your-way/script-review.md) of the Script panel. It has two parts:

1. The summary, the issues and what is good. They are saved at once.
2. When there are issues: a rewrite, why it is better, its size, and whether CPQ compiles it. This runs in the background. You can cancel it, and start it again later.

On a test site with a stored password, CPQ compiles the rewrite without saving it, and the model corrects errors.

**Apply rewrite** is off when the script changed since the review, or when the rewrite has errors. It never saves.

Without a model you can copy the request and use it in any chat. The last review of each script, for the newest 100 scripts, is in `metadata/script-reviews.json`.

## Regenerate Code

**BML > Regenerate Code** rewrites the script in a cleaner way, checks the syntax and shows the difference. It changes the editor only after you confirm, and does not save.

## Developer Document

**BML: Create Developer Document** [explains a script](../how-to/developer-document.md) part by part, with the libraries it calls. For a library, it opens in the **Document** tab of the Script panel. You can save it as a PDF.

## Library summaries

Step 1: Download Code writes a short summary of each library in `library-directory.md`. A model does it when you choose one; otherwise the text comes from the metadata.

After the next download, only these libraries can go to a model again:

- **Changed**: the code, name or description is different. Other changes in the metadata do not count.
- **Without an AI summary**: you sent nothing the last time, or the request failed.

The question says how many there are of each, and how many are unchanged and not sent. When there are both, you choose **Changed only** or **Changed and missing** first.

## Description of a new library

When you ticked it in [New Library](../how-to/create-library.md), a model writes the description before the first save or deploy. A failure never stops the save.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
