# Explain a script to a colleague

A developer document explains a script part by part, for someone who takes it over.

1. Right-click the script in the CPQ Explorer and choose **Create Developer Document**, or select it in the **Document** tab of the [Script panel](../find-your-way/metadata-panel.md#document).
2. Choose a model.

The document has an overview, a table of the attributes, data tables and calls, every part of the code with a few points of explanation, and what to watch out for.

The extension puts the code in itself, so it is complete and unchanged. The model wrote the explanations: check them before you share the document.

## Read it again

For a library, the document is in the **Document** tab, with its date. When you are looking at something else, a message with **Show** tells you that it is ready.

- **Open in VS Code Tab** opens the file, to change it. **Open Preview** shows it as a page.
- **Create Again** makes a new one, for example after the script changed. You are asked before the old one is replaced.

For a script of All Code or the Open Workspace, the document opens as a preview.

## Where it is

It is saved in `bml-developer-docs` of the environment. It holds customer code, so leave the folder out of Git when the code must not be there.
