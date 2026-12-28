# Metadata panel

The metadata of a library tells CPQ its parameters, return type, and which attributes and libraries it uses. It is in a `-meta.json` file beside the script. This panel shows it as a form.

![Metadata panel beside a script](../images/metadata-panel.webp)

## When it opens

- Always when you click a library in the CPQ Explorer.
- When you go to a library in another way, unless you turned off [`argano.bml.showMetadataBeside`](../user-guide/settings.md).
- With **Metadata** in the bottom bar, or **BML: Open Metadata Panel**.

It follows the script you are working in. When you close it, it stays closed until you open a script from the CPQ Explorer or ask for it.

## Links at the top

- **Open on CPQ Server** opens the page of the library in your browser. **Copy link** copies the address.
- **Get Latest from CPQ** gets the version that CPQ has, for a Util library.
- **Revert to Last Fetched** appears when you changed the script.

## The form

Every change is saved at once.

- **Name, description and return type.** The return type follows the code when that is certain.
- **Parameters** with their types.
- **Header, line and system attributes, and libraries.** Choose one from the list or type a name. One marked **used in code** cannot be removed.

A script without metadata shows **Generate metadata file** instead.

## Scripts of All Code

For a script of [All Code](../user-guide/all-code.md), the panel shows its process or product, its type and its path in CPQ, with buttons to copy or edit it.

![Details of a script of All Code](../images/script-details.webp)
