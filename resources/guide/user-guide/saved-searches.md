# Saved searches

Save a BML search to run it again later, and make a document of its results for the people who change the code.

![A saved search on the BML Search page](../images/saved-searches.webp)

## Save a search

On the [BML Search page](../find-your-way/bml-search.md), run a search, open **Save this search** above the results and select **Save**. You are asked for a name if you gave none. **Save As...** makes a second search from the one that is open. **Not saved** or **Unsaved changes** tells you when something is not stored yet.

A saved search holds what you entered: the name, the description, the call to action, the keywords, the options, the filters, the order of the table and the texts to replace. It holds no code and no results.

Tick **Also remember which results I selected** to keep the ticks too. The extension then remembers the CPQ paths of the results. Scripts that are found for the first time are ticked and marked **New**.

## Open it again

Choose it in the list at the top of the page, or click it under **BML Search > Saved Searches** in the CPQ Explorer. It runs at once, so you always see what CPQ has now.

A saved search belongs to a customer and works in all its environments. A filter that does not exist in an environment, such as a process that only DEV has, is not used there. The page names it, and it stays in the saved search.

Right-click a saved search for **Open Saved Search**, **Rename...**, **Duplicate**, **Export...** and **Delete Saved Search**. Deleting a customer also deletes its saved searches.

## Share a search

**Export...**, beside **Save**, writes one search to a JSON file. The file has no code, no password and no address. Your own texts and filters are in it, and they can name a process or a product, so read them before you share the file. If the search remembers your selection, you are asked whether the file may have it, because it holds the names of scripts.

To read such a file, select **Import...** at the top of the page, or right-click **Saved Searches** and choose **Import Saved Search...**. If the customer already has a search with that name, you can replace it, keep both, or skip.

## Call to action

![The call to action and the texts to replace](../images/call-to-action.webp)

Open **Create document** above the results. It is there when a saved search is open. Write under **Call to action** what the reader of the document must do. Two buttons can help:

- **Improve with AI** rewrites your text.
- **Generate with AI** writes a first version from the name, the description and the keywords.

Compare the suggestion with your text, then select **Use This** or **Keep Mine**. The model gets what you typed, and the number and types of the results. It gets no code or script names from the results. [AI and your code](ai-and-your-code.md) says what it does get.

Under **Replace** and **With** you can give up to 10 texts to replace, such as `/cpq/` with `/cpq/rest/`. They are only used in the document. No script changes.

## Create a document

1. Open the saved search and tick the scripts that must change.
2. Open **Create document**, select **Create Document...** and choose Markdown, PDF or both.
3. Choose where to save it.

The document has:

- your description, call to action and texts to replace
- the search in words, and a table of the scripts
- for each script a **Done** box, its location, its path on CPQ, its dates, and each line that was found, with two lines around it
- with texts to replace, each line as it is **Now** and as **Suggested**

Good to know:

- **Location** is experimental. The extension works it out from the path on CPQ, for example `Commerce > Transaction > Library function` or `Pumps (pumps) > Product Family > Constraint Rule`, so check it before you rely on it.
- **Check by hand** marks a line that already has the new text, so that nobody replaces it twice.
- The code is the version on the CPQ server. A script that differs on your computer is marked.
- Only ticked scripts that the filters show are in the document, 200 at most.
- If the results are older than 15 minutes, you are asked whether to search again first.
- A PDF cannot show every character. You are told before it is made, and Markdown shows them all.

**The document holds customer code.** Save it outside your workspace and be careful where you share it: the protection against reading by AI assistants does not cover it.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
