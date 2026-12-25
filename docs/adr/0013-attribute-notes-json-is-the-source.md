# The attribute notes JSON is the source, the Markdown files are created from it

Until 0.1.103 people typed **User Descriptions** straight into `common-variables.md` and `system-attributes.md`, and each run of Analyze Code read them back out of the table. The Attributes panel adds an order and a mark for **Wrong attributes**, which a Markdown table cannot hold safely: a typing mistake in a row silently loses that row's text.

User Descriptions, the order and the marks are now kept in `attribute-notes.json`: one in each `metadata/<process>/` folder and one in `metadata/` for the system attributes. The number of uses from the last Analyze Code is kept there too, because the Markdown files leave out Wrong attributes and would lose it. The Markdown files are created from it and from the data CPQ returned, so AI assistants keep reading the same files. Text typed into the Markdown files is overwritten; the first run takes over what was there, and the files say so at the top.

We considered keeping the Markdown as the source with extra columns, so that nothing changes for people who edit it by hand. We rejected it because two places to edit give two versions of the truth, and because a half-broken table cannot be told apart from a deleted description. A notes file that cannot be read is never overwritten.
