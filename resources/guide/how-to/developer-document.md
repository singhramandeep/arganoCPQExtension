# Explain a script to a colleague

A developer document explains a script part by part, for someone who takes it over.

1. Right-click the script in the CPQ Explorer and choose **Create Developer Document**, or select it in the **Document** tab of the [Script panel](../find-your-way/metadata-panel.md#document).
2. When the script calls libraries, choose what the document says about them.
3. Choose a model.

The document has an overview, a table of the attributes, data tables and calls, every part of the code with a few points of explanation, and what to watch out for.

The extension puts the code in itself, so it is complete and unchanged. The model wrote the explanations: check them before you share the document.

## Libraries that the script calls

A script that calls Util or Commerce libraries asks each time:

| Choice | The part **Libraries used** | What the model gets |
| --- | --- | --- |
| **Explain the libraries, and send their code to AI** | What each library does, its parameters, what it returns and how this script uses it | Also the code of these libraries. The question names them and the extra tokens. |
| **Explain the libraries without sending their code** | The same, but less certain | Also their description, parameters and saved summary |
| **Leave the libraries out** | None. Only the names are in the table at the top. | Only this script |

Libraries that those libraries call are only named. A library that is not on your computer is not explained.

## The document of a library

The document of a Util or Commerce library also has **How to use it**: up to five real calls from your scripts, with the lines around them and a link to each script. The extension copies them itself, and they do not go to the model.

When no script calls the library, the model writes one example instead, marked **Example, not from your code**.

## Read it again

The document is in the **Document** tab of the Script panel, with its date. All documents of an environment are also in **Developer Documents** in the CPQ Explorer: click one, or right-click it and choose **Open Developer Document**, to read it beside its script. When you are looking at something else, a message with **Show** tells you that it is ready.

- **Open in VS Code Tab** opens the file, to change it. **Open Preview** shows it as a page.
- **Create Again** makes a new one, for example after the script changed. You are asked before the old one is replaced.

## Save it as a PDF

Select **Save as PDF** in the **Document** tab, or the PDF button of the document under **Developer Documents** in the CPQ Explorer. You can also right-click the script or the `.md` file and choose **Save Developer Document as PDF**, or use the button at the top right when the `.md` file is open. You choose where the file goes. It is made from the document as it is now, without a model, so it also has the changes you made in it.

A PDF cannot show every character. You are asked first when some would become a question mark.

## Where it is

It is saved in `bml-developer-docs` of the environment. It holds customer code, so leave the folder out of Git when the code must not be there.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
