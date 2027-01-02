# Oracle CPQ BML Workbench

The shared vocabulary of the Oracle CPQ BML Workbench extension: how BML scripts, libraries, environments and the CPQ server relate.

## Scripts and libraries

**BML**:
BigMachines Language, the scripting language of Oracle CPQ.

**Script**:
A folder `<varName>/` holding `<varName>.bml` and `<varName>-meta.json`.

**Util library**:
A **Script** called as `util.<variableName>(args)`. It sees only its parameters and the `_system_*` **System attributes**. It lives in the `developerTools/bmlLibrary/` folder.
_Avoid_: BML utility

**Commerce library**:
A **Script** called as `commerce.<variableName>(args)`, belonging to one commerce process at transaction level. It reads quote attributes directly by name.
_Avoid_: Commerce utility

**Loose script**:
A `.bml` file outside any **Util library** or **Commerce library** folder. It is not a **Script** until it is moved into one.
_Avoid_: scratch file

**All Code**:
Every BML script of one **Environment** as CPQ's global search returns it, including scripts of rules and configuration, arranged by the location CPQ gives. It covers all **Commerce processes**, also those that are not a **Selected process**. An entry has code and a location but no **Meta file**, so it is not a **Script**.
_Avoid_: full download, all scripts

**Script type**:
What a script of the **CPQ server** is for, as CPQ names it in the script's location, for example "Constraint Rule Action". It decides what the script may read and what it must return. A type that the extension does not know is an unknown type.
_Avoid_: category, kind

**Rule group**:
The rules that belong together because they do the same job, for example "Constraint Rule". It holds one or more **Script types**.
_Avoid_: category, type folder

**Rule name**:
The name that a person gave a rule, for example "Set Voltage". Scripts with the same Rule name, **Rule group** and process or product belong to one rule, because the **CPQ server** sends no other sign of it. For a configuration rule CPQ writes the name behind the group, as in "Recommendation Rule (Set Voltage)", which is the full name.
_Avoid_: short name, label

**Product level**:
Where a configuration attribute or rule belongs: All Products, a product family, a product line or a model. A script may use the attributes of its own level and of every level above it, never those below it or of another product beside it.
_Avoid_: product, segment

**Global BML Workspace**:
The place where a user looks at the code of a whole **Environment**, across all **Commerce processes** and the configuration. It holds **All Code**, **BML Search** and the **Open Workspace**. Nothing in it changes code on the **CPQ server**.
_Avoid_: BML Workbench (part of the name of the extension)

**Open Workspace**:
The scripts of the **Global BML Workspace** that a user edits: copies of **All Code** scripts, and new scripts that are not in CPQ yet. It is part of the **Global BML Workspace**. Nothing here is validated, saved or deployed; the user pastes it into CPQ.
_Avoid_: Workbench, workbench folder

**Names from CPQ**:
The names that the CPQ version of a script uses and that are in none of its attribute lists. They count as known in its copy in the **Open Workspace**.
_Avoid_: unknown attributes, unverified names

**BML Search**:
A search by the user for one or more keywords in every BML script of one **Environment**. The **CPQ server** finds the scripts with a keyword; the extension then applies the other conditions. Its results are not part of **All Code**.

**Occurrence**:
One place in a script where a keyword of a **BML Search** is found.
_Avoid_: hit, result (a result is a script)

**Saved search**:
What a user entered for a **BML Search**, kept under a name for a **Customer**. It holds no results, and runs again each time it is opened.
_Avoid_: search history, saved filter

**Call to action**:
What the readers of a **Change request** must do, in the words of the user.

**Change request**:
A document made from the selected results of a **BML Search**, for the people who change the code. It changes no script.
_Avoid_: report, export

**Meta file**:
The `-meta.json` file that is the source of truth for a **Script**'s name, variable name, description, library functions, return type, parameters and attribute lists. The generated header in the `.bml` can be wrong, so the meta file wins. The return type follows the code when the code makes it certain.

**Script status**:
How far a **Script**'s current code and **Meta file** have got: not validated, validated, saved to CPQ or deployed. It comes from what this computer downloaded and sent, not from asking the **CPQ server**.
_Avoid_: dirty, clean

**New script**:
A **Script** created locally that hasn't been deployed or downloaded yet.

**Modified script**:
A **Script** that exists on the **CPQ server** and whose local copy has changed since it was last downloaded or deployed.

**Fetched version**:
A **Script** and its **Meta file** exactly as the **CPQ server** last sent them to this computer. The user never edits it; it is what a **Modified script** is compared with and reverted to.
_Avoid_: baseline, original, last download

**Sent version**:
The script and Meta file of the last Save or Deploy, kept until CPQ's answer is certain. Found on CPQ later, it is the user's own version and not a change of somebody else.

**CPQ's earlier version**:
What CPQ had just before a Save or Deploy from this computer replaced it.
_Avoid_: backup (that is the user's version)

**Conflict**:
A **Script** that both the user and somebody on the **CPQ server** changed since its **Fetched version**. Only the user can decide what it becomes.
_Avoid_: clash, overwrite

**Script panel**:
The panel beside a **Script**'s `.bml` with everything the user can see and do for that script, in tabs. **Metadata**, the form of the **Meta file**, is one of them. Opening a script from the Argano CPQ Explorer always shows the panel. Other ways of activating the `.bml` (File Explorer, tabs, Go to Definition, New Library, and so on) show it only when the user allows follow. The panel follows whichever script is active, and closes when that script's `.bml` tab closes.
_Avoid_: Metadata panel (the name before 0.1.122), meta tab, sidecar

**Stored version**:
An older text of a **Script** that is kept on this computer for a limited time: the **Fetched version**, the user's own text that something replaced, or what the **CPQ server** had before a Save or Deploy.
_Avoid_: history, backup file

**String builder**:
A BML value created with `stringbuilder()`, grown with `sbappend()`, and turned into a String with `sbtostring()`. Prefer it over repeated `+` when building strings.
_Avoid_: string concat helper, StringBuilder (Java)

## Commerce attributes

**Header attribute**:
A commerce attribute of the transaction (quote header). It is read by its bare name.
_Avoid_: main doc variable, header variable

**Line attribute**:
A commerce attribute of a transaction line. It is read as `<loopVar>.<name>`.
_Avoid_: sub doc variable, line variable

**System attribute**:
An attribute that the **CPQ server** returns in its system attributes list, such as the current user's name, or any attribute whose name starts with `_system_`. It belongs to neither the header nor the line, and is read by its bare name.
_Avoid_: system variable

**BML name**:
The name that code and the **Meta file** use for an attribute. For a **Header attribute** whose own name starts with `_`, it is that name with the main document's variable name in front: `_shipTo_t_city` is `_transaction_shipTo_t_city`.
_Avoid_: prefixed name

**User Description**:
What the team writes about an attribute in its own words. It stands beside the description from the **CPQ server** and is never overwritten by a fetch.
_Avoid_: custom description, comment

**Wrong attribute**:
An attribute that exists on the **CPQ server** but that the team marked as one not to use. It is no longer suggested to people or AI assistants, and a **Script** that uses it gets a warning.
_Avoid_: invalid attribute, disabled attribute

**Attributes panel**:
The page where the team writes **User Descriptions**, orders the attributes and marks **Wrong attributes** for one **Environment**. It shows one list per **Selected process**, never combined, and one for the **System attributes**.
_Avoid_: attribute editor

**Common attribute**:
A header or line attribute that most commerce processes have, such as net price or extended list price. Its exact variable name is set per **Environment**, not fixed by CPQ.

**Return string**:
The pipe-delimited string returned by a Commerce script to set attribute values: `1~<attr>~<value>|` sets a **Header attribute** (main doc `1`), and `<docNum>~<attr>~<value>|` (for example `l._document_number` or `2`, `3`, `4`) sets a **Line attribute**. If the same attribute is set more than once in the same flow, only the last occurrence takes effect.
_Avoid_: concat string, commerce output string

## Environments and data

**Customer**:
A client of Argano. Has any number of **Environments**, also none.

**Customer notes**:
Short background about one **Customer**, written by developers for each other and for AI assistants, such as which product model is used for what, or that approvals are not in use. There is one text per **Customer** and none per **Environment**.
_Avoid_: knowledge file, environment notes, attribute notes

**Environment**:
A CPQ site of a **Customer**, with a name, an **Environment tag**, a type (`non-prod` or `prod`), a platform (**Standalone CPQ** or **Fusion CPQ**), a URL and credentials (username/password for Standalone, or OAuth 2.0 client credentials for Fusion). Secrets are stored in OS secure storage, never in settings.

**Environment tag**:
Which environment an **Environment** is, from a fixed list such as DEV, TEST1 or PROD. A **Customer** has each tag once, and the tag decides the type. The name of the **Environment** is free text and can say something else, as in DEV-FIX (DEV).
_Avoid_: environment name, label

**Commerce process**:
A quoting flow defined on a CPQ site, such as `oraclecpqo`, with one main document (the transaction) and a sub-document (the transaction line). An **Environment** uses one or more, and one of them is its default.
_Avoid_: commerce, process definition

**CPQ name**:
The name that CPQ shows people for a **Commerce process**, a product family, line or model, or a **Script**, for example "Oracle Quote to Order". Two things can have the same CPQ name, so it never identifies one alone.
_Avoid_: description, label, display name

**Variable name**:
The name that CPQ and BML use to identify a **Commerce process**, a product family, line or model, or a **Script**, for example `oraclecpqo`. It is unique among things of the same kind in the same place.
_Avoid_: id, internal name

**Selected process**:
A **Commerce process** that the user chose for an **Environment**. Only selected processes have their code and metadata used. An **Environment** whose processes were never saved uses all of them.
_Avoid_: active process, configured process

**Setup step**:
One of the numbered actions that bring an **Environment**'s code and metadata into the workspace. They run in order the first time, and again from the first after the environment's settings change. Saving the settings is not a step. One runs at a time.

**Fetch**:
Asking the **CPQ server** for all of one kind of data of an **Environment**, and saving it once it has all arrived. It ends as completed, cancelled or failed. Most **Setup steps** are one.
_Avoid_: sync, refresh, import

**Damaged file**:
A saved metadata file that cannot be read as what it should be. It counts as not available until the next completed **Fetch** replaces it.
_Avoid_: invalid, malformed, corrupt

**Standalone CPQ**:
A standalone Oracle CPQ site (the default platform). Uses Basic auth and `/rest/v19/...` endpoints.

**Fusion CPQ**:
Oracle CPQ running inside Oracle Fusion Cloud. Uses OAuth 2.0 client-credentials Bearer auth (Token URL, Client ID, Client Secret, Scope) and `/cpq/rest/v19/...` endpoints.

**Index root**:
The folder for one **Environment** of one **Customer**. References never resolve across index roots. Navigation is the exception: a **Workspace symbol** search may list names from every index root.

**Data table**:
A CPQ admin table with a name, columns and keys or indexes. Its schema is cached per **Environment** and used for validation and hover.
_Avoid_: datatable, DB table

**Data table folder**:
The folder that CPQ keeps a **Data table** in. Every table is in exactly one; `_default` holds the tables that nobody moved.
_Avoid_: table group, category

**Data table usage**:
A per-**Environment** index of which **Scripts** (and **Loose scripts**) query each **Data table** via BMQL, the queries and line numbers where each table appears, and which **Indexes** are used, unused or missing.

**Index**:
A **Data table** column that CPQ keeps ready for fast filtering. It is *used* when a query filters on it in its `WHERE` clause, *unused* when none does, and *not certain* when a query builds its `WHERE` clause while it runs or the scripts were never analysed. A `WHERE` column that is not an index is a *missing index*. A key column is not an index.

**Large table**:
A **Data table** with more than 5,000 records, where a missing index makes queries slow.
_Avoid_: big table, heavy table

## CPQ server

**CPQ server**:
The customer's CPQ site, reached through its REST API. Only commands that the user runs, and features the user opts into, call it.

**REST version**:
The version of the CPQ REST API, such as v19, that the extension uses for one **Environment**. It is not the CPQ release, such as 26B.
_Avoid_: CPQ version

**CPQ task**:
A job that runs on the **CPQ server**, such as a data table export, a migration or a **Process deployment**. It has a number, a status and sometimes files.
_Avoid_: task alone, where it could mean a VS Code task

**CPQ user**:
A person or integration with a login on the **CPQ server** of an **Environment**. Belongs to one **Company**.
_Avoid_: user alone, which means the person who uses the extension

**User group**:
A named set of **CPQ users** on a site, with its own access. A script knows it by its variable name.
_Avoid_: group alone, **Rule group**

**Company**:
The host company of a CPQ site, or one of its partner organizations. Not a **Customer**.

**Access segment**:
A part of the CPQ administration, such as Data Tables, that a **User group** may use.

**Email domain**:
The part of an email after the `@`.

**Task cache**:
The **CPQ tasks** and task files that the extension keeps on this computer, so that they stay available without the **CPQ server**. A task in it can be gone from the server.
_Avoid_: task history

**Watched task**:
A **CPQ task** that the extension keeps checking until it ends, because the user asked for it.
_Avoid_: monitored task, tracked task

**Commerce operation**:
An action on a whole **Commerce process** on the **CPQ server**: a **Process deployment** or a repopulation of its column data. Each one is started alone.

**Process deployment**:
The deployment of a whole **Commerce process**, with every change saved in it on the **CPQ server**, also those of other people. Deploying one **Script** is not a **Process deployment**.
_Avoid_: deploy commerce

**Live feature**:
A feature that calls the **CPQ server** automatically, such as a lookup while typing. Live features are off unless the **Environment** opts in.

**Read-only view**:
The scripts of one **Environment**, shown in memory for reading. Nothing from a **Read-only view** is written to the workspace.

**Workspace symbol**:
A library, commerce attribute or **Data table** name that can be found by name from any **Index root** in the workspace and opened in the editor. Each result shows the **Customer** and **Environment** it comes from, and results from the active file's **Environment** come first. Only files in the workspace count, never a **Read-only view**.
_Avoid_: global symbol, workspace search

## AI knowledge

**Bundled AI knowledge**:
The BML Topics, function catalog and AI rules shipped inside the extension, so AI assistants can answer BML questions without a web search.

**Topic browser**:
The `BML Topics` sidebar view that lists the bundled offline pages about the BML language and opens each one as a read-only Markdown preview.

**Guide**:
One of the four parts of the documentation for people who use the extension: **Getting Started**, **Find Your Way Around**, **How-to** and **User Guide**. Each fact is explained in one Guide only, and the others link to it. The pages about the BML language in the **Topic browser** are not Guides.
_Avoid_: manual, documentation, help

**Guide page**:
One page of a **Guide** about one subject, with its own sections and pictures.
_Avoid_: article, chapter, topic

**Header comment**:
The comments at the top of a `.bml` file: Oracle's generated header, the library header (name, author, date, description and **Change log**) and the prompt history. It is kept apart from **Inline comments**.
_Avoid_: top comment, file comment

**Change log**:
The dated lines in the **Header comment** that say who changed a **Script** and what changed. The prompt history is separate: it holds the exact prompts given to an AI assistant.
_Avoid_: history, revision list

**Inline comment**:
A comment inside the code of a **Script** that says what the next block does or why.
_Avoid_: code comment, explanation comment

**DEBUG Print Switch**:
The local variable `DEBUG_PRINT` at the top of a **Script** that turns its debug prints on or off. It is off unless someone is debugging.
_Avoid_: debug flag, debug mode

**Script review**:
An AI assessment of one **Script**, read from the editor, against the bundled BML Topics. It looks at best practices, readability, ambiguity, needless checks and maintainability, and offers a rewrite that keeps the same logic. It assumes the code already compiles; **Validate** is what checks that on the **CPQ server**.
_Avoid_: code review, lint

**Review criteria**:
The bundled topic guide that tells a **Script review** what to look for, how severe each kind of finding is, and how the rewrite must behave.

**Saved review**:
The last **Script review** of one **Script**, with its rewrite, kept in the **Environment**'s metadata so it can be shown again when the script is opened. It is customer code, so AI assistants must never read it.

**Developer document**:
A Markdown text that explains one **Script** part by part to a developer who takes it over. The code in it is exact, the explanations are written by an AI model. It is customer code, so AI assistants read it only when the user names that script.
_Avoid_: KT document, script documentation

**Used by**:
The scripts on this computer that call a **Util library** or **Commerce library**, each with the lines of its calls. Rules and actions are in it only after Get All Code.
_Avoid_: references, callers, where-used

**Library directory**:
A per-**Environment** index of its **Util libraries** and **Commerce libraries**, with signatures and concise summaries so AI assistants and developers can discover reusable functions without scanning every `.bml` file.
_Avoid_: function list, util index

**Built-in function**:
A function, constant or statement that Oracle provides as part of BML. It appears as *Inbuilt Functions* in the Explorer.
_Avoid_: common function, system function

**Duplicate declaration**:
A second creation of a variable's object (`dict()`, `json()`, `jsonarray()` or `stringbuilder()`) before the first object was used. BML has no declaration keyword, so a declaration is one of these calls assigned to a name. Reassigning a plain value is never a duplicate declaration.
_Avoid_: redeclaration, double declaration

## The extension itself

**New version**:
The newest release of the extension, when it is higher than the version that runs in this window. Installed but not yet running, it needs only a reload.
_Avoid_: upgrade, patch

## Access and activity

**Person**:
Someone who uses the extension, with one or more **Computers**. **Access levels** and **Permissions** belong to a person, not to a computer.
_Avoid_: user (a CPQ user is an account on a CPQ site), account

**Computer**:
A machine on which the extension runs, known by its machine name.
_Avoid_: device, client

**Super admin**:
A person who sees **Activity** and manages access in the **Console**. Being allowed to deploy does not make someone a super admin.
_Avoid_: admin, administrator (a right of a CPQ user)

**Console**:
The page where a **Super admin** works. It is not part of the extension.
_Avoid_: dashboard, admin panel

**Access level**:
What a **Person** may do on one **Environment** through the extension: **No access**, **Read-only** or **Read and write**. It never locks files on the computer.
_Avoid_: role, mode (which belongs to the environment, for everybody who uses those settings)

**Permission**:
Whether a **Person** may use one feature of the extension, such as Deploy scripts, on any **Environment**.
_Avoid_: right, access level

**Group**:
People who share the same **Access levels**, **Permissions** and limits. A person is in at most one.
_Avoid_: team, **Rule group**, user group (which is on a CPQ site)

**Activity**:
What a **Person** did with the extension: which action, when, on which **Environment** and script, and with what result. It never holds code.
_Avoid_: usage (used for data tables and attributes), telemetry, log

**Generation**:
One AI answer from a button, or one chat request that changed at least one **Script**.
_Avoid_: AI call, prompt

**Dashboard**:
The first page of the **Console**, with the figures of a period for everyone together. It never ranks people.
_Avoid_: overview, report

**Inbox**:
What a **Super admin** has to look at or decide, on a page of the **Console**.
_Avoid_: warnings, alerts

**Active person**:
A **Person** who did at least one action or changed a **Script** in the period. Opening the editor does not count.
_Avoid_: online, logged in

**Path to CPQ**:
How many libraries were changed, validated, saved and deployed in a period, and where the others stopped.
_Avoid_: path to production, funnel, pipeline

**First-time pass**:
A **Script** whose first validation after a change succeeds.
_Avoid_: success rate

## Editor checks

**Ignored warning**:
A warning that a person chose to hide on one line of a **Script**, with a `//bml-ignore` comment that names the rule. It is no longer needed when the rule would not report anything on that line.
_Avoid_: suppressed diagnostic, disabled warning

**Unverified variable**:
A name in AI-written code that a person has not checked yet, marked with `//VERIFY_VARIABLE` at the end of its line.
_Avoid_: unconfirmed variable, unknown variable

**Left-out file**:
A `.bml` file that a person excluded from the editor's checks, on its own or with its folder, because its code is not theirs to fix, such as vendor or generated code. Its syntax errors are still shown, and it can still be validated, saved and deployed.
_Avoid_: ignored file, skipped file, excluded file
